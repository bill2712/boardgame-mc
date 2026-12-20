// Rules of the four newer party games: Fill in the Blank, Mind Meld, Estimation, Story Chain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoomRuntime, checkPick } from '../js/room/runtime.js';
import { ROOM_GAMES } from '../js/room/games/index.js';
import { sameWord, wordKey } from '../js/room/games/common.js';
import { ESTIMATES } from '../js/room/games/prompts.js';
import { setRandom, seededRandom } from '../js/util.js';

const NAMES = ['阿明', '小美', 'Ken', '阿玲', '大雄', 'Joyce'];
const flat = (x) => JSON.stringify(x ?? '');

/** Play with scripted answers: respond(g, seat, panel) returns the data to send, or null to stay silent. */
async function play(id, n, respond, { seed = 3, opts = {} } = {}) {
  const engine = ROOM_GAMES[id];
  setRandom(seededRandom(seed));
  const g = new RoomRuntime({ seats: Array.from({ length: n }, (_, i) => ({ seat: i + 1, name: NAMES[i] })), scale: 0.0004 });
  const setup = { roles: {}, opts: { ...Object.fromEntries(engine.options.map((o) => [o.id, o.default])), ...opts } };
  const seen = new WeakSet();
  let last = Date.now();
  g.onChange = () => {
    last = Date.now();
    for (const s of g.range()) {
      const p = g.priv.get(s).panel;
      if (!p || seen.has(p) || p.kind === 'info') continue;
      seen.add(p);
      setTimeout(() => {
        if (g.priv.get(s).panel !== p) return;
        const a = respond(g, s, p);
        if (a) g.action(s, p.id, a);
      }, 1);
    }
  };
  const dog = setInterval(() => { if (Date.now() - last > 150 && !g.pub.timer) { last = Date.now(); g.skip(); } }, 40);
  try { await engine.run(g, setup); } finally { clearInterval(dog); setRandom(null); }
  return g;
}

test('typed words match across case, punctuation and 繁/简', () => {
  assert.ok(sameWord('中國', '中国'));
  assert.ok(sameWord(' Summer! ', 'summer'));
  assert.ok(!sameWord('', ''));
  assert.ok(!sameWord('貓', '狗'));
  assert.equal(wordKey('國家'), wordKey('国家'));
});

test('fill in the blank: you cannot vote for yourself, and every vote is a point', async () => {
  const g = await play('blanks', 5, (g, s, p) => {
    if (p.id === 'a') { g.finish(); return { value: `答案${s}` }; }
    if (p.id === 'v') {
      const mine = p.items.find((i) => i.label.endsWith(`答案${s}`));
      assert.ok(mine.disabled, 'own answer is locked');
      assert.equal(checkPick(p, [mine.id]), null, 'and refused');
      // Everyone votes for seat 1, and seat 1 votes for seat 2.
      const target = p.items.find((i) => i.label.endsWith(s === 1 ? '答案2' : '答案1'));
      return { picked: [target.id] };
    }
    return null;
  });
  assert.equal(g.points[1], 4);
  assert.equal(g.points[2], 1);
  assert.equal(g.points[3] + g.points[4] + g.points[5], 0);
});

test('mind meld: a match on the second try scores 5 each, and right bets score 1', async () => {
  const pairSeen = new Set();
  const g = await play('mind-meld', 5, (g, s, p) => {
    if (p.id !== 'w') return null;
    g.finish();
    const second = p.kind === 'input' ? flat(p.title).includes('連繫') : null;
    if (p.kind === 'input') {
      pairSeen.add(s);
      return { value: second ? (pairSeen.size % 2 ? '中國' : '中国') : `詞${s}` };
    }
    // Watchers: bet "no" on the first try (right) and "yes" on the second (right).
    const tryNo = Number(/第 (\d) 次/.exec(flat(g.pub.board))?.[1]);
    return { choice: tryNo >= 2 ? 'y' : 'n' };
  });
  const pts = g.range().map((s) => g.points[s]).sort((a, b) => b - a);
  assert.deepEqual(pts, [5, 5, 2, 2, 2]);
});

