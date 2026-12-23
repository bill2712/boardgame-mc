// Phone-to-phone connection for rooms, using PeerJS (WebRTC data channels).
// The host phone registers the id "bgmc-r1-<PIN>" on the free PeerJS broker;
// other phones connect to that id. Game data then flows directly between phones.
// Add ?peer=localhost:9000 to the page URL to use a local PeerJS server (tests).

const PREFIX = 'bgmc-r1-';
const PING_MS = 3000;
const STALE_MS = 10000;
const SWEEP_MS = 2000;
const OPEN_MS = 20000; // ms to wait for the connection server when a room opens

// PeerJS refuses a JSON message of 16300 bytes or more ("message-too-big") and the
// connection is left half dead. Bigger messages (a long game's backup, a big view) go
// out in parts and are joined again on arrival. A Chinese character takes 3 bytes.
const PART_BYTES = 15000;
const PART_CHARS = 2400; // even 6-byte escapes stay under the limit
const MAX_PARTS = 400;   // about 1 MB
const enc = new TextEncoder();

/** The message itself, or its parts when it is too big for one data channel message. */
export function toParts(msg) {
  const s = JSON.stringify(msg);
  if (s.length * 3 < PART_BYTES || enc.encode(s).length < PART_BYTES) return [msg];
  const id = Math.random().toString(36).slice(2, 10);
  const cuts = [];
  for (let i = 0; i < s.length;) {
    let j = Math.min(s.length, i + PART_CHARS);
    const c = s.charCodeAt(j - 1);
    if (j < s.length && c >= 0xd800 && c <= 0xdbff) j--; // never split an emoji in two
    cuts.push(s.slice(i, j));
    i = j;
  }
  return cuts.map((part, i) => ({ t: 'part', id, i, n: cuts.length, s: part }));
}

/** Joins parts back into the message. take() returns a whole message, or null while parts are missing. */
export class Joiner {
  constructor() { this.open = new Map(); }
  take(msg) {
    if (msg.t !== 'part') return msg;
    const { id, i, n, s } = msg;
    if (typeof id !== 'string' || typeof s !== 'string' || !Number.isInteger(n) || n < 1 || n > MAX_PARTS || !Number.isInteger(i) || i < 0 || i >= n) return null;
    let b = this.open.get(id);
    if (!b) {
      if (this.open.size >= 8) this.open.delete(this.open.keys().next().value); // forget the oldest unfinished one
      b = { n, got: new Array(n), count: 0 };
      this.open.set(id, b);
    }
    if (b.n !== n || b.got[i] !== undefined) return null;
    b.got[i] = s;
    if (++b.count < n) return null;
    this.open.delete(id);
    try {
      const whole = JSON.parse(b.got.join(''));
      return whole && typeof whole === 'object' && whole.t !== 'part' ? whole : null;
    } catch { return null; }
  }
}

/** Send through a PeerJS connection, in parts when needed. */
function sendOn(conn, msg) {
  if (!conn?.open) return false;
  try {
    for (const m of toParts(msg)) conn.send(m);
    return true;
  } catch { return false; }
}

let loading = null;

/** Load the PeerJS script once, only when a room is used. */
export function loadPeer() {
  if (window.Peer) return Promise.resolve(window.Peer);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'js/vendor/peerjs.min.js';
    s.onload = () => resolve(window.Peer);
    s.onerror = () => { loading = null; reject(new Error('peerjs-load')); };
    document.head.append(s);
  });
  return loading;
}

// Relay (TURN) servers let phones on mobile data reach each other when a direct link is
// blocked by the carrier. A small Cloudflare Worker hands out short-lived TURN logins.
export const TURN_URL = 'https://bgmc-turn.bill27122002.workers.dev/';
export const STUN = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
const ICE_KEY = 'bgmc-ice';
const ICE_TTL = 60 * 60 * 1000; // logins from the Worker last longer than this
let iceMemo = null;

const goodIce = (list) => Array.isArray(list) && list.length > 0 && list.every((s) => s && (typeof s.urls === 'string' || Array.isArray(s.urls)));

/**
 * ICE servers: TURN + STUN from the Worker (cached for an hour), or just STUN if it does
 * not answer within a few seconds. Never throws.
 */
export async function iceServers({ fetchFn = globalThis.fetch, store = globalThis.sessionStorage, now = Date.now(), timeout = 4000 } = {}) {
  if (iceMemo && iceMemo.until > now) return iceMemo.servers;
  try {
    const saved = JSON.parse(store?.getItem(ICE_KEY) || 'null');
    if (saved && saved.until > now && goodIce(saved.servers)) { iceMemo = saved; return saved.servers; }
  } catch { /* no storage */ }
  try {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = setTimeout(() => ctl?.abort(), timeout);
    const res = await Promise.race([
      fetchFn(TURN_URL, { signal: ctl?.signal, cache: 'no-store' }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeout)),
    ]);
    clearTimeout(timer);
    const body = res.ok ? await res.json() : null;
    if (!goodIce(body?.iceServers)) throw new Error('bad answer');
    iceMemo = { servers: body.iceServers, until: now + ICE_TTL };
    try { store?.setItem(ICE_KEY, JSON.stringify(iceMemo)); } catch { /* full or blocked */ }
    return iceMemo.servers;
  } catch {
    return STUN;
  }
}

