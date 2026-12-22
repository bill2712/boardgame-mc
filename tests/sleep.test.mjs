// Phones that go dark in the middle of a game: a player's, everyone's, and the host's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoomRuntime, buttonsPanel } from '../js/room/runtime.js';
import { RoomHost } from '../js/room/host.js';
import { HostNet } from '../js/room/net.js';
import { ROOM_GAMES } from '../js/room/games/index.js';
import { rollDice } from '../js/games/cheese-thief.js';
import { makeRecent } from '../js/recent.js';
import { tx } from '../js/util.js';

const seats = [1, 2, 3].map((seat) => ({ seat, name: `P${seat}` }));
const ask = () => buttonsPanel('q', tx('答', 'Answer'), null, [{ id: 'yes', label: tx('是', 'Yes') }]);

/** Run fn with a clock that only moves when the runtime sleeps; `dark` = [at, length] in ms. */
async function withClock(dark, fn) {
  const real = Date.now;
  let now = 1_000_000;
  const start = now;
  Date.now = () => now;
  let slept = false;
  const sleep = async (ms) => {
    now += Math.ceil(ms);
    if (dark && !slept && now - start >= dark[0]) { slept = true; now += dark[1]; }
  };
  try { return await fn(sleep, () => now - start); } finally { Date.now = real; }
}

test('the host phone sleeps: an answer countdown stops and gives the time back', async () => {
  await withClock([5000, 60_000], async (sleep, elapsed) => {
    let told = 0;
    const g = new RoomRuntime({ seats, sleep, onStall: (ms) => { told = ms; } });
    await g.timer(20);
    assert.ok(Math.abs(elapsed() - 80_000) < 600, `20 s awake + 60 s asleep, got ${elapsed()}`);
    assert.ok(Math.abs(told - 60_000) < 600);
  });
});

test('the host phone sleeps: time to talk follows the real clock', async () => {
  await withClock([5000, 60_000], async (sleep, elapsed) => {
    const g = new RoomRuntime({ seats, sleep });
    await g.timer(180, { talk: true });
    assert.ok(Math.abs(elapsed() - 180_000) < 600, `got ${elapsed()}`);
  });
});

test('the host phone sleeps during a silent wait: the wait is not cut short', async () => {
  await withClock([2000, 30_000], async (sleep, elapsed) => {
    const g = new RoomRuntime({ seats, sleep });
    await g.wait(7);
    assert.ok(Math.abs(elapsed() - 37_000) < 600, `got ${elapsed()}`);
  });
});

test('a clock set back does not make a countdown longer', async () => {
  await withClock([5000, -3600_000], async (sleep, elapsed) => {
    const g = new RoomRuntime({ seats, sleep });
    await g.timer(20, { talk: true });
    assert.ok(Math.abs(elapsed() + 3600_000 - 20_000) < 600, `got ${elapsed()}`);
  });
});

test('a skipped player who is back is waited for again, and a replay agrees', async () => {
  const g = new RoomRuntime({ seats });
  g.panels((s) => (s === 2 ? ask() : null));
  g.passSeat(2);
  assert.equal(g.onlyAbsentLeft(), true);
  g.unpassSeat(2);
  assert.equal(g.onlyAbsentLeft(), false);
  assert.deepEqual(g.log.map((l) => l[1]), ['p', 'b']);
  const r = new RoomRuntime({ seats });
  for (const e of g.log) r.apply(e);
  assert.equal(r.passed.size, 0);
});

// ---------- the host's rules for phones that are offline ----------
function room({ n = 5 } = {}) {
  const online = new Set();
  let ev;
  const net = { async open() {}, isOnline: (p) => online.has(p), send: (p) => online.has(p), drop: (p) => online.delete(p), close() {}, probed: 0, moved: false, async probe() { this.probed++; return this.moved; } };
  const host = new RoomHost({ engine: ROOM_GAMES['cheese-thief'], hostPid: 'h', hostName: 'H', persist: false, onView() {}, makeNet: (pin, e) => { ev = e; return net; },
    speech: { speak: async () => {}, cancel() {}, narrate: (x) => x.zh, gap: () => 1 } });
  const join = (p) => { online.add(p); ev.onMessage(p, { t: 'hello', name: p }); };
  return { host, net, online, join, ids: Array.from({ length: n - 1 }, (_, i) => `p${i + 1}`) };
}

/** A room in the middle of a question to everyone, on a clock moved by hand. */
async function atQuestion(untimed, fn) {
  const real = Date.now;
  let now = 5_000_000;
  Date.now = () => now;
  const r = room();
  try {
    await r.host.open(null);
    clearInterval(r.host.monitor);
    r.ids.forEach(r.join);
    const rt = new RoomRuntime({ seats: [1, 2, 3, 4, 5].map((seat) => ({ seat, name: `P${seat}` })) });
    r.host.rt = rt;
    r.host.stage = 'play';
    r.host.game = { names: [1, 2, 3, 4, 5] };
    r.host.seatOf = new Map(['h', ...r.ids].map((p, i) => [p, i + 1]));
    rt.panels(ask);
    rt.untimed = untimed;
    const run = (sec) => { for (let i = 0; i < sec; i++) { now += 1000; r.host.watchOffline(); } };
    await fn({ ...r, rt, run, jump: (ms) => { now += ms; } });
  } finally { Date.now = real; r.host.closed = true; clearTimeout(r.host.flushTimer); clearTimeout(r.host.saveTimer); clearTimeout(r.host.backupTimer); }
}

