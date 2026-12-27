// The game script runtime that runs on the host phone in a room.
// It holds what every phone should see (public state) and what only one seat sees
// (card, notes, current panel). It never touches the DOM, so it also runs in Node tests.

import { tx, joinNames, sleep as realSleep } from '../util.js';
import { makeRecent } from '../recent.js';

export const ABORT = Symbol('room-abort');
export const STOP = Symbol('room-dry-run-stop');
const STALL_MS = 3000; // a tick this late means the phone was asleep, not just busy

/**
 * Everything that steers a game from outside (taps, skips, "finish", players who left) is logged
 * against the number of the waiting step it arrived in. With the same random seed, running the
 * script again and feeding the log back step by step rebuilds the exact same game. The host uses
 * this to carry on after the page reloads.
 */
export const actionable = (p) => !!p && p.tone !== 'done' && p.kind !== 'info' && p.id !== 'readyVote' && !(p.kind === 'card' && p.done);

const WARN = { 60: tx('剩餘一分鐘。', 'One minute left.'), 10: tx('剩餘十秒。', 'Ten seconds left.') };

export class RoomRuntime {
  /**
   * seats: [{ seat, name }] numbered from 1.
   * speak(text) → Promise that settles when the line is done; cancelSpeech() stops it.
   * onChange() is called (often) whenever anything visible changed.
   * scale shrinks every wait (tests use a tiny scale).
   */
  constructor({ seats, speak = async () => {}, cancelSpeech = () => {}, narrate = (x) => x?.zh ?? '', onChange = () => {}, scale = 1, sleep = realSleep, gap = () => 1, replay = null, stopWhen = null, onLog = () => {}, onStall = () => {}, used = [], onUse = () => {} }) {
    this.gap = gap; // shrinks the pause after each spoken line (faster narration)
    this.seats = seats;
    this.n = seats.length;
    this.speakFn = speak;
    this.cancelSpeech = cancelSpeech;
    this.narrate = narrate;
    this.onChange = onChange;
    this.scale = scale;
    this.sleep = sleep;
    this.pub = { caption: null, phase: null, timer: null, track: null, progress: null, reveal: null, board: null, scores: null, spotlight: null, out: null, round: null, gone: null };
    this.priv = new Map(seats.map((s) => [s.seat, { card: null, notes: [], panel: null, outcome: null, board: null }]));
    this.points = Object.fromEntries(seats.map((s) => [s.seat, 0]));
    this.wantsFinish = false;
    this.handler = null;
    this.paused = false;
    this.aborted = false;
    this.kickers = new Set();
    this.result = null;
    this.lastLine = null;
    this.gone = new Set();   // seats whose player left the game for good
    this.passed = new Set(); // seats skipped for their current question (offline)
    this.k = 0;              // number of waiting steps so far
    this.log = [];           // [k, type, ...args]
    this.nows = [];          // clock readings the script asked for
    this.onLog = onLog;
    this.onStall = onStall;  // (ms) this phone was asleep in the middle of a step
    this.untimed = false;    // waiting with no countdown
    this.recent = makeRecent(used, onUse); // words and questions drawn in earlier games
    this.stopWhen = stopWhen; // dry run: stop as soon as this is true
    // replay: { log, nows, k (the step to resume live at; Infinity = never), timerLeft }
    this.replay = replay ? { log: replay.log || [], nows: replay.nows || [], until: replay.k ?? Infinity, timerLeft: replay.timerLeft ?? null, paused: !!replay.paused, i: 0, ni: 0 } : null;
    this.resumeTimerLeft = null;
  }

  get replaying() { return !!this.replay; }

  /** The clock, as the script sees it (replayed from the log after a reload). */
  now() {
    const r = this.replay;
    const v = r && r.ni < r.nows.length ? r.nows[r.ni++] : Date.now();
    this.nows.push(v);
    return v;
  }

  record(type, ...args) {
    this.log.push([this.k, type, ...args]);
    this.onLog();
  }

  /** Start a waiting step. In a replay, feed it its logged events and say whether to skip the wait. */
  step() {
    if (this.aborted) throw ABORT;
    this.k++;
    if (this.stopWhen?.()) throw STOP;
    const r = this.replay;
    if (!r) return { fast: false, skipped: false };
    let skipped = false;
    while (r.i < r.log.length && r.log[r.i][0] <= this.k) {
      const e = r.log[r.i++];
      this.log.push(e);
      if (this.apply(e)) skipped = true;
    }
    if (this.k < r.until) return { fast: true, skipped };
    // Caught up: from here on the game runs live again.
    this.replay = null;
    this.resumeTimerLeft = r.timerLeft;
    if (r.paused) this.paused = true; // wait for the host to tap "Resume" (speech needs a tap on iOS)
    this.onChange();
    return { fast: false, skipped };
  }

