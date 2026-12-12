import './style.css';
import { BUDDY, LIMITS, RATINGS, SETTINGS } from './config.js';
import { hostRoom, joinRoom, describeNetError } from './net.js';
import { Game, hasText } from './game.js';
import { avatarSvg, cleanAvatar, PARTS, randomAvatar } from './avatars.js';
import { createEditor } from './editor.js';
import { defaultBoxes, downloadMeme, memeView } from './meme.js';
import { ICON } from './icons.js';
import { PACKS, packSize } from './packs.js';
import { register } from './templates.js';
import { sfx } from './sfx.js';
import { $, $$, cleanCode, debounce, el, esc, params, roomCode, save, store, uid } from './util.js';

const app = $('#app');

// the player id lives per tab so a reload can slot you back into the same seat
let pid = sessionStorage.getItem('memebrawl.pid');
if (!pid) { pid = uid(); sessionStorage.setItem('memebrawl.pid', pid); }

const profile = {
  name: store('name', ''),
  avatar: cleanAvatar(store('avatar', null) || randomAvatar()),
};
save('avatar', profile.avatar);

let session = null; // { code, isHost, net, game }
let state = null;
let screen = null;
let deadline = 0;

/* ---------------- plumbing ---------------- */

function send(msg) {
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
    deadline = state.endsIn == null ? 0 : performance.now() + state.endsIn;
    react(prev, state);
    render();
  } else if (msg.t === 'error') {
    toast(msg.text || 'Something went wrong', 'bad');
  } else if (msg.t === 'closed') {
    endSession('The host closed the room.');
  } else if (msg.t === 'kicked') {
    endSession('The host kicked you from the room.');
  } else if (msg.t === 'denied') {
    endSession(msg.reason || "Couldn't join that room.");
  }
}

