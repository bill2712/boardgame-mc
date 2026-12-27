// Gift Swap Mayhem: who holds what, who may be forced, what stays secret, and the votes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoomRuntime } from '../js/room/runtime.js';
import { ROOM_GAMES } from '../js/room/games/index.js';
import { CARDS, PTS, ACTS, FORFEITS, minutes } from '../js/room/games/gifts.js';

const engine = ROOM_GAMES['gift-swap'];
const rand = (a) => a[Math.floor(Math.random() * a.length)];
const defaults = Object.fromEntries(engine.options.map((o) => [o.id, o.default]));
const flat = (b) => [].concat(b || []).filter(Boolean);
const table = (g) => flat(g.pub.board).find((b) => b.kind === 'gifts');

/** Random answers, unless script(g, seat, panel) returns something ({} data, or false to stay silent). */
function answer(p) {
  if (p.kind === 'buttons') return { choice: rand(p.buttons).id };
  if (p.kind === 'pick') {
    if (p.none && Math.random() < 0.2) return { picked: [] };
    return { picked: p.items.map((i) => i.id).sort(() => Math.random() - 0.5).slice(0, p.rules[0].count) };
  }
  if (p.kind === 'input') return Math.random() < 0.3 && p.skip ? { skip: true } : { value: rand(['茶杯', 'Socks', '蠟燭', '一本書']) };
  return null;
}
async function play(n, opts = {}, { script = () => null, onChange = () => {} } = {}) {
  const g = new RoomRuntime({ seats: Array.from({ length: n }, (_, i) => ({ seat: i + 1, name: `P${i + 1}x` })), scale: 0.0005 });
  const seen = new WeakSet();
  g.lines = [];
  const say = g.say.bind(g);
  g.say = (t, o) => { g.lines.push(t.en); return say(t, o); };
  g.onChange = () => {
    onChange(g);
    for (const s of g.range()) {
      const p = g.priv.get(s).panel;
      if (!p || p.kind === 'info' || seen.has(p)) continue;
      seen.add(p);
      setTimeout(() => {
        if (g.priv.get(s).panel !== p) return;
        const a = script(g, s, p) ?? answer(p);
        if (a) g.action(s, p.id, a);
      }, Math.random() * 2);
    }
  };
  let timer;
  await Promise.race([engine.run(g, { roles: {}, opts: { ...defaults, ...opts } }), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('did not finish')), 25000); })]);
  clearTimeout(timer);
  return g;
}
const broughtBy = (g) => new Map(g.range().map((s) => [Number(g.priv.get(s).notes[0].en.match(/No\. (\d+)/)[1]), s]));
/** Hold on to one card all game: every turn chooses it when it is offered. */
const wants = (id) => (g, s, p) => (p.id === 'card' ? { choice: p.buttons.some((b) => b.id === id) ? id : 'pass' } : null);

test('gifts: every gift is always held by exactly one player, and nobody ends with their own', async () => {
  await Promise.all([3, 4, 5, 8, 10, 15, 20].flatMap((n) => [1, 2, 3].map(async (k) => {
    let first = null;
    const g = await play(n, { rounds: k === 3 ? 1 : 2, shields: k - 1, open: k === 2 ? 'all' : 'one' }, { onChange: (x) => {
      const t = table(x);
      if (!t) return;
      assert.deepEqual(t.items.map((i) => i.n), Array.from({ length: n }, (_, i) => i + 1), 'all the gifts, one each');
      assert.equal(new Set(t.items.map((i) => i.seat)).size, n);
      first ??= t;
    } });
    const by = broughtBy(g);
    for (const it of first.items) assert.notEqual(by.get(it.n), it.seat, `n=${n}: drew their own gift`);
    for (const r of g.pub.reveal.rows) {
      const no = Number(r.main.en.match(/No\. (\d+)/)[1]);
      assert.notEqual(by.get(no), r.seat, `n=${n}: went home with their own gift`);
      assert.match(r.sub.en, new RegExp(`From P${by.get(no)}x `));
    }
  })));
});

