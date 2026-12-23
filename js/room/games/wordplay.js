// Clue games in a room: Just One, A Fake Artist, Codenames, Wavelength.

import { tx, shuffle, pick, randInt } from '../../util.js';
import { wordPool, themed, SPECTRA } from '../../games/words.js';
import { makeKey } from '../../games/codenames.js';
import { wavelengthScore } from '../../games/wavelength.js';
import { justOneRating } from '../../games/just-one.js';
import { pickPanel, infoPanel, buttonsPanel, inputPanel, sliderPanel, checkPick } from '../runtime.js';
import {
  engine, wordText, wordLangOption, lookAtCards, discuss, takeTurns, vote, tally, voteRows, collect,
  randomStart, teamOutcomes, nextRound, finalScores, rotation, wordKey, seatColor, wordsOption, packOption, themeOption, withPack, packWords,
} from './common.js';

const sameWord = (a, w) => !!wordKey(a) && (wordKey(a) === wordKey(w[0]) || wordKey(a) === wordKey(w[1]));

// ------------------------------------------------------------------ Just One
export const justOne = engine({
  id: 'just-one', min: 3, max: 20,
  options: [
    { id: 'cards', label: tx('題目數量', 'Cards'), min: 5, max: 20, step: 1, default: 13 },
    { id: 'clueSec', label: tx('寫線索時間', 'Time to write clues'), min: 20, max: 120, step: 10, unit: 'sec', default: 50 },
    wordLangOption,
    wordsOption,
    themeOption,
  ],
  summary: (s, n) => tx(`${n} 位玩家合作 · ${s.opts.cards} 題`, `${n} players, co-op · ${s.opts.cards} cards`),
  async run(g, setup) {
    const mode = setup.opts.wordLang;
    const seats = g.range();
    const nextWord = g.deck(withPack(wordPool(setup.opts.theme), packWords(setup), setup.opts.words));
    let cards = setup.opts.cards;
    let score = 0;
    const next = rotation(seats, g);
    const track = () => g.board({ kind: 'tracks', title: tx('團隊成績', 'Team score'), tracks: [{ label: tx(`答對 ${score} · 剩餘 ${cards} 題`, `${score} correct · ${cards} cards left`), slots: Array.from({ length: Math.min(20, setup.opts.cards) }, (_, i) => ({ text: '', state: i < score ? 'good' : null })) }] });
    for (let round = 1; cards > 0; round++) {
      cards--;
      g.setRound(round);
      const guesser = next();
      const givers = seats.filter((s) => s !== guesser);
      const word = nextWord();
      g.phase(tx(`第 ${round} 題`, `Card ${round}`));
      g.spotlight([guesser]);
      track();
      g.privBoard(guesser, { kind: 'text', emoji: '🙈', big: tx('你負責猜', 'You are guessing'), sub: tx('等其他人寫好線索。', 'Wait while the others write clues.') });
      for (const s of givers) g.privBoard(s, { kind: 'text', emoji: '🔑', title: tx(`${g.name(guesser)} 要猜的詞`, `${g.name(guesser)} must guess`), big: wordText(word, mode) });
      const clues = await collect(g, {
        seats: givers, action: 'clue', sec: setup.opts.clueSec,
        say: tx(`${g.name(guesser)} 負責猜。其他人在手機寫一個詞做線索，相同的線索會互相抵消！`, `${g.name(guesser)} is guessing. Everyone else, type a one-word clue. Identical clues cancel out!`),
        label: tx('已寫線索', 'Clues written'),
        panel: () => inputPanel({ id: 'clue', title: tx('✏️ 寫一個詞做線索', '✏️ Write a one-word clue'), text: [tx('詞語：', 'Word: '), wordText(word, mode)], placeholder: tx('一個詞', 'One word'), max: 20, button: tx('提交線索', 'Send clue') }),
        validate: (s, d) => String(d.value || '').trim().slice(0, 20) || null,
      });
      const counts = new Map();
      for (const c of clues.values()) counts.set(wordKey(c), (counts.get(wordKey(c)) || 0) + 1);
      const bad = (c) => counts.get(wordKey(c)) > 1 || sameWord(c, word) || wordKey(word[0]).includes(wordKey(c)) || wordKey(c).includes(wordKey(word[1]));
      const rows = givers.filter((s) => clues.has(s)).map((s) => ({ name: g.name(s), text: clues.get(s), bad: bad(clues.get(s)) }));
      g.board([
        { kind: 'list', title: tx('有效線索', 'Valid clues'), rows: rows.filter((r) => !r.bad).map((r) => ({ name: r.name, text: r.text })), empty: tx('所有線索都抵消了！', 'Every clue was cancelled!') },
      ]);
      for (const s of givers) g.privBoard(s, [{ kind: 'text', title: tx('詞語', 'Word'), big: wordText(word, mode), small: true }, { kind: 'list', title: tx('所有線索（只有提示者看到）', 'All clues (only clue givers see this)'), rows: rows.map((r) => ({ name: r.name, text: r.text, tone: r.bad ? 'dim' : null, mark: r.bad ? '❌' : '✅' })) }]);
      g.privBoard(guesser, null);
      const ans = await collect(g, {
        seats: [guesser], action: 'guess', sec: 60,
        say: tx(`${g.name(guesser)}，看著有效線索，猜出詞語！`, `${g.name(guesser)}, look at the valid clues and guess!`),
        panel: () => inputPanel({ id: 'guess', title: tx('🤔 你的答案', '🤔 Your answer'), placeholder: tx('答案', 'Answer'), max: 30, button: tx('提交答案', 'Answer'), skip: tx('⏭ 跳過這題', '⏭ Pass'), focus: true }),
        validate: (s, d) => (d.skip ? { skip: true } : String(d.value || '').trim() ? { text: String(d.value).trim().slice(0, 30) } : null),
        label: tx('作答', 'Answering'),
      });
      const a = ans.get(guesser);
      let ok = !!a?.text && sameWord(a.text, word);
      if (a?.text && !ok) {
        // Close answers ("cats" for "cat", a typo, another language) are judged by the clue givers.
        const judge = await collect(g, {
          seats: givers, action: 'judge', sec: 15,
          say: tx(`答案是「${a.text}」。提示者判斷算不算對。`, `The answer is "${a.text}". Clue givers, does it count?`),
          panel: () => buttonsPanel('judge', tx('⚖️ 算對嗎？', '⚖️ Does it count?'), [tx(`答案：${a.text}`, `Answer: ${a.text}`), tx('詞語：', 'Word: '), wordText(word, mode)], [{ id: 'yes', label: tx('✅ 算對', '✅ Count it'), style: 'primary' }, { id: 'no', label: tx('❌ 不對', '❌ Wrong') }]),
          validate: (s, d) => (d.choice === 'yes' || d.choice === 'no' ? d.choice : null),
          label: tx('已判斷', 'Judged'),
        });
        const yes = [...judge.values()].filter((x) => x === 'yes').length;
        ok = yes > judge.size / 2; // whoever did not tap in time does not count as a no
      }
      g.privBoard(guesser, null);
      for (const s of givers) g.privBoard(s, null);
      g.board({ kind: 'text', emoji: ok ? '🎉' : a?.skip ? '⏭' : '❌', title: tx('詞語', 'The word'), big: wordText(word, mode), sub: a?.text ? tx(`${g.name(guesser)} 答：${a.text}`, `${g.name(guesser)} said: ${a.text}`) : null });
      if (ok) {
        score++;
        for (const s of seats) g.addPoints(s, 1);
        await g.say(tx('答對了！', 'Correct!'));
      } else if (a?.skip || !a) {
        await g.say(tx(`跳過了。答案是「${word[0]}」。`, `Passed. The word was "${word[1]}".`));
      } else {
        if (cards > 0) cards--;
        await g.say(tx(`答錯了，答案是「${word[0]}」。額外失去一張卡。`, `Wrong, the word was "${word[1]}". You lose one more card.`));
      }
      await g.wait(2.5);
      if (g.wantsFinish) break;
    }
    g.spotlight(null);
    const total = setup.opts.cards;
    const rating = justOneRating(Math.round((score * 13) / total));
    g.setResult(score >= total / 2 ? 'good' : 'evil');
    for (const s of seats) g.outcome(s, score >= total / 2 ? 'win' : 'lose');
    g.board({ kind: 'text', emoji: '🏆', title: tx('團隊成績', 'Team score'), big: `${score} / ${total}`, sub: rating });
    g.reveal({ rows: [], winner: tx(`成績 ${score} / ${total}：${rating.zh}`, `Score ${score} / ${total}: ${rating.en}`), team: score >= total / 2 ? 'good' : 'none' });
    await g.say(tx(`遊戲結束，你們答對了 ${score} 題。${rating.zh}`, `Game over. You got ${score} right. ${rating.en}`));
  },
});

