// New phone-only party games. Every one runs round after round until the host taps "Finish",
// keeps a running score, and works for 2–20 players.

import { tx, pick, randInt } from '../../util.js';
import { wordPool } from '../../games/words.js';
import { pickPanel, infoPanel, buttonsPanel, inputPanel, checkPick } from '../runtime.js';
import {
  engine, wordText, wordLangOption, collect, playerItems, seatOf, rotation, nextRound, finalScores, wordKey, sameWord, tally, bidAbove, packOption, themeOption, withPack, packWords,
} from './common.js';
import { cleanStroke } from './party.js';
import { MOST_LIKELY, HERD, WYR, TRUTHS, DARES } from './prompts.js';

const T = (w) => tx(w[0], w[1]);
const roundSec = { id: 'sec', label: tx('每回合作答時間', 'Answer time per round'), min: 10, max: 90, step: 5, unit: 'sec', default: 25 };

/** Shared loop: play rounds until the host finishes, then show the final table. */
async function endlessLoop(g, playRound, { pause = 8, low = false } = {}) {
  g.showScores();
  for (let round = 1; ; round++) {
    g.setRound(round);
    await playRound(round);
    g.spotlight(null);
    if (!(await nextRound(g, pause, { low }))) break;
  }
  await finalScores(g, { lowWins: low });
}

// ------------------------------------------------------------------ Most likely to …
export const mostLikely = engine({
  id: 'most-likely', min: 3, max: 20, endless: true, options: [roundSec],
  async run(g, setup) {
    const next = g.deck(MOST_LIKELY);
    const seats = g.range();
    await endlessLoop(g, async (round) => {
      const q = next();
      g.phase(tx(`第 ${round} 題`, `Question ${round}`));
      g.board({ kind: 'text', emoji: '👉', title: tx('誰最有可能……', 'Who is most likely to…'), big: T(q) });
      const votes = await collect(g, {
        seats, action: 'v', sec: setup.opts.sec, label: tx('已投票', 'Voted'),
        say: tx(`誰${q[0]}？`, `Who is ${q[1].replace(/^Most likely/, 'most likely')}?`),
        panel: () => pickPanel({ id: 'v', title: T(q), text: tx('可以選自己。和大多數人選同一個人就得分！', 'You can pick yourself. Match the majority to score!'), items: playerItems(g, seats), rules: [{ group: 'p', count: 1 }] }),
        validate: (s, d) => (d.picked?.length === 1 && seats.includes(seatOf(d.picked[0])) ? seatOf(d.picked[0]) : null),
      });
      const { count, top, max } = tally(votes, seats);
      for (const [s, t] of votes) if (top.includes(t)) g.addPoints(s, 1);
      g.board([
        { kind: 'text', emoji: '👑', title: T(q), big: top.length ? g.names(top) : tx('沒有人投票', 'No votes'), sub: max ? tx(`${max} 票 · 選中的人各得 1 分`, `${max} vote${max > 1 ? 's' : ''} · everyone who picked them scores 1`) : null },
        { kind: 'list', title: tx('票數', 'Votes'), rows: seats.filter((s) => count[s]).sort((a, b) => count[b] - count[a]).map((s) => ({ name: g.name(s), text: [...votes].filter(([, t]) => t === s).map(([v]) => g.name(v)).join('、'), mark: `🗳️ ${count[s]}` })) },
      ]);
      await g.say(top.length ? tx(`最多人選的是 ${g.names(top).zh}！`, `The group picked ${g.names(top).en}!`) : tx('沒有人投票。', 'Nobody voted.'));
    });
  },
});

// ------------------------------------------------------------------ Herd mind
export const herd = engine({
  id: 'herd', min: 3, max: 20, endless: true, options: [{ ...roundSec, default: 30 }],
  async run(g, setup) {
    const next = g.deck(HERD);
    const seats = g.range();
    await endlessLoop(g, async (round) => {
      const q = next();
      g.phase(tx(`第 ${round} 題`, `Question ${round}`));
      g.board({ kind: 'text', emoji: '🐑', title: tx('想得和大家一樣！', 'Think like the herd!'), big: T(q) });
      const ans = await collect(g, {
        seats, action: 'a', sec: setup.opts.sec, label: tx('已作答', 'Answered'),
        say: tx(`${q[0]}。寫出你認為大多數人會寫的答案！`, `${q[1]}. Write what you think most people will write!`),
        panel: () => inputPanel({ id: 'a', title: T(q), text: tx('答案和最多人相同就得分。', 'Score by matching the biggest group.'), placeholder: tx('你的答案', 'Your answer'), max: 24, button: tx('提交', 'Send'), focus: true }),
        validate: (s, d) => String(d.value || '').trim().slice(0, 24) || null,
      });
      const groups = new Map();
      for (const [s, a] of ans) { const k = wordKey(a) || a; if (!groups.has(k)) groups.set(k, { text: a, seats: [] }); groups.get(k).seats.push(s); }
      const list = [...groups.values()].sort((a, b) => b.seats.length - a.seats.length);
      const top = list[0];
      const win = top && top.seats.length > 1 && (list.length === 1 || list[1].seats.length < top.seats.length) ? top : null;
      if (win) for (const s of win.seats) g.addPoints(s, 1);
      g.board([
        { kind: 'text', emoji: win ? '🐑' : '🤷', title: T(q), big: win ? win.text : tx('沒有最大的一群', 'No single biggest herd'), sub: win ? tx(`${win.seats.length} 人相同，各得 1 分`, `${win.seats.length} matched, 1 point each`) : null },
        { kind: 'list', title: tx('所有答案', 'All answers'), rows: list.map((x) => ({ name: x.text, text: g.names(x.seats), mark: `×${x.seats.length}`, tone: x === win ? 'gold' : null })) },
      ]);
      await g.say(win ? tx(`最多人答「${win.text}」！`, `The herd said "${win.text}"!`) : tx('沒有一個答案是最多人的，沒有人得分。', 'No single answer won. No points.'));
    });
  },
});

