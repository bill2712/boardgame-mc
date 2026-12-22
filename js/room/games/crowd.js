// Party games made for a full table (9 or so): everyone acts at the same time, nobody waits for a turn.
// Each runs round after round until the host taps "Finish", with a running score.

import { tx, shuffle, random } from '../../util.js';
import { wordPool } from '../../games/words.js';
import { pickPanel, infoPanel, buttonsPanel, inputPanel, checkPick } from '../runtime.js';
import { engine, collect, discuss, vote, tally, playerItems, seatOf, sameWord, wordKey, wordText, wordLangOption, packOption, themeOption, withPack, packWords } from './common.js';
import { cleanStroke } from './party.js';
import { endlessLoop, here } from './fresh.js';
import { TWIN_QUESTIONS, EITHER_OR, SQUAD_PROMPTS } from './prompts.js';

const T = (w) => tx(w[0], w[1]);
const quoted = (w) => tx(`「${w.zh}」`, `"${w.en}"`);
const say = (v) => tx(v, v);

// ------------------------------------------------------------------ Picture telephone
/** How many pictures and guesses each book gets: an even number, and nobody sees the same book twice. */
export function chainSteps(n, wanted, own) {
  const most = n - (own ? 1 : 0);
  return Math.max(2, Math.min(wanted, most - (most % 2)));
}

