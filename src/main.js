import './style.css';
import { AUTO_START_PLAYERS, GALLERY_MAX, LIMITS, RATINGS, SETTINGS, TOGGLES } from './config.js';
import { hostRoom, joinRoom, describeNetError } from './net.js';
import { Game, hasText } from './game.js';
import { avatarSvg, cleanAvatar, PARTS, randomAvatar } from './avatars.js';
import { createEditor } from './editor.js';
import { defaultBoxes, downloadMeme, memeView } from './meme.js';
import { ICON } from './icons.js';
import { PACKS, gifCount, loadPool, packSize } from './packs.js';
import { register, template } from './templates.js';
import { sfx } from './sfx.js';
import { music } from './music.js';
import { $, $$, cleanCode, debounce, el, esc, params, roomCode, save, store, uid } from './util.js';

const app = $('#app');

// the player id lives per tab so a reload can slot you back into the same seat
let pid = sessionStorage.getItem('memebrawl.pid');
if (!pid) { pid = uid(); sessionStorage.setItem('memebrawl.pid', pid); }
// proves to the host that a returning pid is really you, the pid itself is visible to everyone in the room
let seatKey = sessionStorage.getItem('memebrawl.key');
if (!seatKey) { seatKey = uid(20); sessionStorage.setItem('memebrawl.key', seatKey); }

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
    syncClock(prev, state);
    react(prev, state);
    render();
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
function react(prev, s) {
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

async function createRoom(saved = null) {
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

// bumped whenever someone gives up on joining, so a connection that turns up late gets thrown away
let joinTry = 0;

async function join(code, quiet = false) {
  const mine = ++joinTry;
  if (!quiet) showLoading('Joining ' + code, true);
  try {
    const net = await joinRoom(code, { onMessage: receive, onClose: () => lostHost(code) });
    if (mine !== joinTry) { net.close(); return false; }
    session = { code, isHost: false, net };
    net.send({ t: 'hello', pid, key: seatKey, name: profile.name, avatar: profile.avatar });
    sessionStorage.setItem('memebrawl.room', code);
    setUrl(code);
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

function endSession(message) {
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
  sessionStorage.removeItem('memebrawl.room');
  setUrl(null);
  render();
  if (message) toast(message, 'bad');
}

addEventListener('pagehide', () => {
  if (session && session.game) saveHost();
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
  // music plays while people hang around: the lobby and the end of the game
  if (session && state && (state.phase === 'lobby' || state.phase === 'podium')) music.play();
  else music.stop();
  chat.update();
  document.body.dataset.phase = session && state ? state.phase : 'home';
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

// guests can bail out of a join that's hanging, the host's own setup is quick enough not to need it
function showLoading(text, cancel = false) {
  screen?.destroy?.();
  screen = { key: 'loading', el: el(`<main class="screen loading"><div class="spinner"></div><p>${esc(text)}<span class="dots"></span></p>
    ${cancel ? '<button class="btn small quiet" data-act="cancel">Cancel</button>' : ''}</main>`) };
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
      <button class="icon-btn" data-act="music" title="Music on/off">${music.off ? ICON.musicOff : ICON.music}</button>
      <button class="icon-btn" data-act="mute" title="Sound effects on/off">${sfx.muted ? ICON.soundOff : ICON.soundOn}</button>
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
  const invite = cleanCode(new URLSearchParams(location.search).get('r'));
  const node = el(`<main class="screen home">
    <section class="hero">
      <div class="hero-copy">
        ${logo('big')}
        <p class="tagline">The meme party game for your group chat. Caption a random template before the clock runs out, then everyone rates everyone. No names until the votes are in.</p>
        <ul class="facts"><li>2 to 15 players</li><li>No sign up</li><li>Works on phones</li></ul>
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

const MODE_HINTS = {
  normal: 'Everyone gets their own random template.',
  same: 'Everyone gets the same template, best caption wins.',
  relaxed: 'No points, no pressure. Just making memes.',
};

const SETTING_LABELS = {
  mode: ['Game mode', (v) => ({ normal: 'Normal', same: 'Same meme', relaxed: 'Relaxed' })[v]],
  rounds: ['Rounds', (v) => v],
  makeTime: ['Time to make', (v) => v + 's'],
  rerolls: ['Meme changes', (v) => v],
  voteTime: ['Time to rate', (v) => v + 's'],
};

const canShare = () => !!navigator.share && matchMedia('(pointer: coarse)').matches;

function lobbyScreen() {
  const node = el(`<main class="screen lobby">
    ${topbar()}
    <div class="lobby-grid">
      <div class="lobby-side">
        <section class="card code-card">
          <span class="eyebrow">Room code</span>
          <div class="code mono">${esc(state.code)}</div>
          <button class="btn small" data-act="copy">${ICON.link} ${canShare() ? 'Share' : 'Copy'} invite link</button>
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
        <section class="card rules-card">
          <h2 class="card-title">Rules</h2>
          <div class="rules"></div>
        </section>
        <section class="card packs-card">
          <h2 class="card-title">Meme packs <span class="pack-total"></span></h2>
          <div class="packs"></div>
        </section>
      </div>
    </div>
    <div class="lobby-cta"></div>
  </main>`);

  // steppers: tap for one, hold to keep going
  let hold = null;
  const setNum = (k, v) => {
    const def = SETTINGS[k];
    v = Math.min(def.max, Math.max(def.min, Math.round(v)));
    if (v !== state.settings[k]) send({ t: 'settings', settings: { [k]: v } });
    const input = $(`[data-num="${k}"]`, node);
    if (input) input.value = v;
    return v;
  };
  const stopHold = () => {
    if (!hold) return;
    clearTimeout(hold.timer);
    hold = null;
    screen?.update?.(state);
  };
  node.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-step]');
    if (!b || b.disabled || !isHost()) return;
    const k = b.dataset.step;
    const d = +b.dataset.d;
    hold = { k, v: state.settings[k] };
    const tick = (delay) => {
      hold.v = setNum(k, hold.v + d);
      hold.timer = setTimeout(() => hold && tick(Math.max(40, delay * 0.8)), delay);
    };
    sfx.click();
    tick(400);
  });
  addEventListener('pointerup', stopHold);
  addEventListener('pointercancel', stopHold);
  node.addEventListener('change', (e) => {
    const k = e.target.dataset.num;
    if (k && isHost()) setNum(k, parseInt(e.target.value, 10) || SETTINGS[k].min);
  });
  node.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.dataset.num) e.target.blur();
  });

  node.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act], [data-set], [data-pack], [data-rule]');
    if (!t) return;
    if (t.dataset.rule) {
      if (!isHost()) return;
      sfx.click();
      send({ t: 'settings', settings: { [t.dataset.rule]: !state.settings[t.dataset.rule] } });
      return;
    }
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
      // on a phone the link is going into a group chat anyway, so open the share sheet
      if (canShare()) navigator.share({ title: 'Meme Brawl', text: `Join my Meme Brawl room (${state.code})`, url: link }).catch(() => {});
      else navigator.clipboard?.writeText(link).then(() => toast('Invite link copied'), () => toast(link));
    }
    if (act === 'kick') send({ t: 'kick', pid: t.dataset.pid });
    if (act === 'start') send({ t: 'start' });
  });

  return {
    el: node,
    destroy() {
      stopHold();
      removeEventListener('pointerup', stopHold);
      removeEventListener('pointercancel', stopHold);
    },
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

      // don't rebuild under someone who's typing a number or holding a stepper
      const busy = hold || (document.activeElement && document.activeElement.matches('.settings input'));
      if (!busy) $('.settings', node).innerHTML = Object.entries(SETTINGS).map(([k, def]) => {
        const [label, fmt] = SETTING_LABELS[k];
        const off = k === 'rerolls' && s.settings.mode === 'same';
        const can = isHost() && !off;
        const control = def.options
          ? `<div class="seg${isHost() ? '' : ' readonly'}">
            ${def.options.map((v) => `<button data-set="${k}" data-v="${v}" class="${s.settings[k] === v ? 'on' : ''}" ${can ? '' : 'disabled'}>${fmt(v)}</button>`).join('')}
          </div>`
          : `<div class="stepper${isHost() ? '' : ' readonly'}">
            <button data-step="${k}" data-d="-1" aria-label="Less" ${can && s.settings[k] > def.min ? '' : 'disabled'}>&minus;</button>
            <input type="number" inputmode="numeric" data-num="${k}" min="${def.min}" max="${def.max}" value="${s.settings[k]}" ${can ? '' : 'disabled'} aria-label="${label}">
            <button data-step="${k}" data-d="1" aria-label="More" ${can && s.settings[k] < def.max ? '' : 'disabled'}>+</button>
            <span class="range-hint">${def.min}&ndash;${def.max}</span>
          </div>`;
        const hint = k === 'mode' ? `<span class="setting-hint">${MODE_HINTS[s.settings.mode]}</span>` : '';
        return `<div class="setting${off ? ' off' : ''}">
          <span class="setting-label">${label}</span>
          ${control}${hint}
        </div>`;
      }).join('');

      $('.rules', node).innerHTML = Object.entries(TOGGLES).map(([k, t]) => {
        const on = !!s.settings[k];
        const extra = k === 'gifs' && on ? ` ${gifCount(s.settings.packs).toLocaleString()} GIFs in your packs.` : '';
        return `<button class="rule${on ? ' on' : ''}" data-rule="${k}" role="switch" aria-checked="${on}" ${isHost() ? '' : 'disabled'}>
          <span class="rule-txt"><b>${esc(t.title)}</b><small>${esc(t.desc + extra)}</small></span>
          <span class="switch"><i></i></span>
        </button>`;
      }).join('');

      const chosen = new Set(s.settings.packs);
      // packs overlap, so with more than one picked this is an upper bound
      const ids = chosen.has('all') ? ['all'] : s.settings.packs;
      const total = ids.reduce((n, id) => n + packSize(id, s.settings.spicy), 0);
      $('.pack-total', node).textContent = `${ids.length > 1 ? 'up to ' : ''}${total.toLocaleString()} templates`;
      $('.packs', node).innerHTML = PACKS.filter((p) => packSize(p.id)).map((p) => `
        <button class="pack${chosen.has(p.id) ? ' on' : ''}${p.id === 'all' ? ' everything' : ''}" data-pack="${p.id}" ${isHost() ? '' : 'disabled'}>
          <span class="pack-top"><b>${esc(p.name)}</b><span class="pack-n">${packSize(p.id, s.settings.spicy).toLocaleString()}</span></span>
          <span class="pack-blurb">${esc(p.blurb)}</span>
        </button>`).join('');

      const cta = $('.lobby-cta', node);
      if (isHost()) {
        const enough = online.length >= 2;
        const counting = s.settings.autoStart && s.endsIn != null;
        cta.innerHTML = s.loading
          ? `<p class="muted">Loading meme packs<span class="dots"></span></p><button class="btn big primary" disabled>Starting</button>`
          : counting
            ? `<p class="muted">Starting by itself in <b data-timer></b>s</p><button class="btn big primary" data-act="start">Start now</button>`
            : `<p class="muted">${enough ? `${online.length} players in. Everyone here?` : 'Waiting for at least one more person'}${enough ? '' : '<span class="dots"></span>'}</p>
          <button class="btn big primary" data-act="start" ${enough ? '' : 'disabled'}>Start game</button>`;
      } else {
        const host = playerById(s.host);
        const counting = s.settings.autoStart && s.endsIn != null;
        cta.innerHTML = counting
          ? `<p class="waiting">Game starts in <b data-timer></b>s</p>`
          : `<p class="waiting">${s.loading ? 'Loading meme packs' : s.settings.autoStart ? `Starts by itself once there are ${AUTO_START_PLAYERS}+ players` : `Waiting for ${esc(host ? host.name : 'the host')} to start`}<span class="dots"></span></p>`;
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
        <button class="btn primary" data-act="done" title="Ctrl + Enter">${ICON.check} I'm done</button>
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
  // ctrl/cmd + enter locks it in from anywhere, even mid caption
  const onKey = (e) => {
    if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.target.closest?.('.chat')) return;
    e.preventDefault();
    $('[data-act="done"]', node).click();
  };
  addEventListener('keydown', onKey);

  node.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'done') {
      const meme = editor.get();
      if (!hasText(meme)) { toast('Write something on it first'); return; }
      pushDraft.cancel();
      sfx.click();
      send({ t: 'done', meme });
      toast('Meme submitted. Fingers crossed.');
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
    destroy() { removeEventListener('keydown', onKey); pushDraft.cancel(); editor.destroy(); },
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
const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n).toLocaleString();
const fmt = (n) => n.toLocaleString();
const roundTotal = (p) => (p.round ? p.round.meme + p.round.buddy + p.round.bonus : 0);

function voteScreen() {
  const s = state;
  const v = s.vote;
  const leader = s.settings.leader;
  const noBuddy = s.settings.noBuddy || s.settings.mode === 'relaxed';
  const node = el(`<main class="screen vote">
    ${topbar(`<span class="pill">Meme ${v.idx + 1} of ${v.count}</span>${leader ? '' : clock()}${hostSkip(leader ? 'Next meme' : 'Skip')}`)}
    ${leader ? '' : '<div class="timebar"><i data-bar></i></div>'}
    <div class="vote-body">
      <div class="vote-meme"></div>
      <aside class="vote-side">
        <div class="rate-box"></div>
        <div class="voted"><span class="eyebrow">Rated</span><div class="faces"></div></div>
        ${leader && !isHost() ? '<p class="muted small">The host moves on when everyone is ready.</p>' : ''}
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
        <button class="rate-btn ${r.key}" data-rate="${i}">${RATE_ICON[r.key]}<span>${r.label}</span><kbd>${i + 1}</kbd></button>`).join('')}
      </div>
      ${noBuddy ? '' : `<button class="buddy-btn" data-act="buddy">
        <span class="buddy-ico">${ICON.buddy}</span>
        <span class="buddy-txt"><b>Meme buddy</b><small></small></span>
        <kbd>B</kbd>
      </button>`}`;
  }
  // 1 2 3 to rate and B for buddy, so people on a laptop don't have to aim
  const onKey = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.closest?.('input, textarea, [contenteditable]')) return;
    const n = ['1', '2', '3'].indexOf(e.key);
    if (n >= 0) $(`[data-rate="${n}"]`, node)?.click();
    else if (e.key.toLowerCase() === 'b') $('.buddy-btn', node)?.click();
  };
  addEventListener('keydown', onKey);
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

  return {
    el: node,
    destroy() { removeEventListener('keydown', onKey); },
    update(st) {
      const vv = st.vote;
      $$('.rate-btn', node).forEach((b) => {
        b.classList.toggle('picked', vv.myVote === +b.dataset.rate);
        b.classList.toggle('dim', vv.myVote != null && vv.myVote !== +b.dataset.rate);
      });
      const bb = $('.buddy-btn', node);
      if (bb) {
        bb.classList.toggle('on', vv.buddy);
        bb.disabled = vv.buddyUsed;
        $('small', bb).textContent = vv.buddy
          ? "You're its buddy. Tap again to take it back."
          : vv.buddyUsed
            ? 'Already used this round'
            : 'Back it and get half of what it scores';
      }
      $('.faces', node).innerHTML = vv.voted.map((id) => {
        const p = playerById(id);
        return p ? `<span class="mini done" title="${esc(p.name)}">${avatarSvg(p.avatar)}</span>` : '';
      }).join('') || '<span class="muted small">Nobody yet</span>';
    },
  };
}

/* ---------- results ---------- */

function ranked(players) {
  const rows = players.filter((p) => p.online || p.score !== 0).slice().sort((a, b) => b.score - a.score);
  // equal scores share a place
  let place = 0;
  return rows.map((p, i) => {
    if (i === 0 || p.score !== rows[i - 1].score) place = i + 1;
    return { ...p, place };
  });
}

// the round delta only makes sense mid game, the podium is about the totals
function rankRows(rows, breakdown = false, delta = true) {
  return rows.map((p, i) => {
    const r = p.round || { meme: 0, buddy: 0, bonus: 0 };
    const lines = [['Meme points', r.meme], ['Meme buddy', r.buddy], ['Buddies bonus', r.bonus]].filter(([, n]) => n);
    return `<li class="${p.pid === pid ? 'me' : ''}${p.place === 1 ? ' lead' : ''}" style="--i:${i}">
      <div class="rank-main">
        <span class="place">${p.place}</span>${avatarSvg(p.avatar)}
        <span class="pname">${esc(p.name)}</span>
        ${delta && roundTotal(p) ? `<span class="delta ${roundTotal(p) < 0 ? 'down' : ''}">${signed(roundTotal(p))}</span>` : ''}
        <span class="score">${fmt(p.score)}</span>
      </div>
      ${breakdown && lines.length ? `<div class="rank-lines">${lines.map(([label, n]) => `<span>${label} <b class="${n < 0 ? 'down' : 'up'}">${signed(n)}</b></span>`).join('')}</div>` : ''}
    </li>`;
  }).join('');
}

function scoresScreen() {
  const s = state;
  const last = s.round >= s.settings.rounds;
  const relaxed = s.settings.mode === 'relaxed';
  const leader = s.settings.leader;
  const recap = s.recap || [];
  const nextLabel = last ? 'Final results' : 'Next round';
  const node = el(`<main class="screen scores">
    ${topbar(`<span class="pill">Round ${s.round} of ${s.settings.rounds}</span>${leader ? '' : clock()}${hostSkip(leader ? nextLabel : 'Skip')}`)}
    <div class="scores-grid${relaxed ? ' relaxed' : ''}">
      <section class="recap">
        ${s.emptyRound ? `<div class="no-memes">
          <b>Nobody made a meme.</b>
          <span>Bold strategy. No points for anyone this round.</span>
        </div>` : '<h2 class="card-title">This round</h2><div class="recap-grid"></div>'}
      </section>
      ${relaxed ? '' : `<section class="card board">
        <h2 class="card-title">Leaderboard</h2>
        <ol class="ranks">${rankRows(ranked(s.players), true)}</ol>
      </section>`}
    </div>
    <p class="next muted">${leader ? (isHost() ? `Hit <b>${nextLabel}</b> up top when everyone's done looking` : 'Waiting for the host to move on<span class="dots"></span>') : `${nextLabel} in <b data-timer></b>s`}</p>
  </main>`);
  const grid = $('.recap-grid', node);
  if (grid) recap.forEach((g, i) => grid.append(memeCard(g, i, !relaxed)));
  node.addEventListener('click', (e) => onSave(e, recap));
  return { el: node };
}

function memeCard(g, i, points = true) {
  const buddies = (g.buddies || []).map(playerById).filter(Boolean);
  const card = el(`<figure class="gcard" style="--i:${i}">
    <div class="gmeme"></div>
    <figcaption>
      <div class="gtop">
        <span class="by">${g.avatar ? avatarSvg(g.avatar) : ''}<span>${esc(g.name)}</span></span>
        ${points ? `<span class="gpts ${g.points > 0 ? 'up' : g.points < 0 ? 'down' : ''}">${signed(g.points)}</span>` : ''}
        ${template(g.meme.tpl)?.video ? '' : `<button class="icon-btn sm" data-dl="${i}" title="Download">${ICON.download}</button>`}
      </div>
      ${points ? `<div class="gbottom">
        ${g.tally ? `<span class="gtally">${RATINGS.map((r, k) => `<span class="${r.key}">${RATE_ICON[r.key]}${g.tally[k]}</span>`).join('')}</span>` : ''}
        <span class="gbuddies" title="${esc(buddies.map((p) => p.name).join(', '))}">${ICON.buddy}${buddies.length} ${buddies.length === 1 ? 'buddy' : 'buddies'}</span>
      </div>` : ''}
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
  const relaxed = s.settings.mode === 'relaxed';
  const rows = ranked(s.players);
  const top = rows.slice(0, 3);
  const winners = rows.filter((p) => p.place === 1);
  const order = [top[1], top[0], top[2]];
  const gallery = s.gallery || [];
  // a whole game without a single meme has no winner, so skip the stands
  const none = !gallery.length;
  const title = none ? 'Nobody made a single meme' : relaxed ? "That's a wrap" : winners.length > 1 ? "It's a tie" : `${esc(winners[0]?.name || 'Nobody')} wins`;
  const node = el(`<main class="screen podium">
    ${topbar()}
    <h1 class="winner${none ? ' flat' : ''}">${title}</h1>
    ${none ? '<p class="no-winner">No memes, no winner. Maybe write something next time.</p>' : ''}
    ${relaxed || none ? '' : `<div class="stands">
      ${order.map((p, i) => p ? `<div class="stand s${p.place}">
        ${p.place === 1 ? `<span class="crown">${ICON.crown}</span>` : ''}
        ${avatarSvg(p.avatar)}
        <b class="pname">${esc(p.name)}</b>
        <span class="score">${fmt(p.score)}</span>
        <div class="block p${[2, 1, 3][i]}"><span>${p.place}</span></div>
      </div>` : '<div class="stand blank"></div>').join('')}
    </div>
    ${rows.length > 3 ? `<ol class="ranks rest">${rankRows(rows.slice(3), false, false)}</ol>` : ''}`}
    <div class="podium-cta">
      ${isHost() ? '<button class="btn big primary" data-act="again">Back to the lobby</button>' : '<p class="waiting">The host can start another game<span class="dots"></span></p>'}
    </div>
    ${gallery.length ? `<section class="gallery">
      <h2 class="card-title">${relaxed ? 'Every meme from this game' : 'Hall of fame to hall of shame'}${gallery.length >= GALLERY_MAX ? ` <span class="hint">top ${GALLERY_MAX}</span>` : ''}</h2>
      <div class="grid"></div>
    </section>` : ''}
  </main>`);

  const grid = $('.grid', node);
  if (grid) gallery.forEach((g, i) => grid.append(memeCard(g, i, !relaxed)));
  node.addEventListener('click', (e) => {
    if (e.target.closest('[data-act="again"]')) send({ t: 'again' });
    onSave(e, gallery);
  });
  return { el: node };
}

/* ---------------- chat ---------------- */

// one panel for the whole session, it sits on top of whatever screen is showing
const chat = (() => {
  const node = el(`<div class="chat" hidden>
    <button class="chat-fab" data-chat="toggle" aria-label="Chat">${ICON.chat}<span class="chat-badge" hidden></span></button>
    <div class="chat-panel" hidden>
      <div class="chat-head"><b>Chat</b><button class="icon-btn sm" data-chat="toggle" aria-label="Close chat">${ICON.close}</button></div>
      <ol class="chat-log"></ol>
      <form class="chat-form">
        <input maxlength="200" placeholder="Say something" autocomplete="off" aria-label="Chat message">
        <button class="icon-btn" type="submit" aria-label="Send">${ICON.send}</button>
      </form>
    </div>
  </div>`);
  document.body.append(node);
  const panel = $('.chat-panel', node);
  const log = $('.chat-log', node);
  const badge = $('.chat-badge', node);
  const input = $('input', node);
  let open = false;
  let seen = 0; // last message you've had the panel open for
  let shown = 0; // last message drawn

  node.addEventListener('click', (e) => {
    if (!e.target.closest('[data-chat="toggle"]')) return;
    open = !open;
    panel.hidden = !open;
    node.classList.toggle('open', open);
    if (open) { input.focus(); update(); }
  });
  node.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && open) $('.chat-head [data-chat="toggle"]', node).click();
  });
  $('.chat-form', node).addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    send({ t: 'chat', text });
    input.value = '';
  });

  function update() {
    const msgs = (session && state && state.chat) || [];
    node.hidden = !(session && state);
    if (node.hidden) { open = false; panel.hidden = true; node.classList.remove('open'); seen = shown = 0; log.innerHTML = ''; return; }
    const last = msgs.length ? msgs[msgs.length - 1].n : 0;
    if (last !== shown) {
      shown = last;
      const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
      log.innerHTML = msgs.map((m) => {
        const p = playerById(m.pid);
        return `<li class="${m.pid === pid ? 'mine' : ''}">${p ? avatarSvg(p.avatar) : ''}<div><b>${esc(p ? p.name : 'Someone')}</b><span>${esc(m.text)}</span></div></li>`;
      }).join('') || '<li class="empty muted small">No messages yet. Say hi.</li>';
      if (atBottom || open) log.scrollTop = log.scrollHeight;
      const fresh = msgs.filter((m) => m.n > seen && m.pid !== pid).length;
      if (!open && fresh && msgs[msgs.length - 1].pid !== pid) sfx.click();
      badge.hidden = open || !fresh;
      badge.textContent = fresh > 9 ? '9+' : fresh;
    }
    if (open) { seen = last; badge.hidden = true; }
  }
  return { update };
})();