// ------------------------------------------------------------------ Reaction
export const reaction = engine({
  id: 'reaction', min: 2, max: 20, endless: true, options: [],
  summary: (s, n) => tx(`${n} 位玩家 · 最快 3 分、第二 2 分、第三 1 分 · 太早按扣 1 分`, `${n} players · fastest 3, then 2, then 1 · early tap −1`),
  async run(g) {
    const seats = g.range();
    await endlessLoop(g, async (round) => {
      g.phase(tx(`第 ${round} 回合`, `Round ${round}`));
      g.board({ kind: 'text', emoji: '⚡', big: tx('變綠色就按！', 'Tap when it turns green!'), sub: tx('太早按會扣分。', 'Tapping early costs a point.') });
      await g.say(tx('準備……畫面變綠色就立刻按！', 'Get ready... tap as soon as it turns green!'), { after: 0.2 });
      const goAt = g.now() + randInt(1500, 5000) * g.scale;
      const res = await collect(g, {
        seats, action: 'r', sec: 12, label: tx('已按', 'Tapped'),
        panel: () => ({ kind: 'reaction', id: 'r', goAt, title: tx('⚡ 反應測試', '⚡ Reaction test'), text: null }),
        validate: (s, d) => { const ms = Number(d.ms); return Number.isFinite(ms) ? Math.max(-1, Math.min(9999, Math.round(ms))) : null; },
        done: (s, v) => infoPanel(v < 0 ? tx('😅 太早了！', '😅 Too early!') : tx(`⚡ ${v} 毫秒`, `⚡ ${v} ms`), tx('等待其他玩家…', 'Waiting for the others…'), 'done'),
      });
      const valid = [...res].filter(([, ms]) => ms >= 0).sort((a, b) => a[1] - b[1]);
      valid.slice(0, 3).forEach(([s], i) => g.addPoints(s, 3 - i));
      for (const [s, ms] of res) if (ms < 0) g.addPoints(s, -1);
      g.board({ kind: 'list', title: tx('反應時間', 'Reaction times'), rows: [
        ...valid.map(([s, ms], i) => ({ name: `${['🥇', '🥈', '🥉'][i] || `${i + 1}.`} ${g.name(s)}`, text: `${ms} ms`, mark: i < 3 ? `+${3 - i}` : '', tone: i === 0 ? 'gold' : null })),
        ...[...res].filter(([, ms]) => ms < 0).map(([s]) => ({ name: `😅 ${g.name(s)}`, text: tx('太早', 'Too early'), mark: '−1', tone: 'dim' })),
      ] });
      await g.say(valid.length ? tx(`最快的是 ${g.name(valid[0][0])}，${valid[0][1]} 毫秒！`, `Fastest: ${g.name(valid[0][0])}, ${valid[0][1]} milliseconds!`) : tx('沒有人按對。', 'Nobody made it.'));
    }, { pause: 6 });
  },
});

