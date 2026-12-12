// Everything about being in a room: hosting, joining, reconnecting, leaving. No UI in here, the screens
// read `room` and call send() and friends.
import { hostRoom, joinRoom, describeNetError } from './net.js';
import { Game } from './game.js';
import { cleanAvatar, randomAvatar } from './avatars.js';
import { loadPool } from './packs.js';
import { register } from './templates.js';
import { sfx } from './sfx.js';
import { syncClock } from './clock.js';
import { splash, toast } from './notices.js';
import { box } from './store.js';
import { cleanCode, params, roomCode, save, store, uid } from './util.js';

// the player id lives per tab so a reload can slot you back into the same seat
export let pid = sessionStorage.getItem('memebrawl.pid');
if (!pid) { pid = uid(); sessionStorage.setItem('memebrawl.pid', pid); }
// proves to the host that a returning pid is really you, the pid itself is visible to everyone in the room
let seatKey = sessionStorage.getItem('memebrawl.key');
if (!seatKey) { seatKey = uid(20); sessionStorage.setItem('memebrawl.key', seatKey); }

export const profile = {
  name: store('name', ''),
  avatar: cleanAvatar(store('avatar', null) || randomAvatar()),
};
save('avatar', profile.avatar);

let session = null; // { code, isHost, net, game }
let state = null;
let loading = null; // { text, cancel }

// what the screens see
export const room = box({ session, state, loading });
const publish = () => room.set({ session, state, loading });

export function send(msg) {
  if (!session) return;
  if (session.game) session.game.handle(pid, msg);
  else session.net.send(msg);
}

function receive(msg) {
  if (!session || !msg) return;
  if (msg.t === 'state') {
    const prev = state;
    state = msg.s;
    for (const t of state.tpls || []) register(t);
    syncClock(state);
    cue(prev, state);
    publish();
  } else if (msg.t === 'error') {
    toast(msg.text || 'Something went wrong', 'bad');
  } else if (msg.t === 'note') {
    toast(msg.text);
  } else if (msg.t === 'closed') {
    endSession('The host closed the room.');
  } else if (msg.t === 'replaced') {
    endSession("You're in this room from another tab now, so this one stepped out.");
  } else if (msg.t === 'kicked') {
    endSession('The host kicked you from the room.');
  } else if (msg.t === 'denied') {
    endSession(msg.reason || "Couldn't join that room.");
  }
}

// sounds and the big title cards between phases
function cue(prev, s) {
  const was = prev ? prev.phase : null;
  if (was !== s.phase) {
    if (s.phase === 'make') {
      sfx.go();
      const sub = s.make && s.make.same ? 'Same template for everyone this time' : 'Get ready to make your meme';
      splash(`Round ${s.round}`, sub);
    } else if (s.phase === 'vote' && was === 'make') {
      sfx.reveal();
      const buddy = !s.settings.noBuddy && s.settings.mode !== 'relaxed';
      splash("Time's up!", buddy ? 'Like it, mid it or hate it. One meme buddy per round.' : 'Like it, mid it or hate it.');
    } else if (s.phase === 'scores' && was === 'make' && s.emptyRound) {
      splash("Time's up!", 'Nobody made a meme this round');
    } else if (s.phase === 'podium') {
      sfx.win();
      splash('Final results', '');
    }
    return;
  }
  if (s.phase === 'lobby') {
    const a = prev.players.filter((p) => p.online).length;
    const b = s.players.filter((p) => p.online).length;
    if (b > a) sfx.join();
    else if (b < a) sfx.leave();
  }
}

function setUrl(code) {
  const u = new URL(location.href);
  if (code) u.searchParams.set('r', code);
  else u.searchParams.delete('r');
  history.replaceState(null, '', u);
}

export function inviteLink(code) {
  const u = new URL(location.origin + location.pathname);
  u.searchParams.set('r', code);
  if (params.get('net')) u.searchParams.set('net', params.get('net'));
  return u.toString();
}

function showLoading(text, cancel = false) {
  loading = { text, cancel };
  publish();
}

/* ---------------- hosting ---------------- */

