// Rooms are peer to peer. PeerJS's free broker only introduces the browsers to each other,
// after that everything goes over WebRTC between the host and each guest (a star, host in the middle).
// That keeps the whole site static. With ?net=tabs the same API runs over a BroadcastChannel instead,
// so a room can be tested in a few tabs without touching the internet.
import Peer from 'peerjs';
import { NET } from './config.js';
import { params, uid } from './util.js';

const TABS = params.get('net') === 'tabs';

// Some networks (a lot of mobile data, school and office wifi) won't let two browsers talk directly.
// A TURN relay gets around that. /api/ice hands out credentials for one, and if it's not set up
// or slow to answer the game goes ahead with plain STUN.
let relays = null;
let relaysAt = 0;
function loadRelays() {
  // the credentials last 6 hours, a tab left open all day needs fresh ones
  if (!relays || Date.now() - relaysAt > 60 * 60 * 1000) {
    relaysAt = Date.now();
    const ask = fetch('/api/ice')
      .then((r) => (r.ok ? r.json() : { iceServers: [] }))
      .then((d) => (Array.isArray(d.iceServers) ? d.iceServers : []));
    const slow = new Promise((_, no) => setTimeout(() => no(new Error('slow')), 3000));
    relays = Promise.race([ask, slow]).catch(() => { relays = null; return []; });
  }
  return relays;
}
if (!TABS) loadRelays();

// the relay list comes with its own STUN server, and browsers get slow with more than a handful of servers
const peerOpts = async () => {
  const extra = await loadRelays();
  return { config: { iceServers: extra.length ? extra : NET.iceServers }, debug: 0 };
};

// Wraps a raw transport with pings so dead connections get noticed. WebRTC close events
// are unreliable when a phone just locks its screen.
function hostHeartbeat(raw, h) {
  const seen = new Map();
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [cid, t] of seen) {
      if (now - t > NET.silentFor) { seen.delete(cid); raw.drop(cid); h.onLeave(cid); continue; }
      raw.send(cid, { t: '_ping' });
    }
  }, NET.pingEvery);
  return {
    connect(cid) { seen.set(cid, Date.now()); },
    message(cid, msg) {
      if (!seen.has(cid)) return;
      seen.set(cid, Date.now());
      if (msg && msg.t === '_pong') return;
      h.onMessage(cid, msg);
    },
    leave(cid) { if (seen.delete(cid)) h.onLeave(cid); },
    forget(cid) { seen.delete(cid); },
    stop() { clearInterval(timer); },
  };
}

function guestHeartbeat(send, onDead) {
  let last = Date.now();
  const timer = setInterval(() => { if (Date.now() - last > NET.silentFor) onDead(); }, 1000);
  return {
    message(msg) {
      last = Date.now();
      if (msg && msg.t === '_ping') { send({ t: '_pong' }); return true; }
      return false;
    },
    stop() { clearInterval(timer); },
  };
}

/* ---------------- host ---------------- */

// h: { onMessage(cid, msg), onLeave(cid), onTrouble(err) }
export function hostRoom(code, h) {
  return TABS ? tabHost(code, h) : peerOpts().then((opts) => peerHost(code, h, opts));
}

function peerHost(code, h, opts) {
  return new Promise((resolve, reject) => {
    const peer = new Peer(NET.prefix + code, opts);
    const conns = new Map();
    let ready = false;
    const raw = {
      send(cid, msg) {
        const c = conns.get(cid);
        if (c && c.open) { try { c.send(msg); } catch { /* channel closing */ } }
      },
      drop(cid) {
        const c = conns.get(cid);
        conns.delete(cid);
        if (c) setTimeout(() => { try { c.close(); } catch { /* already gone */ } }, 400);
      },
    };
    const hb = hostHeartbeat(raw, h);

    peer.on('open', () => {
      ready = true;
      resolve({
        send: raw.send,
        drop(cid) { hb.forget(cid); raw.drop(cid); },
        close() {
          hb.stop();
          for (const c of conns.values()) { try { c.close(); } catch { /* fine */ } }
          conns.clear();
          peer.destroy();
        },
      });
    });
    peer.on('connection', (conn) => {
      const cid = conn.connectionId;
      conn.on('open', () => { conns.set(cid, conn); hb.connect(cid); });
      conn.on('data', (msg) => { if (conns.has(cid)) hb.message(cid, msg); });
      conn.on('close', () => { if (conns.delete(cid)) hb.leave(cid); });
      conn.on('error', () => { /* shows up as close */ });
    });
    peer.on('error', (err) => {
      if (!ready) { peer.destroy(); reject(err); return; }
      if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) h.onTrouble?.(err);
    });
    // losing the broker doesn't break running games, but new people can't join until it's back
    peer.on('disconnected', () => { if (!peer.destroyed) { try { peer.reconnect(); } catch { /* retry next time */ } } });
  });
}