  /** Apply one logged event. Returns true for a skip. */
  apply([, type, ...a]) {
    if (type === 'a') this.runHandler(a[0], a[1], a[2]);
    else if (type === 's') return true;
    else if (type === 'f') this.wantsFinish = true;
    else if (type === 'p') this.passed.add(a[0]);
    else if (type === 'b') this.passed.delete(a[0]);
    else if (type === 'g') { this.gone.add(a[0]); this.pub.gone = [...this.gone]; }
    return false;
  }

  runHandler(seat, a, data) {
    if (!this.handler || !this.priv.has(seat)) return;
    try { this.handler(seat, a, data || {}); } catch (e) { console.error(e); }
  }

  // ---------- players who are offline or left ----------
  /** Skip this seat for its current question (it is offline). */
  passSeat(seat) {
    if (this.aborted || this.replay || this.passed.has(seat) || !this.priv.has(seat)) return;
    this.record('p', seat);
    this.passed.add(seat);
    this.changed();
    this.kick('poke');
  }

  /** The player is back: if their question is still open, wait for the answer again. */
  unpassSeat(seat) {
    if (this.aborted || this.replay || !this.passed.has(seat)) return;
    this.record('b', seat);
    this.passed.delete(seat);
    this.changed();
  }

  /** The player left: never wait for this seat again. */
  removeSeat(seat) {
    if (this.aborted || this.replay || this.gone.has(seat) || !this.priv.has(seat)) return;
    this.record('g', seat);
    this.gone.add(seat);
    this.pub.gone = [...this.gone];
    this.changed();
    this.kick('poke');
  }

  isGone(seat) { return this.gone.has(seat); }
  absent(seat) { return this.gone.has(seat) || this.passed.has(seat); }
  /** Seats the game is waiting on right now (an unanswered panel). */
  waitingOn() { return this.range().filter((s) => actionable(this.priv.get(s).panel)); }
  /** True when every seat we wait for is away: no point waiting any longer. */
  onlyAbsentLeft() {
    const w = this.waitingOn();
    return w.length > 0 && w.every((s) => this.absent(s));
  }
  /** True when every seat we wait for has left the game for good. */
  onlyGoneLeft() {
    const w = this.waitingOn();
    return w.length > 0 && w.every((s) => this.gone.has(s));
  }

  // ---------- helpers for game scripts ----------
  /** Draw a word, topic or question, preferring ones not seen in recent games. */
  draw(list) { return this.recent.draw(list); }
  /** next() that goes through a whole list that way. */
  deck(list) { return this.recent.deck(list); }
  range() { return this.seats.map((s) => s.seat); }
  name(seat) { return this.seats.find((s) => s.seat === seat)?.name || `#${seat}`; }
  /** Bilingual list of names: "阿明、小美和Ken" / "阿明, 小美 and Ken". */
  names(list) { return list.length ? joinNames(list.map((s) => tx(this.name(s), this.name(s)))) : tx('—', '—'); }
  changed() { if (!this.replay) this.onChange(); }

  // ---------- public state ----------
  phase(title, opts = {}) { this.pub.phase = { title, night: !!opts.night, ...(opts.tint ? { tint: opts.tint } : {}) }; this.changed(); }
  track(steps, current) { this.pub.track = steps ? { steps, current } : null; this.changed(); }
  progress(p) { this.pub.progress = p; this.changed(); }
  reveal(r) { this.pub.reveal = r; this.changed(); }
  setResult(team) { this.result = team; }
  /** A public board (or a list of boards): quest track, word grid, canvas … */
  board(b) { this.pub.board = b ?? null; this.changed(); }
  /** Highlight seats in the player strip (current speaker, leader …). */
  spotlight(list) { this.pub.spotlight = list?.length ? [...list] : null; this.changed(); }
  /** Seats that are out of the game (dead, eliminated). */
  setOut(list) { this.pub.out = list?.length ? [...list] : null; this.changed(); }
  isOut(seat) { return !!this.pub.out?.includes(seat); }
  alive() { return this.range().filter((s) => !this.isOut(s) && !this.gone.has(s)); }
  setRound(n) { this.pub.round = n; this.changed(); }

  // ---------- points (scoring games and the room leaderboard) ----------
  addPoints(seat, pts) { this.points[seat] = (this.points[seat] || 0) + pts; this.showScores(); }
  showScores(on = true) { this.pub.scores = on ? { ...this.points } : null; this.changed(); }
  /** Seats with the most points. */
  leaders() {
    const max = Math.max(...Object.values(this.points));
    return this.range().filter((s) => this.points[s] === max);
  }
  /** The host tapped "finish": endless games end after the current round (the host can still skip). */
  finish() {
    if (this.wantsFinish || this.aborted) return;
    if (!this.replay) this.record('f');
    this.wantsFinish = true;
    this.changed();
  }