// The whole game lives in the host's tab. It keeps a copy in sessionStorage, which survives a reload
// (not a closed tab), so a host who refreshes gets the same room back and everyone reconnects to it.
const SAVE_KEY = 'memebrawl.hostState';
const RESTORE_MAX = 3 * 60 * 1000;
let saveTimer = 0;

function saveHost() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (!session || !session.game || session.closing) return;
  try { sessionStorage.setItem(SAVE_KEY, JSON.stringify(session.game.save())); } catch { /* full or private mode, no big deal */ }
}
function saveSoon() { if (!saveTimer) saveTimer = setTimeout(saveHost, 1000); }
// a quiet lobby doesn't change for minutes, keep the timestamp fresh anyway
setInterval(() => { if (session && session.game) saveSoon(); }, 10000);

function savedRoom() {
  try {
    const d = JSON.parse(sessionStorage.getItem(SAVE_KEY));
    return d && d.v === 1 && Date.now() - d.at < RESTORE_MAX ? d : null;
  } catch { return null; }
}

export async function createRoom(saved = null) {
  showLoading(saved ? 'Bringing your room back' : 'Setting up your room');
  // mid game the host needs the packs again for the rounds still to come
  let pool = null;
  if (saved && saved.phase !== 'lobby' && saved.phase !== 'podium') {
    try {
      const s = saved.settings;
      pool = await loadPool(s.packs, s.gifs, s.spicy);
      if (!pool.stills.length && !pool.gifs.length) throw new Error('empty');
    } catch {
      sessionStorage.removeItem(SAVE_KEY);
      endSession("Couldn't load the meme packs to bring your room back. Check your connection.");
      return;
    }
  }
  for (let tries = 0; tries < (saved ? 10 : 4); tries++) {
    const code = saved ? saved.code : roomCode();
    const pidToCid = new Map();
    const cidToPid = new Map();
    let game = null;
    let net = null;
    try {
      net = await hostRoom(code, {
        onMessage(cid, msg) {
          if (!game) return;
          if (msg.t === 'hello') {
            if (cidToPid.has(cid)) return;
            const who = String(msg.pid || '').slice(0, 40);
            if (!who || who === pid) { net.drop(cid); return; }
            const res = game.join(who, msg);
            if (!res.ok) {
              net.send(cid, { t: 'denied', reason: res.reason });
              setTimeout(() => net.drop(cid), 400);
              return;
            }
            const old = pidToCid.get(who);
            if (old && old !== cid) {
              // same seat from somewhere new (a duplicated tab, usually). The old one has to stop
              // reconnecting or the two keep kicking each other out.
              cidToPid.delete(old);
              net.send(old, { t: 'replaced' });
              net.drop(old);
            }
            pidToCid.set(who, cid);
            cidToPid.set(cid, who);
            return;
          }
          const who = cidToPid.get(cid);
          if (who) game.handle(who, msg);
        },
        onLeave(cid) {
          const who = cidToPid.get(cid);
          cidToPid.delete(cid);
          if (who && pidToCid.get(who) === cid) {
            pidToCid.delete(who);
            game.leave(who);
          }
        },
        onTrouble() {
          toast("Lost the matchmaking server for a bit. The game keeps going but nobody new can join until it's back.");
        },
      });
    } catch (err) {
      if (err && err.type === 'unavailable-id') {
        // the broker can take a moment to let go of the old tab's id
        if (saved) await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      if (saved) sessionStorage.removeItem(SAVE_KEY);
      endSession(describeNetError(err));
      return;
    }
    game = new Game({
      code,
      send(to, m) {
        if (to === pid) { queueMicrotask(() => receive(m)); return; }
        const c = pidToCid.get(to);
        if (c) net.send(c, m);
      },
      drop(to) {
        const c = pidToCid.get(to);
        if (!c) return;
        pidToCid.delete(to);
        cidToPid.delete(c);
        net.drop(c);
      },
    });
    session = { code, isHost: true, net, game };
    sessionStorage.setItem('memebrawl.hosted', code);
    if (saved) game.restore(saved, pool);
    game.join(pid, profile, true);
    const bots = saved ? 0 : Math.min(8, +params.get('bots') || 0);
    if (bots) game.addBots(bots);
    game.changed = saveSoon;
    saveHost();
    setUrl(code);
    if (saved) setTimeout(() => toast('Room restored. Everyone should pop back in in a sec.'), 300);
    return;
  }
  if (saved) {
    sessionStorage.removeItem(SAVE_KEY);
    endSession("Couldn't get your room back. Is it still open in another tab?");
    return;
  }
  endSession("Couldn't get a free room code, try again.");
}

/* ---------------- joining ---------------- */

// bumped whenever someone gives up on joining, so a connection that turns up late gets thrown away
let joinTry = 0;

export async function join(code, quiet = false) {
  const mine = ++joinTry;
  if (!quiet) showLoading('Joining ' + code, true);
  try {
    const net = await joinRoom(code, { onMessage: receive, onClose: () => lostHost(code) });
    if (mine !== joinTry) { net.close(); return false; }
    session = { code, isHost: false, net };
    net.send({ t: 'hello', pid, key: seatKey, name: profile.name, avatar: profile.avatar });
    sessionStorage.setItem('memebrawl.room', code);
    setUrl(code);
    publish();
    return true;
  } catch (err) {
    if (quiet || mine !== joinTry) return false;
    endSession(describeNetError(err));
    return false;
  }
}

async function lostHost(code) {
  if (!session || session.code !== code || session.closing) return;
  session = { code, isHost: false, net: { send() {}, close() {} }, reconnecting: true };
  state = null;
  syncClock(null);
  showLoading('Lost the host, hang on, they might be reloading', true);
  // a host reload takes a few seconds, so keep knocking for a while before giving up
  const until = Date.now() + 35000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 2000));
    if (!session || !session.reconnecting) return;
    if (await join(code, true)) return;
  }
  endSession('The host is gone, so the room closed.');
}

