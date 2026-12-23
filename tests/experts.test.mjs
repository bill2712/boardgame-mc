// Phony Experts: roles, secrets, scoring, changing the term, and its list of topics.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoomRuntime } from '../js/room/runtime.js';
import { ROOM_GAMES } from '../js/room/games/index.js';
import { PTS } from '../js/room/games/experts.js';
import { TOPICS, ANGLES } from '../js/room/games/topics.js';
import { setRandom, seededRandom } from '../js/util.js';

const flat = (x) => JSON.stringify(x ?? '');
const engine = ROOM_GAMES['phony-experts'];
const topicOn = (g) => TOPICS.find((t) => t.t[0] === [].concat(g.pub.board)[0].big.zh);
const isReal = (g, s) => g.priv.get(s).card?.title.zh === '真專家';
const realOf = (g) => g.range().find((s) => isReal(g, s));

/** Play with scripted answers: respond(g, seat, panel) returns what to send, or null to stay silent. */
async function play(n, respond, { seed = 3, opts = {}, watch = () => {}, scale = 0.0004 } = {}) {
  setRandom(seededRandom(seed));
  const g = new RoomRuntime({ seats: Array.from({ length: n }, (_, i) => ({ seat: i + 1, name: `P${i + 1}` })), scale });
  const setup = { roles: {}, opts: { ...Object.fromEntries(engine.options.map((o) => [o.id, o.default])), ...opts } };
  const seen = new WeakSet();
  g.onChange = () => {
    watch(g);
    for (const s of g.range()) {
      const p = g.priv.get(s).panel;
      if (!p || seen.has(p) || p.kind === 'info' || p.done) continue;
      seen.add(p);
      setTimeout(() => {
        if (g.priv.get(s).panel !== p) return;
        const a = respond(g, s, p);
        if (a) g.action(s, p.id, a);
      }, 1);
    }
  };
  try { await engine.run(g, setup); } finally { setRandom(null); }
  return g;
}
/** Everyone plays along; pick(g) is the seat the judge chooses. */
const script = (pick, rounds = 1) => (g, s, p) => {
  if (g.pub.round >= rounds) g.finish();
  if (p.id === 'know') return { choice: 'new' };
  if (p.id === 'ready') return {};
  if (p.id === 'turnDone') return { choice: 'done' };
  if (p.id === 'judge') { const x = pick(g, s); return x ? { picked: [`p${x}`] } : null; }
  return null;
};

test('phony experts: one real expert, who alone sees the meaning; the judge has no card', async () => {
  for (const n of [4, 7, 10, 12]) {
    let looked = 0;
    await play(n, script((g) => realOf(g)), {
      seed: n,
      watch: (g) => {
        if (g.pub.reveal || g.pub.phase?.title.zh === '答案' || !g.pub.board) return;
        const t = topicOn(g);
        if (!t || !realOf(g)) return;
        const withPanel = g.range().filter((s) => g.priv.get(s).panel);
        if (withPanel.length < n || !g.priv.get(realOf(g)).card.body[0].zh.includes(t.d[0])) return;
        looked++;
        assert.equal(g.range().filter((s) => isReal(g, s)).length, 1);
        assert.equal(g.range().filter((s) => !g.priv.get(s).card).length, 1, 'only the judge has no card');
        assert.ok(!flat(g.pub).includes(t.d[0]) && !flat(g.pub).includes(t.d[1]), 'the meaning is not on the shared screen');
        for (const s of g.range()) if (!isReal(g, s)) assert.ok(!flat(g.priv.get(s)).includes(t.d[0]), 'nor on another phone');
        const teams = new Set(g.range().map((s) => g.priv.get(s).card?.team).filter(Boolean));
        assert.equal(teams.size, 1, 'the card colour does not give it away');
      },
    });
    assert.ok(looked > n, `${n} players: looked ${looked} times`);
  }
});