test('gifts: nobody else learns who brought what before the reveal', async () => {
  for (const n of [3, 9]) {
    let by = null;
    await play(n, { more: false }, { onChange: (g) => {
      if (g.range().every((s) => g.priv.get(s).notes.length)) by ??= broughtBy(g);
      const t = table(g);
      if (!t || !by || /Vote|Last swap|reveal/i.test(g.pub.phase.title.en)) return;
      assert.ok(t.items.every((i) => i.by === null));
      assert.ok(!('giver' in t.items[0]));
      for (const s of g.range()) {
        const told = g.lines.filter((l) => l.startsWith(`P${s}x now knows`)).length;
        assert.ok(g.priv.get(s).notes.length <= 1 + told + 1, 'a phone only knows its own gift and what its spies found');
      }
    } });
  }
});

test('gifts: the hint card does not show on any phone but the giver\'s whose gift it is', async () => {
  let checked = 0;
  for (let i = 0; i < 6 && !checked; i++) {
    await play(6, { rounds: 4, shields: 0 }, { script: wants('hint'), onChange: (g) => {
      const typing = g.range().filter((s) => g.priv.get(s).panel?.id === 'newhint');
      if (typing.length !== 5) return;
      checked++;
      assert.equal(typing.filter((s) => /is yours/.test(g.priv.get(s).panel.title.en)).length, 1);
      assert.equal(new Set(typing.map((s) => g.priv.get(s).panel.button.en)).size, 1, 'all phones look alike');
    } });
  }
  assert.ok(checked, 'the card came up');
});

test('gifts: every party card comes up and does something', async () => {
  const ids = Object.keys(CARDS);
  await Promise.all(ids.map(async (id) => {
    const used = `plays "${CARDS[id].t[1].replace('!', '')}"`;
    let hit = 0;
    for (let i = 0; i < 12 && !hit; i++) hit += (await play(6, { rounds: 4 }, { script: wants(id) })).lines.filter((l) => l.includes(used)).length;
    assert.ok(hit, `${id} was never played`);
  }));
});

test('gifts: a shield blocks a forced swap and is used up; without shields nobody can block', async () => {
  let blocks = 0;
  const script = (g, s, p) => (p.id === 'shield' ? { choice: 'block' } : wants('force')(g, s, p));
  for (let i = 0; i < 5 && !blocks; i++) {
    const g = await play(5, { rounds: 4, shields: 1, finale: false, comfort: false }, { script });
    blocks = g.lines.filter((l) => l.includes('blocked it with a shield')).length;
    assert.ok(blocks <= 5, 'one shield each');
  }
  assert.ok(blocks);
  const none = await play(5, { rounds: 4, shields: 0 }, { script });
  assert.equal(none.lines.filter((l) => l.includes('blocked')).length, 0);
});

test('gifts: a locked gift cannot be chosen or blown away', async () => {
  let checked = 0;
  for (let i = 0; i < 6 && !checked; i++) await play(6, { rounds: 4 }, { script: (g, s, p) => (p.id === 'card' ? { choice: (p.buttons.find((b) => b.id === 'lock') || rand(p.buttons)).id } : null), onChange: (g) => {
    const locked = (table(g)?.items || []).filter((i) => i.lock).map((i) => i.seat);
    for (const s of g.range()) {
      const p = g.priv.get(s).panel;
      if (p?.id !== 'gift' || /shield will you steal|Whose secret/.test(p.title.en) || !/Swaps/.test(g.pub.phase.title.en)) continue;
      for (const x of locked) { checked++; assert.ok(!p.items.some((i) => i.id === `g${x}`), 'a locked gift is not on offer'); }
    }
  } });
  assert.ok(checked, "a locked gift was never tested");
});

test('gifts: nobody can vote for the gift they brought; the giver of the best one scores', async () => {
  let by = null;
  const g = await play(6, { guess: false, more: false, forfeit: false, comfort: false }, { script: (x, s, p) => {
    by ??= broughtBy(x);
    if (p.id !== 'best') return null;
    assert.ok(!p.items.some((i) => by.get(i.gift) === s), 'own gift on the ballot');
    return { picked: [(p.items.find((i) => i.gift === 1) || p.items[0]).id] };
  } });
  const giver = by.get(1);
  assert.equal(g.points[giver], PTS.best);
  assert.equal(Object.values(g.points).reduce((a, b) => a + b, 0), PTS.best, 'the worst gift earns nothing');
  assert.equal(g.priv.get(giver).outcome, 'win');
  // A cheating phone that sends its own gift anyway is ignored.
  let sent = 0;
  await play(4, { more: false }, { script: (x, s, p) => {
    if (p.id !== 'best') return null;
    const mine = [...broughtBy(x)].find(([, y]) => y === s)[0];
    x.action(s, 'best', { picked: [`g${mine}`] });
    assert.equal(x.priv.get(s).panel, p, 'still asking');
    sent++;
    return null;
  } });
  assert.ok(sent);
});

