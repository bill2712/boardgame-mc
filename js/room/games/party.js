// Party games and tools in a room: Charades, Fishbowl, Picker, Table Timer.

import { tx, shuffle, pick } from '../../util.js';
import { wordPool, themed } from '../../games/words.js';
import { pickPanel, infoPanel, buttonsPanel, checkPick } from '../runtime.js';
import { engine, wordText, wordLangOption, takeTurns, collect, playerItems, seatOf, rotation, nextRound, finalScores, randomStart, packOption, themeOption, withPack, packWords } from './common.js';

/** A stroke sent by a phone, cleaned up. */
export function cleanStroke(d, color) {
  const p = Array.isArray(d?.stroke?.p) ? d.stroke.p.slice(0, 400).map((v) => Math.max(0, Math.min(1000, Math.round(Number(v) || 0)))) : [];
  if (p.length < 4 || p.length % 2) return null;
  const c = /^#[0-9a-f]{6}$/i.test(d.stroke.c) ? d.stroke.c : color;
  return { c, w: 6, p };
}

/**
 * One player's turn of acting / describing / drawing words until the timer runs out.
 * onGot(word) is called for each word guessed (after asking who guessed when askWho).
 */
async function actingTurn(g, actor, { sec, nextWord, mode, wordMode, askWho, onGot, onSkip, title }) {
  let word = nextWord();
  let k = 0;
  let stage = 'word';
  let strokes = [];
  let gen = 1;
  const draw = mode === 'draw';
  const canvas = () => g.board({ kind: 'canvas', gen, strokes: [...strokes], title: tx(`${g.name(actor)} 畫畫中`, `${g.name(actor)} is drawing`) });
  const panel = () => {
    if (!word) return infoPanel(tx('🎉 沒有詞語了', '🎉 No words left'), null);
    if (stage === 'who') return pickPanel({ id: `who${k}`, title: tx('🙌 誰猜中？', '🙌 Who guessed it?'), items: playerItems(g, g.range().filter((s) => s !== actor)), rules: [{ group: 'p', count: 1 }], none: tx('沒有人（不計分）', 'Nobody (no point)') });
    const btns = [{ id: 'got', label: tx('✅ 猜中了', '✅ Got it'), style: 'primary' }, { id: 'skip', label: tx('⏭ 跳過', '⏭ Skip') }];
    if (draw) return { kind: 'draw', id: `w${k}`, title, word: wordText(word, wordMode), buttons: btns, text: tx('在上面畫畫，不可以寫字。', 'Draw above. No letters or numbers.') };
    return buttonsPanel(`w${k}`, title, [wordText(word, wordMode)], btns);
  };
  const refresh = () => g.panels((s) => (s === actor ? panel() : null));
  if (draw) canvas();
  refresh();
  g.handle((s, a, d) => {
    if (s !== actor || !word) return;
    if (draw && a === `w${k}` && (d.stroke || d.undo || d.clear)) {
      if (d.clear) { strokes = []; gen++; } else if (d.undo) strokes.pop(); else { const st = cleanStroke(d, '#222222'); if (st) strokes.push(st); }
      canvas();
      return;
    }
    if (a === `w${k}` && d.choice === 'got') {
      if (askWho) { stage = 'who'; refresh(); return; }
      onGot(word, null);
    } else if (a === `w${k}` && d.choice === 'skip') {
      onSkip?.(word);
    } else if (a === `who${k}` && stage === 'who') {
      const p = panel();
      const grp = checkPick(p, d.picked);
      if (!grp) return;
      onGot(word, grp === 'none' ? null : seatOf(d.picked[0]));
    } else return;
    k++;
    stage = 'word';
    word = nextWord();
    strokes = [];
    gen++;
    if (draw) canvas();
    refresh();
  });
  await g.timer(sec, { label: tx(`${g.name(actor)} 的回合`, `${g.name(actor)}'s turn`), until: () => !word, warn: false });
  g.handle(null);
  g.clearPanels();
  return word;
}

