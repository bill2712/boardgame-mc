// Every room game, start to finish, while phones go dark. The real host and game scripts run with
// computer players on a virtual clock, so half an hour of play takes a moment. Checked for every
// countdown: it runs its full length unless everyone answered, and never longer.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// ----- a virtual clock (set before the app's modules load) -----
const tick0 = setImmediate;
let now = 1_800_000_000_000;
let ids = 0;
const due = new Map();
Date.now = () => now;
globalThis.setTimeout = (fn, ms = 0) => { due.set(++ids, { at: now + Math.max(0, Math.ceil(ms)), fn }); return ids; };
globalThis.setInterval = (fn, ms) => { due.set(++ids, { at: now + ms, fn, every: ms }); return ids; };
globalThis.clearTimeout = globalThis.clearInterval = (id) => { due.delete(id); };
async function tick() {
  await new Promise((r) => tick0(r)); // let promises settle first
  let id = null;
  for (const [k, e] of due) if (id === null || e.at < due.get(id).at) id = k;
  if (id === null) throw new Error('nothing left to wait for: the game is stuck');
  const e = due.get(id);
  now = Math.max(now, e.at);
  if (e.every) e.at = now + e.every; else due.delete(id);
  e.fn();
}

const { RoomHost } = await import('../js/room/host.js');
const { RoomRuntime } = await import('../js/room/runtime.js');
const { ROOM_GAMES } = await import('../js/room/games/index.js');
const { Bot } = await import('../js/room/demo.js');

let timers = [];
let dark = 0; // seconds the host phone has slept
const realTimer = RoomRuntime.prototype.timer;
RoomRuntime.prototype.timer = async function (sec, o = {}) {
  let answered = false;
  const t0 = now;
  const d0 = dark;
  await realTimer.call(this, sec, { ...o, until: () => { const r = !!o.until?.(); answered ||= r; return r; } });
  timers.push({ label: o.label?.zh, sec, took: (now - t0) / 1000, answered, talk: !!o.talk, dark: dark - d0 });
};

/** Play one game with n people (or as near as it allows). locks(i) → [[off, on], …] in seconds. */
async function playRoom(engine, { n: want = 5, locks = () => [], hostDark = [] }) {
  due.clear();
  timers = [];
  dark = 0;
  const n = Math.max(engine.min, Math.min(engine.max, want));
  const online = new Set();
  const asleep = new Set();
  const bots = new Map();
  let host;
  let ev;
  const net = {
    async open() {}, isOnline: (p) => online.has(p), drop: (p) => online.delete(p), close() {},
    send: (p, m) => { if (!online.has(p)) return false; if (m.t === 'view' && !asleep.has(p)) bots.get(p)?.see(m.v); return true; },
  };
  const phones = { pace: 1, onMessage: (p, m) => { if (p === 'h') host.act('h', m.a, m.data); else if (!asleep.has(p)) ev.onMessage(p, m); } };
  let stop = () => {};
  host = new RoomHost({
    engine, hostPid: 'h', hostName: 'H', persist: false, makeNet: (pin, e) => { ev = e; return net; }, onView: (v) => bots.get('h').see(v),
    speech: { speak: (t) => new Promise((r) => { const id = setTimeout(r, 600 + String(t).length * 270); stop = () => { clearTimeout(id); r(); }; }), cancel: () => stop(), narrate: (x) => x?.zh ?? '', gap: () => 1 },
  });
  bots.set('h', new Bot('h', phones));
  await host.open(null);
  for (let i = 1; i < n; i++) {
    const p = `p${i}`;
    bots.set(p, new Bot(p, phones));
    online.add(p);
    ev.onMessage(p, { t: 'hello', name: p });
    for (const [off, on] of locks(i)) {
      setTimeout(() => { asleep.add(p); bots.get(p).stop(); }, off * 1000);
      if (on - off > 10) setTimeout(() => { online.delete(p); ev.onLeave(p); }, (off + 10) * 1000); // silent for 10 s
      setTimeout(() => { asleep.delete(p); online.add(p); ev.onMessage(p, { t: 'hello' }); }, on * 1000);
    }
  }
  const errors = [];
  const log = console.error;
  console.error = (...a) => errors.push(a.join(' '));
  let over = false;
  const t0 = now;
  const naps = [...hostDark];
  try {
    host.startGame().then((ok) => { over = true; assert.ok(ok); });
    while (!over) {
      if (engine.endless && (host.rt?.pub.round || 0) >= 3) host.finish();
      if (naps.length && now - t0 >= naps[0][0] * 1000) { const [, len] = naps.shift(); now += len * 1000; dark += len; }
      assert.ok(now - t0 < 90 * 60_000, `${engine.id} is still going after 90 minutes: ${host.rt?.pub.caption?.zh}`);
      await tick();
    }
  } finally { console.error = log; }
  assert.deepEqual(errors, []);
  assert.equal(host.stage, 'end');
  for (const t of timers) {
    const what = `${engine.id} 「${t.label}」 ${JSON.stringify(t)}`;
    // Talking goes on while the host phone is dark; any other countdown waits for it.
    const ran = t.talk ? t.took : t.took - t.dark;
    if (!t.answered) assert.ok(ran >= t.sec - 1, `ended early: ${what}`);
    assert.ok(ran <= t.sec + 1 + (t.talk ? t.dark : 0), `ran too long: ${what}`);
  }
}

const every = (from, off, on) => { const out = []; for (let t = from; t < 5400; t += off + on) out.push([t, t + off]); return out; };
for (const engine of Object.values(ROOM_GAMES)) {
  test(`${engine.id}: dark phones neither stop the game nor bend its clock`, async () => {
    await playRoom(engine, { locks: (i) => (i === 1 ? every(12, 25, 20) : []) });      // one player keeps locking their phone
    await playRoom(engine, { locks: (i) => every(10 + i, 40, 15) });                    // everybody does
    await playRoom(engine, { hostDark: [[25, 60], [150, 60], [320, 60], [500, 45]] });  // the host's own phone
  });
  test(`${engine.id}: ten players, half of them with dark phones`, async () => {
    await playRoom(engine, { n: 10, locks: (i) => (i % 2 ? every(8 + 3 * i, 30, 25) : []) });
  });
}