/* ---------------- global bits ---------------- */

document.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'mute') {
    const m = sfx.toggle();
    $$('[data-act="mute"]').forEach((b) => { b.innerHTML = m ? ICON.soundOff : ICON.soundOn; });
  }
  if (act === 'music') {
    const m = music.toggle();
    $$('[data-act="music"]').forEach((b) => { b.innerHTML = m ? ICON.musicOff : ICON.music; });
  }
  if (act === 'leave') {
    const b = e.target.closest('[data-act]');
    const others = session && session.isHost && state && state.players.some((p) => p.online && !p.bot && p.pid !== pid);
    if (others && !b.classList.contains('armed')) {
      b.classList.add('armed');
      b.textContent = 'Close for everyone?';
      setTimeout(() => { if (b.isConnected) { b.classList.remove('armed'); b.textContent = 'Close room'; } }, 3000);
      return;
    }
    endSession();
  }
  if (act === 'skip') send({ t: 'skip' });
  if (act === 'cancel') {
    // still knocking on the door: just go back to the invite. Already in (reconnecting): leave properly.
    if (session) endSession();
    else { joinTry++; render(); }
  }
});

// Every snapshot carries the time left, but network lag makes it wobble a little each time.
// Only take it when it's a new timer or we've drifted noticeably, otherwise the bar jitters.
let clockKey = '';
function syncClock(prev, s) {
  if (s.endsIn == null) { deadline = 0; clockKey = ''; return; }
  const key = [s.phase, s.round, s.vote ? s.vote.idx : '', s.duration].join(':');
  const fresh = performance.now() + s.endsIn;
  if (key !== clockKey || !deadline || Math.abs(fresh - deadline) > 400) deadline = fresh;
  clockKey = key;
}