// ------------------------------------------------------------------ A Fake Artist Goes to New York
export const fakeArtist = engine({
  id: 'fake-artist', min: 4, max: 20,
  options: [
    { id: 'rounds', label: tx('每人畫幾筆', 'Strokes per player'), min: 1, max: 3, step: 1, default: 2 },
    { id: 'strokeSec', label: tx('每筆時間', 'Time per stroke'), min: 10, max: 40, step: 5, unit: 'sec', default: 20 },
    { id: 'talk', label: tx('討論時間', 'Discussion time'), min: 1, max: 5, step: 1, unit: 'min', default: 1 },
    wordLangOption, themeOption,
  ],
  summary: (s, n) => tx(`${n} 位玩家 · 1 個假畫家 · 每人 ${s.opts.rounds} 筆`, `${n} players · 1 fake artist · ${s.opts.rounds} strokes each`),
  async run(g, setup) {
    const mode = setup.opts.wordLang;
    const seats = g.range();
    const topic = g.draw(themed(setup.opts.theme).topics);
    const word = g.draw(topic.words);
    const fake = pick(seats);
    const topicText = tx(topic.name[0], topic.name[1]);
    for (const s of seats) {
      g.card(s, s === fake
        ? { emoji: '🃏', title: tx('你是假畫家', 'You are the Fake Artist'), team: 'evil', body: [tx(`主題：${topic.name[0]}`, `Topic: ${topic.name[1]}`), tx('你不知道要畫什麼。跟著其他人的筆劃畫，不要被發現！', 'You do not know the word. Follow the others and blend in!')] }
        : { emoji: '🎨', title: wordText(word, mode), team: 'good', body: [tx(`主題：${topic.name[0]}`, `Topic: ${topic.name[1]}`), tx('每次只畫一筆。畫得太明顯，假畫家會猜到；太含糊，大家會懷疑你。', 'One stroke at a time. Too obvious and the fake guesses it; too vague and you look fake.')] });
    }
    const strokes = [];
    const canvas = () => g.board({ kind: 'canvas', gen: 1, title: tx(`主題：${topic.name[0]}`, `Topic: ${topic.name[1]}`), strokes: [...strokes] });
    canvas();
    g.phase(tx('查看身份', 'Your card'));
    await lookAtCards(g, tx(`主題是「${topicText.zh}」。除了假畫家，大家都知道要畫什麼。查看後按「我記住了」。`, `The topic is ${topicText.en}. Everyone except the fake artist knows the word. Look and tap "Got it".`));
    g.phase(tx('一人一筆', 'One stroke each'));
    await g.say(tx('輪到你時，在手機上畫一筆。手指離開螢幕就完成。', 'On your turn, draw one stroke on your phone. Lifting your finger ends it.'));
    const order = randomStart(seats);
    for (let r = 1; r <= setup.opts.rounds; r++) {
      g.setRound(r);
      for (const s of order) {
        let drew = false;
        g.spotlight([s]);
        g.panels((x) => (x === s ? { kind: 'draw', id: 'draw', single: true, color: seatColor(s), title: tx('🖌️ 輪到你畫一筆', '🖌️ Your stroke'), text: tx('在上面的畫布畫一筆。', 'Draw one stroke on the canvas above.') } : null));
        g.handle((x, a, d) => {
          if (x !== s || a !== 'draw' || drew || !d.stroke) return;
          const p = Array.isArray(d.stroke.p) ? d.stroke.p.slice(0, 400).map((v) => Math.max(0, Math.min(1000, Math.round(Number(v) || 0)))) : [];
          if (p.length < 4) return;
          drew = true;
          strokes.push({ c: seatColor(s), w: 6, p });
          canvas();
        });
        await g.say(tx(`${g.name(s)}，畫一筆。`, `${g.name(s)}, draw.`), { after: 0 });
        await g.timer(setup.opts.strokeSec, { label: tx('畫一筆', 'Stroke'), until: () => drew, skipAbsent: true });
        g.handle(null);
        g.clearPanels();
      }
    }
    g.spotlight(null);
    g.setRound(null);
    g.phase(tx('找假畫家', 'Find the fake'));
    await discuss(g, setup.opts.talk * 60, tx('看看畫作，討論誰是假畫家。', 'Look at the picture and discuss who the fake is.'));
    const votes = await vote(g, { text: tx('投票選出假畫家。', 'Vote for the fake artist.') });
    const { top } = tally(votes, seats);
    let fakeWins = true;
    if (top.length === 1 && top[0] === fake) {
      await g.say(tx(`${g.name(fake)} 就是假畫家！假畫家可以猜一次詞語。`, `${g.name(fake)} is the fake! They get one guess at the word.`));
      const options = shuffle([word, ...shuffle(topic.words.filter((w) => w !== word)).slice(0, 7)]);
      const p = { ...pickPanel({ id: 'word', title: tx('🎯 大家畫的是？', '🎯 What did they draw?'), items: options.map((w, i) => ({ id: `w${i}`, label: wordText(w, mode), group: 'w' })), rules: [{ group: 'w', count: 1 }], confirm: tx('確定', 'Confirm') }), layout: 'words' };
      const ans = await collect(g, { seats: [fake], action: 'word', sec: 30, panel: () => p, validate: (s, d) => (checkPick(p, d.picked) ? options[Number(d.picked[0].slice(1))] : null) });
      fakeWins = ans.get(fake) === word;
      await g.say(fakeWins ? tx('猜中了！假畫家勝利。', 'Correct! The fake artist wins.') : tx('猜錯了！', 'Wrong!'));
    } else {
      await g.say(top.length === 1 ? tx(`${g.name(top[0])} 是真畫家！`, `${g.name(top[0])} is a real artist!`) : tx('票數相同，假畫家逃脫了。', 'A tie, the fake escapes.'));
    }
    const winner = fakeWins ? 'evil' : 'good';
    g.setResult(winner);
    teamOutcomes(g, (s) => (s === fake ? 'evil' : 'good'), winner);
    g.board({ kind: 'canvas', gen: 1, title: tx(`答案：${word[0]}`, `The word: ${word[1]}`), strokes: [...strokes] });
    g.reveal({
      rows: voteRows(g, votes).map((r) => ({ ...r, team: r.seat === fake ? 'evil' : 'good', main: r.seat === fake ? tx('🃏 假畫家', '🃏 Fake artist') : tx('🎨 畫家', '🎨 Artist') })),
      winner: fakeWins ? tx('🃏 假畫家勝利！', '🃏 The fake artist wins!') : tx('🎉 畫家勝利！', '🎉 The artists win!'),
      team: winner,
    });
  },
});