// ------------------------------------------------------------------ Charades (endless)
export const charades = engine({
  id: 'charades', min: 2, max: 20, endless: true,
  options: [
    { id: 'mode', type: 'select', label: tx('玩法', 'Mode'), default: 'act', choices: [
      { value: 'act', label: tx('做動作（不可以說話）', 'Act it out (no talking)') },
      { value: 'describe', label: tx('講解（不可以說出詞語）', 'Describe (do not say the word)') },
      { value: 'draw', label: tx('在手機畫畫，大家看自己的手機', 'Draw on your phone, everyone watches theirs') }] },
    { id: 'turnSec', label: tx('每人時間', 'Time per turn'), min: 30, max: 120, step: 15, unit: 'sec', default: 60 },
    wordLangOption, packOption, themeOption,
  ],
  summary: (s, n) => tx(`${n} 位玩家輪流 · 猜中的人和表演者各得 1 分`, `${n} players take turns · guesser and performer score 1 each`),
  async run(g, setup) {
    const seats = g.range();
    const mode = setup.opts.mode;
    const theme = setup.opts.theme;
    const pool = shuffle(withPack(mode === 'act' ? [...themed(theme).actions, ...wordPool(theme)] : wordPool(theme), packWords(setup), setup.opts.pack, 5));
    const next = rotation(seats, g);
    const verb = { act: tx('做動作', 'act out'), describe: tx('講解', 'describe'), draw: tx('畫出', 'draw') }[mode];
    g.showScores();
    for (let round = 1; ; round++) {
      g.setRound(round);
      const actor = next();
      g.phase(tx(`${g.name(actor)} 的回合`, `${g.name(actor)}'s turn`));
      g.spotlight([actor]);
      g.board(mode === 'draw' ? null : { kind: 'text', emoji: mode === 'act' ? '🎭' : '🗣️', big: g.name(actor), sub: tx(`猜猜 ${g.name(actor)} ${verb.zh}的是什麼！`, `Guess what ${g.name(actor)} is trying to ${verb.en}!`) });
      await g.say(tx(`輪到 ${g.name(actor)}。看手機上的詞語，${verb.zh}給大家猜！`, `${g.name(actor)}'s turn. Look at your phone and ${verb.en} the word!`));
      await actingTurn(g, actor, {
        sec: setup.opts.turnSec, mode, wordMode: setup.opts.wordLang, askWho: true,
        title: tx(`🎬 ${verb.zh}這個`, `🎬 ${verb.en.replace(/^./, (c) => c.toUpperCase())} this`),
        nextWord: () => pool.pop() || pick(wordPool(theme)),
        onGot: (w, who) => { if (who) { g.addPoints(actor, 1); g.addPoints(who, 1); } },
      });
      g.spotlight(null);
      await g.say(tx('時間到！', 'Time!'));
      if (!(await nextRound(g, 8))) break;
    }
    await finalScores(g);
  },
});