/** Forget cached ICE servers (tests). */
export function resetIce() { iceMemo = null; }

async function peerOptions() {
  const local = new URLSearchParams(location.search).get('peer');
  if (local) {
    const [host, port] = local.split(':');
    return { debug: 0, host, port: Number(port) || 9000, path: '/', secure: false, config: { iceServers: [] } };
  }
  return { debug: 0, config: { iceServers: await iceServers() } };
}

export const randomPin = () => String(Math.floor(1000 + Math.random() * 9000));
export const validPin = (p) => /^\d{4}$/.test(String(p || ''));

/**
 * Host side. Each phone says hello with its player id (pid); messages are routed by pid.
 * events: onMessage(pid, msg), onLeave(pid), onStatus(state, detail)
 */
export class HostNet {
  constructor(pin, events) {
    this.pin = pin;
    this.ev = events;
    this.conns = new Map(); // pid -> DataConnection
    this.seen = new Map();  // pid -> last message time
    this.peer = null;
    this.closed = false;
    this.sweptAt = 0;
  }

  /** Resolves once the PIN is registered; rejects with the PeerJS error type (e.g. 'unavailable-id'). */
  async open() {
    const Peer = await loadPeer();
    const opts = await peerOptions();
    await new Promise((resolve, reject) => {
      let opened = false;
      const peer = new Peer(PREFIX + this.pin, opts);
      this.peer = peer;
      // A server that never answers must not leave the host looking at a spinner for ever.
      const late = setTimeout(() => { if (!opened) { try { peer.destroy(); } catch { /* ignore */ } reject('timeout'); } }, OPEN_MS);
      peer.on('open', () => { opened = true; clearTimeout(late); this.ev.onStatus?.('online'); resolve(); });
      peer.on('connection', (conn) => this.accept(conn));
      peer.on('disconnected', () => {
        // Lost the broker only; open phone connections keep working. Re-register so new phones can join.
        this.ev.onStatus?.('broker-lost');
        setTimeout(() => { if (!this.closed && peer.disconnected && !peer.destroyed) { try { peer.reconnect(); } catch { /* retry later */ } } }, 1500);
      });
      peer.on('error', (e) => {
        if (!opened) { clearTimeout(late); try { peer.destroy(); } catch { /* ignore */ } reject(e.type || 'error'); return; }
        if (e.type === 'peer-unavailable') return; // nobody at the PIN probe() looked at
        this.ev.onStatus?.('error', e.type);
      });
    });
    this.sweeper = setInterval(() => this.sweep(), SWEEP_MS);
  }

  accept(conn) {
    const joiner = new Joiner();
    conn.on('data', (raw) => {
      if (!raw || typeof raw !== 'object') return;
      if (conn.pid) this.seen.set(conn.pid, Date.now());
      const msg = joiner.take(raw);
      if (!msg) return;
      if (msg.t === 'probe') { this.sendTo(conn, { t: 'probed', ok: !!this.ev.onProbe?.(msg.night) }); return; }
      if (msg.t === 'hello' && typeof msg.pid === 'string') {
        const old = this.conns.get(msg.pid);
        if (old && old !== conn) {
          // The same person in another tab: tell the first one to stop, or the two keep taking the seat from each other.
          if (msg.tab && old.tab && msg.tab !== old.tab) { this.sendTo(old, { t: 'moved' }); setTimeout(() => { try { old.close(); } catch { /* ignore */ } }, 500); }
          else { try { old.close(); } catch { /* ignore */ } }
        }
        conn.pid = msg.pid;
        conn.tab = msg.tab;
        this.conns.set(msg.pid, conn);
      }
      if (!conn.pid || this.conns.get(conn.pid) !== conn) return; // replaced by a newer link
      this.seen.set(conn.pid, Date.now());
      if (msg.t === 'ping') { this.sendTo(conn, { t: 'pong', c: msg.c, h: Date.now() }); return; }
      this.ev.onMessage(conn.pid, msg);
    });
    const gone = () => {
      if (conn.pid && this.conns.get(conn.pid) === conn) {
        this.conns.delete(conn.pid);
        this.ev.onLeave(conn.pid);
      }
    };
    conn.on('close', gone);
    // An error can leave the channel open but useless: close it so the phone reconnects.
    conn.on('error', () => { gone(); try { conn.close(); } catch { /* ignore */ } });
  }