test('gifts: guessing the giver scores, even when the gift moves again afterwards', async () => {
  let by = null;
  const g = await play(5, { more: false, forfeit: false, comfort: true }, { script: (x, s, p) => {
    by ??= broughtBy(x);
    if (p.id === 'who') return { picked: [`p${by.get(table(x).items.find((i) => i.seat === s).n)}`] };
    if (p.id === 'best') return false; // nobody votes: only the guesses count
    return null;
  } });
  for (const s of g.range()) assert.equal(g.points[s], PTS.guess);
});

test('gifts: the host can end the swapping early', async () => {
  const g = await play(8, { rounds: 4, finale: false }, { onChange: (x) => { if (/Get the|draw|Opening|Vote/.test(x.pub.phase?.title.en)) assert.ok(!x.canCut, 'the button is only there while swapping'); if (/ 2\/32$/.test(x.pub.phase?.title.en) && !x.wantsFinish) x.finish(); } });
  assert.ok(g.wantsFinish);
  assert.equal(g.canCut, false);
  assert.ok(g.lines.filter((l) => /your turn\.$/.test(l)).length < 4);
  assert.ok(engine.finish.label.zh && !engine.endless);
});

test('gifts: players who leave, and a table that never answers, do not stop the game', async () => {
  for (const when of [/Get the gifts/, /The draw/, /Swaps 3/, /Opening/, /Vote: worst/]) {
    let left = false;
    const g = await play(5, {}, { onChange: (x) => { if (!left && when.test(x.pub.phase?.title.en)) { left = true; setTimeout(() => { x.removeSeat(2); x.removeSeat(4); }, 1); } } });
    assert.ok(g.pub.reveal, String(when));
    assert.equal(g.pub.reveal.rows.length, 5);
  }
  const silent = await play(4, {}, { script: (g, s, p) => (p.id === 'hint' ? { skip: true } : false) });
  assert.ok(silent.pub.reveal);
});

test('gifts: what players type is trimmed, and the lists are long enough', async () => {
  const g = await play(4, {}, { script: (x, s, p) => (p.kind === 'input' ? { value: `  ${'長'.repeat(80)}  ` } : null) });
  for (const r of g.pub.reveal.rows) assert.ok([...r.main.zh].length < 32, r.main.zh);
  assert.ok(ACTS.length >= 15 && FORFEITS.length >= 10);
  for (const l of [ACTS, FORFEITS]) assert.equal(new Set(l.map((x) => x[0])).size, l.length);
});

test('gifts: the hint step does not end on the giver\'s own tap', async () => {
  let checked = 0;
  for (let i = 0; i < 6 && !checked; i++) {
    let by = null;
    let sentAt = 0;
    await play(6, { rounds: 4, shields: 0 }, {
      script: (g, s, p) => {
        if (p.id !== 'newhint') return wants('hint')(g, s, p);
        if (/is yours/.test(p.title.en)) { by = s; sentAt = 1; return { value: 'giver' }; } // the giver is first
        setTimeout(() => { if (g.priv.get(s).panel === p) g.action(s, 'newhint', { value: 'fake' }); }, 9);
        return false;
      },
      onChange: (g) => {
        if (!sentAt || g.priv.get(by)?.panel?.title.en !== '✍️ Sent') return;
        const typing = g.range().filter((s) => g.priv.get(s).panel?.id === 'newhint').length;
        if (typing) checked++; // the giver has sent, and the others are still writing
      },
    });
  }
  assert.ok(checked);
});