  // ---------- private state ----------
  card(seat, card) { this.priv.get(seat).card = card; this.changed(); }
  note(seat, text) { this.priv.get(seat).notes.push(text); this.changed(); }
  panel(seat, p) { const v = this.priv.get(seat); v.panel = p || null; v.panelAt = Date.now(); this.passed.delete(seat); this.changed(); }
  panels(fn) {
    for (const s of this.range()) { const v = this.priv.get(s); v.panel = fn(s) || null; v.panelAt = Date.now(); }
    this.passed.clear();
    this.changed();
  }
  clearPanels() { this.panels(() => null); }
  outcome(seat, o) { this.priv.get(seat).outcome = o; this.changed(); }
  /** A board only this seat sees (replaces the public one on their phone). */
  privBoard(seat, b) { this.priv.get(seat).board = b ?? null; this.changed(); }

  /** fn(seat, action, data) handles taps from the phones until replaced. */
  handle(fn) { this.handler = fn; }

  /** Called by the host when a phone sends an action. */
  action(seat, a, data) {
    if (this.aborted || this.replay || !this.handler || !this.priv.has(seat)) return;
    this.record('a', seat, a, data || {});
    this.runHandler(seat, a, data);
    this.changed();
    this.kick('poke');
  }

  // ---------- flow control (host buttons) ----------
  kick(reason) {
    const ks = [...this.kickers];
    this.kickers.clear();
    ks.forEach((k) => k(reason));
  }

  async raceKick(promise) {
    let resolve;
    const kicked = new Promise((r) => { resolve = r; });
    this.kickers.add(resolve);
    try { return await Promise.race([promise, kicked]); } finally { this.kickers.delete(resolve); }
  }

  pause() { if (this.paused || this.aborted) return; this.paused = true; this.cancelSpeech(); this.kick('pause'); this.changed(); }
  resume() { if (!this.paused) return; this.paused = false; this.kick('resume'); this.changed(); }
  skip() {
    if (this.paused || this.aborted || this.replay) return;
    this.record('s');
    this.cancelSpeech();
    this.kick('skip');
  }
  abort() { this.aborted = true; this.cancelSpeech(); this.kick('abort'); }

  async gate() {
    if (this.aborted) throw ABORT;
    if (this.replay) return;
    while (this.paused) {
      await this.raceKick(new Promise(() => {}));
      if (this.aborted) throw ABORT;
    }
  }

  /**
   * Time this phone was asleep since t0 (or its clock was changed), when only `planned` ms should
   * have passed. Browsers stop a page whose screen is off, so the first tick afterwards comes far too late.
   */
  stalled(t0, planned) {
    const lost = Date.now() - t0 - planned;
    if (Math.abs(lost) < STALL_MS) return 0;
    this.onStall(lost);
    return lost;
  }

  // ---------- timed steps ----------
  /** Show a line on every phone and speak it on the host. */
  async say(text, opts = {}) {
    // Count the step before any pause, so taps during a pause belong to this step (see step()).
    const st = this.step();
    this.resumeTimerLeft = null;
    this.pub.caption = text;
    this.lastLine = text;
    this.changed();
    if (st.fast || st.skipped) { await this.wait((opts.after ?? 0.4) * this.gap()); return; }
    await this.gate(); // a resumed game starts paused
    const speakNow = () => Promise.resolve(this.speakFn(this.narrate(text))).then(() => 'done');
    let line = speakNow();
    for (;;) {
      const r = await this.raceKick(line);
      if (this.aborted) throw ABORT;
      if (r === 'pause') { await this.gate(); line = speakNow(); continue; } // say it again after the pause
      if (r === 'poke') continue; // an action arrived mid-line: keep waiting for the same line
      break;
    }
    await this.wait((opts.after ?? 0.4) * this.gap());
  }

  /** Speak again (host "repeat" button). */
  repeat() {
    if (!this.lastLine || this.paused) return;
    this.cancelSpeech();
    this.speakFn(this.narrate(this.lastLine));
  }

  /** Pause-aware silent wait. */
  async wait(sec) {
    const st = this.step();
    this.resumeTimerLeft = null;
    if (st.fast || st.skipped) return;
    let remaining = sec * 1000 * this.scale;
    while (remaining > 0) {
      await this.gate();
      const t0 = Date.now();
      const nap = Math.min(250, remaining);
      const r = await this.raceKick(this.sleep(nap));
      if (this.aborted) throw ABORT;
      remaining -= Date.now() - t0 - this.stalled(t0, nap);
      if (r === 'skip') break;
    }
  }