// ------------------------------------------------------------------ Lowest unique number
export const lowest = engine({
  id: 'lowest', min: 3, max: 20, endless: true, options: [{ ...roundSec, default: 20 }],
  summary: (s, n) => tx(`${n} 位玩家 · 數字 1–${Math.min(30, n + 5)}`, `${n} players · numbers 1–${Math.min(30, n + 5)}`),
  async run(g, setup) {
    const seats = g.range();
    const top = Math.min(30, g.n + 5);
    await endlessLoop(g, async (round) => {
      g.phase(tx(`第 ${round} 回合`, `Round ${round}`));
      g.board({ kind: 'text', emoji: '🔢', big: tx('選一個沒有人選的最小數字', 'Pick the lowest number nobody else picks'), small: true, sub: tx(`1 到 ${top}`, `1 to ${top}`) });
      const panel = { ...pickPanel({ id: 'n', title: tx('🔢 選一個數字', '🔢 Pick a number'), text: tx('最小而且沒有人重複的數字得 2 分。', 'The lowest number that nobody else chose scores 2.'), items: Array.from({ length: top }, (_, i) => ({ id: `n${i + 1}`, label: String(i + 1), group: 'n' })), rules: [{ group: 'n', count: 1 }], confirm: tx('確定', 'Lock in') }), cols: { n: 5 } };
      const ans = await collect(g, { seats, action: 'n', sec: setup.opts.sec, panel: () => panel, label: tx('已選', 'Locked in'),
        say: tx('選一個數字。最小而且只有你選的數字就贏！', 'Pick a number. The lowest number only you picked wins!'),
        validate: (s, d) => (checkPick(panel, d.picked) ? Number(d.picked[0].slice(1)) : null) });
      const by = new Map();
      for (const [s, v] of ans) by.set(v, [...(by.get(v) || []), s]);
      const nums = [...by.keys()].sort((a, b) => a - b);
      const win = nums.find((v) => by.get(v).length === 1);
      if (win != null) g.addPoints(by.get(win)[0], 2);
      g.board([
        { kind: 'text', emoji: win != null ? '🏆' : '💥', big: win != null ? tx(`${g.name(by.get(win)[0])}：${win}`, `${g.name(by.get(win)[0])}: ${win}`) : tx('全部數字重複！', 'Every number clashed!'), sub: win != null ? tx('得 2 分', '+2 points') : null },
        { kind: 'list', title: tx('大家的數字', 'Everyone picked'), rows: nums.map((v) => ({ name: String(v), text: g.names(by.get(v)), mark: by.get(v).length > 1 ? '💥' : v === win ? '🏆' : '', tone: v === win ? 'gold' : by.get(v).length > 1 ? 'dim' : null })) },
      ]);
      await g.say(win != null ? tx(`${g.name(by.get(win)[0])} 以 ${win} 勝出！`, `${g.name(by.get(win)[0])} wins with ${win}!`) : tx('全部數字都有人重複！', 'Every number clashed!'));
    }, { pause: 6 });
  },
});

// ------------------------------------------------------------------ Draw & guess
export const drawGuess = engine({
  id: 'draw-guess', min: 3, max: 20, endless: true,
  options: [{ id: 'drawSec', label: tx('每回合畫畫時間', 'Drawing time per round'), min: 40, max: 150, step: 10, unit: 'sec', default: 80 }, wordLangOption, packOption, themeOption],
  summary: (s, n) => tx(`${n} 位玩家輪流畫 · 越快猜中越高分`, `${n} players take turns drawing · faster guesses score more`),
  async run(g, setup) {
    const seats = g.range();
    const next = rotation(seats, g);
    const words = g.deck(withPack(wordPool(setup.opts.theme), packWords(setup), setup.opts.pack, 5));
    const mode = setup.opts.wordLang;
    await endlessLoop(g, async (round) => {
      const artist = next();
      const guessers = seats.filter((s) => s !== artist);
      g.phase(tx(`${g.name(artist)} 畫畫`, `${g.name(artist)} draws`));
      g.spotlight([artist]);
      const choices = [words(), words(), words()];
      const cp = { ...pickPanel({ id: 'w', title: tx('🎨 選一個詞來畫', '🎨 Pick a word to draw'), items: choices.map((w, i) => ({ id: `w${i}`, label: wordText(w, mode), group: 'w' })), rules: [{ group: 'w', count: 1 }] }), layout: 'words', cols: { w: 1 } };
      g.board({ kind: 'text', emoji: '🎨', big: g.name(artist), sub: tx('正在選詞……', 'is choosing a word…') });
      const a = await collect(g, { seats: [artist], action: 'w', sec: 15, panel: () => cp, label: tx('選詞中', 'Choosing'), say: tx(`輪到 ${g.name(artist)} 畫畫，請選一個詞。`, `${g.name(artist)}, pick a word to draw.`), validate: (s, d) => (checkPick(cp, d.picked) ? Number(d.picked[0].slice(1)) : null) });
      const word = choices[a.get(artist) ?? 0];
      let strokes = [];
      let gen = 1;
      const log = [];
      const got = [];
      const hint = tx(`提示：${word[0].length} 個字`, `Hint: ${word[1].length} letters`);
      const show = () => g.board([
        { kind: 'canvas', gen, strokes: [...strokes], title: tx(`${g.name(artist)} 的畫`, `${g.name(artist)}'s drawing`), word: hint },
        { kind: 'list', title: tx('猜測', 'Guesses'), rows: log.slice(-6).reverse(), empty: tx('在手機輸入你的答案！', 'Type your guesses on your phone!') },
      ]);
      show();
      const guessPanel = () => inputPanel({ id: 'g', title: tx('🤔 猜猜畫的是甚麼？', '🤔 What is it?'), text: tx('可以猜很多次。', 'Guess as often as you like.'), placeholder: tx('你的答案', 'Your guess'), max: 24, button: tx('猜！', 'Guess!'), again: true });
      g.panels((s) => (s === artist ? { kind: 'draw', id: 'd', title: tx('🖌️ 畫出這個詞', '🖌️ Draw this'), word: wordText(word, mode), text: tx('不可以寫字。', 'No letters or numbers.') } : guessPanel()));
      g.handle((s, act, d) => {
        if (s === artist && act === 'd') {
          if (d.clear) { strokes = []; gen++; } else if (d.undo) strokes.pop(); else { const st = cleanStroke(d, '#222222'); if (st) strokes.push(st); }
          show();
          return;
        }
        if (act !== 'g' || !guessers.includes(s) || got.includes(s)) return;
        const v = String(d.value || '').trim().slice(0, 24);
        if (!v) return;
        if (sameWord(v, word[0]) || sameWord(v, word[1])) {
          got.push(s);
          g.addPoints(s, Math.max(1, 5 - got.length + 1));
          g.addPoints(artist, 1);
          log.push({ name: g.name(s), text: tx('✅ 猜中了！', '✅ Got it!'), tone: 'good' });
          g.panel(s, infoPanel(tx('🎉 猜中了！', '🎉 You got it!'), [tx('答案：', 'Answer: '), wordText(word, mode)], 'done'));
        } else log.push({ name: g.name(s), text: v });
        show();
      });
      await g.say(tx(`${g.name(artist)} 開始畫！其他人在手機輸入答案。`, `${g.name(artist)} starts drawing! Everyone else, type your guesses.`), { after: 0 });
      await g.timer(setup.opts.drawSec, { label: tx('畫畫', 'Drawing'), until: () => got.length >= guessers.length });
      g.handle(null);
      g.clearPanels();
      g.board([{ kind: 'canvas', gen, strokes: [...strokes], title: tx(`答案：${word[0]}`, `Answer: ${word[1]}`) }, { kind: 'text', emoji: got.length ? '🎉' : '😅', big: wordText(word, mode), sub: got.length ? tx(`猜中：${g.names(got).zh}`, `Got it: ${g.names(got).en}`) : tx('沒有人猜中', 'Nobody got it') }]);
      await g.say(tx(`答案是「${word[0]}」！`, `It was "${word[1]}"!`));
    });
  },
});