export const pictureChain = engine({
  id: 'picture-chain', min: 4, max: 20, endless: true,
  options: [
    { id: 'steps', type: 'select', label: tx('每本畫冊傳多少次', 'Steps per book'), default: '4', choices: [
      { value: '2', label: tx('2 次（畫、猜）', '2 (draw, guess)') },
      { value: '4', label: tx('4 次（畫、猜、畫、猜）', '4 (draw, guess, draw, guess)') },
      { value: '6', label: tx('6 次', '6') },
    ] },
    { id: 'start', type: 'select', label: tx('題目', 'First word'), default: 'dealt', choices: [
      { value: 'dealt', label: tx('手機派詞', 'Dealt by the phone') },
      { value: 'own', label: tx('自己寫（更搞笑）', 'Written by players (sillier)') },
    ] },
    { id: 'drawSec', label: tx('每次畫畫時間', 'Drawing time'), min: 30, max: 150, step: 10, unit: 'sec', default: 70 },
    { id: 'guessSec', label: tx('每次寫字時間', 'Writing time'), min: 15, max: 90, step: 5, unit: 'sec', default: 40 },
    wordLangOption, packOption, themeOption,
  ],
  summary: (s, n) => tx(`${n} 位玩家 · ${n} 本畫冊同時傳 · 每本 ${chainSteps(n, Number(s.opts.steps), s.opts.start === 'own')} 次`, `${n} players · ${n} books at once · ${chainSteps(n, Number(s.opts.steps), s.opts.start === 'own')} steps each`),
  async run(g, setup) {
    const nextWord = g.deck(withPack(wordPool(setup.opts.theme), packWords(setup), setup.opts.pack, 9));
    const mode = setup.opts.wordLang;
    const own = setup.opts.start === 'own';
    let gen = 0; // every picture gets its own number, so a phone never mixes two drawings

    /** Everyone draws the word they were given. Returns seat → strokes (empty if they drew nothing). */
    const drawAll = async (seats, wordFor, line) => {
      const pics = new Map(seats.map((s) => [s, { gen: ++gen, strokes: [] }]));
      const done = new Set();
      const label = tx('已畫好', 'Finished');
      const show = (s) => g.privBoard(s, { kind: 'canvas', gen: pics.get(s).gen, strokes: [...pics.get(s).strokes] });
      const panel = (s, text = tx('不可以寫字。畫好後按「完成」。', 'No letters or numbers. Tap "Done" when finished.')) => (
        { kind: 'draw', id: 'd', coarse: true, title: tx('🖌️ 畫出這個詞', '🖌️ Draw this'), word: wordFor(s), text, done: tx('✅ 完成', '✅ Done') });
      seats.forEach(show);
      g.panels((s) => (seats.includes(s) ? panel(s) : null));
      g.progress({ done: 0, total: seats.length, label });
      g.handle((s, a, d) => {
        if (a !== 'd' || !pics.has(s) || done.has(s)) return;
        const pic = pics.get(s);
        if (d.done) {
          if (!pic.strokes.length) { g.panel(s, panel(s, tx('請先畫一點東西，再按「完成」。', 'Draw something first, then tap "Done".'))); return; }
          done.add(s);
          g.panel(s, infoPanel(tx('✅ 畫好了', '✅ Finished'), tx('等待其他玩家…', 'Waiting for the others…'), 'done'));
          g.progress({ done: done.size, total: seats.length, label });
          return;
        }
        if (d.clear) { pic.strokes = []; pic.gen = ++gen; } else if (d.undo) pic.strokes.pop(); else { const st = cleanStroke(d, '#222222'); if (st) pic.strokes.push(st); }
        show(s);
      });
      await g.say(line);
      await g.timer(setup.opts.drawSec, { label: tx('畫畫', 'Drawing'), until: () => done.size >= seats.length, skipAbsent: true, warn: true });
      g.handle(null);
      g.progress(null);
      g.clearPanels();
      for (const s of seats) g.privBoard(s, null);
      return pics;
    };

    await endlessLoop(g, async (round) => {
      const seats = shuffle(here(g, g.range())); // a new passing order every round
      const n = seats.length;
      if (n < 2) { await g.say(tx('人數不夠，這回合跳過。', 'Not enough players. Skipping this round.')); return; }
      const steps = chainSteps(n, Number(setup.opts.steps) || 4, own);
      const status = (emoji, big, sub) => g.board({ kind: 'text', emoji, title: tx('圖畫傳話', 'Picture Telephone'), big, sub });
      const books = seats.map((s) => ({ owner: s, text: nextWord(), items: [] }));
      let shift = 0; // how far the books have moved along
      const at = (i) => books[(((i - shift) % n) + n) % n]; // the book in front of the i-th player

      g.phase(tx(`第 ${round} 回合`, `Round ${round}`));
      if (own) {
        status('✍️', tx('每人寫一個題目', 'Everyone writes a word'), tx('寫得有趣一點，下一位要把它畫出來。', 'Make it fun: the next player has to draw it.'));
        const ans = await collect(g, {
          seats, action: 't', sec: setup.opts.guessSec, label: tx('已寫好', 'Written'),
          say: tx('每人寫一個詞或一句短句，下一位要把它畫出來。', 'Everyone write a word or a short phrase. The next player has to draw it.'),
          panel: () => inputPanel({ id: 't', title: tx('✍️ 寫一個題目', '✍️ Write something to draw'), text: tx('例如「騎單車的貓」。', 'For example "a cat on a bicycle".'), placeholder: tx('你的題目', 'Your phrase'), max: 20, button: tx('完成', 'Done'), focus: true }),
          validate: (s, d) => String(d.value || '').trim().slice(0, 20) || null,
        });
        books.forEach((b) => { const v = ans.get(b.owner); if (v) b.text = [v, v]; }); // no answer: keep the phone's word
        shift = 1;
      }
      for (const b of books) b.first = b.text;

      for (let step = 0; step < steps; step++) {
        const nowHere = seats.filter((s) => !g.isGone(s));
        const bookOf = (s) => at(seats.indexOf(s));
        if (step % 2 === 0) {
          g.phase(tx(`傳第 ${step + 1}／${steps} 次 · 畫`, `Step ${step + 1} of ${steps} · draw`));
          status('🖌️', tx('所有人同時畫', 'Everyone draws'), tx('題目只在自己的手機。', 'Your word is on your own phone.'));
          const pics = await drawAll(nowHere, (s) => wordText(bookOf(s).text, mode), step === 0
            ? tx('看看手機上的詞，把它畫出來！不可以寫字，也不要讓別人看到。', 'Draw the word on your phone! No writing, and keep it hidden.')
            : tx('畫冊又傳了！把上一位寫的詞畫出來。', 'The books moved on! Draw what the last player wrote.'));
          seats.forEach((s, i) => { const p = pics.get(s); at(i).items.push({ s, from: at(i).text, pic: p?.strokes.length ? p : null }); });
        } else {
          g.phase(tx(`傳第 ${step + 1}／${steps} 次 · 猜`, `Step ${step + 1} of ${steps} · guess`));
          status('🤔', tx('所有人同時猜', 'Everyone guesses'), tx('看看上一位畫了甚麼。', 'What did the last player draw?'));
          for (const s of nowHere) { const p = bookOf(s).items.at(-1).pic; g.privBoard(s, p ? { kind: 'canvas', gen: p.gen, strokes: p.strokes } : null); }
          const ans = await collect(g, {
            seats: nowHere, action: 'w', sec: setup.opts.guessSec, label: tx('已猜', 'Guessed'),
            say: tx('畫冊傳到下一位！這幅畫是甚麼？在手機寫出來。', 'Pass it on! What is this picture? Type your guess.'),
            panel: (s) => inputPanel({ id: 'w', title: tx('🤔 這幅畫是甚麼？', '🤔 What is this picture?'),
              text: bookOf(s).items.at(-1).pic ? tx('寫出你看到的東西，下一位會照著你寫的來畫。', 'Write what you see. The next player draws what you write.') : tx('上一位沒有畫。請隨便寫一個詞，讓下一位來畫。', 'The last player drew nothing. Write any word for the next player to draw.'),
              placeholder: tx('你的答案', 'Your guess'), max: 20, button: tx('完成', 'Done'), focus: true }),
            validate: (s, d) => String(d.value || '').trim().slice(0, 20) || null,
          });
          for (const s of nowHere) g.privBoard(s, null);
          seats.forEach((s, i) => {
            const b = at(i);
            const last = b.items.at(-1);
            const v = ans.get(s);
            last.guess = v || null;
            last.guesser = s;
            if (v) {
              last.ok = !!last.pic && (sameWord(v, b.text[0]) || sameWord(v, b.text[1]));
              b.text = last.ok ? b.text : [v, v];
            }
          });
        }
        shift++;
      }

      // ---------- the books are opened one by one ----------
      await g.say(tx('全部完成！一起翻開每一本畫冊。', 'All done! Let us open the books one by one.'));
      let kept = 0;
      for (const [k, b] of books.entries()) {
        g.phase(tx(`第 ${k + 1}／${n} 本畫冊`, `Book ${k + 1} of ${n}`));
        for (const [j, it] of b.items.entries()) {
          if (!it.pic && !it.guess) continue;
          const word = wordText(it.from, mode);
          const head = { kind: 'text', emoji: j ? '🔁' : '📖', title: j ? tx('下一位要畫', 'Next one to draw') : tx('題目', 'The word'), big: word, small: true };
          const pic = it.pic ? { kind: 'canvas', gen: it.pic.gen, strokes: it.pic.strokes, title: tx(`🖌️ ${g.name(it.s)} 畫的`, `🖌️ Drawn by ${g.name(it.s)}`) } : null;
          g.spotlight([it.s]);
          if (pic) {
            g.board([head, pic]);
            await g.say(tx(`${j ? '' : `題目是${quoted(word).zh}。`}${g.name(it.s)} 畫成這樣。`, `${j ? '' : `The word was ${quoted(word).en}. `}${g.name(it.s)} drew this.`), { after: 1.2 });
          }
          if (it.ok) {
            kept++;
            g.addPoints(it.s, 2);
            g.addPoints(it.guesser, 2);
          }
          const answer = it.guess ? tx(it.guess, it.guess) : tx('（沒有作答）', '(no answer)');
          g.spotlight([it.guesser]);
          // The answer goes above the picture, so it is on screen on a small phone.
          g.board([{ kind: 'text', emoji: it.ok ? '✅' : '😂', title: tx(`${g.name(it.guesser)} 寫`, `${g.name(it.guesser)} wrote`), big: answer, small: true, sub: it.ok ? tx('猜中了！兩人各得 2 分', 'Correct! 2 points each') : tx(`要畫的是「${word.zh}」`, `The word was "${word.en}"`) }, pic].filter(Boolean));
          await g.say(!it.guess ? tx(`${g.name(it.guesser)} 沒有作答。`, `${g.name(it.guesser)} did not answer.`)
            : it.ok ? tx(`${g.name(it.guesser)} 猜中了！`, `${g.name(it.guesser)} got it!`)
              : tx(`${g.name(it.guesser)} 覺得這是「${it.guess}」！`, `${g.name(it.guesser)} thought it was "${it.guess}"!`), { after: 1.2 });
        }
      }
      g.spotlight(null);
      g.board({ kind: 'list', title: tx('📚 由題目變成……', '📚 From the word to…'), rows: books.map((b) => {
        const end = b.items.filter((it) => it.guess).at(-1);
        const same = end && (sameWord(end.guess, b.first[0]) || sameWord(end.guess, b.first[1]));
        return { name: wordText(b.first, mode), text: end ? tx(`→ ${end.guess}`, `→ ${end.guess}`) : '→ —', mark: same ? '✅' : '😂', tone: same ? 'good' : null };
      }) });
      await g.say(kept ? tx(`這回合一共猜中 ${kept} 幅畫！`, `${kept} picture${kept > 1 ? 's were' : ' was'} guessed right this round!`) : tx('沒有一幅畫猜中，全部走樣了！', 'Not one picture was guessed right!'));
    }, { pause: 12 });
  },
});