// sounds and the big title cards between phases
function react(prev, s) {
  const was = prev ? prev.phase : null;
  if (was !== s.phase) {
    if (s.phase === 'make') {
      sfx.go();
      splash(`Round ${s.round}`, s.make && s.make.same ? 'Same template for everyone this time' : 'You get a template. Make it funny.');
    } else if (s.phase === 'vote' && was === 'make') {
      splash('Rate time', 'Like it, mid it or hate it. One meme buddy per round.');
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

function splash(title, sub) {
  $('.splash')?.remove();
  const n = el(`<div class="splash" aria-hidden="true"><div class="splash-inner"><h2>${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div></div>`);
  document.body.append(n);
  setTimeout(() => n.classList.add('out'), 1500);
  setTimeout(() => n.remove(), 1900);
}

function setUrl(code) {
  const u = new URL(location.href);
  if (code) u.searchParams.set('r', code);
  else u.searchParams.delete('r');
  history.replaceState(null, '', u);
}

function inviteLink(code) {
  const u = new URL(location.origin + location.pathname);
  u.searchParams.set('r', code);
  if (params.get('net')) u.searchParams.set('net', params.get('net'));
  return u.toString();
}

function toast(text, kind = '') {
  const box = $('#toasts');
  const t = el(`<div class="toast ${kind}">${esc(text)}</div>`);
  box.append(t);
  setTimeout(() => t.classList.add('out'), 3400);
  setTimeout(() => t.remove(), 3800);
}

/* ---------------- rooms ---------------- */

async function createRoom() {
  showLoading('Setting up your room');
  for (let tries = 0; tries < 4; tries++) {
    const code = roomCode();
    const pidToCid = new Map();
    const cidToPid = new Map();
    let game = null;
    let net = null;
    try {
      net = await hostRoom(code, {
        onMessage(cid, msg) {
          if (!game) return;
          if (msg.t === 'hello') {
            const who = String(msg.pid || '').slice(0, 40);
            if (!who || who === pid) { net.drop(cid); return; }
            const res = game.join(who, msg);
            if (!res.ok) {
              net.send(cid, { t: 'denied', reason: res.reason });
              setTimeout(() => net.drop(cid), 400);
              return;
            }
            const old = pidToCid.get(who);
            if (old && old !== cid) { cidToPid.delete(old); net.drop(old); }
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
      if (err && err.type === 'unavailable-id') continue;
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
    game.join(pid, profile, true);
    const bots = Math.min(8, +params.get('bots') || 0);
    if (bots) game.addBots(bots);
    setUrl(code);
    return;
  }
  endSession("Couldn't get a free room code, try again.");
}

async function join(code, quiet = false) {
  if (!quiet) showLoading('Joining ' + code);
  try {
    const net = await joinRoom(code, { onMessage: receive, onClose: () => lostHost(code) });
    session = { code, isHost: false, net };
    net.send({ t: 'hello', pid, name: profile.name, avatar: profile.avatar });
    setUrl(code);
    return true;
  } catch (err) {
    if (quiet) return false;
    endSession(describeNetError(err));
    return false;
  }
}

async function lostHost(code) {
  if (!session || session.code !== code || session.closing) return;
  session = { code, isHost: false, net: { send() {}, close() {} }, reconnecting: true };
  state = null;
  showLoading('Lost the host, reconnecting');
  for (let i = 0; i < 3; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    if (!session || !session.reconnecting) return;
    if (await join(code, true)) return;
  }
  endSession('The host is gone, so the room closed.');
}

function endSession(message) {
  if (session) {
    const { net, game } = session;
    session.closing = true;
    if (game) {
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
  setUrl(null);
  render();
  if (message) toast(message, 'bad');
}

addEventListener('pagehide', () => {
  if (session) { session.closing = true; try { session.net.close(); } catch { /* fine */ } }
});

/* ---------------- screens ---------------- */

function mount(key, make) {
  if (screen && screen.key === key) { screen.update?.(state); return; }
  screen?.destroy?.();
  const s = make();
  s.key = key;
  screen = s;
  app.replaceChildren(s.el);
  s.update?.(state);
  window.scrollTo(0, 0);
}

function render() {
  if (!session) return mount('home', homeScreen);
  if (!state) return; // the loading screen is already up
  const s = state;
  switch (s.phase) {
    case 'lobby': return mount('lobby', lobbyScreen);
    case 'make': return mount(`make:${s.round}:${s.make?.tpl || 'none'}`, makeScreen);
    case 'vote': return mount(`vote:${s.round}:${s.vote.idx}`, voteScreen);
    case 'scores': return mount(`scores:${s.round}`, scoresScreen);
    case 'podium': return mount('podium', podiumScreen);
  }
}

function showLoading(text) {
  screen?.destroy?.();
  screen = { key: 'loading', el: el(`<main class="screen loading"><div class="spinner"></div><p>${esc(text)}<span class="dots"></span></p></main>`) };
  app.replaceChildren(screen.el);
}

const isHost = () => state && state.host === pid;
const playerById = (id) => state.players.find((p) => p.pid === id);

function logo(cls = '') {
  return `<div class="logo ${cls}"><span class="l1">meme</span><span class="l2">brawl</span></div>`;
}

function topbar(middle = '') {
  return `<header class="topbar">
    ${logo('small')}
    <div class="topbar-mid">${middle}</div>
    <div class="topbar-right">
      <button class="icon-btn" data-act="mute" title="Sound on/off">${sfx.muted ? ICON.soundOff : ICON.soundOn}</button>
      <button class="btn small quiet" data-act="leave">${session && session.isHost ? 'Close room' : 'Leave'}</button>
    </div>
  </header>`;
}

function clock() {
  return `<div class="clock"><svg viewBox="0 0 40 40"><circle class="trk" cx="20" cy="20" r="17"/><circle class="prog" cx="20" cy="20" r="17" data-ring/></svg><span data-timer></span></div>`;
}

function hostSkip(label = 'Skip') {
  return isHost() ? `<button class="btn tiny quiet" data-act="skip">${label}</button>` : '';
}

/* ---------- home ---------- */

// the home page shows these before any pack is loaded, so they carry their own template info
[
  { id: '30b1gx', name: 'Drake Hotline Bling', w: 1200, h: 1200, url: 'https://i.imgflip.com/30b1gx.jpg' },
  { id: '1ur9b0', name: 'Distracted Boyfriend', w: 1200, h: 800, url: 'https://i.imgflip.com/1ur9b0.jpg' },
  { id: 'gk5el', name: 'Hide the Pain Harold', w: 480, h: 601, url: 'https://i.imgflip.com/gk5el.jpg' },
].forEach(register);

const SHOWCASE = [
  { tpl: '30b1gx', boxes: [
    { x: 0.52, y: 0.17, w: 0.45, text: 'Reading the rules', size: 6.5, color: 1, caps: false },
    { x: 0.52, y: 0.66, w: 0.45, text: 'Learning them by losing', size: 6.5, color: 1, caps: false },
  ] },
  { tpl: '1ur9b0', boxes: [
    { x: 0.08, y: 0.62, w: 0.36, text: 'one more round', size: 6, color: 0, caps: true },
    { x: 0.42, y: 0.3, w: 0.3, text: 'me at 2am', size: 6, color: 0, caps: true },
    { x: 0.7, y: 0.52, w: 0.28, text: 'sleep', size: 6, color: 0, caps: true },
  ] },
  { tpl: 'gk5el', boxes: [
    { x: 0.03, y: 0.03, w: 0.94, text: 'your meme gets 4 dislikes', size: 8, color: 0, caps: true },
    { x: 0.03, y: 0.8, w: 0.94, text: 'your buddy still backed it', size: 8, color: 0, caps: true },
  ] },
];

function homeScreen() {
  const invite = cleanCode(params.get('r'));
  const node = el(`<main class="screen home">
    <section class="hero">
      <div class="hero-copy">
        ${logo('big')}
        <p class="tagline">The meme party game for your group chat. Caption a random template before the clock runs out, then everyone rates everyone. No names until the votes are in.</p>
        <ul class="facts"><li>2 to 10 players</li><li>No sign up</li><li>Works on phones</li></ul>
      </div>
      <div class="collage" aria-hidden="true"></div>
    </section>

    <section class="home-grid">
      <div class="card you">
        <h2 class="card-title">Your look</h2>
        <div class="av-maker">
          <div class="av-big">${avatarSvg(profile.avatar)}</div>
          <div class="av-parts">
            ${[['c', 'Colour'], ['e', 'Eyes'], ['m', 'Mouth'], ['x', 'Hat']].map(([k, label]) => `
              <div class="part">
                <button class="arrow" data-part="${k}" data-d="-1" aria-label="Previous ${label}">&lsaquo;</button>
                <span>${label}</span>
                <button class="arrow" data-part="${k}" data-d="1" aria-label="Next ${label}">&rsaquo;</button>
              </div>`).join('')}
            <button class="btn tiny quiet dice" data-act="dice">${ICON.dice} Shuffle</button>
          </div>
        </div>
        <label class="field">
          <span>Name</span>
          <input id="name" maxlength="${LIMITS.name}" placeholder="What do we call you?" value="${esc(profile.name)}" autocomplete="nickname" spellcheck="false">
        </label>
      </div>

      <div class="card play">
        ${invite ? `
          <h2 class="card-title">You got invited</h2>
          <p class="muted">Room <b class="mono">${invite}</b> is waiting for you.</p>
          <button class="btn big primary" data-act="join-invite">Join ${invite}</button>
          <div class="or"><span>or</span></div>
          <button class="btn" data-act="create">Start my own room</button>
        ` : `
          <h2 class="card-title">Play</h2>
          <p class="muted">Start a room and send the link to your friends.</p>
          <button class="btn big primary" data-act="create">Create a room</button>
          <div class="or"><span>got a code?</span></div>
          <form class="join-form">
            <input id="code" maxlength="4" placeholder="ABCD" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Room code">
            <button class="btn" type="submit">Join</button>
          </form>
        `}
      </div>
    </section>

    <section class="how">
      <div class="step"><span class="n">1</span><h3>Get a template</h3><p>Everyone gets a different one. Hate yours? Reroll it.</p></div>
      <div class="step"><span class="n">2</span><h3>Caption it</h3><p>Type, drag the text where it belongs, beat the clock.</p></div>
      <div class="step"><span class="n">3</span><h3>Rate them all</h3><p>Like, mid or dislike each meme. Liked memes score, disliked ones lose points.</p></div>
      <div class="step buddy-step"><span class="n">${ICON.buddy}</span><h3>Be a meme buddy</h3><p>Once a round, back a meme you think will land. +${BUDDY} if it does, -${BUDDY} if it flops.</p></div>
    </section>
    <footer class="foot">Templates from imgflip. Made for game nights.</footer>
  </main>`);

  const collage = $('.collage', node);
  SHOWCASE.forEach((m, i) => {
    const card = el(`<div class="shot s${i}"></div>`);
    card.append(memeView(m));
    collage.append(card);
  });

  const av = $('.av-big', node);
  const redrawAvatar = () => { av.innerHTML = avatarSvg(profile.avatar); save('avatar', profile.avatar); };
  const nameInput = $('#name', node);
  nameInput.addEventListener('input', () => { profile.name = nameInput.value.trim(); save('name', profile.name); });

  const needName = () => {
    if (profile.name) return false;
    nameInput.classList.remove('shake');
    void nameInput.offsetWidth;
    nameInput.classList.add('shake');
    nameInput.focus();
    toast('Pick a name first');
    return true;
  };

  node.addEventListener('click', (e) => {
    const arrow = e.target.closest('.arrow');
    if (arrow) {
      const k = arrow.dataset.part;
      profile.avatar[k] = (profile.avatar[k] + +arrow.dataset.d + PARTS[k]) % PARTS[k];
      sfx.click();
      redrawAvatar();
      return;
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'dice') { profile.avatar = randomAvatar(); sfx.click(); redrawAvatar(); }
    if (act === 'create' && !needName()) createRoom();
    if (act === 'join-invite' && !needName()) join(invite);
  });
  $('.join-form', node)?.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = cleanCode($('#code', node).value);
    if (code.length !== 4) { toast('Room codes are 4 letters'); return; }
    if (!needName()) join(code);
  });
  $('#code', node)?.addEventListener('input', (e) => { e.target.value = cleanCode(e.target.value); });

  return { el: node };
}

/* ---------- lobby ---------- */

const SETTING_LABELS = {
  mode: ['Templates', (v) => (v === 'same' ? 'Same for all' : 'Everyone different')],
  rounds: ['Rounds', (v) => v],
  makeTime: ['Time to make', (v) => v + 's'],
  rerolls: ['Rerolls', (v) => v],
  voteTime: ['Time to rate', (v) => v + 's'],
};

function lobbyScreen() {
  const node = el(`<main class="screen lobby">
    ${topbar()}
    <div class="lobby-grid">
      <div class="lobby-side">
        <section class="card code-card">
          <span class="eyebrow">Room code</span>
          <div class="code mono">${esc(state.code)}</div>
          <button class="btn small" data-act="copy">${ICON.link} Copy invite link</button>
        </section>
        <section class="card settings-card">
          <h2 class="card-title">Settings <span class="hint"></span></h2>
          <div class="settings"></div>
        </section>
      </div>
      <div class="lobby-main">
        <section class="card players-card">
          <h2 class="card-title">Players <span class="count"></span></h2>
          <ul class="players"></ul>
        </section>
        <section class="card packs-card">
          <h2 class="card-title">Meme packs <span class="pack-total"></span></h2>
          <div class="packs"></div>
        </section>
      </div>
    </div>
    <div class="lobby-cta"></div>
  </main>`);

  node.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act], [data-set], [data-pack]');
    if (!t) return;
    if (t.dataset.pack) {
      if (!isHost()) return;
      const id = t.dataset.pack;
      let packs = state.settings.packs.filter((p) => p !== 'all');
      if (id === 'all') packs = ['all'];
      else if (packs.includes(id)) packs = packs.filter((p) => p !== id);
      else packs.push(id);
      if (!packs.length) { toast('Keep at least one pack on'); return; }
      sfx.click();
      send({ t: 'settings', settings: { packs } });
      return;
    }
    if (t.dataset.set) {
      if (!isHost()) return;
      sfx.click();
      const raw = t.dataset.v;
      send({ t: 'settings', settings: { [t.dataset.set]: isNaN(+raw) ? raw : +raw } });
      return;
    }
    const act = t.dataset.act;
    if (act === 'copy') {
      const link = inviteLink(state.code);
      navigator.clipboard?.writeText(link).then(() => toast('Invite link copied'), () => toast(link));
    }
    if (act === 'kick') send({ t: 'kick', pid: t.dataset.pid });
    if (act === 'start') send({ t: 'start' });
  });

  return {
    el: node,
    update(s) {
      const online = s.players.filter((p) => p.online);
      $('.count', node).textContent = `${online.length}/${LIMITS.players}`;
      $('.hint', node).textContent = isHost() ? '' : 'host picks';
      const slots = online.map((p) => `
        <li class="player${p.pid === pid ? ' me' : ''}">
          ${avatarSvg(p.avatar)}
          <span class="pname">${esc(p.name)}</span>
          ${p.pid === s.host ? `<span class="tag host" title="Host">${ICON.crown}</span>` : ''}
          ${isHost() && p.pid !== pid ? `<button class="kick" data-act="kick" data-pid="${esc(p.pid)}" title="Kick ${esc(p.name)}">${ICON.close}</button>` : ''}
        </li>`);
      for (let i = online.length; i < Math.max(4, Math.min(LIMITS.players, online.length + 2)); i++) slots.push('<li class="player empty"><span class="ghost-av"></span><span>Open seat</span></li>');
      $('.players', node).innerHTML = slots.join('');

      $('.settings', node).innerHTML = Object.entries(SETTINGS).map(([k, def]) => {
        const [label, fmt] = SETTING_LABELS[k];
        const off = k === 'rerolls' && s.settings.mode === 'same';
        return `<div class="setting${off ? ' off' : ''}">
          <span class="setting-label">${label}</span>
          <div class="seg${isHost() ? '' : ' readonly'}">
            ${def.options.map((v) => `<button data-set="${k}" data-v="${v}" class="${s.settings[k] === v ? 'on' : ''}" ${isHost() && !off ? '' : 'disabled'}>${fmt(v)}</button>`).join('')}
          </div>
        </div>`;
      }).join('');

      const chosen = new Set(s.settings.packs);
      // packs overlap, so with more than one picked this is an upper bound
      const ids = chosen.has('all') ? ['all'] : s.settings.packs;
      const total = ids.reduce((n, id) => n + packSize(id), 0);
      $('.pack-total', node).textContent = `${ids.length > 1 ? 'up to ' : ''}${total.toLocaleString()} templates`;
      $('.packs', node).innerHTML = PACKS.filter((p) => packSize(p.id)).map((p) => `
        <button class="pack${chosen.has(p.id) ? ' on' : ''}${p.id === 'all' ? ' everything' : ''}" data-pack="${p.id}" ${isHost() ? '' : 'disabled'}>
          <span class="pack-top"><b>${esc(p.name)}</b><span class="pack-n">${packSize(p.id).toLocaleString()}</span></span>
          <span class="pack-blurb">${esc(p.blurb)}</span>
        </button>`).join('');

      const cta = $('.lobby-cta', node);
      if (isHost()) {
        const enough = online.length >= 2;
        cta.innerHTML = s.loading
          ? `<p class="muted">Loading meme packs<span class="dots"></span></p><button class="btn big primary" disabled>Starting</button>`
          : `<p class="muted">${enough ? `${online.length} players in. Everyone here?` : 'Waiting for at least one more person'}${enough ? '' : '<span class="dots"></span>'}</p>
          <button class="btn big primary" data-act="start" ${enough ? '' : 'disabled'}>Start game</button>`;
      } else {
        const host = playerById(s.host);
        cta.innerHTML = `<p class="waiting">${s.loading ? 'Loading meme packs' : `Waiting for ${esc(host ? host.name : 'the host')} to start`}<span class="dots"></span></p>`;
      }
    },
  };
}

/* ---------- making ---------- */

function makeScreen() {
  const s = state;
  const m = s.make;
  const head = topbar(`<span class="pill">Round ${s.round} of ${s.settings.rounds}</span>${clock()}${hostSkip('End early')}`);

  if (!m || !m.tpl) {
    const node = el(`<main class="screen make sitout">${head}
      <section class="card center-card">
        <h2 class="card-title">You're in from the next round</h2>
        <p class="muted">You got here a little late for this one. You'll still get to rate everyone's memes in a sec.</p>
        <div class="done-strip"></div>
      </section>
    </main>`);
    return { el: node, update: (st) => { $('.done-strip', node).innerHTML = doneStrip(st); } };
  }

  const node = el(`<main class="screen make">${head}
    <div class="make-body"></div>
    <div class="make-foot">
      <div class="done-strip"></div>
      <div class="locked-note" hidden>
        <span class="ok">${ICON.check}</span><span><b>Locked in.</b> <span class="wait-on"></span></span>
        <button class="btn tiny" data-act="undone">${ICON.pen} Edit</button>
      </div>
      <div class="actions">
        ${m.same ? '' : `<button class="btn" data-act="reroll">${ICON.reroll}<span></span></button>`}
        <button class="btn primary" data-act="done">${ICON.check} I'm done</button>
      </div>
    </div>
  </main>`);

  const initial = m.draft && m.draft.tpl === m.tpl ? m.draft : { tpl: m.tpl, boxes: defaultBoxes() };
  const pushDraft = debounce((meme) => send({ t: 'draft', meme }), 450);
  const editor = createEditor({ meme: initial, onChange: pushDraft });
  $('.make-body', node).append(editor.el);
  if (!m.done) setTimeout(() => editor.focusFirst(), 1600);
  let locked = null;
  let flushed = false;

  node.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'done') {
      const meme = editor.get();
      if (!hasText(meme)) { toast('Write something on it first'); return; }
      pushDraft.cancel();
      sfx.click();
      send({ t: 'done', meme });
    }
    if (act === 'undone') send({ t: 'undone' });
    if (act === 'reroll') {
      pushDraft.cancel();
      sfx.click();
      send({ t: 'reroll' });
    }
  });

  return {
    el: node,
    update(st) {
      const mk = st.make;
      if (!mk) return;
      const rr = $('[data-act="reroll"]', node);
      if (rr) {
        $('span', rr).textContent = mk.rerolls > 0 ? `New template (${mk.rerolls})` : 'No rerolls left';
        rr.disabled = mk.rerolls <= 0 || mk.done;
      }
      $('[data-act="done"]', node).disabled = mk.done;
      if (locked !== mk.done) {
        locked = mk.done;
        editor.setLocked(locked);
        $('.locked-note', node).hidden = !locked;
      }
      const waiting = st.players.filter((p) => p.online && p.making && !p.done && p.pid !== pid);
      $('.wait-on', node).textContent = waiting.length
        ? `Waiting on ${waiting.length === 1 ? waiting[0].name : waiting.length + ' people'}`
        : 'Everyone is done';
      $('.done-strip', node).innerHTML = doneStrip(st);
    },
    tick(left) {
      // the last few keystrokes might still be sitting in the debounce when time runs out
      if (!flushed && left < 1500) { flushed = true; pushDraft.flush(editor.get()); }
    },
    destroy() { pushDraft.cancel(); editor.destroy(); },
  };
}

function doneStrip(s) {
  const makers = s.players.filter((p) => p.online && p.making);
  const done = makers.filter((p) => p.done).length;
  return `<span class="strip-label">${done}/${makers.length} done</span>` + makers.map((p) =>
    `<span class="mini${p.done ? ' done' : ''}" title="${esc(p.name)}${p.done ? ' is done' : ' is still going'}">${avatarSvg(p.avatar)}</span>`).join('');
}

/* ---------- rating ---------- */

const RATE_ICON = { dislike: ICON.dislike, mid: ICON.mid, like: ICON.like };
const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n);

function voteScreen() {
  const s = state;
  const v = s.vote;
  const node = el(`<main class="screen vote">
    ${topbar(`<span class="pill">Round ${s.round} &middot; Meme ${v.idx + 1} of ${v.count}</span>${hostSkip()}`)}
    <div class="timebar"><i data-bar></i></div>
    <div class="vote-body">
      <div class="vote-meme"></div>
      <aside class="vote-side">
        <div class="rate-box"></div>
        <div class="reveal" hidden></div>
        <div class="voted"><span class="eyebrow">Rated</span><div class="faces"></div></div>
      </aside>
    </div>
  </main>`);
  $('.vote-meme', node).append(memeView(v.meme));

  const box = $('.rate-box', node);
  if (v.mine) {
    box.innerHTML = `<div class="mine-note"><b>This one's yours.</b><span>Act natural. Nobody knows yet.</span></div>`;
  } else {
    box.innerHTML = `
      <div class="rate-btns">${RATINGS.map((r, i) => `
        <button class="rate-btn ${r.key}" data-rate="${i}">${RATE_ICON[r.key]}<span>${r.label}</span></button>`).join('')}
      </div>
      <button class="buddy-btn" data-act="buddy">
        <span class="buddy-ico">${ICON.buddy}</span>
        <span class="buddy-txt"><b>Meme buddy</b><small></small></span>
      </button>`;
  }
  node.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rate]');
    if (b && !b.disabled) {
      const r = +b.dataset.rate;
      sfx.vote(r);
      send({ t: 'vote', rating: r });
      return;
    }
    const bb = e.target.closest('[data-act="buddy"]');
    if (bb && !bb.disabled) { sfx.click(); send({ t: 'buddy' }); }
  });

  let shown = false;
  return {
    el: node,
    update(st) {
      const vv = st.vote;
      $$('.rate-btn', node).forEach((b) => {
        b.classList.toggle('picked', vv.myVote === +b.dataset.rate);
        b.classList.toggle('dim', vv.myVote != null && vv.myVote !== +b.dataset.rate);
        b.disabled = vv.revealed;
      });
      const bb = $('.buddy-btn', node);
      if (bb) {
        bb.classList.toggle('on', vv.buddy);
        bb.disabled = vv.revealed || vv.buddyUsed;
        $('small', bb).textContent = vv.buddy
          ? (vv.revealed ? `You backed this one` : `You're backing this one. Tap to take it back.`)
          : vv.buddyUsed
            ? 'Already used this round'
            : `Back it: +${BUDDY} if it lands, −${BUDDY} if it flops`;
      }
      $('.faces', node).innerHTML = vv.voted.map((id) => {
        const p = playerById(id);
        return p ? `<span class="mini done" title="${esc(p.name)}">${avatarSvg(p.avatar)}</span>` : '';
      }).join('') || '<span class="muted small">Nobody yet</span>';

      if (vv.revealed && !shown) {
        shown = true;
        const author = playerById(vv.author);
        const buddies = vv.buddies.map(playerById).filter(Boolean);
        const rv = $('.reveal', node);
        rv.innerHTML = `
          <div class="by">${author ? avatarSvg(author.avatar) : ''}<div><span class="eyebrow">Made by</span><b>${esc(author ? author.name : 'someone who left')}</b></div><div class="pts ${vv.points > 0 ? 'up' : vv.points < 0 ? 'down' : ''}">${signed(vv.points)}</div></div>
          <div class="tally">${RATINGS.map((r, i) => `<span class="t ${r.key}">${RATE_ICON[r.key]}<b>${vv.tally[i]}</b></span>`).join('')}</div>
          ${buddies.length ? `<div class="buddies"><span class="eyebrow">Buddies</span><div class="buddy-list">${buddies.map((p) => `<span class="mini done" title="${esc(p.name)}">${avatarSvg(p.avatar)}</span>`).join('')}</div><span class="bpts ${vv.buddyPts > 0 ? 'up' : vv.buddyPts < 0 ? 'down' : ''}">${signed(vv.buddyPts)} each</span></div>` : ''}`;
        rv.hidden = false;
        node.classList.add('revealed');
        if (vv.points > 0) sfx.points(); else sfx.boo();
      }
    },
  };
}

