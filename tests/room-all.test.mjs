// Every room game is played by random bots on the host runtime (no network, no DOM),
// for several player counts. A watchdog plays the host pressing "Skip" when a step waits too long.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoomRuntime, checkPick } from '../js/room/runtime.js';
import { ROOM_GAMES, ROOM_ONLY } from '../js/room/games/index.js';
import { bidAbove, wordText } from '../js/room/games/common.js';
import { GAMES } from '../js/games/index.js';

const rand = (a) => a[Math.floor(Math.random() * a.length)];
const randInt = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
const NAMES = ['阿明', '小美', 'Ken', '阿玲', '大雄', 'Joyce', 'Sam', '阿珍', 'Leo', 'Mia', '阿強', 'Ivy', '子軒', 'Max', '思穎', 'Tom', '嘉欣', 'Zoe', '家豪', 'Ray'];

function checkTexts(value, where) {
  const seen = new Set();
  const walk = (v, path) => {
    if (v == null || typeof v !== 'object' || seen.has(v)) return;
    seen.add(v);
    if ('zh' in v || 'en' in v) {
      assert.ok(typeof v.zh === 'string' && typeof v.en === 'string' && v.zh && v.en, `${where}${path}: ${JSON.stringify(v)}`);
      assert.doesNotMatch(v.zh + v.en, /undefined|NaN|\[object|null/, `${where}${path}: ${JSON.stringify(v)}`);
      assert.doesNotMatch(v.zh, /[唔冇嘅咗揀睇嚟佢喺啲嘢俾畀晒攞]|而家|邊個/, `${where}${path} Cantonese: ${v.zh}`);
      return;
    }
    for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  };
  walk(value, '');
}

/** What a random player would send for a panel (or null to do nothing). */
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
      assert.ok(checkPick(p, picked), `bot made a bad pick ${picked}`);
      return { picked };
    }
    case 'input': {
      if (p.skip && Math.random() < 0.2) return { skip: true };
      if (p.numeric) return { value: randInt(1, 120) };
      return { value: rand(['貓', 'Apple', '海灘', 'Cat', '火鍋', 'Sun', '藍色', 'Dog']) };
    }
    case 'slider': return { value: randInt(p.min, p.max) };
    case 'form': return { values: p.fields.map(() => rand(['我養過一隻鸚鵡', 'I can juggle', '海灘', 'Tea', '貓'])), choice: p.choice ? rand(p.choice.options).id : null };
    case 'reaction': return { ms: rand([-1, randInt(120, 600), randInt(150, 400)]) };
    case 'draw': {
      if (p.buttons && Math.random() < 0.5) return { choice: rand(p.buttons).id };
      return { stroke: { c: '#222222', w: 6, p: [randInt(0, 1000), randInt(0, 1000), randInt(0, 1000), randInt(0, 1000), 500, 500] } };
    }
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

function play(engine, n, setup, { scale = 0.0004, idle = 0.08, rounds = 3 } = {}) {
  const seats = Array.from({ length: n }, (_, i) => ({ seat: i + 1, name: NAMES[i] }));
  const g = new RoomRuntime({ seats, scale });
  const handled = new WeakSet();
  let lastChange = Date.now();
  g.onChange = () => {
    lastChange = Date.now();
    if (engine.endless && (g.pub.round || 0) >= rounds && !g.wantsFinish) g.finish();
    for (const s of g.range()) {
      const p = g.priv.get(s).panel;
      if (!p || handled.has(p)) continue;
      handled.add(p);
      if (Math.random() < idle) continue;
      const tries = p.kind === 'draw' || (p.kind === 'input' && p.again) ? 3 : 1;
      for (let k = 0; k < tries; k++) {
        setTimeout(() => {
          if (g.priv.get(s).panel !== p) return;
          const a = answer(p);
          if (a) g.action(s, p.id, a);
        }, Math.random() * 4 + k * 2);
      }
    }
  };
  // The host presses "Skip" when nothing has happened for a while (a step with no time limit).
  const dog = setInterval(() => { if (Date.now() - lastChange > 120 && !g.pub.timer) { lastChange = Date.now(); g.skip(); } }, 40);
  const done = engine.run(g, setup).finally(() => clearInterval(dog));
  return { g, done };
}