// ------------------------------------------------------------------ Rock-paper-scissors battle royale
const RPS = { r: { e: '✊', name: tx('石頭', 'Rock'), beats: 's' }, p: { e: '✋', name: tx('布', 'Paper'), beats: 'r' }, s: { e: '✌️', name: tx('剪刀', 'Scissors'), beats: 'p' } };

export const rps = engine({
  id: 'rps', min: 2, max: 20, endless: true, options: [],
  summary: (s, n) => tx(`${n} 位玩家一起出拳 · 最後一人得 3 分`, `${n} players throw together · last one standing scores 3`),
  async run(g) {
    const seats = g.range();
    await endlessLoop(g, async (round) => {
      let alive = seats.filter((s) => !g.isGone(s));
      g.setOut(null);
      g.phase(tx(`第 ${round} 場大逃殺`, `Battle ${round}`));
      for (let throwN = 1; alive.length > 1 && throwN < 40; throwN++) {
        g.board({ kind: 'text', emoji: '✊✋✌️', big: tx(`剩 ${alive.length} 人`, `${alive.length} left`), sub: tx('三種手勢都有時，人數最少的手勢出局。', 'If all three appear, the least-thrown shape is out.') });
        const ans = await collect(g, {
          seats: alive, action: 'h', sec: 8, label: tx('已出拳', 'Thrown'),
          say: throwN === 1 ? tx('剪刀、石頭、布！在手機選擇。', 'Rock, paper, scissors! Choose on your phone.') : null,
          panel: () => buttonsPanel('h', tx('出拳！', 'Throw!'), null, Object.entries(RPS).map(([id, x]) => ({ id, label: tx(`${x.e} ${x.name.zh}`, `${x.e} ${x.name.en}`), style: 'primary' }))),
          validate: (s, d) => (RPS[d.choice] ? d.choice : null),
        });
        for (const s of alive) if (!ans.has(s)) ans.set(s, pick(Object.keys(RPS)));
        const by = { r: [], p: [], s: [] };
        for (const [s, c] of ans) by[c].push(s);
        const used = Object.keys(by).filter((k) => by[k].length);
        let losers = [];
        if (used.length === 2) {
          const [a, b] = used;
          losers = RPS[a].beats === b ? by[b] : by[a];
        } else if (used.length === 3) {
          const min = Math.min(...used.map((k) => by[k].length));
          const least = used.filter((k) => by[k].length === min);
          if (least.length === 1) losers = by[least[0]];
        }
        const line = used.map((k) => `${RPS[k].e}×${by[k].length}`).join('  ');
        if (!losers.length) {
          g.board({ kind: 'text', emoji: '🤝', big: line, sub: tx('平手，再來！', 'Draw, again!') });
          await g.say(tx('平手，再來！', 'Draw! Again!'), { after: 0.6 });
          continue;
        }
        alive = alive.filter((s) => !losers.includes(s));
        g.setOut(seats.filter((s) => !alive.includes(s)));
        g.board({ kind: 'text', emoji: '💥', big: line, sub: tx(`出局：${g.names(losers).zh}`, `Out: ${g.names(losers).en}`) });
        await g.say(tx(`${g.names(losers).zh} 出局！`, `${g.names(losers).en} ${losers.length > 1 ? 'are' : 'is'} out!`), { after: 0.6 });
      }
      const champ = alive[0];
      if (alive.length === 1) g.addPoints(champ, 3);
      g.spotlight(alive);
      g.board({ kind: 'text', emoji: '🏆', title: tx('最後生還者', 'Last one standing'), big: alive.length === 1 ? g.name(champ) : '—', sub: tx('得 3 分', '+3 points') });
      await g.say(alive.length === 1 ? tx(`${g.name(champ)} 勝出！`, `${g.name(champ)} wins!`) : tx('沒有勝出者。', 'No winner.'));
      g.setOut(null);
    }, { pause: 6 });
  },
});