function tabHost(code, h) {
  const ch = new BroadcastChannel('memebrawl-' + code);
  const known = new Set();
  const raw = {
    send(cid, msg) { ch.postMessage({ from: 'host', to: cid, msg }); },
    drop(cid) { known.delete(cid); },
  };
  const hb = hostHeartbeat(raw, h);
  ch.onmessage = ({ data }) => {
    if (data.to !== 'host') return;
    const { from, msg } = data;
    if (msg.t === '_hi') {
      known.add(from);
      hb.connect(from);
      raw.send(from, { t: '_ok' });
      return;
    }
    if (!known.has(from)) return;
    if (msg.t === '_bye') { known.delete(from); hb.leave(from); return; }
    hb.message(from, msg);
  };
  return Promise.resolve({
    send: raw.send,
    drop(cid) { hb.forget(cid); raw.drop(cid); },
    close() { hb.stop(); for (const cid of known) raw.send(cid, { t: '_bye' }); ch.close(); },
  });
}

/* ---------------- guest ---------------- */

// h: { onMessage(msg), onClose() }
export function joinRoom(code, h) {
  return TABS ? tabJoin(code, h) : peerOpts().then((opts) => peerJoin(code, h, opts));
}

function peerJoin(code, h, opts) {
  return new Promise((resolve, reject) => {
    const peer = new Peer(undefined, opts);
    let conn = null;
    let settled = false;
    let closed = false;
    let hb = null;

    const shut = (notify) => {
      if (closed) return;
      closed = true;
      hb?.stop();
      try { conn?.close(); } catch { /* fine */ }
      try { peer.destroy(); } catch { /* fine */ }
      if (notify) h.onClose();
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      shut(false);
      reject(err);
    };
    const timer = setTimeout(() => fail({ type: 'timeout' }), 15000);

    const send = (msg) => { if (conn && conn.open) { try { conn.send(msg); } catch { /* closing */ } } };

    peer.on('open', () => {
      conn = peer.connect(NET.prefix + code, { reliable: true, serialization: 'json' });
      conn.on('open', () => {
        settled = true;
        clearTimeout(timer);
        hb = guestHeartbeat(send, () => shut(true));
        resolve({ send, close: () => shut(false) });
      });
      conn.on('data', (msg) => { if (hb && hb.message(msg)) return; h.onMessage(msg); });
      conn.on('close', () => { if (settled) shut(true); });
      conn.on('error', () => { /* shows up as close */ });
    });
    peer.on('error', (err) => {
      if (!settled) fail(err);
      else if (err.type === 'peer-unavailable' || err.type === 'network') shut(true);
    });
  });
}

function tabJoin(code, h) {
  return new Promise((resolve, reject) => {
    const ch = new BroadcastChannel('memebrawl-' + code);
    const me = uid(8);
    let settled = false;
    let closed = false;
    let hb = null;
    const send = (msg) => { if (!closed) ch.postMessage({ from: me, to: 'host', msg: JSON.parse(JSON.stringify(msg)) }); };
    const shut = (notify) => {
      if (closed) return;
      send({ t: '_bye' });
      closed = true;
      hb?.stop();
      ch.close();
      if (notify) h.onClose();
    };
    const timer = setTimeout(() => { if (!settled) { settled = closed = true; ch.close(); reject({ type: 'peer-unavailable' }); } }, 2000);

    ch.onmessage = ({ data }) => {
      if (data.from !== 'host' || data.to !== me) return;
      const { msg } = data;
      if (msg.t === '_ok' && !settled) {
        settled = true;
        clearTimeout(timer);
        hb = guestHeartbeat(send, () => shut(true));
        resolve({ send, close: () => shut(false) });
        return;
      }
      if (msg.t === '_bye') { shut(true); return; }
      if (hb && hb.message(msg)) return;
      h.onMessage(msg);
    };
    addEventListener('pagehide', () => shut(false));
    send({ t: '_hi' });
  });
}

export function describeNetError(err) {
  const t = err && err.type;
  if (t === 'peer-unavailable') return "There's no room with that code. Double check it?";
  if (t === 'unavailable-id') return 'That room code got taken. Try again.';
  if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(t)) return "Couldn't reach the matchmaking server. Check your connection.";
  if (t === 'browser-incompatible') return "This browser can't do peer to peer connections.";
  if (t === 'timeout') return 'Connecting took too long. Is the host still in the room?';
  return 'Something went wrong connecting' + (t ? ` (${t})` : '') + '.';
}