async function finish(p, ms = 30000) {
  let timer;
  const t = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('room game did not finish')), ms); });
  try { await Promise.race([p.done, t]); } finally { clearTimeout(timer); }
}

function setupFor(engine, n) {
  const opts = Object.fromEntries(engine.options.map((o) => [o.id, o.default]));
  for (const o of engine.options) {
    if (o.type === 'toggle') opts[o.id] = Math.random() < 0.5;
    if (o.type === 'select') opts[o.id] = rand(o.choices).value;
  }
  // Custom word lists are empty in tests; the built-in list is used.
  return { roles: engine.defaults(n), opts };
}

const counts = (e) => [...new Set([e.min, Math.min(e.max, e.min + 1), Math.round((e.min + e.max) / 2), e.max])].filter((n) => n >= e.min && n <= e.max);

for (const engine of Object.values(ROOM_GAMES)) {
  if (engine.id === 'one-night' || engine.id === 'cheese-thief') continue; // covered in room.test.mjs
  test(`room: ${engine.id} plays to the end`, async () => {
    for (const n of counts(engine)) {
      for (let rep = 0; rep < 2; rep++) {
        const setup = setupFor(engine, n);
        const res = engine.check(setup, n);
        assert.deepEqual(res.errors, [], `${engine.id} n=${n} default setup errors`);
        checkTexts(res, `${engine.id} check`);
        const p = play(engine, n, setup);
        await finish(p);
        const { g } = p;
        assert.ok(g.pub.reveal, `${engine.id} n=${n}: reveal shown`);
        if (!['picker', 'timer'].includes(engine.id)) {
          for (const s of g.range()) assert.ok(['win', 'lose', 'draw'].includes(g.priv.get(s).outcome), `${engine.id} n=${n}: outcome for seat ${s}`);
        }
        checkTexts(g.pub, `${engine.id} n=${n} pub`);
        for (const s of g.range()) checkTexts(g.priv.get(s), `${engine.id} n=${n} seat ${s}`);
        JSON.stringify(g.pub); // must be serialisable for the network
      }
    }
  });
}

test('room: every game has a room version, room-only games are listed', () => {
  for (const game of GAMES) assert.ok(ROOM_GAMES[game.id], `${game.id} has no room version`);
  for (const id of ROOM_ONLY) {
    const game = GAMES.find((x) => x.id === id);
    assert.ok(game, `${id} is in GAMES`);
    assert.equal(game.roomOnly, true, `${id} is room-only`);
  }
  for (const e of Object.values(ROOM_GAMES)) {
    assert.ok(e.max <= 20 && e.min >= 1, e.id);
    e.options.forEach((o) => checkTexts(o.label, `${e.id} option ${o.id}`));
    e.roles.forEach((r) => checkTexts([r.name, r.desc], `${e.id} role ${r.id}`));
  }
  assert.ok(Object.values(ROOM_GAMES).filter((e) => e.max >= 20).length >= 20, 'most games take 20 players');
});

test('room: liar\'s dice bids must go up', () => {
  assert.ok(bidAbove({ q: 3, f: 2 }, null));
  assert.ok(bidAbove({ q: 4, f: 2 }, { q: 3, f: 6 }));
  assert.ok(bidAbove({ q: 3, f: 5 }, { q: 3, f: 4 }));
  assert.ok(bidAbove({ q: 3, f: 1 }, { q: 3, f: 6 }), 'ones are the highest face');
  assert.ok(!bidAbove({ q: 3, f: 6 }, { q: 3, f: 1 }));
  assert.ok(!bidAbove({ q: 2, f: 6 }, { q: 3, f: 2 }));
});

test('a typed-in word shows once, not twice', () => {
  assert.deepEqual(wordText(['蛋撻', '蛋撻'], 'both'), { zh: '蛋撻', en: '蛋撻' });
  assert.deepEqual(wordText(['企鵝', 'Penguin'], 'both'), { zh: '企鵝 Penguin', en: 'Penguin 企鵝' });
});
