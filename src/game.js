// The host's copy of the game is the only real one. Guests send intents, the host checks them,
// changes its state and pushes a fresh snapshot to everyone.
import { BUDDY, LIMITS, RATINGS, REVEAL_TIME, SCORES_TIME, SETTINGS } from './config.js';
import { clamp, pick, randInt, shuffle } from './util.js';
import { randomAvatar, cleanAvatar } from './avatars.js';
import { BOT_NAMES, botCaption } from './bots.js';
import { DEFAULT_PACKS, cleanPacks, loadPool } from './packs.js';
import { template, wire } from './templates.js';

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
    this.phase = 'lobby';
    this.round = 0;
    this.used = new Set();
    this.history = [];
    this.timer = 0;
    this.deadline = 0;
    this.duration = 0;
    this.pushQueued = false;
    this.botTimers = new Set();
    this.buddyUsed = {};
  }

  /* ---------- players ---------- */

  join(pid, info, isHost = false) {
    const existing = this.players.get(pid);
    if (existing) {
      existing.online = true;
      if (info.name) existing.name = cleanName(info.name);
      if (info.avatar) existing.avatar = cleanAvatar(info.avatar);
      this.push();
      return { ok: true };
    }
    if (this.onlineCount() >= LIMITS.players) return { ok: false, reason: 'That room is full.' };
    this.players.set(pid, {
      pid,
      name: this.uniqueName(cleanName(info.name)),
      avatar: cleanAvatar(info.avatar),
      score: 0,
      delta: 0,
      online: true,
      bot: !!info.bot,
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
    this.checkProgress();
    this.push();
  }

  onlineCount() { return [...this.players.values()].filter((p) => p.online).length; }
  online() { return [...this.players.values()].filter((p) => p.online); }

  addBots(n) {
    for (let i = 0; i < n; i++) {
      const pid = 'bot-' + i;
      this.join(pid, { name: BOT_NAMES[i % BOT_NAMES.length], avatar: randomAvatar(), bot: true });
    }
  }

  /* ---------- messages ---------- */

  handle(pid, msg) {
    const p = this.players.get(pid);
    if (!p || !msg || typeof msg.t !== 'string') return;
    const isHost = pid === this.hostPid;

    switch (msg.t) {
      case 'settings':
        if (!isHost || this.phase !== 'lobby') return;
        for (const [k, def] of Object.entries(SETTINGS)) {
          if (k in msg.settings && def.options.includes(msg.settings[k])) this.settings[k] = msg.settings[k];
        }
        if ('packs' in msg.settings) {
          const packs = cleanPacks(msg.settings.packs);
          if (packs) this.settings.packs = packs;
        }
        break;
      case 'kick': {
        if (!isHost || msg.pid === this.hostPid || !this.players.has(msg.pid)) return;
        this.send(msg.pid, { t: 'kicked' });
        this.players.delete(msg.pid);
        this.drop(msg.pid);
        this.checkProgress();
        break;
      }
      case 'start':
        if (!isHost || this.phase !== 'lobby' || this.onlineCount() < 2 || this.loading) return;
        this.startGame();
        return;
      case 'skip':
        if (!isHost || !this.timer) return;
        this.fire();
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
        if (meme) this.make.drafts[pid] = meme;
        if (msg.t === 'done') {
          this.make.done[pid] = true;
          this.checkProgress();
        } else return; // drafts don't change anything anyone else can see
        break;
      }
      case 'undone':
        if (this.phase !== 'make') return;
        this.make.done[pid] = false;
        break;
      case 'vote': {
        if (this.phase !== 'vote' || this.vote.revealed) return;
        const entry = this.vote.entries[this.vote.idx];
        const r = msg.rating;
        if (entry.author === pid || !Number.isInteger(r) || r < 0 || r >= RATINGS.length) return;
        this.vote.votes[pid] = r;
        this.checkProgress();
        break;
      }
      case 'buddy': {
        if (this.phase !== 'vote' || this.vote.revealed) return;
        const entry = this.vote.entries[this.vote.idx];
        if (entry.author === pid) return;
        // one buddy per round, but you can take it back while this meme is still up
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
      p.delta = 0;
      if (!p.online) this.players.delete(pid);
    }
    this.push();
  }

  startRound(n) {
    this.clearBots();
    this.round = n;
    this.phase = 'make';
    this.make = { assign: {}, rerolls: {}, drafts: {}, done: {}, same: null };
    this.buddyUsed = {};
    if (this.settings.mode === 'same') this.make.same = this.freshTemplate().id;
    for (const p of this.players.values()) p.delta = 0;
    for (const p of this.online()) this.assign(p.pid);
    this.setTimer(this.settings.makeTime * 1000, () => this.endMake());
    this.push();
  }

  // the host downloads the picked packs right before the game starts, everyone sees a loading state meanwhile
  async startGame() {
    this.loading = true;
    this.push();
    try {
      this.pool = await loadPool(this.settings.packs);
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
    for (const pl of this.players.values()) { pl.score = 0; pl.delta = 0; }
    this.startRound(1);
  }

  freshTemplate() {
    const inUse = new Set(Object.values(this.make.assign));
    // try a handful of random picks first, cheaper than filtering a pool of thousands every time
    for (let i = 0; i < 30; i++) {
      const id = pick(this.pool);
      if (!this.used.has(id) && !inUse.has(id)) return template(id);
    }
    let left = this.pool.filter((id) => !this.used.has(id) && !inUse.has(id));
    // small packs run dry in long games, so start reusing ones from earlier rounds, then anything
    if (!left.length) left = this.pool.filter((id) => !inUse.has(id));
    if (!left.length) left = this.pool;
    return template(pick(left));
  }

  assign(pid, reroll = false) {
    const tpl = this.make.same ? template(this.make.same) : this.freshTemplate();
    this.make.assign[pid] = tpl.id;
    this.make.drafts[pid] = null;
    if (!reroll) this.make.rerolls[pid] = this.make.same ? 0 : this.settings.rerolls;
    this.make.done[pid] = false;

    const p = this.players.get(pid);
    if (p && p.bot) {
      this.botLater(3000 + randInt(Math.min(12000, this.settings.makeTime * 500)), () => {
        if (this.phase !== 'make' || this.make.assign[pid] !== tpl.id) return;
        this.make.drafts[pid] = botCaption(tpl);
        this.make.done[pid] = true;
        this.checkProgress();
        this.push();
      });
    }
  }

  endMake() {
    const entries = [];
    for (const [pid, tplId] of Object.entries(this.make.assign)) {
      this.used.add(tplId);
      const meme = this.make.drafts[pid];
      if (this.players.has(pid) && hasText(meme)) entries.push({ author: pid, meme });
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
    v.revealed = false;
    v.points = 0;
    const entry = v.entries[v.idx];
    this.setTimer(this.settings.voteTime * 1000, () => this.reveal());
    for (const p of this.online()) {
      if (!p.bot || p.pid === entry.author) continue;
      this.botLater(1500 + randInt(5000), () => {
        if (this.phase !== 'vote' || this.vote.revealed || this.vote.entries[this.vote.idx] !== entry) return;
        // bots are a little generous
        this.vote.votes[p.pid] = [0, 1, 1, 2, 2, 2][randInt(6)];
        if (!(p.pid in this.buddyUsed) && randInt(4) === 0) {
          this.buddyUsed[p.pid] = this.vote.idx;
          this.vote.buddies.add(p.pid);
        }
        this.checkProgress();
        this.push();
      });
    }
    if (!this.voters(entry).length) { this.reveal(); return; }
    this.push();
  }

  voters(entry) {
    return this.online().filter((p) => p.pid !== entry.author);
  }

  reveal() {
    const v = this.vote;
    const entry = v.entries[v.idx];
    let pts = 0;
    let net = 0;
    for (const r of Object.values(v.votes)) {
      pts += RATINGS[r].pts;
      if (RATINGS[r].key === 'like') net++;
      if (RATINGS[r].key === 'dislike') net--;
    }
    v.points = pts;
    v.revealed = true;
    // buddies ride on whether the room liked it more than it hated it
    v.buddyPts = net > 0 ? BUDDY : net < 0 ? -BUDDY : 0;
    const author = this.players.get(entry.author);
    if (author) {
      author.score += pts;
      author.delta += pts;
    }
    for (const id of v.buddies) {
      const b = this.players.get(id);
      if (!b) continue;
      b.score += v.buddyPts;
      b.delta += v.buddyPts;
    }
    this.history.push({
      round: this.round,
      author: entry.author,
      name: author ? author.name : 'Someone',
      avatar: author ? author.avatar : null,
      meme: entry.meme,
      points: pts,
      buddies: [...v.buddies],
    });
    this.setTimer(REVEAL_TIME, () => this.nextMeme());
    this.push();
  }

  showScores(empty = false) {
    this.clearBots();
    this.phase = 'scores';
    this.emptyRound = empty;
    const last = this.round >= this.settings.rounds;
    this.setTimer(SCORES_TIME, () => (last ? this.podium() : this.startRound(this.round + 1)));
    this.push();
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
    } else if (this.phase === 'vote' && !this.vote.revealed) {
      const entry = this.vote.entries[this.vote.idx];
      const left = this.voters(entry).filter((p) => !(p.pid in this.vote.votes));
      if (!left.length && this.timer) this.setTimer(700, () => this.reveal());
    }
  }

  /* ---------- snapshots ---------- */

  push() {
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
        pid: p.pid, name: p.name, avatar: p.avatar, score: p.score, delta: p.delta, online: p.online, bot: p.bot,
        done: this.phase === 'make' && this.make ? !!this.make.done[p.pid] : false,
        making: this.phase === 'make' && this.make ? !!this.make.assign[p.pid] : false,
      })),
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
        revealed: v.revealed,
        buddy: v.buddies.has(pid),
        buddyUsed: pid in this.buddyUsed && !v.buddies.has(pid),
        buddies: [...v.buddies],
      };
      if (v.revealed) {
        s.vote.author = entry.author;
        s.vote.points = v.points;
        s.vote.buddyPts = v.buddyPts;
        s.vote.tally = RATINGS.map((_, i) => Object.values(v.votes).filter((r) => r === i).length);
      }
    }
    if (this.phase === 'scores') {
      s.emptyRound = !!this.emptyRound;
      s.recap = this.history.filter((h) => h.round === this.round);
    }
    if (this.phase === 'podium') s.gallery = this.history;
    // guests don't have the template list, so send along every template this snapshot mentions
    const ids = new Set();
    if (s.make && s.make.tpl) ids.add(s.make.tpl);
    if (s.vote) ids.add(s.vote.meme.tpl);
    for (const h of s.recap || s.gallery || []) ids.add(h.meme.tpl);
    s.tpls = [...ids].map(wire).filter(Boolean);
    return s;
  }

  destroy() {
    this.clearTimer();
    this.clearBots();
  }
}