// ------------------------------------------------------------------ Odd question out
/** How many players get the other question. */
export const oddCount = (n, opt) => (opt === '1' ? 1 : opt === '2' ? Math.min(2, Math.max(1, Math.floor((n - 1) / 2))) : n >= 8 ? 2 : 1);

export const oddQuestion = engine({
  id: 'odd-question', min: 4, max: 20, endless: true,
  options: [
    { id: 'odd', type: 'select', label: tx('問題臥底人數', 'Players with the other question'), default: 'auto', choices: [
      { value: 'auto', label: tx('自動（8 人或以上有 2 個）', 'Automatic (2 with 8 or more)') },
      { value: '1', label: tx('1 個', '1') },
      { value: '2', label: tx('2 個', '2') },
    ] },
    { id: 'sec', label: tx('作答時間', 'Time to answer'), min: 15, max: 90, step: 5, unit: 'sec', default: 40 },
    { id: 'talkSec', label: tx('討論時間', 'Discussion time'), min: 30, max: 300, step: 15, unit: 'sec', default: 90 },
  ],
  summary: (s, n) => tx(`${n} 位玩家 · ${oddCount(n, s.opts.odd)} 個問題臥底`, `${n} players · ${oddCount(n, s.opts.odd)} with the other question`),
  async run(g, setup) {
    const next = g.deck(TWIN_QUESTIONS);
    await endlessLoop(g, async (round) => {
      const seats = here(g, g.range());
      if (seats.length < 3) { await g.say(tx('人數不夠，這題跳過。', 'Not enough players. Skipping this one.')); return; }
      const twin = next();
      const [main, other] = random() < 0.5 ? [twin.a, twin.b] : [twin.b, twin.a];
      const k = oddCount(seats.length, setup.opts.odd);
      const odd = shuffle(seats).slice(0, k);
      const mine = (s) => T(odd.includes(s) ? other : main);
      const some = tx(`${k} 個人`, k === 1 ? '1 player' : `${k} players`);
      g.phase(tx(`第 ${round} 題`, `Question ${round}`));
      g.board({ kind: 'text', emoji: '❓', title: tx('問題臥底', 'Odd Question Out'), big: tx('看自己手機上的問題', 'Read the question on your phone'), sub: tx(`有 ${some.zh}收到不同的問題，可能就是你！不要讀出問題。`, `${some.en} got a different question. It could be you! Do not read it out.`) });
      const panelFor = (s) => {
        const hint = tx('不要讀出來，也不要讓別人看到。', 'Do not read it out or show anyone.');
        if (twin.kind === 'p') return pickPanel({ id: 'a', title: mine(s), text: hint, items: playerItems(g, seats), rules: [{ group: 'p', count: 1 }], confirm: tx('確定', 'Lock in') });
        return inputPanel({ id: 'a', title: mine(s), text: twin.kind === 'n' ? [tx('只可以輸入整數。', 'Whole numbers only.'), hint] : hint, placeholder: tx('你的答案', 'Your answer'), max: twin.kind === 'n' ? 6 : 16, numeric: twin.kind === 'n', button: tx('確定', 'Lock in'), focus: true });
      };
      const ans = await collect(g, {
        seats, action: 'a', sec: setup.opts.sec, label: tx('已作答', 'Answered'),
        say: tx(`看手機上的問題，秘密作答。有 ${some.zh}的問題和其他人不同！`, `Answer the question on your phone in secret. ${some.en} got a different one!`),
        panel: panelFor,
        validate: (s, d) => {
          if (twin.kind === 'p') { const p = panelFor(s); return checkPick(p, d.picked) ? say(g.name(seatOf(d.picked[0]))) : null; }
          if (twin.kind === 'n') { const v = Number(d.value); return Number.isInteger(v) && v >= 0 && v < 1e6 ? say(String(v)) : null; }
          const v = String(d.value || '').trim().slice(0, 16);
          return v ? say(v) : null;
        },
      });
      for (const s of seats) g.note(s, tx(`第 ${round} 題，你的問題：${mine(s).zh}`, `Question ${round}, yours was: ${mine(s).en}`));
      const answerOf = (s) => ans.get(s) || tx('（沒有作答）', '(no answer)');
      g.board([
        { kind: 'text', emoji: '❓', title: tx('大部分人的問題', 'The question most players got'), big: T(main), small: true },
        { kind: 'list', title: tx('大家的答案', 'The answers'), rows: seats.map((s) => ({ name: g.name(s), text: answerOf(s) })) },
      ]);
      g.phase(tx('找出問題臥底', 'Who had the other question?'));
      await discuss(g, setup.opts.talkSec, tx(`大部分人的問題是「${main[0]}」看看大家的答案，誰的問題不一樣？每人解釋自己的答案吧！`, `Most players were asked: ${main[1]} Look at the answers: who was asked something else? Explain your answers!`), { seats });
      const votes = await vote(g, { sec: 40, voters: seats, candidates: seats, title: tx('🗳️ 誰是問題臥底？', '🗳️ Who had the other question?'), text: tx('投票選出問題不一樣的人！', 'Vote for the player with the other question!') });
      const { count, top } = tally(votes, seats);
      const caught = odd.filter((s) => top.includes(s));
      const free = odd.filter((s) => !top.includes(s));
      for (const [s, v] of votes) if (!odd.includes(s) && odd.includes(v)) g.addPoints(s, 1);
      for (const s of free) g.addPoints(s, 3);
      const got = (s) => (odd.includes(s) ? (free.includes(s) ? 3 : 0) : odd.includes(votes.get(s)) ? 1 : 0);
      g.spotlight(odd);
      g.board([
        { kind: 'text', emoji: free.length ? '🥸' : '🎯', title: tx('問題臥底是', 'The other question went to'), big: g.names(odd), small: odd.length > 1, sub: [tx(`臥底的問題：${other[0]}`, `Their question: ${other[1]}`), tx(`大部分人的問題：${main[0]}`, `Everyone else's: ${main[1]}`)] },
        { kind: 'list', title: tx('答案和票數', 'Answers and votes'), rows: [...seats].sort((a, b) => count[b] - count[a]).map((s) => ({ name: `${odd.includes(s) ? '🥸 ' : ''}${g.name(s)}`, text: tx(`${answerOf(s).zh} · ${count[s]} 票`, `${answerOf(s).en} · ${count[s]} vote${count[s] === 1 ? '' : 's'}`), mark: got(s) ? `+${got(s)}` : '', tone: odd.includes(s) ? 'gold' : null })) },
      ]);
      await g.say(tx(
        `問題臥底是 ${g.names(odd).zh}！${!free.length ? '全部被找出來了！' : caught.length ? `${g.names(free).zh} 成功逃脫，得 3 分！` : '成功騙過大家，得 3 分！'}臥底的問題是：${other[0]}`,
        `The other question went to ${g.names(odd).en}! ${!free.length ? 'Caught!' : `${g.names(free).en} got away with it and score${free.length > 1 ? '' : 's'} 3!`} Their question was: ${other[1]}`,
      ));
    }, { pause: 12 });
  },
});

