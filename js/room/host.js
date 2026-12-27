// The host phone: owns the room, the player list, the settings and the running game.
// It sends every phone its own view (public state + only that player's secrets).
// A big screen (TV mode) joins like a phone but only gets the public view.

import { tx, setRandom, seededRandom } from '../util.js';
import { HostNet, randomPin } from './net.js';
import { RoomRuntime, ABORT, STOP, actionable } from './runtime.js';
import { loadRecent, saveRecent } from '../recent.js';
import { VERSION, compareVersion } from '../version.js';
import { note, noteError } from '../report.js';
import { addGame, computeAwards, awardLine } from './awards.js';

const SAVE_KEY = 'bgmc-room-host';
const SAVE_HOURS = 6;
const MAX_SAVE = 2_000_000; // characters; a game log bigger than this is not kept for resuming
const MAX_WORDS = 300;
const MAX_BACKUP = 500_000; // characters sent to the backup phone (it goes out in parts, see net.js)
const BRIEF = 60_000;       // ms offline that counts as "the screen went off": a timed question keeps its full time
const LONG = 300_000;       // ms offline after which a phone is hardly waited for
const PROBE_GAP = 8000;     // ms between two looks at whether the backup phone took over
const BACKUP_GAP = 1000;    // ms between two mid-game copies to the backup phone, so a busy game does not flood it

export function loadSavedRoom(gameId) {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (s && s.gameId === gameId && Date.now() - s.t < SAVE_HOURS * 3600e3) return s;
  } catch { /* ignore */ }
  return null;
}

/** The game of the room this phone hosts (or hosted a while ago) on that PIN. */
export function savedGameAt(pin) {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (s && String(s.pin) === String(pin) && Date.now() - s.t < SAVE_HOURS * 3600e3) return s.gameId;
  } catch { /* ignore */ }
  return null;
}

export function forgetSavedRoom() {
  try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ }
}

/**
 * Taking over: the backup phone saves the room it was sent as its own, on the backup PIN,
 * and then opens #/host/<game> like a host that reloaded. Returns the game id, or null.
 */
export function adoptRoom(json) {
  try {
    const room = typeof json === 'string' ? JSON.parse(json) : json;
    if (!room?.gameId || !room.backupPin || !Array.isArray(room.players)) return null;
    localStorage.setItem(SAVE_KEY, JSON.stringify({ ...room, pin: room.backupPin, backupPin: null, t: Date.now() }));
    return room.gameId;
  } catch { return null; }
}

/** Words typed by people: one line each, trimmed, no duplicates. */
export function cleanWords(lines) {
  const out = [];
  const seen = new Set();
  for (const raw of [].concat(lines || [])) {
    const w = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!w || seen.has(w.toLowerCase())) continue;
    seen.add(w.toLowerCase());
    out.push(w);
    if (out.length >= MAX_WORDS) break;
  }
  return out;
}

/**
 * Choose who sits where so that people who were the bad guy (or had a special role) last time
 * get an ordinary card now. cards: seat → { team, title } from a dry run of the game.
 * hist(pid) → how "used" that player is (higher = had evil/special roles recently).
 */
export function rotateSeats(players, cards, hist, rnd = Math.random) {
  const n = players.length;
  const titles = new Map();
  for (const c of cards) if (c) titles.set(c.title, (titles.get(c.title) || 0) + 1);
  // How much a seat "stands out": evil first, then a role only one person has.
  const weight = (c) => (!c ? 0 : c.team === 'evil' ? 3 : c.team === 'neutral' ? 2 : (titles.get(c.title) || 0) === 1 && n > 2 ? 1 : 0);
  const seats = Array.from({ length: n }, (_, i) => ({ seat: i + 1, w: weight(cards[i]), r: rnd() })).sort((a, b) => b.w - a.w || a.r - b.r);
  const order = players.map((p) => ({ p, h: hist(p.pid), r: rnd() })).sort((a, b) => a.h - b.h || a.r - b.r);
  const out = new Array(n);
  seats.forEach((s, i) => { out[s.seat - 1] = order[i].p; });
  return out;
}

/** A random id that says nothing about the game (unlike the seed, which would give the cards away). */
const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/** A random PIN different from `pin`. */
export function otherPin(pin) {
  for (;;) { const p = randomPin(); if (p !== pin) return p; }
}

