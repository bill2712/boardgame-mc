// The host phone: owns the room, the player list, the settings and the running game.
// It sends every phone its own view (public state + only that player's secrets).

import { tx } from '../util.js';
import { HostNet, randomPin } from './net.js';
import { RoomRuntime, ABORT } from './runtime.js';

const SAVE_KEY = 'bgmc-room-host';
const SAVE_HOURS = 6;

export function loadSavedRoom(gameId) {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (s && s.gameId === gameId && Date.now() - s.t < SAVE_HOURS * 3600e3) return s;
  } catch { /* ignore */ }
  return null;
}

export function forgetSavedRoom() {
  try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ }
}

export class RoomHost {
  /**
   * engine: room game (js/room/games/*). hostPid: this phone's player id.
   * speech: { speak(text), cancel(), narrate(textObj) }
   * onView(view): render this phone's own view. onRecord(result): save stats.
   */
  constructor({ engine, hostPid, hostName, speech, onView, onStatus = () => {}, onRecord = () => {}, scale = 1 }) {
    this.engine = engine;
    this.hostPid = hostPid;
    this.speech = speech;
    this.onView = onView;
    this.onStatus = onStatus;
    this.onRecord = onRecord;
    this.scale = scale;
    this.pin = null;
    this.net = null;
    this.stage = 'lobby';
    this.hostPlays = true;
    this.players = [{ pid: hostPid, name: hostName || 'Host' }];
    this.setup = { roles: engine.defaults(1), opts: Object.fromEntries(engine.options.map((o) => [o.id, o.default])) };
    this.customRoles = false;
    this.rt = null;
    this.seatOf = new Map();
    this.sent = new Map();
    this.flushTimer = null;
    this.closed = false;
    this.totals = {}; // pid → { games, wins, pts } over every game played in this room
  }

  // ---------- room lifecycle ----------
  async open(saved) {
    if (saved) {
      this.players = saved.players.filter((p) => p && typeof p.pid === 'string');
      if (!this.players.some((p) => p.pid === this.hostPid)) this.players.unshift({ pid: this.hostPid, name: this.players[0]?.name || 'Host' });
      this.hostPlays = saved.hostPlays !== false;
      if (saved.setup) this.setup = { roles: { ...this.setup.roles, ...saved.setup.roles }, opts: { ...this.setup.opts, ...saved.setup.opts } };
      this.customRoles = !!saved.customRoles;
      if (saved.totals && typeof saved.totals === 'object') this.totals = saved.totals;
    }
    this.fitRoles();
    // Reopening after a reload: the old registration can linger for up to a minute, so keep trying the same PIN.
    const deadline = Date.now() + (saved ? 70000 : 0);
    let pin = saved?.pin || randomPin();
    for (let attempt = 0; ; attempt++) {
      this.onStatus(saved && pin === saved.pin ? 'restoring' : 'opening', pin);
      const net = new HostNet(pin, {
        onMessage: (pid, msg) => this.onMessage(pid, msg),
        onLeave: () => this.push(),
        onStatus: (st, d) => this.onStatus(st, d),
      });
      try {
        await net.open();
        if (this.closed) { net.close(); return; }
        this.net = net;
        this.pin = pin;
        break;
      } catch (e) {
        if (this.closed) return;
        if (e !== 'unavailable-id') { this.onStatus('error', e); throw e; }
        if (saved && pin === saved.pin && Date.now() < deadline) { await new Promise((r) => setTimeout(r, 4000)); continue; }
        if (attempt > 8) { this.onStatus('error', e); throw e; }
        pin = randomPin();
      }
    }
    this.save();
    this.push();
  }

  close() {
    this.closed = true;
    this.rt?.abort();
    clearTimeout(this.flushTimer);
    for (const p of this.players) if (p.pid !== this.hostPid) this.net?.send(p.pid, { t: 'view', v: { stage: 'closed' } });
    setTimeout(() => this.net?.close(), 300);
  }