// ------------------------------------------------------------------ Minority survives
export const minority = engine({
  id: 'minority', min: 3, max: 20, endless: true,
  options: [{ id: 'sec', label: tx('每次選擇時間（可以討論）', 'Time to choose (talking allowed)'), min: 10, max: 90, step: 5, unit: 'sec', default: 30 }],
  summary: (s, n) => tx(`${n} 位玩家 · 少數的一邊留下來，直到剩下最後一兩人`, `${n} players · the smaller side stays in until one or two are left`),
  async run(g, setup) {
    const next = g.deck(EITHER_OR);
    await endlessLoop(g, async (round) => {
      const seats = here(g, g.range());
      let alive = [...seats];
      g.setOut(null);
      if (alive.length < 3) { await g.say(tx('人數不夠，這一場跳過。', 'Not enough players. Skipping this battle.')); return; }
      g.phase(tx(`第 ${round} 場`, `Battle ${round}`));
      await g.say(round === 1
        ? tx('少數派生存戰！每次二選一，選的人較少的一邊留下來，較多的一邊出局。可以討論，也可以說謊！', 'Minority survives! Pick one of two. The side with fewer players stays in; the bigger side is out. You may talk, and you may lie!')
        : tx('新的一場，所有人復活！', 'A new battle. Everyone is back in!'));
      for (let turn = 1; alive.length > 2 && turn <= 10; turn++) {
        const pair = next();
        const [a, b] = pair.map(([e, zh, en]) => tx(`${e} ${zh}`, `${e} ${en}`));
        const plain = tx(`${pair[0][1]}，還是${pair[1][1]}？`, `${pair[0][2]} or ${pair[1][2]}?`);
        g.spotlight(null);
        g.board({ kind: 'text', emoji: `${pair[0][0]}${pair[1][0]}`, title: tx(`剩 ${alive.length} 人`, `${alive.length} left`), big: plain, sub: tx('人數較少的一邊留下來', 'The smaller side stays in') });
        const voters = seats.filter((s) => !g.isGone(s));
        const buttons = [{ id: 'a', label: a, style: 'primary' }, { id: 'b', label: b, style: 'primary' }];
        const isIn = [...alive];
        const ans = await collect(g, {
          seats: voters, action: 'm', sec: setup.opts.sec, label: tx('已選擇', 'Chosen'), timerLabel: tx('選擇', 'Choose'),
          say: plain,
          panel: (s) => (isIn.includes(s)
            ? buttonsPanel('m', tx('選一邊', 'Pick a side'), tx('估計哪一邊較少人選。選了不可以更改。', 'Guess which side fewer will pick. You cannot change it.'), buttons)
            : buttonsPanel('m', tx('👻 你已出局：哪一邊較少人選？', '👻 You are out: which side will be smaller?'), tx('猜對得 1 分。', 'A right guess scores 1.'), buttons)),
          validate: (s, d) => (d.choice === 'a' || d.choice === 'b' ? d.choice : null),
          done: (s, v) => infoPanel(tx('✅ 已選擇', '✅ Chosen'), [v === 'a' ? a : b, tx('等待其他玩家…', 'Waiting for the others…')], 'done'),
        });
        const auto = isIn.filter((s) => !ans.has(s) && !g.isGone(s)); // no answer in time: the phone picks a side
        for (const s of auto) ans.set(s, random() < 0.5 ? 'a' : 'b');
        const sideA = isIn.filter((s) => ans.get(s) === 'a');
        const sideB = isIn.filter((s) => ans.get(s) === 'b');
        const few = sideA.length === sideB.length ? null : sideA.length < sideB.length ? 'a' : 'b';
        const stay = few === 'a' ? sideA : sideB;
        const change = few && stay.length > 0;
        const ghosts = voters.filter((s) => !isIn.includes(s));
        const right = few ? ghosts.filter((s) => ans.get(s) === few) : [];
        for (const s of right) g.addPoints(s, 1);
        alive = change ? stay : isIn.filter((s) => ans.has(s));
        g.setOut(seats.filter((s) => !alive.includes(s)));
        g.spotlight(change ? stay : null);
        const names = (l) => (l.length ? g.names(l) : tx('沒有人', 'Nobody'));
        g.board([
          { kind: 'list', title: tx('結果', 'Result'), rows: [
            { name: a, text: names(sideA), mark: String(sideA.length), tone: change && few === 'a' ? 'good' : null },
            { name: b, text: names(sideB), mark: String(sideB.length), tone: change && few === 'b' ? 'good' : null },
            ...(right.length ? [{ name: tx('👻 猜對', '👻 Right guess'), text: g.names(right), mark: '+1' }] : []),
          ] },
          { kind: 'text', emoji: change ? '🛟' : '🤝', big: change ? tx(`${g.names(stay).zh} 留下來！`, `${g.names(stay).en} stay${stay.length > 1 ? '' : 's'} in!`) : tx('沒有人出局', 'Nobody is out'), small: true,
            sub: [!few ? tx('兩邊人數一樣，再選一次。', 'Both sides are equal. Choose again.') : !change ? tx('所有人都選了同一邊，再選一次。', 'Everyone picked the same side. Choose again.') : null,
              auto.length ? tx(`時間到，手機替 ${g.names(auto).zh} 選了。`, `Time was up, so the phone chose for ${g.names(auto).en}.`) : null].filter(Boolean) },
        ]);
        const counts = tx(`${pair[0][1]} ${sideA.length} 人，${pair[1][1]} ${sideB.length} 人。`, `${pair[0][2]}: ${sideA.length}. ${pair[1][2]}: ${sideB.length}.`);
        await g.say(tx(`${counts.zh}${change ? `${g.names(stay).zh} 留下來！` : '沒有人出局，再選一次！'}`, `${counts.en} ${change ? `${g.names(stay).en} stay${stay.length > 1 ? '' : 's'} in!` : 'Nobody is out. Again!'}`), { after: 1.5 });
      }
      const left = alive.filter((s) => !g.isGone(s));
      const pts = left.length === 1 ? 5 : left.length === 2 ? 3 : 1;
      for (const s of left) g.addPoints(s, pts);
      g.spotlight(left);
      g.board({ kind: 'text', emoji: '👑', title: tx('生存到最後', 'Last ones standing'), big: left.length ? g.names(left) : tx('沒有人', 'Nobody'), small: left.length > 1, sub: left.length ? tx(`${left.length > 1 ? '每人' : ''}得 ${pts} 分`, `${pts} point${pts > 1 ? 's' : ''}${left.length > 1 ? ' each' : ''}`) : null });
      if (left.length) await g.say(tx(`${g.names(left).zh} 生存到最後，${left.length > 1 ? '每人' : ''}得 ${pts} 分！`, `${g.names(left).en} survived and score${left.length > 1 ? '' : 's'} ${pts}${left.length > 1 ? ' each' : ''}!`));
      g.setOut(null);
    });
  },
});