/* ---------- scores ---------- */

function ranked(players) {
  const rows = players.filter((p) => p.online || p.score !== 0).slice().sort((a, b) => b.score - a.score);
  // equal scores share a place
  let place = 0;
  return rows.map((p, i) => {
    if (i === 0 || p.score !== rows[i - 1].score) place = i + 1;
    return { ...p, place };
  });
}

function rankRows(rows) {
  return rows.map((p, i) => `<li class="${p.pid === pid ? 'me' : ''}${p.place === 1 ? ' lead' : ''}" style="--i:${i}">
    <span class="place">${p.place}</span>${avatarSvg(p.avatar)}
    <span class="pname">${esc(p.name)}</span>
    ${p.delta ? `<span class="delta ${p.delta < 0 ? 'down' : ''}">${signed(p.delta)}</span>` : ''}
    <span class="score">${p.score}</span>
  </li>`).join('');
}

function scoresScreen() {
  const s = state;
  const last = s.round >= s.settings.rounds;
  const recap = (s.recap || []).slice().sort((a, b) => b.points - a.points);
  const node = el(`<main class="screen scores">
    ${topbar(`<span class="pill">Round ${s.round} of ${s.settings.rounds} done</span>${clock()}${hostSkip('Next')}`)}
    <div class="scores-grid">
      <section class="card board">
        <h2 class="card-title">${s.emptyRound ? 'Nobody wrote anything. Bold.' : 'Leaderboard'}</h2>
        <ol class="ranks">${rankRows(ranked(s.players))}</ol>
        <p class="next muted">${last ? 'Final results' : 'Next round'} in <b data-timer></b>s</p>
      </section>
      ${recap.length ? `<section class="recap"><h2 class="card-title">This round</h2><div class="recap-grid"></div></section>` : ''}
    </div>
  </main>`);
  const grid = $('.recap-grid', node);
  recap.forEach((g, i) => grid.append(memeCard(g, i)));
  node.addEventListener('click', (e) => onSave(e, recap));
  return { el: node };
}