// ------------------------------------------------------------------ Codenames
const TEAM = { red: { name: tx('紅隊', 'Red team'), dot: '🔴' }, blue: { name: tx('藍隊', 'Blue team'), dot: '🔵' } };
const other = (t) => (t === 'red' ? 'blue' : 'red');
const TONE = { red: 'red', blue: 'blue', neutral: 'neutral', assassin: 'black' };

export const codenames = engine({
  id: 'codenames', min: 4, max: 20,
  options: [
    { id: 'turnSec', label: tx('每隊每回合時間', 'Time per turn'), min: 60, max: 300, step: 30, unit: 'sec', default: 150 },
    wordLangOption, packOption, themeOption,
  ],
  summary: (s, n) => tx(`${n} 位玩家 · 紅藍兩隊 · 各 1 位隊長`, `${n} players · two teams · one spymaster each`),
  async run(g, setup) {
    const mode = setup.opts.wordLang;
    const seats = shuffle(g.range());
    const teamOf = {};
    seats.forEach((s, i) => { teamOf[s] = i % 2 ? 'blue' : 'red'; });
    const members = (t) => seats.filter((s) => teamOf[s] === t);
    const master = { red: members('red')[0], blue: members('blue')[0] };
    const isMaster = (s) => master.red === s || master.blue === s;
    let turn = pick(['red', 'blue']);
    const key = makeKey(turn);
    const nextWord = g.deck(withPack(wordPool(setup.opts.theme), packWords(setup), setup.opts.pack, 25));
    const words = Array.from({ length: 25 }, () => nextWord());
    const open = new Set();
    for (const s of g.range()) {
      const t = TEAM[teamOf[s]];
      g.card(s, { emoji: t.dot, title: isMaster(s) ? tx(`${t.name.zh}隊長`, `${t.name.en} spymaster`) : tx(`${t.name.zh}特務`, `${t.name.en} operative`), team: teamOf[s] === 'red' ? 'evil' : 'good',
        body: [isMaster(s) ? tx('你看到所有顏色。每回合給一個詞和數字做線索，帶隊友找出自己隊的詞。', 'You see every colour. Each turn give one word and a number to lead your team to your words.') : tx('根據隊長的線索，在手機上選詞。', "Pick words on your phone from your spymaster's clue.")] });
    }
    const grid = (spy) => ({
      kind: 'words', cols: 5, title: spy ? tx('隊長視角（只有隊長看到）', 'Spymaster view (only spymasters)') : null,
      items: words.map((w, i) => ({ label: wordText(w, mode), tone: open.has(i) || spy ? TONE[key[i]] : null, strike: spy && open.has(i) })),
    });
    const left = (t) => key.filter((c, i) => c === t && !open.has(i)).length;
    const onBoard = () => words.filter((w, i) => !open.has(i)).flatMap((w) => [wordKey(w[0]), wordKey(w[1])]);
    const status = () => tx(`🔴 剩 ${left('red')} · 🔵 剩 ${left('blue')}`, `🔴 ${left('red')} left · 🔵 ${left('blue')} left`);
    const showBoards = () => {
      g.board(grid(false));
      g.privBoard(master.red, grid(true));
      g.privBoard(master.blue, grid(true));
    };
    showBoards();
    g.phase(tx('分隊', 'Teams'));
    await lookAtCards(g, tx(`紅隊隊長是 ${g.name(master.red)}，藍隊隊長是 ${g.name(master.blue)}。查看自己的隊伍後按「我記住了」。`, `Red spymaster: ${g.name(master.red)}. Blue spymaster: ${g.name(master.blue)}. Check your team and tap "Got it".`));

    let winner = null;
    let why = null;
    for (let round = 1; !winner; round++) {
      const T = TEAM[turn];
      const ops = members(turn).filter((s) => !isMaster(s));
      g.phase(tx(`${T.dot} ${T.name.zh}回合`, `${T.dot} ${T.name.en}'s turn`));
      g.spotlight([master[turn]]);
      // Clue
      const clueP = { kind: 'form', id: 'clue', title: tx('🕵️ 給線索', '🕵️ Give a clue'), text: [status(), tx('一個詞 + 一個數字（相關詞語的數量）。', 'One word + a number (how many words it links).')],
        fields: [{ id: 'w', label: tx('線索詞', 'Clue word'), placeholder: tx('一個詞', 'One word'), max: 20 }],
        choice: { label: tx('數字', 'Number'), options: [1, 2, 3, 4, 5, 0].map((x) => ({ id: String(x), label: x ? String(x) : '∞' })) }, button: tx('送出線索', 'Send clue'),
        // A word still showing on the board cannot be the clue (in either language).
        forbid: onBoard(), forbidText: tx('線索不可以是板上的詞語。', 'The clue cannot be a word on the board.') };
      const ans = await collect(g, { seats: [master[turn]], action: 'clue', sec: Math.round(setup.opts.turnSec / 2), panel: () => clueP,
        say: tx(`${T.name.zh}，隊長 ${g.name(master[turn])} 請在手機輸入線索。`, `${T.name.en}: spymaster ${g.name(master[turn])}, type your clue.`),
        validate: (s, d) => (d.values?.[0] && !onBoard().includes(wordKey(d.values[0])) ? { w: String(d.values[0]).slice(0, 20), n: Math.max(0, Math.min(9, Number(d.choice) || 0)) } : null), label: tx('線索', 'Clue') });
      const clue = ans.get(master[turn]) || { w: '—', n: 0 };
      let guesses = clue.n ? clue.n + 1 : 99;
      const clueText = ans.size ? `${clue.w} · ${clue.n || '∞'}` : '🗣️';
      await g.say(ans.size ? tx(`線索：${clue.w}，${clue.n || '無限'}。`, `Clue: ${clue.w}, ${clue.n || 'unlimited'}.`)
        : tx(`隊長沒有輸入線索。${g.name(master[turn])}，請直接說出線索。`, `No clue was typed. ${g.name(master[turn])}, just say your clue out loud.`), { after: 0.2 });
      // Guesses: any operative of the team can pick; the first pick counts.
      g.spotlight(ops);
      let over = false;
      const clueBoard = { kind: 'text', emoji: T.dot, title: tx('線索', 'Clue'), big: clueText, small: true, sub: status() };
      // A new id after every guess: two teammates confirming at the same moment use up one guess, not two.
      const gid = () => `g${open.size}`;
      const opPanel = () => ({ ...pickPanel({ id: gid(), title: tx(`🔎 線索「${clueText}」`, `🔎 Clue "${clueText}"`), text: tx(`還可以猜 ${guesses > 50 ? '無限' : guesses} 次。選詞後按確定（隊友任何一人確定就算）。`, `${guesses > 50 ? 'Unlimited' : guesses} guess${guesses === 1 ? '' : 'es'} left. Pick and confirm (any teammate's confirm counts).`),
        items: words.map((w, i) => ({ id: `w${i}`, label: wordText(w, mode), group: 'w', disabled: open.has(i), tone: open.has(i) ? TONE[key[i]] : null })),
        rules: [{ group: 'w', count: 1 }], confirm: tx('確定', 'Confirm'), none: tx('⏹ 結束回合', '⏹ End turn') }), layout: 'words', cols: { w: 5 } });
      const refresh = () => {
        for (const s of ops) { g.panel(s, opPanel()); g.privBoard(s, clueBoard); }
        showBoards();
        for (const s of ops) g.privBoard(s, { ...clueBoard, sub: status() });
      };
      refresh();
      const reveal = (i) => {
        open.add(i);
        const c = key[i];
        if (c === 'assassin') { winner = other(turn); why = 'assassin'; over = true; return; }
        if (!left('red')) { winner = 'red'; over = true; }
        if (!left('blue')) { winner = 'blue'; over = true; }
        if (winner) return;
        if (c !== turn) { over = true; return; }
        guesses--;
        if (guesses <= 0) over = true;
      };
      g.handle((s, a, d) => {
        if (over || !ops.includes(s) || a !== gid()) return;
        const grp = checkPick(opPanel(), d.picked);
        if (grp === 'none') { over = true; return; }
        if (grp !== 'w') return;
        reveal(Number(d.picked[0].slice(1)));
        refresh();
      });
      await g.timer(Math.max(30, setup.opts.turnSec - Math.round(setup.opts.turnSec / 2)), { label: tx('猜詞', 'Guessing'), until: () => over || ops.length === 0 });
      g.handle(null);
      for (const s of ops) g.privBoard(s, null);
      g.clearPanels();
      showBoards();
      if (!winner) {
        await g.say(tx(`${T.name.zh}回合結束。${status().zh}`, `${T.name.en}'s turn is over. ${status().en}`));
        turn = other(turn);
      }
    }
    g.spotlight(null);
    for (let i = 0; i < 25; i++) open.add(i);
    showBoards();
    g.setResult(winner === 'red' ? 'evil' : 'good');
    teamOutcomes(g, (s) => teamOf[s], winner);
    g.reveal({
      rows: g.range().map((s) => ({ seat: s, name: g.name(s), team: teamOf[s] === 'red' ? 'evil' : 'good', main: tx(`${TEAM[teamOf[s]].dot} ${TEAM[teamOf[s]].name.zh}${isMaster(s) ? '隊長' : ''}`, `${TEAM[teamOf[s]].dot} ${TEAM[teamOf[s]].name.en}${isMaster(s) ? ' spymaster' : ''}`) })),
      winner: tx(`${TEAM[winner].dot} ${TEAM[winner].name.zh}勝利！${why === 'assassin' ? '（對手選中了刺客）' : ''}`, `${TEAM[winner].dot} ${TEAM[winner].name.en} wins!${why === 'assassin' ? ' (the other team hit the assassin)' : ''}`),
      team: winner === 'red' ? 'evil' : 'good',
    });
    await g.say(tx(`${TEAM[winner].name.zh}勝利！`, `${TEAM[winner].name.en} wins!`));
  },
});

