// The game script runtime that runs on the host phone in a room.
// It holds what every phone should see (public state) and what only one seat sees
// (card, notes, current panel). It never touches the DOM, so it also runs in Node tests.

import { tx, joinNames, sleep as realSleep } from '../util.js';

export const ABORT = Symbol('room-abort');

const WARN = { 60: tx('剩餘一分鐘。', 'One minute left.'), 10: tx('剩餘十秒。', 'Ten seconds left.') };

export class RoomRuntime {
  /**
   * seats: [{ seat, name }] numbered from 1.
   * speak(text) → Promise that settles when the line is done; cancelSpeech() stops it.
   * onChange() is called (often) whenever anything visible changed.
   * scale shrinks every wait (tests use a tiny scale).
   */
  constructor({ seats, speak = async () => {}, cancelSpeech = () => {}, narrate = (x) => x?.zh ?? '', onChange = () => {}, scale = 1, sleep = realSleep }) {
    this.seats = seats;
    this.n = seats.length;
    this.speakFn = speak;
    this.cancelSpeech = cancelSpeech;
    this.narrate = narrate;
    this.onChange = onChange;
    this.scale = scale;
    this.sleep = sleep;
    this.pub = { caption: null, phase: null, timer: null, track: null, progress: null, reveal: null };
    this.priv = new Map(seats.map((s) => [s.seat, { card: null, notes: [], panel: null, outcome: null }]));
    this.handler = null;
    this.paused = false;
    this.aborted = false;
    this.kickers = new Set();
    this.result = null;
    this.lastLine = null;
  }

  // ---------- helpers for game scripts ----------
  range() { return this.seats.map((s) => s.seat); }
  name(seat) { return this.seats.find((s) => s.seat === seat)?.name || `#${seat}`; }
  /** Bilingual list of names: "阿明、小美和Ken" / "阿明, 小美 and Ken". */
  names(list) { return joinNames(list.map((s) => tx(this.name(s), this.name(s)))); }
  changed() { this.onChange(); }

  // ---------- public state ----------
  phase(title, opts = {}) { this.pub.phase = { title, night: !!opts.night }; this.changed(); }
  track(steps, current) { this.pub.track = steps ? { steps, current } : null; this.changed(); }
  progress(p) { this.pub.progress = p; this.changed(); }
  reveal(r) { this.pub.reveal = r; this.changed(); }
  setResult(team) { this.result = team; }

  // ---------- private state ----------
  card(seat, card) { this.priv.get(seat).card = card; this.changed(); }
  note(seat, text) { this.priv.get(seat).notes.push(text); this.changed(); }
  panel(seat, p) { this.priv.get(seat).panel = p || null; this.changed(); }
  panels(fn) { for (const s of this.range()) this.priv.get(s).panel = fn(s) || null; this.changed(); }
  clearPanels() { this.panels(() => null); }
  outcome(seat, o) { this.priv.get(seat).outcome = o; this.changed(); }

  /** fn(seat, action, data) handles taps from the phones until replaced. */
  handle(fn) { this.handler = fn; }

  /** Called by the host when a phone sends an action. */
  action(seat, a, data) {
    if (this.aborted || !this.handler || !this.priv.has(seat)) return;
    try { this.handler(seat, a, data || {}); } catch (e) { console.error(e); }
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
  skip() { if (this.paused || this.aborted) return; this.cancelSpeech(); this.kick('skip'); }
  abort() { this.aborted = true; this.cancelSpeech(); this.kick('abort'); }

  async gate() {
    if (this.aborted) throw ABORT;
    while (this.paused) {
      await this.raceKick(new Promise(() => {}));
      if (this.aborted) throw ABORT;
    }
  }

  // ---------- timed steps ----------
  /** Show a line on every phone and speak it on the host. */
  async say(text, opts = {}) {
    await this.gate();
    this.pub.caption = text;
    this.lastLine = text;
    this.changed();
    const speakNow = () => Promise.resolve(this.speakFn(this.narrate(text))).then(() => 'done');
    let line = speakNow();
    for (;;) {
      const r = await this.raceKick(line);
      if (this.aborted) throw ABORT;
      if (r === 'pause') { await this.gate(); line = speakNow(); continue; } // say it again after the pause
      if (r === 'poke') continue; // an action arrived mid-line: keep waiting for the same line
      break;
    }
    await this.wait(opts.after ?? 0.4);
  }

  /** Speak again (host "repeat" button). */
  repeat() {
    if (!this.lastLine || this.paused) return;
    this.cancelSpeech();
    this.speakFn(this.narrate(this.lastLine));
  }

  /** Pause-aware silent wait. */
  async wait(sec) {
    let remaining = sec * 1000 * this.scale;
    while (remaining > 0) {
      await this.gate();
      const t0 = Date.now();
      const r = await this.raceKick(this.sleep(Math.min(250, remaining)));
      if (this.aborted) throw ABORT;
      remaining -= Date.now() - t0;
      if (r === 'skip') break;
    }
  }

  /**
   * A countdown every phone shows in sync (by the host clock).
   * Ends when time is up, the host skips, or until() becomes true after an action.
   */
  async timer(sec, { label = null, until = null, warn = false } = {}) {
    const total = sec * 1000 * this.scale;
    let endsAt = Date.now() + total;
    const warned = new Set();
    const show = () => { this.pub.timer = { endsAt, total, label }; this.changed(); };
    show();
    try {
      for (;;) {
        const remaining = endsAt - Date.now();
        if (remaining <= 0 || until?.()) break;
        if (this.paused) {
          this.pub.timer = { paused: true, remaining, total, label };
          this.changed();
          await this.gate();
          endsAt = Date.now() + remaining;
          show();
          continue;
        }
        const r = await this.raceKick(this.sleep(Math.min(250, remaining)));
        if (this.aborted) throw ABORT;
        if (r === 'skip') break;
        if (warn) {
          const left = Math.ceil((endsAt - Date.now()) / 1000 / this.scale);
          for (const at of [60, 10]) {
            if (left <= at && sec > at + 5 && !warned.has(at)) {
              warned.add(at);
              this.speakFn(this.narrate(WARN[at]));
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
    while (!until()) {
      await this.gate();
      const r = await this.raceKick(this.sleep(1000));
      if (this.aborted) throw ABORT;
      if (r === 'skip') break;
    }
  }
}

/** A pick panel: tap items until one rule's count is met. Items are {id, label, sub, group}. */
export function pickPanel({ id, title, text = null, items, rules, confirm = null, none = null, selected = null }) {
  return { kind: 'pick', id, title, text, items, rules, confirm, none, selected };
}

export const infoPanel = (title, lines, tone = null) => ({ kind: 'info', title, lines: [].concat(lines), tone });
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