  /** Phones that stopped pinging (screen locked, left the page) count as offline. */
  sweep() {
    const now = Date.now();
    const slept = this.sweptAt && now - this.sweptAt > SWEEP_MS + 4000;
    this.sweptAt = now;
    if (slept) {
      // This phone was asleep, so it heard nobody: give everyone a full round before judging them.
      for (const pid of this.conns.keys()) this.seen.set(pid, now);
      if (this.peer?.disconnected && !this.peer.destroyed) { try { this.peer.reconnect(); } catch { /* retried on 'disconnected' */ } }
      return;
    }
    for (const [pid, conn] of this.conns) {
      if (now - (this.seen.get(pid) || 0) > STALE_MS) {
        this.conns.delete(pid);
        try { conn.close(); } catch { /* ignore */ }
        this.ev.onLeave(pid);
      }
    }
  }

  isOnline(pid) { return this.conns.has(pid); }

  /** Is this same room (its night id) already open on another PIN? True when a backup phone took over. */
  probe(pin, night) {
    return new Promise((resolve) => {
      let conn = null;
      let timer = null;
      const end = (ok) => { clearTimeout(timer); resolve(ok); try { conn?.close(); } catch { /* ignore */ } };
      timer = setTimeout(() => end(false), 8000);
      try { conn = this.peer.connect(PREFIX + pin, { reliable: true, serialization: 'json' }); } catch { /* ignore */ }
      if (!conn) { end(false); return; }
      conn.on('open', () => sendOn(conn, { t: 'probe', night }));
      conn.on('data', (raw) => { if (raw?.t === 'probed') end(raw.ok === true); });
      conn.on('error', () => end(false));
    });
  }

  sendTo(conn, msg) { return sendOn(conn, msg); }

  send(pid, msg) { return this.sendTo(this.conns.get(pid), msg); }

  drop(pid) {
    const c = this.conns.get(pid);
    this.conns.delete(pid);
    try { c?.close(); } catch { /* ignore */ }
  }

  close() {
    this.closed = true;
    clearInterval(this.sweeper);
    for (const c of this.conns.values()) { try { c.close(); } catch { /* ignore */ } }
    this.conns.clear();
    try { this.peer?.destroy(); } catch { /* ignore */ }
  }
}

/**
 * Player side. Keeps reconnecting until closed: phones lock, Wi-Fi drops, the host reloads.
 * If the host gave a backup PIN (altPin), failed attempts alternate between the two, so the
 * phone follows a backup phone that took over the room.
 * events: onMessage(msg), onState('connecting' | 'online' | 'noroom' | 'offline' | 'failed' | 'moved' | 'myroom', detail), onPin(newPin)
 */
export class ClientNet {
  constructor(pin, pid, events) {
    this.pin = pin;
    this.pid = pid;
    this.ev = events;
    this.peer = null;
    this.conn = null;
    this.closed = false;
    this.lastHeard = 0;
    this.offset = 0;       // host clock minus our clock
    this.bestRtt = Infinity;
    this.hello = {};
    this.tab = Math.random().toString(36).slice(2, 10); // this page, as opposed to another tab of the same person
    this.retryTimer = null;
    this.altPin = null;   // the backup host's PIN, from the latest view
    this.useAlt = false;  // the next attempt dials altPin
    this.onVisible = () => { if (document.visibilityState === 'visible') this.checkNow(); };
  }

  async start(hello) {
    this.hello = hello;
    document.addEventListener('visibilitychange', this.onVisible);
    window.addEventListener('online', this.onVisible);
    this.pinger = setInterval(() => this.tick(), PING_MS);
    this.load();
  }

  /** The script can fail to load on a shaky network: keep trying, like everything else here. */
  async load() {
    try {
      await loadPeer();
    } catch {
      if (this.closed) return;
      this.ev.onState('offline', 'load');
      setTimeout(() => { if (!this.closed) this.load(); }, 2500);
      return;
    }
    this.newPeer();
  }

  /** The link to the host works. The connection server (needed only to find each other) may come and go meanwhile. */
  healthy() { return !!this.conn?.open && Date.now() - this.lastHeard <= STALE_MS; }