function memeCard(g, i) {
  const card = el(`<figure class="gcard" style="--i:${i}">
    <div class="gmeme"></div>
    <figcaption>
      <span class="by">${g.avatar ? avatarSvg(g.avatar) : ''}<span>${esc(g.name)}</span></span>
      <span class="gpts ${g.points > 0 ? 'up' : g.points < 0 ? 'down' : ''}">${signed(g.points)}</span>
      <button class="icon-btn sm" data-dl="${i}" title="Download">${ICON.download}</button>
    </figcaption>
  </figure>`);
  $('.gmeme', card).append(memeView(g.meme));
  return card;
}

function onSave(e, list) {
  const dl = e.target.closest('[data-dl]');
  if (!dl) return;
  const g = list[+dl.dataset.dl];
  downloadMeme(g.meme, `meme-brawl-${g.name}`).catch(() => toast("Couldn't save that one, the image wouldn't load"));
}

/* ---------- podium ---------- */

function podiumScreen() {
  const s = state;
  const rows = ranked(s.players);
  const top = rows.slice(0, 3);
  const winners = rows.filter((p) => p.place === 1);
  const order = [top[1], top[0], top[2]];
  const gallery = (s.gallery || []).slice().sort((a, b) => b.points - a.points);
  const node = el(`<main class="screen podium">
    ${topbar()}
    <h1 class="winner">${winners.length > 1 ? "It's a tie" : `${esc(winners[0]?.name || 'Nobody')} wins`}</h1>
    <div class="stands">
      ${order.map((p, i) => p ? `<div class="stand s${p.place}">
        ${p.place === 1 ? `<span class="crown">${ICON.crown}</span>` : ''}
        ${avatarSvg(p.avatar)}
        <b class="pname">${esc(p.name)}</b>
        <span class="score">${p.score}</span>
        <div class="block p${[2, 1, 3][i]}"><span>${p.place}</span></div>
      </div>` : '<div class="stand blank"></div>').join('')}
    </div>
    ${rows.length > 3 ? `<ol class="ranks rest">${rankRows(rows.slice(3))}</ol>` : ''}
    <div class="podium-cta">
      ${isHost() ? '<button class="btn big primary" data-act="again">Play again</button>' : '<p class="waiting">The host can start another game<span class="dots"></span></p>'}
    </div>
    ${gallery.length ? `<section class="gallery">
      <h2 class="card-title">Every meme from this game</h2>
      <div class="grid"></div>
    </section>` : ''}
  </main>`);

  const grid = $('.grid', node);
  gallery.forEach((g, i) => grid.append(memeCard(g, i)));
  node.addEventListener('click', (e) => {
    if (e.target.closest('[data-act="again"]')) send({ t: 'again' });
    onSave(e, gallery);
  });
  return { el: node };
}

