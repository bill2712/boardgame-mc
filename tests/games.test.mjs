// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES, makeSetup } from '../js/games/index.js';
import { resolveNight, checkWin, defaultRoles as wwDefaults } from '../js/games/werewolf.js';
import { defaultRoles as onuwDefaults } from '../js/games/one-night.js';
import { EVIL_BY_N, QUESTS } from '../js/games/avalon.js';
import { undercoverWinner } from '../js/games/undercover.js';
import { tx, shuffle, pick, randInt, range, fmtTime, spokenDuration, joinNames } from '../js/util.js';

const isText = (o) => o && typeof o === 'object' && typeof o.zh === 'string' && typeof o.en === 'string' && o.zh && o.en;

/** A fake ctx that answers every prompt randomly and records narration. */
function mockCtx(setup, { maxSteps = 4000 } = {}) {
  const lines = [];
  let steps = 0;
  const tick = () => { if (++steps > maxSteps) throw new Error('script did not finish'); };
  // Fake DOM node: any property is another callable fake node.
  const node = () => new Proxy(function fake() {}, {
    get: (t, k) => {
      if (k === 'then') return undefined;
      if (k === Symbol.toPrimitive) return () => '';
      return k in t ? t[k] : node();
    },
    apply: () => node(),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  const checkText = (text) => {
    if (typeof text === 'string') return;
    assert.ok(isText(text), `bad text: ${JSON.stringify(text)}`);
    assert.ok(!/undefined|NaN|\[object/.test(text.zh + text.en), `broken text: ${JSON.stringify(text)}`);
  };
  return {
    lines,
    setup, n: setup.n, settings: { uiLang: 'zh' },
    h: () => node(), tx, L: (o) => (typeof o === 'string' ? o : o?.zh ?? ''), N: (o) => o?.zh ?? '', t: (k) => k,
    shuffle, pick, randInt, range, fmtTime, spokenDuration, joinNames,
    async say(text) { tick(); checkText(text); lines.push(text.zh ?? text); },
    async act() { tick(); },
    async wait() { tick(); },
    async timer(sec, o = {}) {
      tick();
      assert.ok(sec > 0, 'timer needs positive seconds');
      if (o.title) checkText(o.title);
      const b = o.buttons?.length && Math.random() < 0.8 ? o.buttons[0].id : 'end';
      return { elapsed: sec * Math.random(), remaining: 0, reason: b };
    },
    async buttons(o) { tick(); o.buttons.forEach((b) => checkText(b.label)); return pick(o.buttons).id; },
    async ready() { tick(); return 'ok'; },
    async choose(o) {
      tick();
      const ok = o.items.filter((i) => !i.disabled).map((i) => i.id);
      // Mostly pick real targets so games end.
      if (ok.length && (Math.random() < 0.85 || !o.extra?.length)) return pick(ok);
      return pick(o.extra).id;
    },
    async chooseMany(o) {
      tick();
      checkText(o.title);
      const ok = shuffle(o.items.filter((i) => !i.disabled).map((i) => i.id));
      if (ok.length >= (o.min || 1) && (Math.random() < 0.85 || !o.extra?.length)) return ok.slice(0, Math.max(o.min || 1, randInt(o.min || 1, ok.length)));
      return pick(o.extra).id;
    },
    async deal(cards) {
      tick();
      assert.equal(cards.length, setup.n, 'one card per player');
      cards.forEach((c, i) => { assert.equal(c.seat, i + 1); checkText(c.title); });
    },
    async widget(build) {
      tick();
      let result;
      const runner = { paused: false, abortPromise: Promise.reject(new Error('stop')) };
      runner.abortPromise.catch(() => {});
      build((v) => { result = v; }, runner);
      // Widgets finish on taps or timers; answer like a real one would.
      if (result !== undefined) return result;
      return setup.__game === 'codenames' ? { winner: pick(['red', 'blue']), why: pick(['agents', 'assassin']) } : randInt(0, 8);
    },
    vibrate() {}, name: () => null, result() {},
    board() {}, stage() {}, phase(text) { checkText(text); }, sfx() {},
    seat: (n) => tx(`${n}號`, `player ${n}`),
    seats: (list) => joinNames(list.map((n) => tx(`${n}號`, `${n}`))),
  };
}

for (const game of GAMES) {
  test(`${game.id}: metadata is bilingual`, () => {
    assert.ok(isText(game.name) && isText(game.tagline));
    assert.ok(game.rules.zh.length && game.rules.en.length);
    game.roles.forEach((r) => assert.ok(isText(r.name), r.id));
    game.options.forEach((o) => assert.ok(isText(o.label), o.id));
    assert.ok(['deduction', 'party', 'word', 'tool'].includes(game.category), 'category');
    assert.equal(game.colors.length, 2, 'colors');
    assert.ok(game.aka.length > 0, 'aka');
    assert.ok(game.tips.zh.length && game.tips.zh.length === game.tips.en.length, 'tips');
    assert.ok(game.faq.length && game.faq.every((f) => isText(f.q) && isText(f.a)), 'faq');
  });

  test(`${game.id}: Chinese text is standard written Chinese`, () => {
    const all = JSON.stringify([game.name, game.tagline, game.rules.zh, game.roles, game.options, game.tips.zh, game.faq]);
    assert.doesNotMatch(all, /[唔冇嘅咗揀睇嚟佢喺啲嘢俾畀晒攞]|而家|邊個/, 'Cantonese colloquial found');
  });

  test(`${game.id}: default setup is valid for every player count`, () => {
    for (let n = game.players.min; n <= game.players.max; n++) {
      const s = makeSetup(game, n);
      const res = game.check(s);
      assert.deepEqual(res.errors, [], `${n} players: ${JSON.stringify(res.errors)}`);
      assert.ok(isText(res.summary));
      if (game.roles.length) assert.equal(game.deck(s).length, game.id === 'one-night' ? n + 3 : n, `${n} players deck size`);
    }
  });

  test(`${game.id}: script runs to the end for every player count and option mix`, async () => {
    for (let n = game.players.min; n <= game.players.max; n++) {
      for (let rep = 0; rep < 6; rep++) {
        const s = makeSetup(game, n);
        // Randomise options.
        for (const o of game.options) {
          if (o.type === 'toggle') s.opts[o.id] = Math.random() < 0.5;
          if (o.type === 'select') s.opts[o.id] = pick(o.choices).value;
        }
        if (game.check(s).errors.length) continue;
        s.__game = game.id;
        const ctx = mockCtx(s);
        await game.run(ctx, s);
        assert.ok(ctx.lines.length > 0, 'said something');
      }
    }
  });
}

test('avalon tables', () => {
  for (let n = 5; n <= 10; n++) {
    assert.equal(QUESTS[n].length, 5);
    assert.ok(EVIL_BY_N[n] < n / 2);
  }
});

test('one night: default decks are players + 3', () => {
  for (let n = 3; n <= 10; n++) {
    const total = Object.values(onuwDefaults(n)).reduce((a, b) => a + b, 0);
    assert.equal(total, n + 3);
  }
});

test('werewolf: night resolution', () => {
  assert.deepEqual(resolveNight({ wolfTarget: 3, guardTarget: null, saved: false, poisonTarget: null }), [3]);
  assert.deepEqual(resolveNight({ wolfTarget: 3, guardTarget: 3, saved: false, poisonTarget: null }), []);
  assert.deepEqual(resolveNight({ wolfTarget: 3, guardTarget: null, saved: true, poisonTarget: null }), []);
  assert.deepEqual(resolveNight({ wolfTarget: 3, guardTarget: 3, saved: true, poisonTarget: null }), [3], 'guarded and healed dies');
  assert.deepEqual(resolveNight({ wolfTarget: 3, guardTarget: 5, saved: false, poisonTarget: 5 }), [3, 5], 'poison ignores guard');
  assert.deepEqual(resolveNight({ wolfTarget: null, guardTarget: null, saved: false, poisonTarget: null }), []);
});

test('werewolf: win conditions', () => {
  const P = (list) => list.map(([role, alive], i) => ({ seat: i + 1, role, alive }));
  assert.equal(checkWin(P([['wolf', false], ['seer', true], ['villager', true]]), 'side'), 'good');
  assert.equal(checkWin(P([['wolf', true], ['seer', false], ['villager', true]]), 'side'), 'evil');
  assert.equal(checkWin(P([['wolf', true], ['seer', false], ['villager', true]]), 'all'), null);
  assert.equal(checkWin(P([['wolf', true], ['seer', false], ['villager', false]]), 'all'), 'evil');
  for (let n = 6; n <= 16; n++) {
    const r = wwDefaults(n);
    assert.ok(Object.values(r).reduce((a, b) => a + b, 0) <= n);
  }
});

test('undercover: win conditions', () => {
  const P = (list) => list.map(([role, alive], i) => ({ seat: i + 1, role, alive }));
  assert.equal(undercoverWinner(P([['civilian', true], ['civilian', true], ['undercover', false]])), 'civilian');
  assert.equal(undercoverWinner(P([['civilian', true], ['civilian', false], ['undercover', true]])), 'undercover');
  assert.equal(undercoverWinner(P([['civilian', true], ['civilian', true], ['civilian', true], ['undercover', true]])), null);
});

test('util helpers', () => {
  assert.equal(fmtTime(65), '1:05');
  assert.deepEqual(spokenDuration(75), { zh: '1分鐘15秒', en: '1 minute 15 seconds' });
  assert.deepEqual(joinNames([tx('梅林', 'Merlin'), tx('莫甘娜', 'Morgana')]), { zh: '梅林和莫甘娜', en: 'Merlin and Morgana' });
  assert.equal(shuffle(range(1, 10)).length, 10);
});

test('codenames word pool has no duplicates and enough words', async () => {
  const { wordPool } = await import('../js/games/words.js');
  const pool = wordPool();
  assert.ok(pool.length >= 25 * 4);
  assert.equal(new Set(pool.map((w) => w[0])).size, pool.length);
});

test('simplified Chinese conversion', async () => {
  const { toHans } = await import('../js/i18n.js');
  assert.equal(toHans('芝士大盜'), '奶酪大盗');
  assert.equal(toHans('請關閉靜音模式'), '请关闭静音模式');
  assert.equal(toHans('搜尋遊戲'), '搜寻游戏');
});

test('restoreSetup drops stale or broken saved values', async () => {
  const { restoreSetup, gameById } = await import('../js/games/index.js');
  const ww = gameById('werewolf');
  const s = restoreSetup(ww, { n: 9, roles: { wolf: 99, seer: 0, hunter: 'x' }, opts: { win: 'gone', speak: 9999, reveal: 'yes' } });
  assert.equal(s.n, 9);
  assert.equal(s.roles.wolf, ww.defaults(9).roles.wolf, 'out-of-range role count ignored');
  assert.equal(s.roles.seer, 0, 'valid saved choice kept');
  assert.equal(s.opts.win, 'side', 'unknown select value falls back to default');
  assert.equal(s.opts.speak, 60, 'out-of-range number falls back to default');
  assert.equal(s.opts.reveal, false, 'non-boolean toggle falls back to default');
  assert.equal(restoreSetup(ww, { n: 99 }).n, ww.players.default, 'bad player count');
  assert.equal(restoreSetup(ww, null).n, ww.players.default);
  assert.deepEqual(ww.check(restoreSetup(ww, { n: 6, roles: { wolf: 5 } })).errors, []);
});

test('role strategy tips point at real roles and are bilingual', async () => {
  const { ROLE_TIPS } = await import('../js/content.js');
  for (const [gameId, roles] of Object.entries(ROLE_TIPS)) {
    const game = GAMES.find((g) => g.id === gameId);
    assert.ok(game, `unknown game ${gameId}`);
    for (const [roleId, tips] of Object.entries(roles)) {
      assert.ok(game.roles.some((r) => r.id === roleId), `${gameId}: unknown role ${roleId}`);
      assert.ok(tips.zh.length && tips.zh.length === tips.en.length, `${gameId}/${roleId} tips`);
      assert.doesNotMatch(tips.zh.join(''), /[唔冇嘅咗揀睇嚟佢喺啲嘢俾畀晒攞]|而家|邊個/, `${gameId}/${roleId} Cantonese`);
    }
  }
});

test('wavelength scoring and mafia win check', async () => {
  const { wavelengthScore } = await import('../js/games/wavelength.js');
  assert.equal(wavelengthScore(50, 50), 4);
  assert.equal(wavelengthScore(50, 56), 3);
  assert.equal(wavelengthScore(50, 62), 2);
  assert.equal(wavelengthScore(50, 70), 0);
  const { mafiaWinner } = await import('../js/games/mafia.js');
  const P = (list) => list.map(([role, alive], i) => ({ seat: i + 1, role, alive }));
  assert.equal(mafiaWinner(P([['killer', false], ['civilian', true]])), 'good');
  assert.equal(mafiaWinner(P([['killer', true], ['civilian', true], ['police', false]])), 'evil');
  assert.equal(mafiaWinner(P([['killer', true], ['civilian', true], ['civilian', true]])), null);
});

test('custom words are parsed from settings', async () => {
  const { settings } = await import('../js/settings.js');
  const { customPairs, customWords, withCustom } = await import('../js/games/words.js');
  settings.customPairs = '蘋果,梨\n可樂，雪碧\nbad line\n';
  settings.customWords = '阿明\n\n 茶餐廳 \n';
  assert.deepEqual(customPairs().map((p) => p[0]), [['蘋果', '梨'], ['可樂', '雪碧']]);
  assert.deepEqual(customWords(), [['阿明', '阿明'], ['茶餐廳', '茶餐廳']]);
  assert.equal(withCustom([['a', 'a']], customWords(), 'custom').length, 2);
  assert.equal(withCustom([['a', 'a']], customWords(), 'mix').length, 3);
  assert.equal(withCustom([['a', 'a']], [], 'custom').length, 1, 'falls back when no custom words');
  settings.customPairs = ''; settings.customWords = '';
});

test('interface strings are standard written Chinese and both languages have the same keys', async () => {
  const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('../js/i18n.js', import.meta.url), 'utf8'));
  const zh = src.slice(src.indexOf('  zh: {'), src.indexOf('  en: {'));
  assert.doesNotMatch(zh, /[唔冇嘅咗揀睇嚟佢喺啲嘢俾畀晒攞]|而家|邊個|邊一位|望開/, 'Cantonese colloquial in UI strings');
  const keys = (block) => [...block.matchAll(/^ {4}(\w+):/gm)].map((m) => m[1]).sort();
  const en = src.slice(src.indexOf('  en: {'), src.indexOf('// Hong Kong words'));
  assert.deepEqual(keys(zh), keys(en));
});

test('every game with a winner side can be labelled on the end screen', () => {
  for (const g of GAMES) {
    if (g.teamNames) assert.ok(Object.values(g.teamNames).every(isText), `${g.id} teamNames`);
  }
});

test('guide articles are bilingual standard written Chinese', async () => {
  const { GUIDES } = await import('../js/guides.js');
  assert.equal(new Set(GUIDES.map((g) => g.id)).size, GUIDES.length);
  for (const g of GUIDES) {
    for (const k of ['title', 'short', 'desc']) assert.ok(isText(g[k]), `${g.id}.${k}`);
    const texts = [g.title, g.desc, g.intro, ...(g.buckets || []).map((b) => b.note), ...g.sections.flatMap((s) => [s.h, ...(s.p || []), ...(s.list || [])])].filter(Boolean);
    assert.ok(texts.every(isText), `${g.id} has text missing a language`);
    assert.doesNotMatch(texts.map((x) => x.zh).join(''), /[唔冇嘅咗揀睇嚟佢喺啲嘢俾畀晒攞掣]|而家|邊個|望開/, `${g.id} Cantonese`);
    for (const id of g.games) assert.ok(GAMES.some((x) => x.id === id), `${g.id} links unknown game ${id}`);
  }
});

test('one night: winner follows the official rules', async () => {
  const { onuwWinner } = await import('../js/games/one-night.js');
  const F = ['werewolf', 'seer', 'tanner', 'villager', 'minion', 'robber'];
  assert.deepEqual(onuwWinner(F, [1]), { winner: 'good', why: 'wolfDied' });
  assert.deepEqual(onuwWinner(F, [1, 3]), { winner: 'good', why: 'wolfAndTanner' });
  assert.deepEqual(onuwWinner(F, [3]), { winner: 'neutral', why: 'tanner' });
  assert.deepEqual(onuwWinner(F, [2]), { winner: 'evil', why: 'wolvesLive' });
  assert.deepEqual(onuwWinner(F, []), { winner: 'evil', why: 'wolvesLive' });
  const noWolf = ['seer', 'villager', 'minion', 'robber'];
  assert.deepEqual(onuwWinner(noWolf, []), { winner: 'good', why: 'noWolvesNoDeath' });
  assert.deepEqual(onuwWinner(noWolf, [1]), { winner: 'evil', why: 'minion' });
  assert.deepEqual(onuwWinner(noWolf, [3]), { winner: null, why: 'nobody' });
});

test('cheese thief: who is awake and who wins', async () => {
  const { cheeseWinner, awakeAt } = await import('../js/games/cheese-thief.js');
  assert.deepEqual(awakeAt([[3], [1], [3], [6]], 3), [1, 3]);
  assert.deepEqual(awakeAt([[3], [1], [3], [6]], 2), []);
  const roles = ['sleepy', 'thief', 'sleepy', 'fall', 'sleepy', 'sleepy'];
  assert.equal(cheeseWinner(roles, [2]), 'good');
  assert.equal(cheeseWinner(roles, [1, 2]), 'good', 'a tie that includes the thief');
  assert.equal(cheeseWinner(roles, [1]), 'evil');
  assert.equal(cheeseWinner(roles, [4]), 'neutral');
  assert.equal(cheeseWinner(roles, [2, 4]), 'neutral', 'the Fall Mouse wins alone');
});
