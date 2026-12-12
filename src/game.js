// The host's copy of the game is the only real one. Guests send intents, the host checks them,
// changes its state and pushes a fresh snapshot to everyone.
import {
  ALONE_GRACE, AUTO_START_PLAYERS, AUTO_START_TIME, BUDDY_BONUS, BUDDY_SHARE, CHAT, GALLERY_MAX, GIF_CHANCE, LIMITS, NEXT_DELAY,
  EMPTY_SCORES_TIME, RATINGS, RESTORE_WAIT, SCORES_TIME, SETTINGS, TOGGLES,
} from './config.js';
import { clamp, family, pick, randInt, shuffle } from './util.js';
import { randomAvatar, cleanAvatar } from './avatars.js';
import { BOT_NAMES, botCaption } from './bots.js';
import { DEFAULT_PACKS, cleanPacks, loadPool } from './packs.js';
import { register, template, wire } from './templates.js';

export function hasText(meme) {
  return !!meme && Array.isArray(meme.boxes) && meme.boxes.some((b) => b.text.trim());
}

export function cleanMeme(raw, tplId) {
  if (!raw || typeof raw !== 'object' || raw.tpl !== tplId) return null;
  const boxes = (Array.isArray(raw.boxes) ? raw.boxes : []).slice(0, LIMITS.boxes).map((b) => ({
    x: clamp(+b.x || 0, -0.2, 1),
    y: clamp(+b.y || 0, -0.1, 1),
    w: clamp(+b.w || 0.5, 0.1, 1.2),
    text: String(b.text ?? '').slice(0, LIMITS.text),
    size: clamp(+b.size || 8, 3, 16),
    color: clamp(Math.round(+b.color || 0), 0, 3),
    caps: b.caps !== false,
  }));
  return { tpl: tplId, boxes };
}

export const cleanName = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, LIMITS.name) || 'Anon';

const freshRound = () => ({ meme: 0, buddy: 0, bonus: 0 });

export class Game {
  // send(pid, msg) delivers to one player, drop(pid) cuts a guest's connection
  constructor({ code, send, drop }) {
    this.code = code;
    this.send = send;
    this.drop = drop;
    this.hostPid = null;
    this.players = new Map();
    this.settings = Object.fromEntries(Object.entries(SETTINGS).map(([k, v]) => [k, v.def]));
    this.settings.packs = DEFAULT_PACKS.slice();
    for (const [k, t] of Object.entries(TOGGLES)) this.settings[k] = t.def;
    this.phase = 'lobby';
    this.round = 0;
    this.used = new Set();
    this.history = [];
    this.chat = [];
    this.chatSeq = 0;
    this.timer = 0;
    this.deadline = 0;
    this.duration = 0;
    this.pushQueued = false;
    this.botTimers = new Set();
    this.buddyUsed = {};
    this.kicked = new Set();
  }

  get relaxed() { return this.settings.mode === 'relaxed'; }

  /* ---------- players ---------- */

  join(pid, info, isHost = false) {
    if (this.kicked.has(pid)) return { ok: false, reason: 'The host kicked you from this room.' };
    const existing = this.players.get(pid);
    if (existing) {
      // player ids show up in every snapshot, so a seat also needs the secret key it was taken with
      if ((existing.key && existing.key !== info.key) || existing.bot !== !!info.bot) return { ok: false, reason: "Someone's already sitting in that seat." };
      existing.online = true;
      clearTimeout(this.aloneTimer);
      this.missing?.delete(pid);
      if (info.avatar) existing.avatar = cleanAvatar(info.avatar);
      this.push();
      return { ok: true };
    }
    if (this.onlineCount() >= LIMITS.players) return { ok: false, reason: 'That room is full.' };
    if (this.phase !== 'lobby' && !this.settings.lateJoin && !info.bot) {
      return { ok: false, reason: "That game already started and the host isn't letting people join mid-game." };
    }
    this.players.set(pid, {
      pid,
      name: this.uniqueName(cleanName(info.name)),
      avatar: cleanAvatar(info.avatar),
      score: 0,
      round: freshRound(),
      online: true,
      bot: !!info.bot,
      key: typeof info.key === 'string' ? info.key.slice(0, 40) : '',
    });
    if (isHost) this.hostPid = pid;
    // someone turning up mid round still gets a template if there's time to use it
    if (this.phase === 'make' && this.deadline - Date.now() > 15000) this.assign(pid);
    this.push();
    return { ok: true };
  }