// still knocking on the door: just go back to the invite. Already in (reconnecting): leave properly.
export function cancelJoin() {
  if (session) { endSession(); return; }
  joinTry++;
  loading = null;
  publish();
}

export function endSession(message) {
  joinTry++;
  if (session) {
    const { net, game } = session;
    session.closing = true;
    if (game) {
      clearTimeout(saveTimer);
      sessionStorage.removeItem(SAVE_KEY);
      sessionStorage.removeItem('memebrawl.hosted');
      // let guests know right away instead of them sitting through reconnect attempts
      game.broadcast({ t: 'closed' });
      game.destroy();
      setTimeout(() => { try { net.close(); } catch { /* already closed */ } }, 300);
    } else {
      try { net.close(); } catch { /* already closed */ }
    }
  }
  session = null;
  state = null;
  loading = null;
  syncClock(null);
  sessionStorage.removeItem('memebrawl.room');
  setUrl(null);
  publish();
  if (message) toast(message, 'bad');
}

// someone other than the host (or bots) is in, so closing would end it for real people
export const othersHere = () => !!(session && session.isHost && state && state.players.some((p) => p.online && !p.bot && p.pid !== pid));

addEventListener('pagehide', () => {
  if (session && session.game) saveHost();
  if (session) { session.closing = true; try { session.net.close(); } catch { /* fine */ } }
});

// the room lives in the host's tab, so warn before a reload or a closed tab kills it for everyone
addEventListener('beforeunload', (e) => {
  if (othersHere()) e.preventDefault();
});

// a reload drops you out of the room, slot straight back in instead of making you hit Join again
export function rejoinAfterReload() {
  const code = cleanCode(params.get('r'));
  const saved = savedRoom();
  if (!saved || saved.code !== code) sessionStorage.removeItem(SAVE_KEY);
  if (code && saved && saved.code === code) createRoom(saved);
  else if (code && code === sessionStorage.getItem('memebrawl.room') && profile.name) join(code);
  else if (code && code === sessionStorage.getItem('memebrawl.hosted')) {
    // that was your own room and it went away with the reload
    setUrl(null);
    sessionStorage.removeItem('memebrawl.hosted');
    setTimeout(() => toast('Your room closed when the page reloaded. Make a new one and send the link again.'), 300);
  }
}