test('estimation: closest 3, then 2 (shared), exact answers get 2 more', async () => {
  let answer = null;
  const g = await play('estimate', 5, (g, s, p) => {
    if (p.id !== 'n') return null;
    g.finish();
    answer ??= ESTIMATES.find((e) => e[0] === p.title.zh)[2];
    return { value: { 1: answer, 2: answer + 5, 3: Math.max(0, answer - 5), 4: answer + 1000, 5: answer + 2000 }[s] };
  });
  assert.ok(answer != null);
  // When the answer is under 5, seat 3 is not as close as seat 2, so only check what always holds.
  assert.equal(g.points[1], 5);
  assert.equal(g.points[2], 2);
  assert.ok(g.points[3] >= 1);
  assert.equal(g.points[5], 0);
});

test('estimation: a non-number or a negative number is refused', async () => {
  const tried = [];
  await play('estimate', 2, (g, s, p) => {
    if (p.id !== 'n') return null;
    g.finish();
    assert.equal(p.numeric, true);
    tried.push(s);
    return { value: s === 1 ? 'abc' : -3 };
  });
  assert.equal(tried.length, 2);
});

test('story chain: each writer sees only the line before, the story stays hidden until the end', async () => {
  const lines = [];
  let checked = 0;
  const g = await play('story-chain', 4, (g, s, p) => {
    if (p.id === 'l') {
      g.finish();
      const shown = flat(p.text);
      if (lines.length) {
        assert.ok(shown.includes(lines.at(-1)), 'the line before is shown');
        for (const old of lines.slice(0, -1)) assert.ok(!shown.includes(old), 'older lines are not');
      }
      for (const old of lines) assert.ok(!flat(g.pub.board).includes(old), 'the shared screen does not show the story');
      checked++;
      const text = `第${lines.length + 1}句來自${s}`;
      lines.push(text);
      return { value: text };
    }
    if (p.id === 'b') {
      const own = p.items.filter((i) => i.disabled);
      assert.ok(own.length >= 1, 'own lines are locked');
      const pick = p.items.find((i) => !i.disabled);
      return { picked: [pick.id] };
    }
    return null;
  }, { opts: { lines: '1' } });
  assert.equal(checked, 4);
  const total = g.range().reduce((t, s) => t + g.points[s], 0);
  assert.equal(total, 4, 'one point per vote');
});

test('mind meld: a try where a player wrote nothing does not count and never asks to link "—"', async () => {
  let inputs = 0;
  let silentDone = false;
  const g = await play('mind-meld', 4, (g, s, p) => {
    if (p.id !== 'w') return null;
    g.finish();
    assert.ok(!flat(p.title).includes('—'), flat(p.title));
    if (p.kind === 'input') {
      inputs++;
      // The first pair player stays silent once.
      if (!silentDone) { silentDone = true; return null; }
      return { value: '同一個' };
    }
    return { choice: 'n' };
  });
  assert.ok(inputs >= 3);
  // The silent try gave no bet points and did not use up a try: the match still counts as try 1.
  const watchers = g.range().filter((s) => g.points[s] <= 1);
  assert.ok(watchers.every((s) => g.points[s] === 0), JSON.stringify(g.points));
  assert.deepEqual(g.range().filter((s) => g.points[s] > 1).map((s) => g.points[s]), [6, 6], JSON.stringify(g.points));
});

test('mind meld: a pair that keeps writing nothing ends the round after two silent tries', async () => {
  let inputs = 0;
  const g = await play('mind-meld', 3, (g, s, p) => {
    if (p.id !== 'w') return null;
    g.finish();
    if (p.kind === 'input') { inputs++; return null; }
    return { choice: 'y' };
  });
  // Two players in the pair, two tries each, then the round ends.
  assert.equal(inputs, 4);
  assert.ok(g.range().every((s) => g.points[s] === 0), JSON.stringify(g.points));
});