// ------------------------------------------------------------------ Squads
const SQUADS = [
  ['🔴', '紅隊', 'Red'], ['🔵', '藍隊', 'Blue'], ['🟢', '綠隊', 'Green'], ['🟡', '黃隊', 'Yellow'], ['🟣', '紫隊', 'Purple'], ['🟠', '橙隊', 'Orange'], ['🟤', '啡隊', 'Brown'],
].map(([e, zh, en]) => ({ e, name: tx(zh, en), label: tx(`${e} ${zh}`, `${e} ${en}`) }));
const SWAP = 3; // questions before the squads are drawn again

/** Squads of about three: 4 → 2+2, 6 → 3+3, 9 → 3+3+3, 10 → 4+3+3. */
export function squadSizes(n) {
  const k = Math.max(1, Math.min(Math.floor(n / 2), Math.max(2, Math.round(n / 3)), SQUADS.length));
  return Array.from({ length: k }, (_, i) => Math.floor(n / k) + (i < n % k ? 1 : 0));
}

/** The biggest group of matching answers in a squad: { size, key }. */
export function bestMatch(answers) {
  const by = new Map();
  for (const a of answers) { const key = wordKey(a); if (key) by.set(key, (by.get(key) || 0) + 1); }
  let best = { size: 0, key: null };
  for (const [key, size] of by) if (size > best.size) best = { size, key };
  return best;
}