// ------------------------------------------------------------------ Fishbowl
export const fishbowl = engine({
  id: 'fishbowl', min: 4, max: 20,
  options: [
    { id: 'words', label: tx('每人寫幾個詞', 'Words per player'), min: 2, max: 5, step: 1, default: 3 },
    { id: 'turnSec', label: tx('每人時間', 'Time per turn'), min: 30, max: 90, step: 15, unit: 'sec', default: 45 },
  ],
  summary: (s, n) => tx(`${n} 位玩家 · 兩隊 · 每人 ${s.opts.words} 個詞 · 三輪`, `${n} players · two teams · ${s.opts.words} words each · three rounds`),
  async run(g, setup) {
    const seats = shuffle(g.range());
    const teamOf = {};
    seats.forEach((s, i) => { teamOf[s] = i % 2; });
    const TEAMS = [tx('🔴 紅隊', '🔴 Red'), tx('🔵 藍隊', '🔵 Blue')];
    const members = (t) => seats.filter((s) => teamOf[s] === t);
    const score = [0, 0];
    const board = (round) => g.board({ kind: 'tracks', title: tx(`第 ${round} 輪`, `Round ${round}`), tracks: [0, 1].map((t) => ({ label: tx(`${TEAMS[t].zh}：${g.names(members(t)).zh}`, `${TEAMS[t].en}: ${g.names(members(t)).en}`), slots: [{ text: String(score[t]), state: t ? 'good' : 'evil' }] })) });
    for (const s of seats) g.card(s, { emoji: teamOf[s] ? '🔵' : '🔴', title: TEAMS[teamOf[s]], team: teamOf[s] ? 'good' : 'evil', body: [tx(`隊友：${g.names(members(teamOf[s])).zh}`, `Team: ${g.names(members(teamOf[s])).en}`)] });
    g.phase(tx('寫詞語', 'Write words'));
    const k = setup.opts.words;
    const words = await collect(g, {
      seats, action: 'words', sec: 120, label: tx('已寫好', 'Written'),
      say: tx(`每人在手機寫 ${k} 個詞語放進魚缸：人名、地方、物件都可以。`, `Everyone writes ${k} words for the bowl: people, places, things.`),
      panel: () => ({ kind: 'form', id: 'words', title: tx(`✏️ 寫 ${k} 個詞語`, `✏️ Write ${k} words`), text: tx('不要給別人看。', 'Keep them secret.'), fields: Array.from({ length: k }, (_, i) => ({ id: `w${i}`, label: tx(`詞語 ${i + 1}`, `Word ${i + 1}`), max: 30 })), button: tx('放進魚缸', 'Into the bowl') }),
      validate: (s, d) => (Array.isArray(d.values) ? d.values.map((x) => String(x || '').trim().slice(0, 30)).filter(Boolean) : null),
    });
    const all = [];
    const seen = new Set();
    for (const list of words.values()) for (const w of list) if (!seen.has(w.toLowerCase())) { seen.add(w.toLowerCase()); all.push([w, w]); }
    const extra = shuffle(wordPool());
    while (all.length < g.n * k) all.push(extra.pop());
    const rules = [
      tx('第一輪：用說話解釋（不可以說出詞語本身）', 'Round 1: describe it in words (do not say the word)'),
      tx('第二輪：只可以說一個詞', 'Round 2: say just one word'),
      tx('第三輪：只可以做動作', 'Round 3: act it out, no talking'),
    ];
    const order = [members(0), members(1)].map((m) => rotation(m, g));
    let turnTeam = 0;
    for (let round = 1; round <= 3; round++) {
      g.setRound(round);
      let bowl = shuffle(all);
      g.phase(tx(`第 ${round} 輪`, `Round ${round}`));
      board(round);
      await g.say(rules[round - 1]);
      while (bowl.length) {
        const actor = order[turnTeam]();
        g.spotlight(members(turnTeam));
        g.board([{ kind: 'text', emoji: '🐟', big: g.name(actor), sub: [TEAMS[turnTeam], rules[round - 1], tx(`魚缸剩 ${bowl.length} 個詞`, `${bowl.length} words left in the bowl`)] }]);
        await g.say(tx(`${TEAMS[turnTeam].zh}，${g.name(actor)} 表演。`, `${TEAMS[turnTeam].en} team: ${g.name(actor)} performs.`));
        const t = turnTeam;
        const left = await actingTurn(g, actor, {
          sec: setup.opts.turnSec, mode: 'act', wordMode: 'ui', askWho: false, title: rules[round - 1],
          nextWord: () => bowl.shift() || null,
          onGot: () => { score[t]++; for (const s of members(t)) g.addPoints(s, 1); },
          onSkip: (w) => bowl.push(w),
        });
        if (left) bowl.push(left); // the word on screen when time ran out goes back into the bowl
        turnTeam = 1 - turnTeam;
        g.spotlight(null);
        board(round);
        if (bowl.length) await g.say(tx(`時間到！${TEAMS[0].zh} ${score[0]} 分，${TEAMS[1].zh} ${score[1]} 分。`, `Time! Red ${score[0]}, Blue ${score[1]}.`));
      }
      await g.say(tx(`第 ${round} 輪完結！`, `Round ${round} is over!`));
    }
    const win = score[0] === score[1] ? null : score[0] > score[1] ? 0 : 1;
    g.setResult(win === null ? 'none' : win ? 'good' : 'evil');
    for (const s of seats) g.outcome(s, win === null ? 'win' : teamOf[s] === win ? 'win' : 'lose');
    g.reveal({
      rows: seats.map((s) => ({ seat: s, name: g.name(s), team: teamOf[s] ? 'good' : 'evil', main: TEAMS[teamOf[s]] })),
      winner: win === null ? tx(`平手！${score[0]} 比 ${score[1]}`, `A draw! ${score[0]} to ${score[1]}`) : tx(`${TEAMS[win].zh}勝利！${score[win]} 比 ${score[1 - win]}`, `${TEAMS[win].en} wins! ${score[win]} to ${score[1 - win]}`),
      team: win === null ? 'none' : win ? 'good' : 'evil',
    });
  },
});