test('gifts: inside info goes to one phone only, and it is true', async () => {
  let notes = 0;
  for (let i = 0; i < 6 && !notes; i++) {
    const g = await play(6, { rounds: 4 }, { script: wants('spy') });
    const by = broughtBy(g);
    for (const s of g.range()) {
      const seen = new Set();
      for (const x of g.priv.get(s).notes.slice(1)) {
        const [, no, who] = x.en.match(/No\. (\d+) was brought by P(\d+)x/);
        assert.equal(by.get(Number(no)), Number(who));
        assert.notEqual(Number(who), s, 'not about their own gift');
        assert.ok(!seen.has(no), 'never the same secret twice');
        seen.add(no);
        notes++;
      }
    }
  }
  assert.ok(notes);
  const off = await play(5, { rounds: 4, guess: false }, { script: (g, s, p) => { if (p.id === 'card') assert.ok(!p.buttons.some((b) => b.id === 'spy'), 'useless without the guessing round'); return null; } });
  assert.ok(off.pub.reveal);
});

test('gifts: a tie for the worst or the best gets one run-off; all level means no worst gift', async () => {
  // Three players in a ring: everybody votes for a different gift, both times.
  const ring = (g, s, p) => {
    if (p.id !== 'best') return null;
    const by = broughtBy(g);
    return { picked: [p.items.find((i) => by.get(i.gift) === (s % 3) + 1).id] };
  };
  const g = await play(3, { more: false, guess: false }, { script: ring });
  assert.equal(g.lines.filter((l) => l.startsWith('A tie! Vote again')).length, 2, 'one run-off each for worst and best');
  assert.ok(g.lines.some((l) => /no worst gift/.test(l)));
  assert.ok(!g.lines.some((l) => /forfeit/.test(l)), 'so nobody pays for it');
  assert.deepEqual(Object.values(g.points), [3, 3, 3], 'the best is shared');
  assert.ok(!g.range().some((s) => g.priv.get(s).outcome === 'lose'));
});

test('gifts: somebody who leaves right after being chosen is not swapped with', async () => {
  let gone = 0;
  for (let i = 0; i < 8 && !gone; i++) {
    let out = null;
    const g = await play(6, { rounds: 3, shields: 0, finale: false }, { script: (x, s, p) => {
      if (p.id === 'gift' && !out && /Whose gift/.test(p.title.en)) { out = Number(p.items[0].id.slice(1)); setTimeout(() => x.removeSeat(out), 0); return { picked: [p.items[0].id] }; }
      return wants('force')(x, s, p);
    } });
    if (g.lines.some((l) => l.includes('has left, so there is no swap'))) gone++;
    assert.ok(g.pub.reveal);
  }
  assert.ok(gone);
});

test('gifts: white text can be read on every party colour, and every wrapping paper is different', async () => {
  const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('../js/room/games/gifts.js', import.meta.url), 'utf8'));
  const lists = src.split('\n').filter((l) => !/TINTS|^  \[?\['#/.test(l)).flatMap((l) => [...l.matchAll(/\[('#[0-9a-f]{6}'(?:, '#[0-9a-f]{6}')*)\]/g)].map((m) => m[1].match(/#[0-9a-f]{6}/g)));
  assert.ok(lists.length > 20);
  for (const l of lists) { assert.equal(l.length, 3, `three colours: ${l}`); for (const c of l) assert.ok(1.05 / (lum(c) + 0.05) >= 4.5, `${c} is too light for white text`); }
  const w = await import('node:fs').then((fs) => fs.readFileSync(new URL('../js/room/widgets.js', import.meta.url), 'utf8'));
  const papers = w.slice(w.indexOf('const PAPER = ['), w.indexOf('const paperOf')).match(/\['#.*?'\]/g);
  assert.equal(papers.length, engine.max);
  assert.equal(new Set(papers.map((x) => x.split(',').slice(0, 2).join())).size, engine.max);
  assert.equal(new Set(papers.map((x) => x.split(',')[4])).size, engine.max, 'and its own bow');
});

test('gifts: the lobby says how long it takes and how to make it shorter', () => {
  assert.equal(minutes({ rounds: 2, open: 'one' }, 8), 20);
  assert.ok(minutes({ rounds: 1, open: 'all' }, 20) < minutes({ rounds: 2, open: 'one' }, 20));
  assert.match(JSON.stringify(engine.check({ roles: {}, opts: defaults }, 20)), /減少回合/);
  assert.doesNotMatch(JSON.stringify(engine.check({ roles: {}, opts: defaults }, 8)), /減少回合/);
});