// ------------------------------------------------------------------ Liar's dice
export const liarsDice = engine({
  id: 'liars-dice', min: 2, max: 20, endless: true,
  options: [
    { id: 'wild', type: 'toggle', label: tx('1 點是萬能（叫 1 點時除外）', 'Ones are wild (unless ones were bid)'), default: true },
    { id: 'bidSec', label: tx('每次叫骰時間', 'Time per bid'), min: 10, max: 60, step: 5, unit: 'sec', default: 25 },
  ],
  summary: (s, n) => tx(`${n} 位玩家 · 每人 5 顆骰子 · 輸的人罰 1 分`, `${n} players · 5 dice each · the loser takes a penalty`),
  async run(g, setup) {
    const seats = g.range();
    let starter = pick(seats);
    const DIE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
    await endlessLoop(g, async (round) => {
      g.phase(tx(`第 ${round} 局`, `Round ${round}`));
      const dice = Object.fromEntries(seats.map((s) => [s, Array.from({ length: 5 }, () => randInt(1, 6)).sort()]));
      for (const s of seats) g.privBoard(s, { kind: 'dice', title: tx('你的骰子（只有你看到）', 'Your dice (only you see them)'), dice: dice[s], wild: setup.opts.wild });
      const order = [...seats.slice(seats.indexOf(starter)), ...seats.slice(0, seats.indexOf(starter))];
      let last = null; // { q, f, by }
      let caller = null;
      let i = 0;
      const minQ = Math.max(1, g.n);
      const maxQ = g.n * 5;
      const show = (who) => g.board({ kind: 'text', emoji: '🎲', title: tx(`輪到 ${g.name(who)}`, `${g.name(who)}'s turn`), big: last ? tx(`${g.name(last.by)} 叫：${last.q} 個 ${DIE[last.f]}`, `${g.name(last.by)} bids ${last.q} × ${DIE[last.f]}`) : tx('還沒有人叫', 'No bid yet'), small: true, sub: tx(`全場共 ${maxQ} 顆骰子${setup.opts.wild ? '，1 點是萬能' : ''}`, `${maxQ} dice in play${setup.opts.wild ? ', ones are wild' : ''}`) });
      await g.say(tx(`搖骰！由 ${g.name(starter)} 開始叫。`, `Roll! ${g.name(starter)} bids first.`));
      for (; !caller; i++) {
        const who = order[i % order.length];
        g.spotlight([who]);
        show(who);
        const p = { kind: 'bid', id: 'b', title: tx('🎲 輪到你', '🎲 Your turn'), text: last ? tx(`上一手：${last.q} 個 ${DIE[last.f]}`, `Last bid: ${last.q} × ${DIE[last.f]}`) : tx(`最少 ${minQ} 個起叫。`, `Start at ${minQ} or more.`), last: last ? { q: last.q, f: last.f } : null, minQ, maxQ, canCall: !!last };
        const ans = await collect(g, { seats: [who], action: 'b', sec: setup.opts.bidSec, panel: () => p, label: tx('叫骰', 'Bidding'),
          validate: (s, d) => {
            if (d.call && last) return { call: true };
            const b = { q: Math.round(Number(d.q)), f: Math.round(Number(d.f)) };
            return b.q >= minQ && b.q <= maxQ && b.f >= 1 && b.f <= 6 && bidAbove(b, last) ? b : null;
          } });
        let a = ans.get(who);
        if (!a) a = last && last.q >= maxQ ? { call: true } : last ? (last.f === 1 ? { q: last.q + 1, f: 2 } : { q: last.q + (last.f === 6 ? 1 : 0), f: last.f === 6 ? 2 : last.f + 1 }) : { q: minQ, f: randInt(2, 6) };
        if (a.call) { caller = who; break; }
        if (a.q > maxQ) { caller = who; break; }
        last = { ...a, by: who };
        await g.say(tx(`${g.name(who)}：${a.q} 個 ${a.f} 點。`, `${g.name(who)}: ${a.q} ${a.f}s.`), { after: 0.2 });
      }
      const wildOn = setup.opts.wild && last.f !== 1;
      const count = seats.reduce((n, s) => n + dice[s].filter((d) => d === last.f || (wildOn && d === 1)).length, 0);
      const loser = count >= last.q ? caller : last.by;
      g.addPoints(loser, 1);
      starter = loser;
      for (const s of seats) g.privBoard(s, null);
      g.spotlight([loser]);
      g.board([
        { kind: 'text', emoji: '🫵', big: tx(`${g.name(caller)} 開 ${g.name(last.by)}！`, `${g.name(caller)} calls ${g.name(last.by)}!`), small: true, sub: tx(`叫 ${last.q} 個 ${DIE[last.f]}，實際有 ${count} 個 → ${g.name(loser)} 輸`, `Bid ${last.q} × ${DIE[last.f]}, actually ${count} → ${g.name(loser)} loses`) },
        { kind: 'list', title: tx('所有骰子', 'All dice'), rows: seats.map((s) => ({ name: g.name(s), text: dice[s].map((d) => DIE[d]).join(' '), tone: s === loser ? 'evil' : null })) },
      ]);
      await g.say(tx(`開！叫 ${last.q} 個 ${last.f} 點，實際有 ${count} 個。${g.name(loser)} 輸了！`, `Called! The bid was ${last.q} ${last.f}s and there are ${count}. ${g.name(loser)} loses!`));
    }, { pause: 8, low: true });
  },
});

