// Rules of the full-table games (Picture Telephone, Odd Question Out, Minority Survives, Squads) and Cheese Thief with 9 and 10.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoomRuntime } from '../js/room/runtime.js';
import { ROOM_GAMES } from '../js/room/games/index.js';
import { chainSteps, oddCount, squadSizes, bestMatch } from '../js/room/games/crowd.js';
import { TWIN_QUESTIONS, EITHER_OR, SQUAD_PROMPTS } from '../js/room/games/prompts.js';
import { rollDice, followerCount, followerRule } from '../js/games/cheese-thief.js';
import { GAMES } from '../js/games/index.js';
import { existsSync } from 'node:fs';
import { setRandom, seededRandom } from '../js/util.js';

const NAMES = ['阿明', '小美', 'Ken', '阿玲', '大雄', 'Joyce', 'Sam', '阿珍', 'Leo', 'Mia'];
const flat = (x) => JSON.stringify(x ?? '');

/** Play with scripted answers: respond(g, seat, panel) returns the data to send, a list of them, or null to stay silent. */
async function play(id, n, respond, { seed = 3, opts = {}, watch = () => {} } = {}) {
  const engine = ROOM_GAMES[id];
  setRandom(seededRandom(seed));
  const g = new RoomRuntime({ seats: Array.from({ length: n }, (_, i) => ({ seat: i + 1, name: NAMES[i] })), scale: 0.0004 });
  const setup = { roles: {}, opts: { ...Object.fromEntries(engine.options.map((o) => [o.id, o.default])), ...opts } };
  const seen = new WeakSet();
  let last = Date.now();
  g.onChange = () => {
    last = Date.now();
    watch(g);
    for (const s of g.range()) {
      const p = g.priv.get(s).panel;
      if (!p || seen.has(p) || p.kind === 'info') continue;
      seen.add(p);
      setTimeout(() => {
        if (g.priv.get(s).panel !== p) return;
        const a = respond(g, s, p);
        for (const x of Array.isArray(a) ? a : a ? [a] : []) g.action(s, p.id, x);
      }, 1);
    }
  };
  const dog = setInterval(() => { if (Date.now() - last > 150 && !g.pub.timer) { last = Date.now(); g.skip(); } }, 40);
  try { await engine.run(g, setup); } finally { clearInterval(dog); setRandom(null); }
  return g;
}
const LINE = { stroke: { c: '#222222', p: [10, 10, 500, 500] } };

test('picture telephone: nobody gets the same book twice and the number of steps is even', () => {
  for (let n = 4; n <= 20; n++) for (const want of [2, 4, 6]) for (const own of [false, true]) {
    const k = chainSteps(n, want, own);
    assert.equal(k % 2, 0);
    assert.ok(k >= 2 && k <= want);
    assert.ok(k + (own ? 1 : 0) <= n, `${n} players, ${k} steps`);
  }
});

test('picture telephone with 9: each guesser sees one other player\'s drawing, and right guesses score 2 each', async () => {
  const words = new Map(); // drawing (its x position) → word
  const drew = new Map();
  let mark = 0;
  const seenBy = new Map();
  const g = await play('picture-chain', 9, (g, s, p) => {
    g.finish();
    if (p.kind === 'draw') {
      const x = ++mark;
      words.set(x, p.word.zh);
      drew.set(x, s);
      return [{ stroke: { c: '#222222', p: [x, x, 900, 900] } }, { done: true }];
    }
    const b = g.priv.get(s).board;
    assert.equal(b.kind, 'canvas', 'the guesser sees the drawing');
    const x = b.strokes[0].p[0];
    assert.notEqual(drew.get(x), s, 'never your own drawing');
    assert.ok(!flat(p).includes(words.get(x)), 'and not the word');
    seenBy.set(s, (seenBy.get(s) || new Set()).add(x));
    return { value: words.get(x) };
  });
  assert.equal(mark, 18, '9 players draw twice');
  for (const s of g.range()) {
    assert.equal(seenBy.get(s).size, 2);
    assert.equal(g.points[s], 8, 'two right drawings and two right guesses');
    assert.equal(g.priv.get(s).board, null, 'private pictures are cleared');
  }
});

test('picture telephone: a player who draws nothing does not break the book, and cannot tap Done on an empty picture', async () => {
  let blankGuess = 0;
  let refused = 0;
  const g = await play('picture-chain', 5, (g, s, p) => {
    g.finish();
    if (p.kind === 'draw') {
      if (s !== 1) return [LINE, { done: true }];
      if (flat(p.text).includes('請先畫')) { refused++; return null; }
      return { done: true };
    }
    if (!g.priv.get(s).board) { blankGuess++; assert.ok(flat(p.text).includes('沒有畫')); }
    return { value: '貓' };
  }, { opts: { drawSec: 400 } });
  assert.ok(refused >= 1, 'an empty picture is sent back');
  assert.ok(blankGuess >= 1, 'the next player is told there is no picture');
  assert.ok(g.pub.reveal);
});

test('odd question: 2 of 9 get the other question, without being told; votes and escapes score', async () => {
  const asked = new Map();
  let odd = [];
  const g = await play('odd-question', 9, (g, s, p) => {
    g.finish();
    if (p.id === 'a') {
      asked.set(s, p.title.zh);
      assert.ok(!flat(p).includes('你是臥底'));
      return p.kind === 'pick' ? { picked: ['p1'] } : { value: p.numeric ? 7 : '貓' };
    }
    if (p.id === 'readyVote') return { choice: 'yes' };
    if (p.id === 'vote') {
      const by = new Map();
      for (const [k, q] of asked) by.set(q, [...(by.get(q) || []), k]);
      assert.equal(by.size, 2, 'two different questions');
      odd = [...by.values()].sort((a, b) => a.length - b.length)[0].sort((a, b) => a - b);
      // Everyone votes for the first odd player; that player votes for the second.
      return { picked: [`p${s === odd[0] ? odd[1] : odd[0]}`] };
    }
    return null;
  });
  assert.equal(odd.length, 2);
  assert.equal(g.points[odd[0]], 0, 'caught');
  assert.equal(g.points[odd[1]], 3, 'got away');
  for (const s of g.range()) if (!odd.includes(s)) assert.equal(g.points[s], 1);
});