  uniqueName(name) {
    const taken = new Set([...this.players.values()].map((p) => p.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let i = 2; ; i++) {
      const n = name.slice(0, LIMITS.name - 2) + ' ' + i;
      if (!taken.has(n.toLowerCase())) return n;
    }
  }

  leave(pid) {
    const p = this.players.get(pid);
    if (!p) return;
    if (this.phase === 'lobby') this.players.delete(pid);
    else p.online = false;
    if (this.checkAlone()) return;
    this.checkProgress();
    this.push();
  }

  // a game with one person left in it is just someone rating their own memes, so call it
  checkAlone(now = false) {
    clearTimeout(this.aloneTimer);
    if (this.phase === 'lobby' || this.loading || this.onlineCount() >= 2) return false;
    const end = () => {
      if (this.phase === 'lobby' || this.onlineCount() >= 2) return;
      this.send(this.hostPid, { t: 'note', text: 'Everyone else left, so the game ended. Back to the lobby.' });
      this.toLobby();
    };
    if (now) { end(); return true; }
    this.aloneTimer = setTimeout(end, ALONE_GRACE);
    return false;
  }

  onlineCount() { return [...this.players.values()].filter((p) => p.online).length; }
  online() { return [...this.players.values()].filter((p) => p.online); }

  addBots(n) {
    for (let i = 0; i < n; i++) {
      const pid = 'bot-' + i;
      this.join(pid, { name: BOT_NAMES[i % BOT_NAMES.length], avatar: randomAvatar(), bot: true });
    }
  }

  // names and captions go through the swear filter when family friendly mode is on
  clean(s) { return this.settings.family ? family(s) : s; }

  /* ---------- messages ---------- */

  handle(pid, msg) {
    const p = this.players.get(pid);
    if (!p || !msg || typeof msg.t !== 'string') return;
    const isHost = pid === this.hostPid;

    switch (msg.t) {
      case 'settings':
        if (!isHost || this.phase !== 'lobby' || !msg.settings) return;
        for (const [k, def] of Object.entries(SETTINGS)) {
          if (!(k in msg.settings)) continue;
          const v = msg.settings[k];
          const ok = def.options ? def.options.includes(v) : Number.isInteger(v) && v >= def.min && v <= def.max;
          if (ok) this.settings[k] = v;
        }
        for (const k of Object.keys(TOGGLES)) {
          if (typeof msg.settings[k] === 'boolean') this.settings[k] = msg.settings[k];
        }
        if ('packs' in msg.settings) {
          const packs = cleanPacks(msg.settings.packs);
          if (packs) this.settings.packs = packs;
        }
        break;
      case 'kick': {
        if (!isHost || msg.pid === this.hostPid || !this.players.has(msg.pid)) return;
        this.send(msg.pid, { t: 'kicked' });
        this.kicked.add(msg.pid);
        this.players.delete(msg.pid);
        this.drop(msg.pid);
        if (this.checkAlone(true)) return;
        this.checkProgress();
        break;
      }
      case 'chat': {
        const text = String(msg.text ?? '').replace(/\s+/g, ' ').trim().slice(0, CHAT.length);
        const now = Date.now();
        if (!text || now - (p.lastChat || 0) < CHAT.gap) return;
        p.lastChat = now;
        this.chat.push({ n: ++this.chatSeq, pid, text });
        if (this.chat.length > CHAT.keep) this.chat.shift();
        break;
      }
      case 'start':
        if (!isHost || this.phase !== 'lobby' || this.onlineCount() < 2 || this.loading) return;
        this.startGame();
        return;
      case 'skip':
        if (!isHost) return;
        this.advance();
        return;
      case 'again':
        if (!isHost || this.phase !== 'podium') return;
        this.toLobby();
        return;
      case 'reroll':
        if (this.phase !== 'make' || this.make.same || !this.make.assign[pid] || this.make.done[pid]) return;
        if (this.make.rerolls[pid] <= 0) return;
        this.make.rerolls[pid]--;
        this.assign(pid, true);
        break;
      case 'draft':
      case 'done': {
        if (this.phase !== 'make' || !this.make.assign[pid]) return;
        const meme = cleanMeme(msg.meme, this.make.assign[pid]);
        // a done for a template that just got rerolled away, or with nothing written, doesn't count
        if (msg.t === 'done' && !hasText(meme)) return;
        if (meme) this.make.drafts[pid] = meme;
        if (msg.t === 'done') {
          this.make.done[pid] = true;
          this.checkProgress();
        } else { this.changed?.(); return; } // drafts don't change anything anyone else can see
        break;
      }
      case 'undone':
        if (this.phase !== 'make' || !this.make.assign[pid]) return;
        this.make.done[pid] = false;
        break;
      case 'vote': {
        if (this.phase !== 'vote') return;
        const entry = this.vote.entries[this.vote.idx];
        const r = msg.rating;
        if (entry.author === pid || !Number.isInteger(r) || r < 0 || r >= RATINGS.length) return;
        this.vote.votes[pid] = r;
        this.checkProgress();
        break;
      }
      case 'buddy': {
        if (this.phase !== 'vote' || this.settings.noBuddy || this.relaxed) return;
        const entry = this.vote.entries[this.vote.idx];
        if (entry.author === pid) return;
        // one buddy per round, but you can take it back while that meme is still up
        if (this.vote.buddies.has(pid)) { this.vote.buddies.delete(pid); delete this.buddyUsed[pid]; break; }
        if (pid in this.buddyUsed) return;
        this.buddyUsed[pid] = this.vote.idx;
        this.vote.buddies.add(pid);
        break;
      }
      default:
        return;
    }
    this.push();
  }

  /* ---------- flow ---------- */

  setTimer(ms, fn) {
    clearTimeout(this.timer);
    this.duration = ms;
    this.deadline = Date.now() + ms;
    this.onTimer = fn;
    this.timer = setTimeout(() => this.fire(), ms);
  }

  fire() {
    clearTimeout(this.timer);
    this.timer = 0;
    const fn = this.onTimer;
    this.onTimer = null;
    fn && fn();
  }

  clearTimer() {
    clearTimeout(this.timer);
    this.timer = 0;
    this.deadline = 0;
    this.onTimer = null;
  }

  // the host's Skip / Next button. With "host decides" on there's no timer while rating, so this is the only way on.
  advance() {
    if (this.phase === 'lobby') return;
    if (this.phase === 'vote') { this.clearTimer(); this.finishMeme(); return; }
    if (this.phase === 'scores') { this.clearTimer(); this.afterScores(); return; }
    if (this.timer) this.fire();
  }

  clearBots() {
    for (const t of this.botTimers) clearTimeout(t);
    this.botTimers.clear();
  }

  botLater(ms, fn) {
    const t = setTimeout(() => { this.botTimers.delete(t); fn(); }, ms);
    this.botTimers.add(t);
  }

  toLobby() {
    this.clearTimer();
    this.clearBots();
    this.phase = 'lobby';
    this.round = 0;
    for (const [pid, p] of this.players) {
      p.round = freshRound();
      if (!p.online) this.players.delete(pid);
    }
    this.push();
  }

  // the host downloads the picked packs right before the game starts, everyone sees a loading state meanwhile
  async startGame() {
    this.clearTimer();
    this.loading = true;
    this.push();
    try {
      const { stills, gifs } = await loadPool(this.settings.packs, this.settings.gifs, this.settings.spicy);
      this.pool = stills;
      this.gifPool = gifs;
      if (!stills.length && !gifs.length) throw new Error('empty');
    } catch {
      this.loading = false;
      this.send(this.hostPid, { t: 'error', text: "Couldn't load the meme packs. Check your connection and try again." });
      this.push();
      return;
    }
    this.loading = false;
    if (this.phase !== 'lobby' || this.onlineCount() < 2) { this.push(); return; }
    this.history = [];
    this.used.clear();
    for (const pl of this.players.values()) { pl.score = 0; pl.round = freshRound(); }
    this.startRound(1);
  }

  startRound(n) {
    this.clearBots();
    this.round = n;
    this.phase = 'make';
    this.make = { assign: {}, rerolls: {}, drafts: {}, done: {}, same: null };
    this.buddyUsed = {};
    if (this.settings.mode === 'same') this.make.same = this.freshTemplate().id;
    for (const p of this.players.values()) p.round = freshRound();
    for (const p of this.online()) this.assign(p.pid);
    this.setTimer(this.settings.makeTime * 1000, () => this.endMake());
    this.push();
  }

  freshTemplate() {
    const useGif = this.settings.gifs && this.gifPool && this.gifPool.length && (Math.random() < GIF_CHANCE || !this.pool.length);
    const pool = useGif ? this.gifPool : this.pool;
    const inUse = new Set(Object.values(this.make.assign));
    // try a handful of random picks first, cheaper than filtering a pool of thousands every time
    for (let i = 0; i < 30; i++) {
      const id = pick(pool);
      if (!this.used.has(id) && !inUse.has(id)) return template(id);
    }
    let left = pool.filter((id) => !this.used.has(id) && !inUse.has(id));
    // small packs run dry in long games, so start reusing ones from earlier rounds, then anything
    if (!left.length) left = pool.filter((id) => !inUse.has(id));
    if (!left.length) left = pool;
    return template(pick(left));
  }

  // with auto start on, a countdown runs in the lobby whenever there are enough people
  checkAutoStart() {
    if (this.phase !== 'lobby' || this.loading) return;
    const ready = this.settings.autoStart && this.onlineCount() >= AUTO_START_PLAYERS;
    if (ready && !this.timer) this.setTimer(AUTO_START_TIME, () => this.startGame());
    else if (!ready && this.timer) this.clearTimer();
  }

  assign(pid, reroll = false) {
    const tpl = this.make.same ? template(this.make.same) : this.freshTemplate();
    this.make.assign[pid] = tpl.id;
    this.make.drafts[pid] = null;
    if (!reroll) this.make.rerolls[pid] = this.make.same ? 0 : this.settings.rerolls;
    this.make.done[pid] = false;

    this.botMake(pid);
  }

  botMake(pid) {
    const p = this.players.get(pid);
    const tplId = this.make.assign[pid];
    if (!p || !p.bot || !tplId) return;
    this.botLater(3000 + randInt(Math.min(12000, this.settings.makeTime * 500)), () => {
      if (this.phase !== 'make' || this.make.assign[pid] !== tplId) return;
      this.make.drafts[pid] = botCaption(template(tplId));
      this.make.done[pid] = true;
      this.checkProgress();
      this.push();
    });
  }

  endMake() {
    const entries = [];
    for (const [pid, tplId] of Object.entries(this.make.assign)) {
      this.used.add(tplId);
      const meme = this.make.drafts[pid];
      if (!this.players.has(pid) || !hasText(meme)) continue;
      if (this.settings.family) meme.boxes.forEach((b) => { b.text = family(b.text); });
      entries.push({ author: pid, meme });
    }
    this.make = null;
    if (!entries.length) { this.showScores(true); return; }
    this.vote = { entries: shuffle(entries), idx: -1 };
    this.nextMeme();
  }

  nextMeme() {
    this.clearBots();
    const v = this.vote;
    v.idx++;
    if (v.idx >= v.entries.length) { this.showScores(); return; }
    this.phase = 'vote';
    v.votes = {};
    v.buddies = new Set();
    const entry = v.entries[v.idx];
    if (this.settings.leader) this.clearTimer();
    else this.setTimer(this.settings.voteTime * 1000, () => this.finishMeme());
    this.botVotes();
    this.checkProgress();
    this.push();
  }

  botVotes() {
    const entry = this.vote.entries[this.vote.idx];
    for (const p of this.online()) {
      if (!p.bot || p.pid === entry.author || p.pid in this.vote.votes) continue;
      this.botLater(1500 + randInt(5000), () => {
        if (this.phase !== 'vote' || this.vote.entries[this.vote.idx] !== entry || !this.players.has(p.pid)) return;
        // bots are a little generous
        this.vote.votes[p.pid] = [0, 1, 1, 2, 2, 2][randInt(6)];
        if (!this.settings.noBuddy && !this.relaxed && !(p.pid in this.buddyUsed) && randInt(4) === 0) {
          this.buddyUsed[p.pid] = this.vote.idx;
          this.vote.buddies.add(p.pid);
        }
        this.checkProgress();
        this.push();
      });
    }
  }

  voters(entry) {
    return this.online().filter((p) => p.pid !== entry.author);
  }

  // scores one meme and moves straight on. Who made what only comes out on the round results.
  finishMeme() {
    const v = this.vote;
    const entry = v.entries[v.idx];
    let rated = 0;
    for (const r of Object.values(v.votes)) rated += RATINGS[r].pts;
    const bonus = v.buddies.size * BUDDY_BONUS;
    const total = this.relaxed ? 0 : rated + bonus;
    // buddies get a cut of whatever the meme ended up with, so a flop costs them too
    const buddyPts = Math.round(total * BUDDY_SHARE);
    const author = this.players.get(entry.author);
    if (author && !this.relaxed) {
      author.score += total;
      author.round.meme += rated;
      author.round.bonus += bonus;
    }
    for (const id of v.buddies) {
      const b = this.players.get(id);
      if (!b || this.relaxed) continue;
      b.score += buddyPts;
      b.round.buddy += buddyPts;
    }
    this.history.push({
      round: this.round,
      author: entry.author,
      name: author ? author.name : 'Someone',
      avatar: author ? author.avatar : null,
      meme: entry.meme,
      points: total,
      buddies: [...v.buddies],
      tally: RATINGS.map((_, i) => Object.values(v.votes).filter((r) => r === i).length),
    });
    this.nextMeme();
  }

  showScores(empty = false) {
    this.clearBots();
    this.phase = 'scores';
    this.emptyRound = empty;
    if (this.settings.leader) this.clearTimer();
    else this.setTimer(empty ? EMPTY_SCORES_TIME : SCORES_TIME, () => this.afterScores());
    this.push();
  }

  afterScores() {
    if (this.round >= this.settings.rounds) this.podium();
    else this.startRound(this.round + 1);
  }

  podium() {
    this.clearTimer();
    this.phase = 'podium';
    this.push();
  }

  // moves things along early once everyone who can act has acted
  checkProgress() {
    if (this.phase === 'make' && this.make) {
      const waiting = this.online().filter((p) => this.make.assign[p.pid] && !this.make.done[p.pid]);
      const anyone = this.online().some((p) => this.make.assign[p.pid]);
      if (anyone && !waiting.length && this.timer) this.setTimer(1200, () => this.endMake());
    } else if (this.phase === 'vote' && this.settings.dynamicVote && !this.settings.leader) {
      const entry = this.vote.entries[this.vote.idx];
      const left = this.voters(entry).filter((p) => !(p.pid in this.vote.votes));
      if (!left.length && this.timer && this.deadline - Date.now() > NEXT_DELAY) this.setTimer(NEXT_DELAY, () => this.finishMeme());
    }
  }

  /* ---------- snapshots ---------- */

  push() {
    this.checkAutoStart();
    this.changed?.();
    if (this.pushQueued) return;
    this.pushQueued = true;
    queueMicrotask(() => {
      this.pushQueued = false;
      for (const p of this.players.values()) {
        if (p.online && !p.bot) this.send(p.pid, { t: 'state', s: this.snapshot(p.pid) });
      }
    });
  }

  broadcast(msg) {
    for (const p of this.players.values()) {
      if (p.online && !p.bot && p.pid !== this.hostPid) this.send(p.pid, msg);
    }
  }

  snapshot(pid) {
    const now = Date.now();
    const s = {
      code: this.code,
      phase: this.phase,
      you: pid,
      host: this.hostPid,
      loading: !!this.loading,
      settings: this.settings,
      round: this.round,
      endsIn: this.timer ? Math.max(0, this.deadline - now) : null,
      duration: this.duration,
      players: [...this.players.values()].map((p) => ({
        pid: p.pid, name: this.clean(p.name), avatar: p.avatar, score: p.score, round: p.round, online: p.online, bot: p.bot,
        done: this.phase === 'make' && this.make ? !!this.make.done[p.pid] : false,
        making: this.phase === 'make' && this.make ? !!this.make.assign[p.pid] : false,
      })),
      chat: this.chat.map((c) => ({ ...c, text: this.clean(c.text) })),
    };
    if (this.phase === 'make' && this.make) {
      s.make = {
        tpl: this.make.assign[pid] || null,
        rerolls: this.make.rerolls[pid] ?? 0,
        done: !!this.make.done[pid],
        draft: this.make.drafts[pid] || null,
        same: !!this.make.same,
      };
    }
    if (this.phase === 'vote') {
      const v = this.vote;
      const entry = v.entries[v.idx];
      s.vote = {
        idx: v.idx,
        count: v.entries.length,
        meme: entry.meme,
        mine: entry.author === pid,
        voted: Object.keys(v.votes),
        myVote: v.votes[pid] ?? null,
        buddy: v.buddies.has(pid),
        buddyUsed: pid in this.buddyUsed && !v.buddies.has(pid),
      };
    }
    if (this.phase === 'scores') {
      s.emptyRound = !!this.emptyRound;
      s.recap = this.history.filter((h) => h.round === this.round).sort((a, b) => b.points - a.points);
    }
    // best to worst, capped so a 100 round game still fits in one message
    if (this.phase === 'podium') s.gallery = this.history.slice().sort((a, b) => b.points - a.points).slice(0, GALLERY_MAX);
    for (const h of s.recap || s.gallery || []) h.name = this.clean(h.name);
    // guests don't have the template list, so send along every template this snapshot mentions
    const ids = new Set();
    if (s.make && s.make.tpl) ids.add(s.make.tpl);
    if (s.vote) ids.add(s.vote.meme.tpl);
    for (const h of s.recap || s.gallery || []) ids.add(h.meme.tpl);
    s.tpls = [...ids].map(wire).filter(Boolean);
    return s;
  }

  /* ---------- surviving a host reload ---------- */

  // everything needed to pick the game back up. The pool isn't in here, the packs just get loaded again.
  save() {
    const ids = new Set();
    if (this.make) { Object.values(this.make.assign).forEach((id) => ids.add(id)); if (this.make.same) ids.add(this.make.same); }
    if (this.vote) this.vote.entries.forEach((e) => ids.add(e.meme.tpl));
    this.history.forEach((h) => ids.add(h.meme.tpl));
    return {
      v: 1,
      at: Date.now(),
      code: this.code,
      hostPid: this.hostPid,
      settings: this.settings,
      phase: this.phase,
      round: this.round,
      players: [...this.players.values()].map(({ lastChat, ...p }) => p),
      history: this.history,
      chat: this.chat,
      chatSeq: this.chatSeq,
      used: [...this.used].slice(-5000),
      kicked: [...this.kicked],
      buddyUsed: this.buddyUsed,
      emptyRound: !!this.emptyRound,
      make: this.make || null,
      vote: this.vote ? { ...this.vote, buddies: [...(this.vote.buddies || [])] } : null,
      timeLeft: this.timer && this.phase !== 'lobby' ? Math.max(0, this.deadline - Date.now()) : null,
      duration: this.duration,
      tpls: [...ids].map(wire).filter(Boolean),
    };
  }

  restore(d, pool) {
    for (const t of d.tpls || []) register(t);
    Object.assign(this, {
      hostPid: d.hostPid, settings: d.settings, phase: d.phase, round: d.round, history: d.history || [],
      chat: d.chat || [], chatSeq: d.chatSeq || 0, buddyUsed: d.buddyUsed || {}, emptyRound: d.emptyRound,
      make: d.make, used: new Set(d.used || []), kicked: new Set(d.kicked || []),
    });
    this.vote = d.vote ? { ...d.vote, buddies: new Set(d.vote.buddies) } : null;
    this.players = new Map(d.players.map((p) => [p.pid, p]));
    if (pool) { this.pool = pool.stills; this.gifPool = pool.gifs; }

    // guests are still marked online, they get a while to reconnect before they count as gone
    this.missing = new Set(d.players.filter((p) => p.online && !p.bot && p.pid !== d.hostPid).map((p) => p.pid));
    this.missingTimer = setTimeout(() => {
      for (const pid of this.missing) this.leave(pid);
      this.missing.clear();
    }, RESTORE_WAIT);

    // the clock stood still while the host was gone
    const next = { make: () => this.endMake(), vote: () => this.finishMeme(), scores: () => this.afterScores() }[this.phase];
    if (next && d.timeLeft != null) {
      this.setTimer(Math.max(d.timeLeft, 5000), next);
      this.duration = Math.max(d.duration || 0, this.duration);
    }
    if (this.phase === 'make') for (const pid of Object.keys(this.make.assign)) if (!this.make.done[pid]) this.botMake(pid);
    if (this.phase === 'vote') this.botVotes();
    this.push();
  }

  destroy() {
    clearTimeout(this.missingTimer);
    clearTimeout(this.aloneTimer);
    this.clearTimer();
    this.clearBots();
  }
}