// ------------------------------------------------------------------ Truth or dare
export const truthDare = engine({
  id: 'truth-dare', min: 2, max: 20, endless: true,
  options: [{ id: 'doSec', label: tx('完成時間', 'Time to do it'), min: 30, max: 180, step: 15, unit: 'sec', default: 90 }],
  summary: (s, n) => tx(`${n} 位玩家 · 隨機抽人 · 完成得 1 分`, `${n} players · random picks · 1 point for doing it`),
  async run(g, setup) {
    const seats = g.range();
    const truths = g.deck(TRUTHS);
    const dares = g.deck(DARES);
    let prev = null;
    await endlessLoop(g, async (round) => {
      g.phase(tx(`第 ${round} 回合`, `Round ${round}`));
      const here = seats.filter((s) => !g.isGone(s));
      const pool = here.length > 1 ? here.filter((s) => s !== prev) : here.length ? here : seats;
      for (let i = 0; i < 12; i++) { g.spotlight([pick(pool)]); await g.wait(0.1 + i * 0.02); }
      const who = pick(pool);
      prev = who;
      g.spotlight([who]);
      g.board({ kind: 'text', emoji: '🎯', big: g.name(who), sub: tx('真心話還是大冒險？', 'Truth or dare?') });
      const c = await collect(g, { seats: [who], action: 'c', sec: 20, say: tx(`${g.name(who)}，真心話還是大冒險？`, `${g.name(who)}, truth or dare?`),
        panel: () => buttonsPanel('c', tx('你選擇……', 'You choose…'), null, [{ id: 't', label: tx('💬 真心話', '💬 Truth'), style: 'primary' }, { id: 'd', label: tx('🔥 大冒險', '🔥 Dare'), style: 'danger' }]),
        validate: (s, d) => (d.choice === 't' || d.choice === 'd' ? d.choice : null) });
      const kind = c.get(who) || pick(['t', 'd']);
      const q = kind === 't' ? truths() : dares();
      g.board({ kind: 'text', emoji: kind === 't' ? '💬' : '🔥', title: tx(`${g.name(who)} · ${kind === 't' ? '真心話' : '大冒險'}`, `${g.name(who)} · ${kind === 't' ? 'Truth' : 'Dare'}`), big: T(q) });
      const done = await collect(g, { seats: [who], action: 'ok', sec: setup.opts.doSec, say: T(q),
        panel: () => buttonsPanel('ok', T(q), tx('完成後按「完成」。', 'Tap "Done" when finished.'), [{ id: 'y', label: tx('✅ 完成', '✅ Done'), style: 'primary' }, { id: 'n', label: tx('🐔 放棄', '🐔 Chicken out') }]),
        validate: (s, d) => d.choice || null, label: tx('進行中', 'In progress') });
      if (done.get(who) === 'y') g.addPoints(who, 1);
      await g.say(done.get(who) === 'y' ? tx(`${g.name(who)} 完成了！`, `${g.name(who)} did it!`) : tx(`${g.name(who)} 放棄了。`, `${g.name(who)} chickened out.`));
    }, { pause: 5 });
  },
});