test('odd question: how many with each group size', () => {
  assert.deepEqual([4, 7, 8, 9, 20].map((n) => oddCount(n, 'auto')), [1, 1, 2, 2, 2]);
  assert.equal(oddCount(4, '2'), 1, 'never half the table');
  assert.equal(oddCount(9, '1'), 1);
});

test('minority: the smaller side stays, the rest guess on, a single survivor scores 5', async () => {
  // 9 players: 1–4 pick a, 5–9 pick b → 1–4 stay. Then 1 picks a, 2–4 pick b → 1 survives.
  const turn = new Map();
  const g = await play('minority', 9, (g, s, p) => {
    if (p.id !== 'm') return null;
    g.finish();
    const t = (turn.get(s) || 0) + 1;
    turn.set(s, t);
    if (t === 1) return { choice: s <= 4 ? 'a' : 'b' };
    if (s > 4) { assert.ok(flat(p.title).includes('出局')); return { choice: s === 5 ? 'b' : 'a' }; }
    return { choice: s === 1 ? 'a' : 'b' };
  });
  assert.deepEqual(g.range().map((s) => g.points[s]), [5, 0, 0, 0, 0, 1, 1, 1, 1]);
});

test('minority: equal sides or one empty side put nobody out', async () => {
  const outs = [];
  let turn = 0;
  const seen = new Map();
  await play('minority', 4, (g, s, p) => {
    if (p.id !== 'm') return null;
    g.finish();
    const t = (seen.get(s) || 0) + 1;
    seen.set(s, t);
    if (t > turn) { turn = t; outs.push([...(g.pub.out || [])]); }
    return { choice: t === 1 ? 'a' : t === 2 ? (s <= 2 ? 'a' : 'b') : s === 1 ? 'a' : 'b' };
  });
  assert.deepEqual(outs, [[], [], []]);
});

test('squads: sizes, matching and the no-clash point', async () => {
  assert.deepEqual(squadSizes(9), [3, 3, 3]);
  assert.deepEqual(squadSizes(4), [2, 2]);
  assert.deepEqual(squadSizes(10), [4, 3, 3]);
  for (let n = 4; n <= 20; n++) { const z = squadSizes(n); assert.equal(z.reduce((a, b) => a + b), n); assert.ok(Math.min(...z) >= 2 && Math.max(...z) - Math.min(...z) <= 1); }
  assert.equal(bestMatch(['貓', ' 猫', '狗']).size, 2, '繁/简 match');
  assert.equal(bestMatch([]).size, 0);

  let teams = null;
  const g = await play('squads', 9, (g, s, p) => {
    if (p.id !== 'q') return null;
    g.finish();
    teams ??= g.pub.board.find((b) => b.kind === 'list').rows.map((r) => r.text.zh.split(/、| 和 |和/).map((x) => NAMES.indexOf(x) + 1));
    const t = teams.findIndex((x) => x.includes(s));
    // Squad 0 all match, squad 1: two match on the same word as squad 0, squad 2: no match.
    return { value: t === 0 ? '牛肉' : t === 1 ? (s === teams[1][0] ? '丸子' : '牛肉') : `答案${s}` };
  });
  assert.equal(teams.length, 3);
  assert.deepEqual(teams.map((t) => t.map((s) => g.points[s])), [[3, 3, 3], [1, 1, 1], [0, 0, 0]]);
});

test('the new prompt lists have no repeats and both languages', () => {
  const zh = [...TWIN_QUESTIONS.flatMap((q) => [q.a[0], q.b[0]])];
  assert.equal(new Set(zh).size, zh.length);
  for (const q of TWIN_QUESTIONS) { assert.ok(['n', 'p', 'w'].includes(q.kind)); assert.ok(q.a[1] && q.b[1]); }
  assert.equal(new Set(SQUAD_PROMPTS.map((p) => p[0])).size, SQUAD_PROMPTS.length);
  assert.ok(SQUAD_PROMPTS.every((p) => p[0] && p[1]));
  assert.equal(new Set(EITHER_OR.map((p) => flat(p))).size, EITHER_OR.length);
});

test('every game has a picture for shared links', () => {
  for (const g of GAMES) assert.ok(existsSync(new URL(`../og/${g.id}.jpg`, import.meta.url)), `og/${g.id}.jpg (run scripts/og.cjs --missing)`);
});

test('cheese thief takes 9 and 10 players: at most two share an hour, 2 and 3 Followers', () => {
  const e = ROOM_GAMES['cheese-thief'];
  assert.equal(e.max, 10);
  assert.deepEqual([5, 6, 7, 8, 9, 10].map(followerCount), [1, 1, 2, 2, 2, 3]);
  for (const n of [9, 10]) {
    assert.deepEqual(e.check({ opts: { spread: true, fall: true } }, n).errors, []);
    assert.match(followerRule(n, true).zh, new RegExp(`${n} 人`));
    for (let i = 0; i < 300; i++) {
      const c = {};
      for (const [d] of rollDice(n)) c[d] = (c[d] || 0) + 1;
      assert.equal(Object.keys(c).length, 6);
      assert.ok(Math.max(...Object.values(c)) <= 2);
    }
  }
});