export class RoomHost {
  /**
   * engine: room game (js/room/games/*). hostPid: this phone's player id.
   * speech: { speak(text), cancel(), narrate(textObj), gap(), voice() }
   * onView(view): render this phone's own view.
   * onRecord(result, night): save stats; night = { id, game, board } is the room leaderboard so far.
   */
  constructor({ engine, hostPid, hostName, speech, onView, onStatus = () => {}, onRecord = () => {}, onSleep = () => {}, onMoved = () => {}, scale = 1, words = [], makeNet = null, persist = true }) {
    this.makeNet = makeNet || ((pin, events) => new HostNet(pin, events));
    this.persist = persist; // false for the tutorial: it must not replace a real saved room
    this.engine = engine;
    this.hostPid = hostPid;
    this.speech = speech;
    this.onView = onView;
    this.onStatus = onStatus;
    this.onRecord = onRecord;
    this.onSleep = onSleep;   // (ms) this phone's screen was off that long during a game
    this.onMoved = onMoved;   // (pin) the backup phone took over while this one was away
    this.scale = scale;
    this.pin = null;
    this.net = null;
    this.stage = 'lobby';
    this.hostPlays = true;
    this.autoSkip = true;     // skip players who are offline instead of waiting
    this.rotate = true;       // hand out the special roles fairly over several games
    this.tvVoice = false;     // the big screen reads the narration
    this.players = [{ pid: hostPid, name: hostName || 'Host' }];
    this.tvs = new Set();     // big screens
    this.setup = { roles: engine.defaults(1), opts: Object.fromEntries(engine.options.map((o) => [o.id, o.default])) };
    this.customRoles = false;
    this.words = cleanWords(words); // the room word pack
    this.rt = null;
    this.game = null;         // { seed, names, setup } of the game on screen
    this.seatOf = new Map();
    this.sent = new Map();
    this.flushTimer = null;
    this.saveTimer = null;
    this.closed = false;
    this.totals = {}; // pid → { games, wins, pts, evil, good, neutral, roles } over the room
    this.awards = null;
    this.offlineSince = new Map();
    this.said = new Map();
    this.sayId = 0;
    this.backupPin = null;    // where the backup phone reopens the room if this phone is lost
    this.backupSent = { pid: null, json: null };
    this.backupHolders = new Set(); // every phone that could have taken over
    this.moved = false;
    this.tookOverFrom = null; // name of the host this phone replaced
    this.night = newId();     // this room's night, for the long-term records
    this.presetRoles = null;  // cards from a saved setup, used once they fit the players
    this.packChosen = false;  // the host picked a word list by hand
    this.setups = {};         // game id → its settings, for coming back to a game played earlier tonight
    this.played = {};         // game id → how many times it was finished in this room
  }

  // ---------- room lifecycle ----------
  async open(saved) {
    const takeover = !!(saved?.hostPid && saved.hostPid !== this.hostPid);
    if (saved) {
      this.players = saved.players.filter((p) => p && typeof p.pid === 'string');
      if (!this.players.some((p) => p.pid === this.hostPid)) this.players.unshift({ pid: this.hostPid, name: this.players[0]?.name || 'Host' });
      this.hostPlays = saved.hostPlays !== false;
      this.autoSkip = saved.autoSkip !== false;
      this.rotate = saved.rotate !== false;
      this.tvVoice = !!saved.tvVoice;
      if (saved.setup) this.setup = { roles: { ...this.setup.roles, ...saved.setup.roles }, opts: { ...this.setup.opts, ...saved.setup.opts } };
      this.customRoles = !!saved.customRoles;
      if (saved.totals && typeof saved.totals === 'object') this.totals = saved.totals;
      if (typeof saved.night === 'string') this.night = saved.night;
      if (saved.presetRoles && typeof saved.presetRoles === 'object') this.presetRoles = saved.presetRoles;
      this.packChosen = !!saved.packChosen;
      if (saved.setups && typeof saved.setups === 'object') this.setups = saved.setups;
      if (saved.played && typeof saved.played === 'object') this.played = saved.played;
      if (Array.isArray(saved.words)) this.words = cleanWords(saved.words);
    }
    if (takeover) {
      // This phone replaces a host that was lost. It plays (it had a seat); the old host stays
      // in the list only if they had a seat in the game, so the auto-skip and kick work for them.
      const old = this.players.find((p) => p.pid === saved.hostPid);
      this.tookOverFrom = old?.name || null;
      const seated = (saved.game?.seats || []).some(([pid]) => pid === saved.hostPid);
      if (old && !seated && (saved.hostPlays === false || !saved.game)) this.players = this.players.filter((p) => p !== old);
      this.hostPlays = true;
    }
    this.fitRoles();
    // Reopening after a reload: the old registration can linger for up to a minute, so keep trying the same PIN.
    const deadline = Date.now() + (saved ? 70000 : 0);
    let pin = saved?.pin || randomPin();
    for (let attempt = 0; ; attempt++) {
      this.onStatus(saved && pin === saved.pin ? 'restoring' : 'opening', pin);
      const net = this.makeNet(pin, {
        onMessage: (pid, msg) => this.onMessage(pid, msg),
        onLeave: () => this.push(),
        onStatus: (st, d) => this.onStatus(st, d),
        onProbe: (night) => !this.closed && night === this.night,
      });
      try {
        await net.open();
        if (this.closed) { net.close(); return; }
        this.net = net;
        this.pin = pin;
        break;
      } catch (e) {
        if (this.closed) return;
        if (e !== 'unavailable-id') {
          // A shaky network, often right after a reload: a saved room keeps trying, a new one tries once more.
          if (e !== 'browser-incompatible' && (saved ? Date.now() < deadline : attempt < 1)) { await new Promise((r) => setTimeout(r, saved ? 3000 : 1000)); continue; }
          this.onStatus('error', e?.message || e);
          throw e;
        }
        if (saved && pin === saved.pin && Date.now() < deadline) { await new Promise((r) => setTimeout(r, 4000)); continue; }
        if (attempt > 8) { this.onStatus('error', e); throw e; }
        pin = randomPin();
      }
    }
    this.backupPin = !takeover && saved?.pin === this.pin && saved.backupPin && saved.backupPin !== this.pin ? saved.backupPin : otherPin(this.pin);
    this.monitor = setInterval(() => this.watchOffline(), 1000);
    const resume = saved?.game && saved.pin === this.pin ? saved.game : null;
    if (!resume && this.pageSetup) this.usePageSetup(this.pageSetup);
    this.save();
    this.push();
    if (resume) this.resumeGame(resume);
  }