// ------------------------------------------------------------------ Wavelength (endless, everyone guesses on their own phone)
export const wavelength = engine({
  id: 'wavelength', min: 2, max: 20, endless: true,
  options: [
    { id: 'clueSec', label: tx('想線索時間', 'Time for the clue'), min: 30, max: 120, step: 10, unit: 'sec', default: 60 },
    { id: 'guessSec', label: tx('猜位置時間', 'Time to guess'), min: 20, max: 90, step: 10, unit: 'sec', default: 40 },
  ],
  summary: (s, n) => tx(`${n} 位玩家 · 輪流做通靈者 · 無限回合`, `${n} players · take turns as the Psychic · endless`),
  async run(g, setup) {
    const seats = g.range();
    const next = rotation(seats, g);
    const spectra = g.deck(SPECTRA);
    let target = 50;
    g.showScores();
    for (let round = 1; ; round++) {
      g.setRound(round);
      const psychic = next();
      const guessers = seats.filter((s) => s !== psychic);
      const [[zl, zr], [el, er]] = spectra();
      const left = tx(zl, el);
      const right = tx(zr, er);
      const before = target;
      do target = randInt(4, 96); while (round > 1 && Math.abs(target - before) < 8); // not the same spot twice in a row
      g.phase(tx(`第 ${round} 回合`, `Round ${round}`));
      g.spotlight([psychic]);
      g.board({ kind: 'dial', title: tx(`通靈者：${g.name(psychic)}`, `Psychic: ${g.name(psychic)}`), left, right });
      g.privBoard(psychic, { kind: 'dial', title: tx('目標位置（只有你看到）', 'The target (only you see it)'), left, right, target });
      const ans = await collect(g, {
        seats: [psychic], action: 'clue', sec: setup.opts.clueSec,
        say: tx(`${g.name(psychic)} 是通靈者。看著目標位置，想一個線索。`, `${g.name(psychic)} is the Psychic. Look at the target and think of a clue.`),
        panel: () => inputPanel({ id: 'clue', title: tx('🔮 你的線索', '🔮 Your clue'), text: tx(`一個東西或概念，令大家猜到目標在「${zl} ↔ ${zr}」之間的哪裡。`, `Something that places the target between "${el}" and "${er}".`), placeholder: tx('例如：火鍋', 'e.g. Hot pot'), max: 30, button: tx('送出', 'Send') }),
        validate: (s, d) => String(d.value || '').trim().slice(0, 30) || null, label: tx('線索', 'Clue'),
      });
      const clue = ans.get(psychic) || '…';
      g.board({ kind: 'dial', title: tx(`${g.name(psychic)} 的線索`, `${g.name(psychic)}'s clue`), left, right, clue });
      const guesses = await collect(g, {
        seats: guessers, action: 'guess', sec: setup.opts.guessSec,
        say: tx(`線索是「${clue}」。每人在手機上拉到你認為的位置。`, `The clue is "${clue}". Slide to where you think the target is.`),
        panel: () => sliderPanel({ id: 'guess', title: tx(`🎯 「${clue}」在哪裡？`, `🎯 Where is "${clue}"?`), min: 0, max: 100, value: 50, left, right, button: tx('確定', 'Lock in') }),
        validate: (s, d) => (Number.isFinite(Number(d.value)) ? Math.max(0, Math.min(100, Number(d.value))) : null), label: tx('已作答', 'Locked in'),
      });
      g.privBoard(psychic, null);
      let sum = 0;
      for (const [s, v] of guesses) { const p = wavelengthScore(target, v); sum += p; g.addPoints(s, p); }
      const avg = guesses.size ? Math.round(sum / guesses.size) : 0;
      g.addPoints(psychic, avg);
      const near = [...guesses].sort((a, b) => Math.abs(a[1] - target) - Math.abs(b[1] - target)); // closest first
      g.board({ kind: 'dial', title: tx(`「${clue}」的答案`, `"${clue}": the answer`), left, right, clue, target, guesses: near.map(([s, v]) => ({ seat: s, name: g.name(s), value: v, pts: wavelengthScore(target, v) })) });
      const best = near[0];
      await g.say(best ? tx(`最接近的是 ${g.name(best[0])}！通靈者得 ${avg} 分。`, `Closest: ${g.name(best[0])}! The Psychic gets ${avg}.`) : tx('沒有人作答。', 'Nobody guessed.'));
      g.spotlight(null);
      if (!(await nextRound(g, 8))) break;
    }
    await finalScores(g);
  },
});