export const squads = engine({
  id: 'squads', min: 4, max: 20, endless: true,
  options: [{ id: 'sec', label: tx('每題作答時間', 'Time per question'), min: 15, max: 90, step: 5, unit: 'sec', default: 35 }],
  summary: (s, n) => { const z = squadSizes(n); return tx(`${n} 位玩家 · 分 ${z.length} 隊（${z.join('、')} 人）· 每 ${SWAP} 題換隊友`, `${n} players · ${z.length} squads (${z.join(', ')}) · new squads every ${SWAP} questions`); },
  async run(g, setup) {
    const next = g.deck(SQUAD_PROMPTS);
    let teams = [];
    await endlessLoop(g, async (round) => {
      const seats = here(g, g.range());
      if (seats.length < 2) { await g.say(tx('人數不夠，這題跳過。', 'Not enough players. Skipping this one.')); return; }
      teams = teams.map((t) => t.filter((s) => seats.includes(s)));
      const fresh = (round - 1) % SWAP === 0 || teams.some((t) => t.length < 2);
      if (fresh) {
        const order = shuffle(seats);
        teams = squadSizes(seats.length).map((size) => order.splice(0, size));
        g.phase(tx('分隊', 'Squads'));
        g.board({ kind: 'list', title: tx('🤝 今次的隊伍', '🤝 The squads'), rows: teams.map((t, i) => ({ name: SQUADS[i].label, text: g.names(t) })) });
        g.panels((s) => { const i = teams.findIndex((t) => t.includes(s)); return i < 0 ? null : infoPanel(tx(`你是${SQUADS[i].label.zh}`, `You are in ${SQUADS[i].label.en}`), [tx(`隊友：${g.names(teams[i].filter((x) => x !== s)).zh}`, `With: ${g.names(teams[i].filter((x) => x !== s)).en}`), tx('和隊友寫出同一個答案，但不可以商量。', 'Write the same answer as your squad, without talking.')]); });
        await g.say(round === 1
          ? tx('同心小隊！和隊友寫出同一個答案就得分，但是不可以商量，也不可以打眼色！', 'Squads! Score by writing the same answer as your squad. No talking and no signals!')
          : tx('換隊友！看看你的新隊伍。', 'New squads! Check who you are with.'));
        await g.timer(6, { label: tx('認識隊友', 'Meet your squad') });
        g.clearPanels();
      }
      const teamOf = (s) => teams.findIndex((t) => t.includes(s));
      const q = T(next());
      g.phase(tx(`第 ${round} 題`, `Question ${round}`));
      g.board([{ kind: 'text', big: q }, { kind: 'list', rows: teams.map((t, i) => ({ name: SQUADS[i].label, text: g.names(t) })) }]);
      const ans = await collect(g, {
        seats, action: 'q', sec: setup.opts.sec, label: tx('已作答', 'Answered'),
        say: tx(`${q.zh}。和隊友寫一樣的答案！`, `${q.en}. Match your squad!`),
        panel: (s) => inputPanel({ id: 'q', title: q, text: tx(`${SQUADS[teamOf(s)].label.zh}，隊友：${g.names(teams[teamOf(s)].filter((x) => x !== s)).zh}。估計他們會寫甚麼。`, `${SQUADS[teamOf(s)].label.en}, with ${g.names(teams[teamOf(s)].filter((x) => x !== s)).en}. What will they write?`), placeholder: tx('你的答案', 'Your answer'), max: 16, button: tx('確定', 'Lock in'), focus: true }),
        validate: (s, d) => { const v = String(d.value || '').trim().slice(0, 16); return wordKey(v) ? v : null; },
      });
      const res = teams.map((t) => {
        const m = bestMatch(t.map((s) => ans.get(s)).filter(Boolean));
        return { t, m, all: t.length > 1 && m.size === t.length, pts: m.size < 2 ? 0 : m.size === t.length ? 3 : 1 };
      });
      // A match no other squad also found is worth one more.
      for (const r of res) { r.only = r.pts > 0 && !res.some((o) => o !== r && o.pts > 0 && o.m.key === r.m.key); if (r.only) r.pts++; }
      for (const r of res) if (r.pts) for (const s of r.t) g.addPoints(s, r.pts);
      const best = res.filter((r) => r.all);
      g.spotlight(best.flatMap((r) => r.t));
      g.board([
        { kind: 'text', emoji: best.length ? '💞' : '🤷', big: q, small: true },
        ...res.map((r, i) => ({
          kind: 'list',
          title: tx(`${SQUADS[i].label.zh}：${r.all ? '全隊一樣' : r.pts ? `${r.m.size} 人一樣` : '沒有人一樣'}${r.only ? '，而且沒有撞隊' : ''}${r.pts ? `　+${r.pts}` : ''}`, `${SQUADS[i].label.en}: ${r.all ? 'all match' : r.pts ? `${r.m.size} match` : 'no match'}${r.only ? ', and no other squad had it' : ''}${r.pts ? `  +${r.pts}` : ''}`),
          rows: r.t.map((s) => ({ name: g.name(s), text: ans.get(s) || tx('（沒有作答）', '(no answer)'), tone: r.pts && ans.has(s) && wordKey(ans.get(s)) === r.m.key ? 'good' : null })),
        })),
      ]);
      const teamNames = (list) => tx(list.map((r) => SQUADS[res.indexOf(r)].name.zh).join('、'), list.map((r) => SQUADS[res.indexOf(r)].name.en).join(' and '));
      const some = res.filter((r) => r.pts && !r.all);
      await g.say(best.length ? tx(`${teamNames(best).zh}全隊一樣，太有默契了！`, `${teamNames(best).en}: a perfect match!`)
        : some.length ? tx(`${teamNames(some).zh}有隊友寫了一樣的答案！`, `${teamNames(some).en}: a partial match!`)
          : tx('沒有一隊一樣，再努力！', 'No matches. Try again!'));
    }, { pause: 9 });
  },
});