  /**
   * A countdown every phone shows in sync (by the host clock). It ends early when until() is
   * true, the host skips, or everyone it waits for has left.
   * skipAbsent: also end early when they are only offline (a question that nobody here can
   * answer). Talking timers leave it off: a phone that locks while people talk must not cut
   * the time short.
   * talk: people are only talking, so the time runs on while the host's phone sleeps. Any other
   * countdown stops with the host's phone (nobody can answer it then) and goes on when it wakes.
   */
  async timer(sec, { label = null, until = null, warn = false, skipAbsent = false, talk = false } = {}) {
    const st = this.step();
    if (st.fast || st.skipped) return;
    const total = sec * 1000 * this.scale;
    // Resuming after a reload: carry on with the time that was left.
    const resumeLeft = this.resumeTimerLeft;
    this.resumeTimerLeft = null;
    let endsAt = Date.now() + (resumeLeft != null ? Math.max(1000 * this.scale, Math.min(total, resumeLeft)) : total);
    const warned = new Set();
    const show = () => { this.pub.timer = { endsAt, total, label, talk }; this.changed(); };
    show();
    try {
      for (;;) {
        const remaining = endsAt - Date.now();
        if (remaining <= 0 || until?.() || (skipAbsent ? this.onlyAbsentLeft() : this.onlyGoneLeft())) break;
        if (this.paused) {
          this.pub.timer = { paused: true, remaining, total, label };
          this.changed();
          await this.gate();
          endsAt = Date.now() + remaining;
          show();
          continue;
        }
        const t0 = Date.now();
        const nap = Math.min(250, remaining);
        const r = await this.raceKick(this.sleep(nap));
        if (this.aborted) throw ABORT;
        const lost = this.stalled(t0, nap);
        if (lost && (!talk || lost < 0)) { endsAt += lost; show(); }
        if (r === 'skip') break;
        if (warn) {
          const left = Math.ceil((endsAt - Date.now()) / 1000 / this.scale);
          for (const at of [60, 10]) {
            if (left <= at && sec > at + 5 && !warned.has(at)) {
              warned.add(at);
              if (left > at - 5) this.speakFn(this.narrate(WARN[at])); // not after a jump past it
            }
          }
        }
      }
    } finally {
      this.pub.timer = null;
      this.changed();
    }
  }

  /** Wait with no time limit until until() is true or the host skips. */
  async waitFor(until) {
    const st = this.step();
    this.resumeTimerLeft = null;
    if (st.fast || st.skipped) return;
    this.untimed = true;
    try {
      while (!until() && !this.onlyAbsentLeft()) {
        await this.gate();
        const r = await this.raceKick(this.sleep(1000));
        if (this.aborted) throw ABORT;
        if (r === 'skip') break;
      }
    } finally { this.untimed = false; }
  }
}

/** A pick panel: tap items until one rule's count is met. Items are {id, label, sub, group}. */
export function pickPanel({ id, title, text = null, items, rules, confirm = null, none = null, selected = null }) {
  return { kind: 'pick', id, title, text, items, rules, confirm, none, selected };
}

export const infoPanel = (title, lines, tone = null) => ({ kind: 'info', title, lines: [].concat(lines), tone });
/** A text box. Sends { value }. */
/** Extra fields pass through: focus, again (stay open), skip (a button label), minValue/maxValue (numeric range). */
export const inputPanel = ({ id, title, text = null, placeholder = null, max = 30, button, numeric = false, ...more }) => ({ kind: 'input', id, title, text, placeholder, max, button, numeric, ...more });
/** A slider. Sends { value }. */
export const sliderPanel = ({ id, title, text = null, min = 0, max = 100, step = 1, value = null, left = null, right = null, button }) => ({ kind: 'slider', id, title, text, min, max, step, value, left, right, button });
export const buttonsPanel = (id, title, text, buttons) => ({ kind: 'buttons', id, title, text, buttons });

/** Validate picked ids against a pick panel's rules. Returns the matching group or null. */
export function checkPick(panel, picked) {
  if (!panel || panel.kind !== 'pick' || !Array.isArray(picked)) return null;
  if (!picked.length) return panel.none ? 'none' : null;
  if (new Set(picked).size !== picked.length) return null;
  const items = picked.map((x) => panel.items.find((i) => i.id === x));
  if (items.some((i) => !i || i.disabled)) return null;
  const group = items[0].group;
  if (items.some((i) => i.group !== group)) return null;
  const rule = panel.rules.find((r) => r.group === group);
  if (!rule) return null;
  const ok = rule.min != null ? picked.length >= rule.min && picked.length <= rule.count : picked.length === rule.count;
  return ok ? group : null;
}