test('a screen that goes off keeps the full time of a timed question', () => atQuestion(false, async ({ online, rt, run, join }) => {
  online.delete('p1');
  run(55);
  assert.equal(rt.passed.size, 0, 'not skipped within the first minute');
  run(20);
  assert.deepEqual([...rt.passed], [2], 'skipped once it is really gone');
  join('p1');
  assert.equal(rt.passed.size, 0, 'back: their answer counts again');
}));

test('a question with no time limit does not hang on a dark phone', () => atQuestion(true, async ({ online, rt, run }) => {
  online.delete('p1');
  run(20);
  assert.deepEqual([...rt.passed], [2]);
}));

test('every phone gone at once is not a reason to skip them all', () => atQuestion(true, async ({ online, ids, rt, run }) => {
  ids.forEach((p) => online.delete(p));
  run(50);
  assert.equal(rt.passed.size, 0);
  run(30);
  assert.equal(rt.passed.size, 4, 'but the game does not wait forever');
}));

test('time the host phone slept does not count as the players being away', () => atQuestion(true, async ({ online, rt, run, jump, host }) => {
  let told = 0;
  host.onSleep = (ms) => { told = ms; };
  online.delete('p1');
  run(5);
  jump(600_000);
  run(5);
  assert.equal(rt.passed.size, 0);
  assert.ok(told >= 599_000);
}));

test('a host that comes back after a takeover finds the new room', () => atQuestion(false, async ({ online, net, host, run }) => {
  let pin = null;
  host.onMoved = (p) => { pin = p; };
  host.backupHolders.add('p1');
  run(5);
  assert.equal(net.probed, 0, 'no looking around while the backup phone is here');
  online.delete('p1');
  run(6);
  await new Promise((r) => setImmediate(r));
  assert.equal(pin, null);
  assert.equal(net.probed, 1);
  net.moved = true;
  run(10);
  await new Promise((r) => setImmediate(r));
  assert.equal(pin, host.backupPin);
  assert.equal(host.moved, true);
}));

test('a host phone that wakes up does not drop everyone at once', () => {
  const real = Date.now;
  let now = 9_000_000;
  Date.now = () => now;
  try {
    const left = [];
    const net = new HostNet('1234', { onLeave: (p) => left.push(p) });
    net.conns.set('a', { close() {} });
    net.seen.set('a', now);
    net.sweep();
    now += 90_000; // asleep
    net.sweep();
    assert.deepEqual(left, []);
    for (let i = 0; i < 6; i++) { now += 2000; net.sweep(); }
    assert.deepEqual(left, ['a'], 'really silent for 10 s: offline');
  } finally { Date.now = real; }
});

// ---------- random draws ----------
test('cheese thief dice do not pile up on the same hour', () => {
  for (let k = 0; k < 2000; k++) {
    for (let n = 4; n <= 8; n++) {
      const dice = rollDice(n);
      assert.equal(dice.length, n);
      const count = {};
      for (const d of dice.flat()) { assert.ok(d >= 1 && d <= 6); count[d] = (count[d] || 0) + 1; }
      const max = Math.max(...Object.values(count));
      assert.ok(max <= (n === 5 || n === 6 ? 1 : 2), `n=${n}: ${JSON.stringify(dice)}`);
      if (n === 4) for (const [a, b] of dice) assert.notEqual(a, b);
    }
  }
  // Every number is still as likely as any other for a given seat.
  const seen = [0, 0, 0, 0, 0, 0, 0];
  for (let k = 0; k < 12000; k++) seen[rollDice(5)[0][0]]++;
  for (let d = 1; d <= 6; d++) assert.ok(seen[d] > 1700 && seen[d] < 2300, `${d}: ${seen[d]}`);
});

test('words and questions do not come back until the rest had a turn', () => {
  const pool = Array.from({ length: 30 }, (_, i) => [`詞${i}`, `w${i}`]);
  let ids = [];
  const drawn = [];
  for (let game = 0; game < 30; game++) drawn.push(makeRecent(ids, (x) => { ids = x; }).draw(pool)[1]); // one word per game
  assert.equal(new Set(drawn).size, 30, 'thirty games, thirty words');
  const again = makeRecent(ids).draw(pool)[1];
  assert.equal(again, drawn[0], 'then the one from longest ago');
  const next = makeRecent().deck(pool);
  const first = Array.from({ length: 30 }, () => next()[1]);
  assert.equal(new Set(first).size, 30, 'no repeats within a game either');
});