/* ---------------- global bits ---------------- */

document.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'mute') {
    const m = sfx.toggle();
    $$('[data-act="mute"]').forEach((b) => { b.innerHTML = m ? ICON.soundOff : ICON.soundOn; });
  }
  if (act === 'leave') endSession();
  if (act === 'skip') send({ t: 'skip' });
});

const RING = 2 * Math.PI * 17;
let lastSecond = -1;
setInterval(() => {
  if (!state || !deadline) return;
  const left = Math.max(0, deadline - performance.now());
  const secs = Math.ceil(left / 1000);
  const frac = state.duration ? left / state.duration : 0;
  const hurry = secs <= 10 && state.phase === 'make';
  $$('[data-timer]').forEach((n) => {
    n.textContent = secs;
    n.closest('.clock')?.classList.toggle('hurry', hurry);
  });
  $$('[data-ring]').forEach((n) => { n.style.strokeDasharray = RING; n.style.strokeDashoffset = RING * (1 - frac); });
  $$('[data-bar]').forEach((n) => { n.style.transform = `scaleX(${frac})`; });
  if (secs !== lastSecond) {
    lastSecond = secs;
    if (secs > 0 && secs <= 5 && state.phase === 'make' && !state.make?.done) sfx.tick();
    if (secs > 0 && secs <= 3 && state.phase === 'vote' && !state.vote?.revealed) sfx.tick();
  }
  screen?.tick?.(left);
}, 100);

render();