// ------------------------------------------------------------------ Two truths and a lie
export const twoTruths = engine({
  id: 'two-truths', min: 3, max: 20, endless: true,
  options: [{ id: 'writeSec', label: tx('寫句子時間', 'Time to write'), min: 60, max: 240, step: 30, unit: 'sec', default: 120 }, { ...roundSec, default: 40 }],
  summary: (s, n) => tx(`${n} 位玩家輪流說 · 猜中謊話得 1 分`, `${n} players take turns · spot the lie for 1 point`),
  async run(g, setup) {
    const seats = g.range();
    const next = rotation(seats, g);
    await endlessLoop(g, async (round) => {
      const teller = next();
      const others = seats.filter((s) => s !== teller);
      g.phase(tx(`${g.name(teller)} 的故事`, `${g.name(teller)}'s turn`));
      g.spotlight([teller]);
      g.board({ kind: 'text', emoji: '🤥', big: g.name(teller), sub: tx('正在寫兩句真話和一句謊話……', 'is writing two truths and a lie…') });
      const form = await collect(g, { seats: [teller], action: 'f', sec: setup.opts.writeSec,
        say: tx(`${g.name(teller)}，在手機寫三句關於你的事：兩句真、一句假。`, `${g.name(teller)}, write three things about yourself: two true, one false.`),
        panel: () => ({ kind: 'form', id: 'f', title: tx('✏️ 兩真一假', '✏️ Two truths and a lie'), text: tx('寫三句關於自己的事，然後選出哪一句是假的。', 'Write three things about you, then mark which one is false.'),
          fields: [1, 2, 3].map((i) => ({ id: `s${i}`, label: tx(`第 ${i} 句`, `Statement ${i}`), max: 80 })),
          choice: { label: tx('哪一句是謊話？', 'Which one is the lie?'), options: [1, 2, 3].map((i) => ({ id: String(i), label: tx(`第 ${i} 句`, `#${i}`) })) }, button: tx('完成', 'Done') }),
        validate: (s, d) => (Array.isArray(d.values) && d.values.length === 3 && d.values.every((x) => String(x || '').trim()) && ['1', '2', '3'].includes(d.choice) ? { lines: d.values.map((x) => String(x).trim().slice(0, 80)), lie: Number(d.choice) - 1 } : null) });
      const f = form.get(teller);
      if (!f) { await g.say(tx(`${g.name(teller)} 沒有寫好，跳過這一回合。`, `${g.name(teller)} did not finish. Skipping.`)); return; }
      g.board({ kind: 'list', title: tx(`${g.name(teller)} 說：`, `${g.name(teller)} says:`), rows: f.lines.map((t, i) => ({ name: `${i + 1}.`, text: t })) });
      const p = pickPanel({ id: 'l', title: tx('🤥 哪一句是謊話？', '🤥 Which is the lie?'), items: f.lines.map((t, i) => ({ id: `l${i}`, label: tx(`${i + 1}. ${t}`, `${i + 1}. ${t}`), group: 'l' })), rules: [{ group: 'l', count: 1 }], confirm: tx('確定', 'Lock in') });
      p.layout = 'words';
      p.cols = { l: 1 };
      const votes = await collect(g, { seats: others, action: 'l', sec: setup.opts.sec, panel: () => p, label: tx('已猜', 'Guessed'),
        say: tx('其他人可以問問題，然後在手機選出謊話。', 'Ask questions, then pick the lie on your phone.'),
        validate: (s, d) => (checkPick(p, d.picked) ? Number(d.picked[0].slice(1)) : null) });
      let fooled = 0;
      for (const [s, v] of votes) { if (v === f.lie) g.addPoints(s, 1); else fooled++; }
      g.addPoints(teller, fooled);
      g.board({ kind: 'list', title: tx(`${g.name(teller)} 的答案`, `${g.name(teller)}'s answer`), rows: f.lines.map((t, i) => ({ name: i === f.lie ? '❌' : '✅', text: t, mark: `🗳️ ${[...votes.values()].filter((v) => v === i).length}`, tone: i === f.lie ? 'evil' : null })) });
      await g.say(tx(`謊話是第 ${f.lie + 1} 句！${fooled ? `騙到了 ${fooled} 個人。` : ''}`, `The lie was number ${f.lie + 1}!${fooled ? ` ${fooled} fooled.` : ''}`));
    });
  },
});

