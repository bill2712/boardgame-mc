// A host that reloads mid-game rebuilds it by replaying the logged events with the same seed.
// Every room game is played by bots (some of them offline or leaving), then replayed up to a
// random step: the rebuilt state must match what the live game showed at that step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoomRuntime, checkPick, ABORT, STOP } from '../js/room/runtime.js';
import { ROOM_GAMES } from '../js/room/games/index.js';
import { bidAbove } from '../js/room/games/common.js';
import { setRandom, seededRandom } from '../js/util.js';

const rand = (a) => a[Math.floor(Math.random() * a.length)];
const randInt = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));

function answer(p) {
  switch (p.kind) {
    case 'card': return p.id ? {} : null;
    case 'buttons': return { choice: rand(p.buttons).id };
    case 'pick': {
      if (p.none && Math.random() < 0.15) return { picked: [] };
      const rule = rand(p.rules);
      const pool = p.items.filter((i) => i.group === rule.group && !i.disabled).map((i) => i.id);
      if (pool.length < rule.count) return p.none ? { picked: [] } : null;
      const picked = pool.sort(() => Math.random() - 0.5).slice(0, rule.count);
      return checkPick(p, picked) ? { picked } : null;
    }
    case 'input': return p.numeric ? { value: randInt(1, 120) } : { value: rand(['貓', 'Apple', '海灘', 'Cat']) };
    case 'slider': return { value: randInt(p.min, p.max) };
    case 'form': return { values: p.fields.map(() => rand(['我養過一隻鸚鵡', 'Tea'])), choice: p.choice ? rand(p.choice.options).id : null };
    case 'reaction': return { ms: rand([-1, randInt(120, 600)]) };
    case 'draw': return p.buttons && Math.random() < 0.5 ? { choice: rand(p.buttons).id } : { stroke: { c: '#222', w: 6, p: [randInt(0, 1000), randInt(0, 1000), 500, 500] } };
    case 'bid': {
      if (p.canCall && Math.random() < 0.35) return { call: true };
      for (let k = 0; k < 20; k++) {
        const b = { q: randInt(p.minQ, Math.min(p.maxQ, (p.last?.q || p.minQ) + 2)), f: randInt(1, 6) };
        if (bidAbove(b, p.last)) return b;
      }
      return p.canCall ? { call: true } : null;
    }
    default: return null;
  }
}

const seatsFor = (n) => Array.from({ length: n }, (_, i) => ({ seat: i + 1, name: `P${i + 1}` }));
const setupFor = (e, n) => ({ roles: e.defaults(n), opts: Object.fromEntries(e.options.map((o) => [o.id, o.default])), custom: ['蘋果', '月亮/太陽', '火車'] });

/** What a rebuilt game must agree on (timers, captions and timestamps are allowed to differ). */
function snapshot(g) {
  const { timer, caption, ...pub } = g.pub;
  const priv = g.range().map((s) => { const { card, notes, panel, outcome, board } = g.priv.get(s); return { card, notes, panel, outcome, board }; });
  return JSON.stringify({ pub, priv, points: g.points, finish: g.wantsFinish, gone: [...g.gone], passed: [...g.passed].sort() });
}

/** Play live with bots. One seat may be "offline" (gets skipped) and one may leave for good. */
async function live(engine, n, seed, snapAt) {
  setRandom(seededRandom(seed));
  const g = new RoomRuntime({ seats: seatsFor(n), scale: 0.0004 });
  const offline = n > engine.min ? randInt(1, n) : null;
  const leaver = n > engine.min + 1 && Math.random() < 0.5 ? randInt(1, n) : null;
  const handled = new WeakSet();
  let snap = null;
  let lastChange = Date.now();
  g.onChange = () => {
    lastChange = Date.now();
    if (engine.endless && (g.pub.round || 0) >= 2 && !g.wantsFinish) setTimeout(() => g.finish(), 0);
    if (!snap && g.k >= snapAt) setTimeout(() => { if (!snap) snap = { k: g.k, log: structuredClone(g.log), nows: [...g.nows], state: snapshot(g) }; }, 0);
    if (leaver && g.k === 12) setTimeout(() => g.removeSeat(leaver), 0);
    for (const s of g.range()) {
      const p = g.priv.get(s).panel;
      if (!p || handled.has(p)) continue;
      handled.add(p);
      if (s === offline) { setTimeout(() => { if (g.priv.get(s).panel === p) g.passSeat(s); }, 3); continue; }
      const tries = p.kind === 'draw' || (p.kind === 'input' && p.again) ? 3 : 1;
      for (let k = 0; k < tries; k++) {
        setTimeout(() => { if (g.priv.get(s).panel !== p) return; const a = answer(p); if (a) g.action(s, p.id, a); }, Math.random() * 4 + k * 2);
      }
    }
  };
  const dog = setInterval(() => { if (Date.now() - lastChange > 120 && !g.pub.timer) { lastChange = Date.now(); g.skip(); } }, 40);
  let t;
  try {
    await Promise.race([engine.run(g, setupFor(engine, n)), new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${engine.id} n=${n} did not finish`)), 30000); })]);
  } finally { clearInterval(dog); clearTimeout(t); }
  assert.ok(g.pub.reveal, `${engine.id} n=${n}: no reveal`);
  return { g, snap };
}

/** Replay the log up to snap.k and return the state at that step. */
async function replay(engine, n, seed, snap) {
  setRandom(seededRandom(seed));
  let state = null;
  const g = new RoomRuntime({ seats: seatsFor(n), scale: 0.0004, replay: { log: snap.log, nows: snap.nows, k: snap.k } });
  g.onChange = () => { if (!state && !g.replay) { state = snapshot(g); g.abort(); } };
  try { await engine.run(g, setupFor(engine, n)); } catch (e) { if (e !== ABORT) throw e; }
  return state;
}

for (const engine of Object.values(ROOM_GAMES)) {
  test(`replay: ${engine.id} rebuilds the same game`, async () => {
    for (const n of [...new Set([engine.min, Math.min(engine.max, engine.min + 3)])]) {
      for (let rep = 0; rep < 2; rep++) {
        const seed = randInt(1, 2 ** 31);
        const { snap } = await live(engine, n, seed, randInt(3, 40));
        if (!snap) continue; // the game ended before that step
        const state = await replay(engine, n, seed, snap);
        assert.equal(state, snap.state, `${engine.id} n=${n} seed=${seed} k=${snap.k}`);
      }
    }
    setRandom(null);
  });
}

test('a dry run stops once every seat has a card', async () => {
  const e = ROOM_GAMES.werewolf;
  setRandom(seededRandom(7));
  const g = new RoomRuntime({ seats: seatsFor(8), replay: { k: Infinity }, stopWhen: () => g.range().every((s) => g.priv.get(s).card) });
  await assert.rejects(e.run(g, setupFor(e, 8)), (x) => x === STOP);
  assert.ok(g.range().every((s) => g.priv.get(s).card));
  setRandom(null);
});