  save() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        gameId: this.engine.id, pin: this.pin, t: Date.now(), hostPlays: this.hostPlays,
        players: this.players.map(({ pid, name }) => ({ pid, name })), setup: this.setup, customRoles: this.customRoles, totals: this.totals,
      }));
    } catch { /* ignore */ }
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
    let p = this.players.find((x) => x.pid === pid);
    if (msg.t === 'hello') {
      if (!p) {
        p = { pid, name: this.uniqueName(msg.name, pid) };
        this.players.push(p);
        if (this.stage === 'lobby') this.fitRoles();
      } else if (this.stage === 'lobby' && msg.name) {
        p.name = this.uniqueName(msg.name, pid);
      }
      this.sent.delete(pid); // always send a full view after (re)connecting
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
      if (this.stage === 'lobby') this.removePlayer(pid);
    } else if (msg.t === 'act') {
      this.act(pid, msg.a, msg.data);
    }
  }

  removePlayer(pid) {
    if (pid === this.hostPid || this.stage !== 'lobby') return;
    this.net?.send(pid, { t: 'view', v: { stage: 'removed' } });
    this.players = this.players.filter((p) => p.pid !== pid);
    this.sent.delete(pid);
    setTimeout(() => this.net?.drop(pid), 300);
    this.fitRoles();
    this.save();
    this.push();
  }

  // ---------- settings (host only) ----------
  setHostPlays(v) { this.hostPlays = !!v; this.fitRoles(); this.save(); this.push(); }
  setHostName(name) { const p = this.players.find((x) => x.pid === this.hostPid); p.name = this.uniqueName(name, this.hostPid); this.save(); this.push(); }
  setOption(id, v) { this.setup.opts[id] = v; this.save(); this.push(); }
  setRole(id, v) { this.setup.roles[id] = v; this.customRoles = true; this.save(); this.push(); }
  resetRoles() { this.customRoles = false; this.fitRoles(); this.save(); this.push(); }

  /** Keep the default card mix in step with the player count until the host edits it. */
  fitRoles() {
    const n = this.seated().length;
    if (!this.engine.roles.length) return;
    if (this.customRoles && this.engine.check(this.setup, n).errors.length === 0) return;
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

  async startGame() {
    if (this.stage === 'play' || this.check().errors.length) return false;
    const seated = this.seated();
    this.seatOf = new Map(seated.map((p, i) => [p.pid, i + 1]));
    const rt = new RoomRuntime({
      seats: seated.map((p, i) => ({ seat: i + 1, name: p.name })),
      speak: this.speech.speak, cancelSpeech: this.speech.cancel, narrate: this.speech.narrate, gap: this.speech.gap,
      onChange: () => this.push(), scale: this.scale,
    });
    this.rt = rt;
    this.stage = 'play';
    this.save();
    this.push();
    try {
      await this.engine.run(rt, structuredClone(this.setup));
    } catch (e) {
      if (e === ABORT) return false;
      console.error(e);
      rt.pub.caption = tx(`出錯了：${e.message || e}`, `Something went wrong: ${e.message || e}`);
    }
    if (this.rt !== rt || this.closed) return false;
    this.stage = 'end';
    this.addTotals(rt);
    this.save();
    this.onRecord(rt.result);
    this.push();
    return true;
  }

  /** Back to the lobby (also ends a game in progress). */
  toLobby() {
    this.rt?.abort();
    this.speech.cancel();
    this.rt = null;
    this.seatOf = new Map();
    this.stage = 'lobby';
    this.fitRoles();
    this.save();
    this.push();
  }

  /** Endless games: finish after the current round and show the final scores. */
  finish() { this.rt?.finish(); }

  addTotals(rt) {
    for (const [pid, seat] of this.seatOf) {
      const t = this.totals[pid] || (this.totals[pid] = { games: 0, wins: 0, pts: 0 });
      t.games++;
      if (rt.priv.get(seat)?.outcome === 'win') t.wins++;
      t.pts += rt.points[seat] || 0;
    }
  }

  /** The room leaderboard: players who played at least one game, best first. */
  leaderboard() {
    return this.players.filter((p) => this.totals[p.pid]?.games)
      .map((p) => ({ name: p.name, ...this.totals[p.pid] }))
      .sort((a, b) => b.wins - a.wins || b.pts - a.pts || a.games - b.games);
  }

  pause() { this.rt?.pause(); }
  resume() { this.rt?.resume(); }
  skip() { this.rt?.skip(); }
  repeat() { this.rt?.repeat(); }

  // ---------- views ----------
  /** Coalesce the many small changes of a step into one send per phone. */
  push() {
    if (this.flushTimer || this.closed) return;
    this.flushTimer = setTimeout(() => { this.flushTimer = null; this.flush(); }, 30);
  }

  flush() {
    for (const p of this.players) {
      const v = this.viewFor(p.pid);
      const json = JSON.stringify(v);
      if (p.pid === this.hostPid) {
        if (this.sent.get(p.pid) !== json) { this.sent.set(p.pid, json); this.onView(v); }
        continue;
      }
      if (!this.online(p.pid)) { this.sent.delete(p.pid); continue; }
      if (this.sent.get(p.pid) === json) continue;
      if (this.net.send(p.pid, { t: 'view', v, now: Date.now() })) this.sent.set(p.pid, json);
    }
  }

  viewFor(pid) {
    const seat = this.seatOf.get(pid) || null;
    const base = {
      stage: this.stage,
      game: this.engine.id,
      pin: this.pin,
      host: pid === this.hostPid,
      players: this.players.map((p) => ({
        name: p.name, online: this.online(p.pid), isHost: p.pid === this.hostPid, me: p.pid === pid,
        seat: this.seatOf.get(p.pid) || null, out: this.stage === 'lobby' && !this.hostPlays && p.pid === this.hostPid,
      })),
      endless: !!this.engine.endless,
      totals: this.stage === 'play' ? null : this.leaderboard(),
    };
    if (this.stage === 'lobby') {
      const res = this.check();
      return { ...base, hostPlays: this.hostPlays, setup: this.setup, check: res };
    }
    const rt = this.rt;
    const priv = seat ? rt.priv.get(seat) : null;
    return {
      ...base,
      seat,
      paused: rt.paused,
      pub: rt.pub,
      wantsFinish: rt.wantsFinish,
      priv: priv ? { card: priv.card, notes: priv.notes, panel: priv.panel, outcome: priv.outcome, board: priv.board } : null,
    };
  }
}