// ------------------------------------------------------------------ Would you rather
export const wouldYouRather = engine({
  id: 'would-rather', min: 2, max: 20, endless: true, options: [{ ...roundSec, default: 15 }],
  summary: (s, n) => tx(`${n} 位玩家 · 和大多數人同一邊得 1 分`, `${n} players · side with the majority to score`),
  async run(g, setup) {
    const seats = g.range();
    const next = g.deck(WYR);
    await endlessLoop(g, async (round) => {
      const [[za, zb], [ea, eb]] = next();
      const A = tx(za, ea);
      const B = tx(zb, eb);
      g.phase(tx(`第 ${round} 題`, `Question ${round}`));
      g.board({ kind: 'words', title: tx('你寧願……', 'Would you rather…'), cols: 2, items: [{ label: tx(`🅰️ ${za}`, `🅰️ ${ea}`), tone: 'blue' }, { label: tx(`🅱️ ${zb}`, `🅱️ ${eb}`), tone: 'red' }] });
      const ans = await collect(g, { seats, action: 'c', sec: setup.opts.sec, label: tx('已選', 'Chosen'),
        say: tx(`你寧願${za}，還是${zb}？`, `Would you rather: ${ea}, or ${eb}?`),
        panel: () => buttonsPanel('c', tx('你寧願……', 'Would you rather…'), tx('和大多數人同一邊就得分。', 'Side with the majority to score.'), [{ id: 'a', label: tx(`🅰️ ${za}`, `🅰️ ${ea}`), style: 'primary' }, { id: 'b', label: tx(`🅱️ ${zb}`, `🅱️ ${eb}`), style: 'danger' }]),
        validate: (s, d) => (d.choice === 'a' || d.choice === 'b' ? d.choice : null) });
      const a = [...ans].filter(([, c]) => c === 'a').map(([s]) => s);
      const b = [...ans].filter(([, c]) => c === 'b').map(([s]) => s);
      const win = a.length === b.length ? null : a.length > b.length ? a : b;
      if (win) for (const s of win) g.addPoints(s, 1);
      g.board({ kind: 'list', title: tx('結果', 'Result'), rows: [
        { name: tx(`🅰️ ${za}`, `🅰️ ${ea}`), text: g.names(a), mark: String(a.length), tone: win === a ? 'gold' : null },
        { name: tx(`🅱️ ${zb}`, `🅱️ ${eb}`), text: g.names(b), mark: String(b.length), tone: win === b ? 'gold' : null },
      ] });
      await g.say(win ? tx(`大多數人選了${win === a ? za : zb}！`, `Most chose ${win === a ? ea : eb}!`) : tx('一半一半，沒有人得分！', 'A perfect split, no points!'));
    }, { pause: 6 });
  },
});

// ------------------------------------------------------------------ Number bomb
export const numberBomb = engine({
  id: 'number-bomb', min: 2, max: 20, endless: true,
  options: [
    { id: 'top', label: tx('最大數字', 'Highest number'), min: 50, max: 1000, step: 50, default: 100 },
    { id: 'turnSec', label: tx('每人時間', 'Time per turn'), min: 5, max: 30, step: 5, unit: 'sec', default: 15 },
  ],
  summary: (s, n) => tx(`${n} 位玩家 · 1 至 ${s.opts.top} · 踩中炸彈罰 1 分`, `${n} players · 1 to ${s.opts.top} · hit the bomb for a penalty`),
  async run(g, setup) {
    const seats = g.range();
    const next = rotation(seats, g);
    let bomb = 0;
    await endlessLoop(g, async (round) => {
      const before = bomb;
      do bomb = randInt(2, setup.opts.top - 1); while (bomb === before);
      let lo = 1;
      let hi = setup.opts.top;
      let boom = null;
      g.phase(tx(`第 ${round} 個炸彈`, `Bomb ${round}`));
      await g.say(tx(`炸彈藏在 1 到 ${hi} 之間。輪流猜數字，踩中就爆！`, `The bomb hides between 1 and ${hi}. Take turns; whoever hits it explodes!`));
      while (boom == null) {
        const who = next();
        g.spotlight([who]);
        g.board({ kind: 'text', emoji: '💣', title: tx(`輪到 ${g.name(who)}`, `${g.name(who)}'s turn`), big: `${lo} ～ ${hi}`, sub: tx('炸彈在這個範圍內（不包括兩端）', 'The bomb is strictly between these') });
        const ans = await collect(g, { seats: [who], action: 'n', sec: setup.opts.turnSec, label: tx('猜數字', 'Guessing'),
          panel: () => inputPanel({ id: 'n', title: tx(`💣 ${lo} 到 ${hi} 之間`, `💣 Between ${lo} and ${hi}`), text: tx('輸入一個數字（不包括兩端）。', 'Type a number strictly between them.'), numeric: true, minValue: lo + 1, maxValue: hi - 1, max: 4, placeholder: `${lo + 1}–${hi - 1}`, button: tx('就是這個！', 'This one!'), focus: true }),
          validate: (s, d) => { const v = Math.round(Number(d.value)); return v > lo && v < hi ? v : null; } });
        const v = ans.get(who) ?? randInt(lo + 1, hi - 1);
        if (v === bomb) { boom = who; break; }
        if (v < bomb) lo = v; else hi = v;
        await g.say(tx(`${v}，安全！`, `${v}, safe!`), { after: 0.1 });
        if (hi - lo <= 2) { boom = next(); break; } // only the bomb is left
      }
      g.addPoints(boom, 1);
      g.spotlight([boom]);
      g.board({ kind: 'text', emoji: '💥', title: tx('爆炸！', 'BOOM!'), big: g.name(boom), sub: tx(`炸彈是 ${bomb}`, `The bomb was ${bomb}`) });
      await g.say(tx(`轟！炸彈是 ${bomb}，${g.name(boom)} 中招！`, `Boom! The bomb was ${bomb}. ${g.name(boom)} is hit!`));
    }, { pause: 6, low: true });
  },
});