// ------------------------------------------------------------------ Picker
export const picker = engine({
  id: 'picker', min: 2, max: 20,
  options: [
    { id: 'tool', type: 'select', label: tx('抽什麼', 'Pick what'), default: 'first', choices: [
      { value: 'first', label: tx('誰先開始', 'Who goes first') },
      { value: 'order', label: tx('隨機排座位／次序', 'A random order') },
      { value: 'teams', label: tx('隨機分隊', 'Random teams') }] },
    { id: 'teams', label: tx('分幾隊', 'Number of teams'), min: 2, max: 5, step: 1, default: 2, showIf: (s) => s.opts.tool === 'teams' },
  ],
  summary: (s, n) => tx(`${n} 位玩家`, `${n} players`),
  async run(g, setup) {
    const seats = g.range();
    g.phase(tx('抽籤', 'Picking'));
    for (let i = 0; i < 14; i++) { g.spotlight([pick(seats)]); await g.wait(0.12 + i * 0.02); }
    g.spotlight(null);
    if (setup.opts.tool === 'first') {
      const s = pick(seats);
      g.spotlight([s]);
      g.board({ kind: 'text', emoji: '👉', title: tx('先開始的是', 'Going first'), big: g.name(s) });
      for (const x of seats) g.outcome(x, x === s ? 'win' : 'lose');
      await g.say(tx(`由 ${g.name(s)} 先開始！`, `${g.name(s)} goes first!`));
    } else if (setup.opts.tool === 'order') {
      const o = shuffle(seats);
      g.board({ kind: 'list', title: tx('隨機次序', 'Random order'), rows: o.map((s, i) => ({ name: `${i + 1}.`, text: g.name(s) })) });
      await g.say(tx(`次序是：${g.names(o).zh}。`, `The order is: ${g.names(o).en}.`));
    } else {
      const k = Math.min(setup.opts.teams, seats.length);
      const o = shuffle(seats);
      const teams = Array.from({ length: k }, (_, i) => o.filter((_, j) => j % k === i));
      const icons = ['🔴', '🔵', '🟢', '🟡', '🟣'];
      g.board({ kind: 'list', title: tx('隨機分隊', 'Random teams'), rows: teams.map((t, i) => ({ name: `${icons[i]} ${i + 1}`, text: g.names(t) })) });
      await g.say(tx(teams.map((t, i) => `第 ${i + 1} 隊：${g.names(t).zh}`).join('。'), teams.map((t, i) => `Team ${i + 1}: ${g.names(t).en}`).join('. ')));
    }
    g.reveal({ rows: [], winner: tx('🎲 抽好了！再抽一次可以按「同一班人再玩一局」。', '🎲 Done! Tap "Play again" to pick again.'), team: 'none' });
  },
});

// ------------------------------------------------------------------ Table timer
export const timer = engine({
  id: 'timer', min: 1, max: 20,
  options: [
    { id: 'mode', type: 'select', label: tx('模式', 'Mode'), default: 'turns', choices: [
      { value: 'turns', label: tx('輪流發言', 'Turn by turn') }, { value: 'free', label: tx('自由討論', 'Free discussion') }] },
    { id: 'minutes', label: tx('總時間', 'Total time'), min: 1, max: 60, step: 1, unit: 'min', default: 5, showIf: (s) => s.opts.mode === 'free' },
    { id: 'turnSec', label: tx('每人時間', 'Time per player'), min: 10, max: 300, step: 10, unit: 'sec', default: 60, showIf: (s) => s.opts.mode === 'turns' },
    { id: 'rounds', label: tx('輪數', 'Rounds'), min: 1, max: 10, step: 1, default: 1, showIf: (s) => s.opts.mode === 'turns' },
  ],
  summary: (s, n) => (s.opts.mode === 'free' ? tx(`自由討論 ${s.opts.minutes} 分鐘`, `Free discussion, ${s.opts.minutes} min`) : tx(`${n} 人 × ${s.opts.turnSec} 秒 × ${s.opts.rounds} 輪`, `${n} × ${s.opts.turnSec}s × ${s.opts.rounds} round(s)`)),
  async run(g, setup) {
    if (setup.opts.mode === 'free') {
      g.phase(tx('自由討論', 'Discussion'));
      await g.say(tx(`討論開始，時間 ${setup.opts.minutes} 分鐘。`, `Discussion starts. ${setup.opts.minutes} minute${setup.opts.minutes > 1 ? 's' : ''}.`));
      await g.timer(setup.opts.minutes * 60, { label: tx('討論', 'Discussion'), warn: true });
    } else {
      const order = randomStart(g.range());
      for (let r = 1; r <= setup.opts.rounds; r++) {
        g.setRound(r);
        g.phase(tx(`第 ${r} 輪`, `Round ${r}`));
        await takeTurns(g, order, setup.opts.turnSec);
      }
    }
    await g.say(tx('時間到！', 'Time is up!'));
    g.reveal({ rows: [], winner: tx('⏱️ 完成！', '⏱️ Done!'), team: 'none' });
  },
});