const RING = 2 * Math.PI * 17;
let lastSecond = -1;
// runs every frame so the bar and ring move smoothly instead of in 100ms steps
(function frame() {
  requestAnimationFrame(frame);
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
    if (secs > 0 && secs <= 3 && state.phase === 'vote') sfx.tick();
  }
  screen?.tick?.(left);
})();

// the room lives in the host's tab, so warn before a reload or a closed tab kills it for everyone
addEventListener('beforeunload', (e) => {
  if (session && session.isHost && state && state.players.some((p) => p.online && !p.bot && p.pid !== pid)) e.preventDefault();
});

render();

// a reload drops you out of the room, slot straight back in instead of making you hit Join again
{
  const code = cleanCode(params.get('r'));
  const saved = savedRoom();
  if (!saved || saved.code !== code) sessionStorage.removeItem(SAVE_KEY);
  if (code && saved && saved.code === code) createRoom(saved);
  else if (code && code === sessionStorage.getItem('memebrawl.room') && profile.name) join(code);
  else if (code && code === sessionStorage.getItem('memebrawl.hosted')) {
    // that was your own room and it went away with the reload
    setUrl(null);
    sessionStorage.removeItem('memebrawl.hosted');
    screen = null;
    render();
    setTimeout(() => toast('Your room closed when the page reloaded. Make a new one and send the link again.'), 300);
  }
}