  close() {
    this.closed = true;
    this.rt?.abort();
    clearTimeout(this.flushTimer);
    clearTimeout(this.saveTimer);
    clearTimeout(this.backupTimer);
    clearInterval(this.monitor);
    // After a takeover the room lives on: phones still here must follow it, not be told it closed.
    if (!this.moved) for (const pid of [...this.players.map((p) => p.pid), ...this.tvs]) if (pid !== this.hostPid) this.net?.send(pid, { t: 'view', v: { stage: 'closed' } });
    setTimeout(() => this.net?.close(), 300);
  }

  /** The game in progress, as far as it is needed to rebuild it after a reload. */
  gameState() {
    const rt = this.rt;
    if (!rt || this.stage !== 'play' || !this.game || rt.replay) return null;
    const tm = rt.pub.timer;
    return {
      ...this.game,
      seats: [...this.seatOf],
      k: rt.k, log: rt.log, nows: rt.nows,
      timerLeft: tm ? (tm.paused ? tm.remaining : Math.max(0, tm.endsAt - Date.now())) : null,
    };
  }

  /** Everything needed to reopen the room: on this phone after a reload, or on the backup phone. */
  snapshot() {
    return {
      gameId: this.engine.id, pin: this.pin, backupPin: this.backupPin, hostPid: this.hostPid,
      hostPlays: this.hostPlays, autoSkip: this.autoSkip, rotate: this.rotate, tvVoice: this.tvVoice,
      players: this.players.map(({ pid, name }) => ({ pid, name })), setup: this.setup, customRoles: this.customRoles, totals: this.totals, words: this.words,
      night: this.night, presetRoles: this.presetRoles, packChosen: this.packChosen, setups: this.setups, played: this.played, game: this.gameState(),
    };
  }

  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const snap = this.snapshot();
    this.shipBackup(snap);
    if (!this.persist) return;
    try {
      let json = JSON.stringify({ ...snap, t: Date.now() });
      if (json.length > MAX_SAVE) json = JSON.stringify({ ...snap, game: null, t: Date.now() });
      localStorage.setItem(SAVE_KEY, json);
    } catch { /* full or private mode */ }
  }

  // ---------- the backup phone ----------
  /** The first player online (other than the host) keeps a copy of the room. */
  backupPid() {
    if (!this.backupPin || !this.net) return null;
    return this.players.find((p) => p.pid !== this.hostPid && this.online(p.pid))?.pid || null;
  }

  /** Send the room to the backup phone when it changed (or the backup is someone new). */
  shipBackup(snap) {
    const pid = this.backupPid();
    if (!pid || this.closed) return;
    const wait = (this.backupAt || 0) + Math.max(BACKUP_GAP, (this.backupSent.json?.length || 0) / 60) - Date.now(); // a big game goes out less often
    // A new stage (lobby, game start, game over) goes out at once; moves within a game may wait.
    if (wait > 0 && this.backupSent.pid === pid && this.backupSent.stage === this.stage && this.stage === 'play') {
      // Sent one a moment ago: send the latest one a little later instead.
      this.backupTimer ??= setTimeout(() => { this.backupTimer = null; this.shipBackup(); }, wait);
      return;
    }
    snap ??= this.snapshot();
    let json = JSON.stringify(snap);
    if (json.length > MAX_BACKUP) json = JSON.stringify({ ...snap, game: null }); // too big: the backup can still reopen the lobby
    if (this.backupSent.pid === pid && this.backupSent.json === json) return;
    if (this.net.send(pid, { t: 'backup', room: json })) { this.backupSent = { pid, json, stage: this.stage }; this.backupAt = Date.now(); this.backupHolders.add(pid); }
  }

  /** Save soon (many small changes in a row become one write). */
  saveSoon() {
    if (this.saveTimer || this.closed) return;
    this.saveTimer = setTimeout(() => this.save(), 400);
  }

  // ---------- players ----------
  online(pid) { return pid === this.hostPid || !!this.net?.isOnline(pid); }

  /** The players who get a seat: everyone in the list, minus the host if the host only narrates. */
  seated() { return this.players.filter((p) => this.hostPlays || p.pid !== this.hostPid); }

  uniqueName(name, pid) {
    let base = String(name || '').trim().slice(0, 12) || `#${this.players.length + 1}`;
    const taken = (x) => this.players.some((p) => p.pid !== pid && p.name === x);
    if (!taken(base)) return base;
    for (let i = 2; ; i++) if (!taken(`${base}${i}`)) return `${base}${i}`;
  }

  onMessage(pid, msg) {
    if (this.closed) return;
    if (pid === this.hostPid) { // the host opened their own invitation in another tab
      if (msg.t === 'hello') { this.net?.send(pid, { t: 'moved', host: true }); setTimeout(() => this.net?.drop(pid), 500); }
      return;
    }
    if (msg.t === 'hello' && msg.tv) {
      this.tvs.add(pid);
      this.sent.delete(pid);
      this.push();
      return;
    }
    if (this.tvs.has(pid)) {
      if (msg.t === 'said') this.said.get(msg.id)?.();
      else if (msg.t === 'leave') { this.tvs.delete(pid); this.push(); }
      return;
    }
    let p = this.players.find((x) => x.pid === pid);
    if (msg.t === 'hello') {
      if (!p) {
        p = { pid, name: this.uniqueName(msg.name, pid) };
        this.players.push(p);
        if (this.stage === 'lobby') this.fitRoles();
      } else if (this.stage === 'lobby' && msg.name) {
        p.name = this.uniqueName(msg.name, pid);
      }
      p.app = Number(msg.app) || 0; // its version; versions before 23 did not say
      this.sent.delete(pid); // always send a full view after (re)connecting
      if (this.seatOf.has(pid)) this.rt?.unpassSeat(this.seatOf.get(pid));
      if (this.backupSent.pid === pid) this.backupSent = { pid: null, json: null }; // it may have lost its copy
      this.save();
      this.push();
      return;
    }
    if (!p) return;
    if (msg.t === 'name' && this.stage === 'lobby') {
      p.name = this.uniqueName(msg.name, pid);
      this.save();
      this.push();
    } else if (msg.t === 'leave') {
      this.kick(pid, { notify: false });
    } else if (msg.t === 'word') {
      this.addWords([msg.word]);
    } else if (msg.t === 'act') {
      this.act(pid, msg.a, msg.data);
    }
  }

  /** Remove a player. In the lobby they just leave; in a game their seat is skipped from now on. */
  kick(pid, { notify = true } = {}) {
    if (pid === this.hostPid) return;
    const seat = this.seatOf.get(pid);
    if (this.stage === 'play' && seat) this.rt?.removeSeat(seat);
    if (notify) this.net?.send(pid, { t: 'view', v: { stage: 'removed' } });
    this.players = this.players.filter((p) => p.pid !== pid);
    this.sent.delete(pid);
    this.offlineSince.delete(pid);
    this.backupHolders.delete(pid); // left for good: no need to look for a takeover
    setTimeout(() => this.net?.drop(pid), 300);
    if (this.stage === 'lobby') this.fitRoles();
    this.save();
    this.push();
  }

  /** Older name, used by the lobby. */
  removePlayer(pid) { this.kick(pid); }

  /** Players with no seat in the game on screen (joined late, or came back on another phone). */
  unseated() {
    if (this.stage === 'lobby') return [];
    return this.players.filter((p) => p.pid !== this.hostPid && !this.seatOf.has(p.pid) && !this.tvs.has(p.pid));
  }

  /**
   * A player came back on another phone or browser, which counts as a new player: give that phone
   * the old phone's seat. It takes over the old player's name, seat, place in the list and room record.
   * Only for an offline seat (the host phone is always online).
   */
  giveSeat(fromPid, toPid) {
    const seat = this.seatOf.get(fromPid);
    const from = this.players.find((p) => p.pid === fromPid);
    const to = this.players.find((p) => p.pid === toPid);
    if (!seat || !from || !to || fromPid === toPid || this.online(fromPid) || this.seatOf.has(toPid) || toPid === this.hostPid || this.rt?.isGone(seat)) return false;
    this.seatOf.delete(fromPid);
    this.seatOf.set(toPid, seat);
    from.pid = toPid;
    from.app = to.app;
    this.players = this.players.filter((p) => p !== to);
    if (this.totals[fromPid]) { this.totals[toPid] = this.totals[fromPid]; delete this.totals[fromPid]; }
    for (const pid of [fromPid, toPid]) { this.offlineSince.delete(pid); this.sent.delete(pid); }
    if (this.backupSent.pid === fromPid || this.backupSent.pid === toPid) this.backupSent = { pid: null, json: null };
    this.net?.drop(fromPid); // if the old phone comes back, it joins as a new player
    this.save();
    this.push();
    return true;
  }

  /** Skip a seat for the question it is on now (the host tapped an offline player). */
  skipSeat(pid) {
    const seat = this.seatOf.get(pid);
    if (seat) this.rt?.passSeat(seat);
  }

  /** The backup phone went quiet: maybe it took the room over while this phone was away. */
  async checkMoved() {
    if (this.probing || this.moved || !this.net?.probe || Date.now() - (this.probedAt || 0) < PROBE_GAP) return;
    this.probing = true;
    this.probedAt = Date.now();
    const moved = await this.net.probe(this.backupPin, this.night).catch(() => false);
    this.probing = false;
    if (!moved || this.closed) return;
    this.moved = true;
    this.onMoved(this.backupPin);
  }

  /**
   * Offline players with an open question. A screen that just went off gets the full time of a
   * timed question (the clock ends it anyway) and a moment for an untimed one; phones that have
   * been gone for longer are skipped sooner, so one dead phone does not slow every step.
   */
  watchOffline() {
    const now = Date.now();
    const slept = this.watchedAt ? now - this.watchedAt - 1000 : 0;
    this.watchedAt = now;
    if (slept > 4000) { // this phone was asleep: that is not the players' time offline
      for (const [pid, t] of this.offlineSince) this.offlineSince.set(pid, t + slept);
      for (const v of this.rt?.priv.values() || []) if (v.panelAt) v.panelAt += slept;
      this.probedAt = 0;
      if (this.stage === 'play') this.onSleep(slept);
    }
    const bp = this.backupPid();
    if (bp && bp !== this.backupSent.pid) this.shipBackup();
    for (const p of this.players) {
      if (this.online(p.pid)) this.offlineSince.delete(p.pid);
      else if (!this.offlineSince.has(p.pid)) this.offlineSince.set(p.pid, now);
    }
    for (const pid of this.backupHolders) {
      if (this.offlineSince.has(pid) && (slept > 4000 || now - this.offlineSince.get(pid) > 4000)) { this.checkMoved(); break; }
    }
    const rt = this.rt;
    if (this.stage === 'play' && this.offlineSince.size) this.push(); // the host sees how long people have been away
    if (!this.autoSkip || !rt || this.stage !== 'play' || rt.replay || rt.paused) return;
    // Every other phone gone at once is more likely this phone's own network: do not rush them.
    const others = [...this.seatOf].filter(([pid, seat]) => pid !== this.hostPid && !rt.isGone(seat));
    const allOff = others.length > 1 && others.every(([pid]) => this.offlineSince.has(pid));
    for (const [pid, seat] of this.seatOf) {
      const since = this.offlineSince.get(pid);
      if (since == null || rt.absent(seat)) continue;
      const v = rt.priv.get(seat);
      if (!actionable(v?.panel)) continue;
      const fast = Math.min(1, this.scale * 4); // tests run faster than real time
      const away = now - since;
      const grace = away > LONG * fast ? 5000 * fast : away > BRIEF * fast || (rt.untimed && !allOff) ? 15000 * fast : Infinity;
      if (now - Math.max(since, v.panelAt || 0) > grace) rt.passSeat(seat);
    }
  }

  /** Seconds each seated player has been offline (for the play screen). */
  offlineFor(pid) {
    const since = this.offlineSince.get(pid);
    return since == null || this.online(pid) ? 0 : Math.round((Date.now() - since) / 1000);
  }

  // ---------- settings (host only) ----------
  setHostPlays(v) { this.hostPlays = !!v; this.fitRoles(); this.save(); this.push(); }
  setHostName(name) { const p = this.players.find((x) => x.pid === this.hostPid); p.name = this.uniqueName(name, this.hostPid); this.save(); this.push(); }
  setOption(id, v) {
    this.setup.opts[id] = v;
    if (this.engine.options.some((o) => o.id === id && o.pack)) this.packChosen = true;
    this.save();
    this.push();
  }
  setRole(id, v) { this.setup.roles[id] = v; this.customRoles = true; this.presetRoles = null; this.save(); this.push(); }
  resetRoles() { this.customRoles = false; this.presetRoles = null; this.fitRoles(); this.save(); this.push(); }

  /**
   * Use a saved setup { roles, opts }. Options that no longer fit are left alone. Cards that do not
   * fit the players here yet are kept and used as soon as they do. Returns true if the cards fit now.
   */
  applyPreset(saved) {
    if (this.stage !== 'lobby' || !saved || typeof saved !== 'object') return false;
    for (const o of this.engine.options) {
      const v = saved.opts?.[o.id];
      const ok = o.type === 'toggle' ? typeof v === 'boolean'
        : o.type === 'select' ? o.choices.some((c) => c.value === v)
          : typeof v === 'number' && Number.isFinite(v) && v >= o.min && v <= o.max;
      if (ok) this.setup.opts[o.id] = v;
      if (ok && o.pack) this.packChosen = true;
    }
    let fits = true;
    if (this.engine.roles.length && saved.roles && typeof saved.roles === 'object') {
      const roles = {};
      for (const r of this.engine.roles) {
        const v = saved.roles[r.id];
        roles[r.id] = Number.isInteger(v) && v >= 0 && v <= (r.max || 1) ? v : 0;
      }
      this.presetRoles = roles;
      this.customRoles = false;
      this.fitRoles();
      fits = this.customRoles;
    }
    this.save();
    this.push();
    return fits;
  }
  /** What was changed on the game's page before this room was opened. */
  usePageSetup({ opts, roles }) {
    this.pageSetup = null;
    // A card the room version does not have: then the whole mix would never fit.
    const known = roles && Object.entries(roles).every(([id, n]) => !n || this.engine.roles.some((r) => r.id === id));
    const before = JSON.stringify([this.setup, this.presetRoles]);
    this.applyPreset({ opts, roles: known ? roles : null });
    if (JSON.stringify([this.setup, this.presetRoles]) !== before) this.onPageSetup?.();
  }
  setFlag(key, v) { if (['autoSkip', 'rotate', 'tvVoice'].includes(key)) { this[key] = !!v; this.save(); this.push(); } }

  // ---------- the room word pack ----------
  setWords(lines) { this.words = cleanWords(lines); this.usePack(); this.save(); this.push(); }
  addWords(lines) {
    if (this.stage !== 'lobby') return;
    this.words = cleanWords([...this.words, ...[].concat(lines)]);
    this.usePack();
    this.save();
    this.push();
  }
  /** Once the room has words, mix them in (unless the host already picked a word list by hand). */
  usePack() {
    if (this.packChosen || !this.words.length) return;
    for (const o of this.engine.options) if (o.pack && this.setup.opts[o.id] === 'builtin') this.setup.opts[o.id] = 'mix';
  }
  usesWords() { return this.engine.options.some((o) => o.pack); }

  /** Keep the default card mix in step with the player count until the host edits it. */
  fitRoles() {
    const n = this.seated().length;
    if (!this.engine.roles.length) return;
    if (this.customRoles && this.engine.check(this.setup, n).errors.length === 0) return;
    if (this.presetRoles) {
      const s = { ...this.setup, roles: { ...this.presetRoles } };
      if (this.engine.check(s, n).errors.length === 0) { this.setup.roles = s.roles; this.customRoles = true; return; }
    }
    this.customRoles = false;
    this.setup.roles = this.engine.defaults(n);
  }

  check() { return this.engine.check(this.setup, this.seated().length); }

  // ---------- the game ----------
  act(pid, a, data) {
    if (!this.rt || this.stage !== 'play') return;
    const seat = this.seatOf.get(pid);
    if (seat) this.rt.action(seat, a, data);
  }

  newRuntime(names, replay = null) {
    const gameId = this.engine.id; // a game that was just ended must not write into the next one
    return new RoomRuntime({
      seats: names.map((name, i) => ({ seat: i + 1, name })),
      speak: (text) => this.say(text), cancelSpeech: () => this.hush(), narrate: this.speech.narrate, gap: this.speech.gap,
      onChange: () => this.push(), onLog: () => this.saveSoon(), scale: this.scale, replay, used: this.game.used, onUse: (ids) => { if (gameId === this.engine.id) this.recent = ids; if (this.persist) saveRecent(gameId, ids); },
    });
  }

  /** Who had which card, from a quick silent run of the game with the same seed. */
  async dryRun(seed, setup, n, used = []) {
    setRandom(seededRandom(seed));
    const g = new RoomRuntime({ seats: Array.from({ length: n }, (_, i) => ({ seat: i + 1, name: `#${i + 1}` })), replay: { k: Infinity }, used,
      stopWhen: () => g.k > 60 || g.range().every((s) => g.priv.get(s).card) });
    try { await this.engine.run(g, structuredClone(setup)); } catch (e) { if (e !== STOP && e !== ABORT) console.warn(e); }
    setRandom(null);
    return g.range().map((s) => g.priv.get(s).card);
  }

  /** How much of the spotlight this player had lately (bad guy last game counts most). */
  roleHistory(pid) {
    const t = this.totals[pid];
    if (!t || !t.games) return 0;
    return (t.last === 'evil' ? 4 : t.last === 'neutral' ? 2 : 0) + ((t.evil || 0) + (t.neutral || 0) * 0.5) / t.games;
  }

  async startGame() {
    if (this.stage === 'play' || this.starting || this.check().errors.length) return false;
    this.starting = true;
    try {
      const setup = structuredClone(this.setup);
      if (this.usesWords()) setup.custom = [...this.words];
      const seed = Math.floor(Math.random() * 2 ** 31) + 1;
      const used = this.recent ?? (this.persist ? loadRecent(this.engine.id) : []);
      let order = this.seated();
      this.rotated = false;
      if (this.rotate && Object.keys(this.totals).length && order.length > 1) {
        const cards = await this.dryRun(seed, setup, order.length, used);
        if (cards.every(Boolean) && cards.some((c) => c.team === 'evil' || c.team === 'neutral')) {
          order = rotateSeats(order, cards, (pid) => this.roleHistory(pid));
          this.rotated = true;
        }
      }
      this.seatOf = new Map(order.map((p, i) => [p.pid, i + 1]));
      this.game = { seed, id: newId(), names: order.map((p) => p.name), setup, used };
      this.awards = null;
      return await this.runGame(this.newRuntime(this.game.names));
    } finally { this.starting = false; }
  }

  /** Rebuild the game that was running before the page reloaded, then wait for the host to resume. */
  async resumeGame(gs) {
    if (!gs?.names?.length || !Array.isArray(gs.log)) return false;
    this.seatOf = new Map(gs.seats);
    this.game = { seed: gs.seed, id: gs.id || newId(), names: gs.names, setup: gs.setup, used: Array.isArray(gs.used) ? gs.used : [] };
    this.resumed = true;
    return this.runGame(this.newRuntime(gs.names, { log: gs.log, nows: gs.nows, k: gs.k, timerLeft: gs.timerLeft, paused: true }), { resumed: true });
  }

  async runGame(rt, { resumed = false } = {}) {
    this.rt = rt;
    this.stage = 'play';
    this.save();
    this.push();
    setRandom(seededRandom(this.game.seed));
    try {
      await this.engine.run(rt, structuredClone(this.game.setup));
    } catch (e) {
      if (e === ABORT) return false;
      console.error(e);
      noteError(e, this.engine.id);
      if (resumed && rt.replay) { this.toLobby(); return false; } // could not rebuild it: back to the lobby
      rt.pub.caption = tx(`出錯了：${e.message || e}`, `Something went wrong: ${e.message || e}`);
    } finally {
      if (this.rt === rt) setRandom(null);
    }
    if (this.rt !== rt || this.closed) return false;
    this.stage = 'end';
    this.resumed = false;
    this.addTotals(rt);
    this.played[this.engine.id] = (this.played[this.engine.id] || 0) + 1;
    this.save();
    this.onRecord(rt.result, { id: this.night, game: this.engine.id, board: this.leaderboard() });
    this.push();
    return true;
  }

  /** Back to the lobby (also ends a game in progress). */
  toLobby() {
    this.rt?.abort();
    this.hush();
    this.rt = null;
    this.game = null;
    this.resumed = false;
    this.seatOf = new Map();
    this.stage = 'lobby';
    this.fitRoles();
    this.save();
    this.push();
  }

  /**
   * Play another game in this room: the PIN, the players, the scores, the words and the room settings
   * stay; only the game and its own settings change. Not while a game is running. Returns true if it switched.
   */
  switchGame(engine) {
    if (!engine || this.closed || this.starting || this.stage === 'play' || engine.id === this.engine.id) return false;
    const { roles, opts } = this.setup;
    this.setups[this.engine.id] = { roles, opts, customRoles: this.customRoles, presetRoles: this.presetRoles, packChosen: this.packChosen };
    const was = this.setups[engine.id];
    this.engine = engine;
    this.setup = {
      roles: { ...engine.defaults(1), ...was?.roles },
      opts: { ...Object.fromEntries(engine.options.map((o) => [o.id, o.default])), ...was?.opts },
    };
    this.customRoles = !!was?.customRoles;
    this.presetRoles = was?.presetRoles || null;
    this.packChosen = !!was?.packChosen;
    this.recent = null; // each game remembers its own words
    this.rotated = false;
    this.awards = null;
    this.usePack();
    note(`switch to ${engine.id}`);
    this.toLobby(); // clears the old game, fits the cards, saves, sends the backup and the views
    return true;
  }

  /** Endless games: finish after the current round and show the final scores. */
  finish() { this.rt?.finish(); }

  addTotals(rt) {
    for (const [pid, seat] of this.seatOf) {
      if (rt.isGone(seat)) continue;
      const t = this.totals[pid] || (this.totals[pid] = { games: 0, wins: 0, pts: 0 });
      const v = rt.priv.get(seat);
      addGame(t, {
        win: v?.outcome === 'win', pts: rt.points[seat] || 0, team: v?.card?.team || null,
        role: this.engine.roles.length && v?.card ? { title: v.card.title, emoji: v.card.emoji } : null,
      });
    }
  }

  /** The room leaderboard: players who played at least one game, best first. */
  leaderboard() {
    return this.players.filter((p) => this.totals[p.pid]?.games)
      .map((p) => ({ name: p.name, games: this.totals[p.pid].games, wins: this.totals[p.pid].wins || 0, pts: this.totals[p.pid].pts || 0 }))
      .sort((a, b) => b.wins - a.wins || b.pts - a.pts || a.games - b.games);
  }

  /** End of the night: hand out the awards on every screen and read them out. */
  async announceAwards() {
    const list = this.players.filter((p) => this.totals[p.pid]?.games).map((p) => ({ name: p.name, ...this.totals[p.pid] }));
    this.awards = computeAwards(list);
    this.push();
    const n = this.speech.narrate;
    await this.say(n(tx('今晚的頒獎典禮開始！', 'Welcome to tonight\'s awards!')));
    for (const a of this.awards.awards) {
      if (!this.awards) return;
      await this.say(n(awardLine(a)));
    }
  }

  closeAwards() { this.awards = null; this.push(); }

  pause() { this.rt?.pause(); }
  resume() { this.rt?.resume(); }
  skip() { this.rt?.skip(); }
  repeat() { this.rt?.repeat(); }

  // ---------- narration (on this phone, or on the big screen) ----------
  tvOnline() { return [...this.tvs].filter((pid) => this.net?.isOnline(pid)); }

  say(text) {
    const tvs = this.tvVoice ? this.tvOnline() : [];
    if (!tvs.length) return this.speech.speak(text);
    const id = ++this.sayId;
    const v = this.speech.voice?.() || {};
    for (const pid of tvs) this.net.send(pid, { t: 'say', id, text, ...v });
    // The screen reports back when it finished; a long silence means it is not speaking.
    const est = 2500 + String(text).length * 220 / Math.max(1, v.rate || 1);
    return new Promise((resolve) => {
      const done = () => { clearTimeout(timer); this.said.delete(id); resolve(); };
      const timer = setTimeout(done, est * 2);
      this.said.set(id, done);
    });
  }

  hush() {
    this.speech.cancel();
    for (const done of this.said.values()) done();
    for (const pid of this.tvOnline()) this.net.send(pid, { t: 'hush' });
  }

  // ---------- views ----------
  /** Coalesce the many small changes of a step into one send per phone. */
  push() {
    if (this.stage === 'play') this.saveSoon();
    if (this.flushTimer || this.closed) return;
    this.flushTimer = setTimeout(() => { this.flushTimer = null; this.flush(); }, 30);
  }

  flush() {
    for (const pid of [...this.players.map((p) => p.pid), ...this.tvs]) {
      const v = this.viewFor(pid);
      const json = JSON.stringify(v);
      if (pid === this.hostPid) {
        if (this.sent.get(pid) !== json) { this.sent.set(pid, json); this.onView(v); }
        continue;
      }
      if (!this.online(pid)) { this.sent.delete(pid); continue; }
      if (this.sent.get(pid) === json) continue;
      if (this.net.send(pid, { t: 'view', v, now: Date.now() })) this.sent.set(pid, json);
    }
  }

  /** Where to go if the host disappears, and who can take over (the backup phone). */
  handoffFor(pid) {
    const bp = this.backupPid();
    if (!this.backupPin || !bp) return null;
    return { pin: this.backupPin, name: this.players.find((p) => p.pid === bp)?.name || '', me: pid === bp };
  }

  viewFor(pid) {
    const isHost = pid === this.hostPid;
    const tv = this.tvs.has(pid);
    const seat = tv ? null : this.seatOf.get(pid) || null;
    const playing = this.stage !== 'lobby' && this.rt;
    const base = {
      stage: this.stage,
      game: this.engine.id,
      pin: this.pin,
      host: isHost,
      app: VERSION,
      tv,
      tvs: this.tvOnline().length,
      players: this.players.map((p) => ({
        name: p.name, online: this.online(p.pid), isHost: p.pid === this.hostPid, me: p.pid === pid,
        seat: this.seatOf.get(p.pid) || null, out: this.stage === 'lobby' && !this.hostPlays && p.pid === this.hostPid,
        off: playing && isHost ? this.offlineFor(p.pid) : 0,
        old: isHost && p.app != null && compareVersion(p.app) === 'theirs', // tell the host whose phone needs a reload
      })),
      endless: !!this.engine.endless, finish: (this.rt?.canCut && this.engine.finish) || null,
      totals: this.stage === 'play' ? null : this.leaderboard(),
      awards: this.stage === 'play' ? null : this.awards,
      flags: { autoSkip: this.autoSkip, rotate: this.rotate, tvVoice: this.tvVoice },
      played: isHost && !tv ? { ...this.played } : null,
      behind: isHost && this.players.some((p) => compareVersion(p.app ?? VERSION) === 'old'), // this host phone is the old one
      handoff: this.handoffFor(pid),
      tookOverFrom: isHost ? this.tookOverFrom : null,
      music: tv && this.tvVoice ? this.speech.voice?.() || null : null, // the big screen plays the music when it narrates
    };
    if (this.stage === 'lobby') {
      const res = this.check();
      const words = this.usesWords() ? { count: this.words.length, list: isHost ? this.words : null } : null;
      return { ...base, hostPlays: this.hostPlays, setup: this.setup, check: res, words };
    }
    const rt = this.rt;
    const priv = seat ? rt.priv.get(seat) : null;
    return {
      ...base,
      seat,
      paused: rt.paused,
      resumed: !!this.resumed && rt.paused,
      rotated: !!this.rotated,
      pub: rt.pub,
      wantsFinish: rt.wantsFinish,
      gid: this.game?.id || null, // tells the phones apart one game from the next, for their records
      n: this.game?.names.length || 0,
      pts: seat && this.stage === 'end' ? rt.points[seat] || 0 : null,
      gone: seat ? rt.isGone(seat) : false,
      priv: priv ? { card: priv.card, notes: priv.notes, panel: priv.panel, outcome: priv.outcome, board: priv.board } : null,
    };
  }
}