test('phony experts: scores for a right choice, a wrong one and none', async () => {
  let real;
  let judge;
  const right = await play(6, script((g, s) => { judge = s; real = realOf(g); return real; }));
  assert.equal(right.points[judge], PTS.judge);
  assert.equal(right.points[real], PTS.real);
  assert.equal(Object.values(right.points).reduce((a, b) => a + b, 0), PTS.judge + PTS.real);

  let fooled;
  const wrong = await play(6, script((g, s) => { fooled = g.range().find((x) => x !== s && !isReal(g, x)); return fooled; }));
  assert.equal(wrong.points[fooled], PTS.phony);
  assert.equal(Object.values(wrong.points).reduce((a, b) => a + b, 0), PTS.phony);

  const none = await play(6, script(() => null));
  assert.equal(Object.values(none.points).reduce((a, b) => a + b, 0), 0);
});

test('phony experts: with 10 everyone judges once in 10 rounds, everyone explains, no term repeats', async () => {
  const judges = [];
  const terms = [];
  let turns = 0;
  await play(10, (g, s, p) => {
    if (p.id === 'judge') { judges.push(s); terms.push(topicOn(g).t[0]); }
    if (p.id === 'turnDone') turns++;
    return script((g) => realOf(g), 10)(g, s, p);
  });
  assert.equal(new Set(judges).size, 10);
  assert.equal(judges.length, 10);
  assert.equal(turns, 90, '9 experts in each of 10 rounds');
  assert.equal(new Set(terms).size, 10);
});

test('phony experts: the judge can change a term they know, 3 times at most, and roles are dealt again', async () => {
  const terms = new Set();
  let asked = 0;
  const g = await play(8, (g, s, p) => {
    if (p.id === 'know') {
      asked++;
      terms.add(topicOn(g).t[0]);
      const swap = p.buttons.some((b) => b.id === 'swap');
      assert.equal(swap, asked < 4);
      return { choice: swap ? 'swap' : 'new' };
    }
    return script((g) => realOf(g))(g, s, p);
  });
  assert.equal(asked, 4);
  assert.equal(terms.size, 4);
  assert.ok(g.pub.reveal);
});

test('phony experts: phony experts get different ideas, which can be turned off', async () => {
  for (const hints of [true, false]) {
    const ideas = new Map();
    await play(12, (g, s, p) => {
      if (p.id === 'ready' && !isReal(g, s)) ideas.set(s, g.priv.get(s).card.body[1]?.zh);
      return script((g) => realOf(g))(g, s, p);
    }, { opts: { hints } });
    assert.equal(ideas.size, 10);
    assert.equal(new Set(ideas.values()).size, hints ? 10 : 1);
  }
});

test('phony experts: a real expert or judge who leaves does not stop the game', async () => {
  for (const who of ['real', 'judge']) {
    let out = false;
    const g = await play(6, (g, s, p) => {
      if (p.id === 'turnDone' && !out) {
        out = true;
        g.removeSeat(who === 'real' ? realOf(g) : g.range().find((x) => !g.priv.get(x).card));
      }
      return script((g) => realOf(g))(g, s, p);
    });
    assert.ok(g.pub.reveal);
    assert.equal(Object.values(g.points).reduce((a, b) => a + b, 0), 0);
  }
});

test('phony experts: at least 250 terms, each different, with a full explanation that fits a phone', () => {
  assert.ok(TOPICS.length >= 250);
  assert.equal(new Set(TOPICS.map((x) => x.t[0])).size, TOPICS.length);
  assert.equal(new Set(TOPICS.map((x) => x.t[1])).size, TOPICS.length);
  for (const { t, d } of TOPICS) {
    assert.match(t[0], /\p{Script=Han}/u);
    assert.ok(d[0].length >= 15 && d[0].length <= 80, `${t[0]}: ${d[0].length}`);
    assert.ok(d[1].length >= 40 && d[1].length <= 200, `${t[1]}: ${d[1].length}`);
    assert.doesNotMatch(d[1], /\p{Script=Han}/u);
  }
  assert.ok(ANGLES.length >= engine.max - 2, 'an idea for every phony expert');
});