  async newPeer() {
    if (this.closed) return;
    try { this.peer?.destroy(); } catch { /* ignore */ }
    this.peer = null;
    this.ev.onState('connecting');
    const token = (this.peerToken = (this.peerToken || 0) + 1);
    const opts = await peerOptions();
    if (this.closed || token !== this.peerToken) return; // closed, or a newer attempt started
    const peer = new window.Peer(opts);
    this.peer = peer;
    peer.on('open', () => { if (this.peer === peer && !this.healthy()) this.dial(); });
    peer.on('disconnected', () => {
      if (this.closed || this.peer !== peer) return;
      setTimeout(() => { if (this.peer === peer && peer.disconnected && !peer.destroyed) { try { peer.reconnect(); } catch { if (!this.healthy()) this.newPeer(); } } }, this.healthy() ? 4000 : 1000);
    });
    peer.on('error', (e) => {
      if (this.closed || this.peer !== peer) return;
      // Lost the connection server only: the game goes on. A new peer would cut the working link.
      if (this.healthy()) return;
      if (e.type === 'peer-unavailable') { this.ev.onState('noroom'); this.flip(); this.retry(this.altPin ? 1500 : 3000); return; }
      if (e.type === 'browser-incompatible') { this.ev.onState('failed', e.type); return; }
      this.ev.onState('offline', e.type);
      this.retry(3000, true);
    });
  }

  dial() {
    if (this.closed || !this.peer || this.peer.destroyed) return;
    if (this.peer.disconnected) { try { this.peer.reconnect(); } catch { this.newPeer(); } return; }
    const target = this.useAlt && this.altPin ? this.altPin : this.pin;
    const conn = this.peer.connect(PREFIX + target, { reliable: true, serialization: 'json' });
    const joiner = new Joiner();
    this.pending = conn;
    const timeout = setTimeout(() => {
      if (this.pending !== conn) return; // a newer attempt took over
      this.pending = null;
      try { conn.close(); } catch { /* ignore */ }
      this.flip();
      this.retry(1000);
    }, 12000);
    conn.on('open', () => {
      clearTimeout(timeout);
      if (this.pending === conn) this.pending = null;
      if (this.closed) { conn.close(); return; }
      if (target !== this.pin) {
        // The backup phone is the host now: this is the room's PIN from here on.
        this.pin = target;
        this.altPin = null;
        this.useAlt = false;
        this.bestRtt = Infinity; // another phone's clock: measure the offset again
        this.offset = 0;
        this.ev.onPin?.(target);
      }
      this.conn = conn;
      this.lastHeard = Date.now();
      sendOn(conn, { t: 'hello', pid: this.pid, tab: this.tab, ...this.hello });
      this.ping();
      this.ev.onState('online');
    });
    conn.on('data', (raw) => {
      if (this.conn !== conn || !raw || typeof raw !== 'object') return;
      this.lastHeard = Date.now();
      const msg = joiner.take(raw);
      if (!msg) return;
      if (msg.t === 'pong') {
        const now = Date.now();
        const rtt = now - msg.c;
        // Keep the estimate from the quickest round trip: it has the least error.
        if (rtt <= this.bestRtt * 1.5 || rtt < 200) {
          this.bestRtt = Math.min(this.bestRtt, rtt);
          this.offset = msg.h - (msg.c + now) / 2;
        }
        return;
      }
      if (msg.t === 'moved') { this.close(); this.ev.onState(msg.host ? 'myroom' : 'moved'); return; }
      this.ev.onMessage(msg);
    });
    const lost = () => {
      clearTimeout(timeout);
      if (this.conn !== conn) return;
      this.conn = null;
      if (!this.closed) { this.ev.onState('offline'); this.retry(1500); }
    };
    conn.on('close', lost);
    conn.on('error', () => { lost(); try { conn.close(); } catch { /* ignore */ } });
  }

  /** Try the other PIN next time (when there is a backup PIN). */
  flip() { this.useAlt = !!this.altPin && !this.useAlt; }

  retry(ms, fresh = false) {
    if (this.closed) return;
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => { if (!this.healthy()) (fresh ? this.newPeer() : this.dial()); }, ms);
  }

  ping() { this.send({ t: 'ping', c: Date.now() }); }

  tick() {
    if (this.closed) return;
    if (this.conn) {
      if (Date.now() - this.lastHeard > STALE_MS) {
        // Silent connection (common after the screen was locked): start over.
        const c = this.conn;
        this.conn = null;
        try { c.close(); } catch { /* ignore */ }
        this.ev.onState('offline');
        this.retry(200, true);
        return;
      }
      this.ping();
    }
  }

  checkNow() {
    if (this.closed) return;
    if (this.conn && Date.now() - this.lastHeard < PING_MS * 2) { this.ping(); return; }
    this.retry(0, !this.peer || this.peer.destroyed || this.peer.disconnected);
  }

  /** Our clock converted to the host's clock. */
  hostNow() { return Date.now() + this.offset; }

  send(msg) { return sendOn(this.conn, msg); }

  close() {
    this.closed = true;
    clearInterval(this.pinger);
    clearTimeout(this.retryTimer);
    document.removeEventListener('visibilitychange', this.onVisible);
    window.removeEventListener('online', this.onVisible);
    try { this.conn?.close(); } catch { /* ignore */ }
    try { this.peer?.destroy(); } catch { /* ignore */ }
  }
}
