// Word and hidden-role games in a room: Spyfall, Undercover, Chameleon, Insider, Werewords.

import { tx, shuffle, pick, random } from '../../util.js';
import { themed } from '../../games/words.js';
import { pickPanel, infoPanel, buttonsPanel, inputPanel, checkPick } from '../runtime.js';
import {
  engine, wordText, wordLangOption, lookAtCards, discuss, takeTurns, vote, tally, voteRows, collect,
  playerItems, seatOf, randomStart, teamOutcomes, wordsOption, themeOption, withPack, packWords, packPairs,
} from './common.js';

const wordItems = (list, mode) => list.map((w, i) => ({ id: `w${i}`, label: wordText(w, mode), group: 'w' }));

/** One player picks a word from a list on their phone. Returns the index or null. */
async function pickWord(g, seat, { list, mode, title, text, sec = 30, say }) {
  const panel = pickPanel({ id: 'word', title, text, items: wordItems(list, mode), rules: [{ group: 'w', count: 1 }], confirm: tx('確定', 'Confirm') });
  panel.layout = 'words';
  const ans = await collect(g, {
    seats: [seat], action: 'word', sec, say, panel: () => panel,
    validate: (s, d) => (checkPick(panel, d.picked) ? Number(d.picked[0].slice(1)) : null),
    label: tx('選擇', 'Choosing'),
  });
  return ans.has(seat) ? ans.get(seat) : null;
}

/** The Mayor picks one of three words or types their own. Returns a [zh, en] pair. */
async function mayorWord(g, mayor, choices, mode) {
  const items = [...wordItems(choices, mode), { id: 'own', label: tx('✏️ 自己輸入', '✏️ Type my own'), group: 'w' }];
  const panel = pickPanel({
    id: 'word', title: tx('🎩 選一個秘密詞語', '🎩 Choose the magic word'),
    text: tx('大家要猜出這個詞。也可以按「自己輸入」寫一個。', 'Everyone will try to guess it. Or tap "Type my own".'),
    items, rules: [{ group: 'w', count: 1 }], confirm: tx('確定', 'Confirm'),
  });
  panel.layout = 'words';
  const picked = await collect(g, {
    seats: [mayor], action: 'word', sec: 30, panel: () => panel, label: tx('選擇', 'Choosing'),
    validate: (s, d) => (checkPick(panel, d.picked) ? d.picked[0] : null),
  });
  const id = picked.get(mayor);
  if (id !== 'own') return choices[id ? Number(id.slice(1)) : 0];
  const typed = await collect(g, {
    seats: [mayor], action: 'own', sec: 60, label: tx('輸入中', 'Typing'),
    panel: () => ({ ...inputPanel({
      id: 'own', title: tx('✏️ 輸入秘密詞語', '✏️ Type the magic word'),
      text: tx('只有你、狼人和預言家會看到。最好是一個名詞，例如「長頸鹿」。', 'Only you, the werewolves and the Seer will see it. A noun works best, like "giraffe".'),
      placeholder: tx('秘密詞語', 'Magic word'), max: 20, button: tx('確定', 'Confirm'),
    }), focus: true }),
    validate: (s, d) => (typeof d.value === 'string' && d.value.trim() ? d.value.trim().slice(0, 20) : null),
  });
  // Time ran out without a word: fall back to the first suggestion.
  return typed.has(mayor) ? [typed.get(mayor), typed.get(mayor)] : choices[0];
}

// ------------------------------------------------------------------ Spyfall
export const spyfall = engine({
  id: 'spyfall', min: 3, max: 20,
  options: [
    { id: 'minutes', label: tx('問答時間', 'Question time'), min: 3, max: 15, step: 1, unit: 'min', default: 8 },
    wordLangOption, themeOption,
  ],
  summary: (s, n) => tx(`${n} 位玩家 · ${n >= 11 ? 2 : 1} 個間諜 · ${s.opts.minutes} 分鐘`, `${n} players · ${n >= 11 ? 2 : 1} spy · ${s.opts.minutes} min`),
  async run(g, setup) {
    const mode = setup.opts.wordLang;
    const seats = g.range();
    const allPlaces = themed(setup.opts.theme).places;
    const loc = g.draw(allPlaces);
    const places = shuffle([loc, ...shuffle(allPlaces.filter((p) => p !== loc)).slice(0, 23)]);
    const spies = shuffle(seats).slice(0, g.n >= 11 ? 2 : 1);
    const isSpy = (s) => spies.includes(s);
    for (const s of seats) {
      g.card(s, isSpy(s)
        ? { emoji: '🕵️', title: tx('你是間諜', 'You are the Spy'), team: 'evil', body: [tx('你不知道地點。聽大家的問答，猜出地點；被抓到前可以隨時猜。', 'You do not know the location. Listen, work it out, and guess before you are caught.')] }
        : { emoji: '📍', title: wordText(loc, mode), team: 'good', body: [tx('這是大家所在的地點。問問題找出間諜，但不要把地點說得太明顯。', 'This is where everyone is. Ask questions to find the spy without giving the place away.')] });
    }
    g.board({ kind: 'words', title: tx('可能的地點', 'Possible locations'), cols: 3, items: places.map((w) => ({ label: wordText(w, mode) })) });
    g.phase(tx('查看身份', 'Your card'));
    await lookAtCards(g, tx(`每人手機上有一張卡。${spies.length > 1 ? '有兩個間諜。' : ''}偷偷查看，記住後按「我記住了」。`, `Everyone has a card.${spies.length > 1 ? ' There are two spies.' : ''} Look secretly and tap "Got it".`));

    // Questions: anyone can call a vote (majority), a spy can guess at any time.
    g.phase(tx('問答時間', 'Questions'));
    const first = pick(seats);
    const ready = new Set();
    let guess = null; // { seat, ok }
    const need = () => Math.floor(g.alive().length / 2) + 1; // players who left do not count
    const want = () => g.alive().filter((s) => ready.has(s)).length;
    const panelFor = (s) => {
      const btns = [{ id: 'vote', label: ready.has(s) ? tx('↩️ 取消投票要求', '↩️ Cancel vote request') : tx('🗳️ 我想投票', '🗳️ I want to vote'), style: ready.has(s) ? '' : 'primary' }];
      if (isSpy(s)) btns.push({ id: 'guess', label: tx('🎯 我知道地點！', '🎯 I know the place!'), style: 'danger' });
      return buttonsPanel('q', tx('🗣️ 問答中', '🗣️ Questions'), tx(`過半數（${need()} 人）按「我想投票」就會立即投票。`, `When a majority (${need()}) want to vote, voting starts.`), btns);
    };
    const guessPanel = () => ({ ...pickPanel({ id: 'loc', title: tx('🎯 地點是？', '🎯 Where are we?'), text: tx('猜錯就輸了。', 'A wrong guess loses the game.'), items: wordItems(places, mode), rules: [{ group: 'w', count: 1 }], confirm: tx('確定', 'Confirm'), none: tx('取消', 'Cancel') }), layout: 'words' });
    g.panels(panelFor);
    g.progress({ done: 0, total: need(), label: tx('想投票', 'Want to vote') });
    g.handle((s, a, d) => {
      if (a === 'q' && d.choice === 'vote') { if (ready.has(s)) ready.delete(s); else ready.add(s); g.panel(s, panelFor(s)); }
      if (a === 'q' && d.choice === 'guess' && isSpy(s)) g.panel(s, guessPanel());
      if (a === 'loc' && isSpy(s) && !guess) {
        const grp = checkPick(guessPanel(), d.picked);
        if (grp === 'none') g.panel(s, panelFor(s));
        else if (grp === 'w') guess = { seat: s, ok: places[Number(d.picked[0].slice(1))] === loc };
      }
      g.progress({ done: want(), total: need(), label: tx('想投票', 'Want to vote') });
    });
    await g.say(tx(`由 ${g.name(first)} 開始，向任何一位玩家問一條問題。被問的人回答後，再問下一位。`, `${g.name(first)} starts by asking anyone a question. Whoever answers asks the next one.`));
    await g.timer(setup.opts.minutes * 60, { label: tx('問答', 'Questions'), until: () => guess || want() >= need(), warn: true });
    g.handle(null);
    g.progress(null);
    g.clearPanels();

    let spyWins;
    let caught = null;
    let votes = new Map();
    if (guess) {
      spyWins = guess.ok;
      await g.say(guess.ok ? tx(`${g.name(guess.seat)} 是間諜，而且猜中了地點！`, `${g.name(guess.seat)} is a spy and guessed the place!`) : tx(`${g.name(guess.seat)} 是間諜，但猜錯了地點。`, `${g.name(guess.seat)} is a spy but guessed wrong.`));
    } else {
      g.phase(tx('投票', 'Vote'));
      votes = await vote(g, { text: tx('投票選出你認為是間諜的人。', 'Vote for who you think the spy is.') });
      const { top } = tally(votes, seats);
      if (top.length === 1 && isSpy(top[0])) {
        caught = top[0];
        await g.say(tx(`${g.name(caught)} 是間諜！間諜還有一次機會猜地點。`, `${g.name(caught)} is a spy! The spy gets one guess at the place.`));
        const i = await pickWord(g, caught, { list: places, mode, title: tx('🎯 最後機會：地點是？', '🎯 Last chance: where are we?'), text: null });
        spyWins = i !== null && places[i] === loc;
      } else {
        spyWins = true;
        await g.say(top.length === 1 ? tx(`${g.name(top[0])} 不是間諜！`, `${g.name(top[0])} is not a spy!`) : tx('票數相同，沒有人被抓。', 'A tie, nobody is caught.'));
      }
    }
    const winner = spyWins ? 'evil' : 'good';
    g.setResult(winner);
    teamOutcomes(g, (s) => (isSpy(s) ? 'evil' : 'good'), winner);
    g.board({ kind: 'text', emoji: '📍', title: tx('地點', 'Location'), big: wordText(loc, mode) });
    g.reveal({
      rows: voteRows(g, votes).map((r) => ({ ...r, team: isSpy(r.seat) ? 'evil' : 'good', main: isSpy(r.seat) ? tx('🕵️ 間諜', '🕵️ Spy') : tx('📍 平民', '📍 Local'), votes: votes.size ? r.votes : null, votedFor: votes.size ? r.votedFor : undefined })),
      winner: spyWins ? tx(`🕵️ 間諜勝利！地點是「${wordText(loc, 'zh').zh}」`, `🕵️ The spy wins! The place was "${loc[1]}"`) : tx('🎉 平民勝利，抓到間諜！', '🎉 The locals win and caught the spy!'),
      team: winner,
    });
    await g.say(spyWins ? tx('間諜勝利！', 'The spy wins!') : tx('平民勝利！', 'The locals win!'));
  },
});

/**
 * Undercover tie: the tied players describe once more, then everyone votes again
 * among them only. Still tied after that? One of them is drawn at random.
 */
export async function tieBreak(g, tied, speak) {
  const names = tied.map((s) => g.name(s)).join('、');
  g.phase(tx('平票加賽', 'Tie-break'));
  await g.say(tx(`平票！${names} 每人再描述一次，然後大家只在他們之中再投票。`, `A tie! ${tied.map((s) => g.name(s)).join(', ')} describe once more, then everyone votes again between them.`));
  await takeTurns(g, tied, speak);
  const votes = await vote(g, { candidates: tied, text: tx('再投一次：只可以投給平票的玩家。', 'Vote again: only the tied players can be picked.') });
  const { top } = tally(votes, tied);
  if (top.length === 1) return top[0];
  const s = pick(top.length ? top : tied);
  await g.say(tx(`仍然平票，隨機抽出 ${g.name(s)}。`, `Still a tie. ${g.name(s)} is drawn at random.`));
  return s;
}

// ------------------------------------------------------------------ Undercover
export const undercover = engine({
  id: 'undercover', min: 4, max: 20,
  options: [
    { id: 'speak', label: tx('每人描述時間', 'Time per description'), min: 10, max: 90, step: 5, unit: 'sec', default: 30 },
    { id: 'blank', type: 'toggle', label: tx('加入白板（6 人或以上）', 'Add a Blank (6+ players)'), default: false },
    { id: 'reveal', type: 'toggle', label: tx('出局時公開身份', 'Reveal role when out'), default: false },
    wordLangOption, wordsOption, themeOption,
  ],
  summary: (s, n) => {
    const u = n >= 13 ? 3 : n >= 8 ? 2 : 1;
    const b = s.opts.blank && n >= 6 ? 1 : 0;
    return tx(`${n} 位玩家 · 臥底 ${u}${b ? ' · 白板 1' : ''}`, `${n} players · ${u} undercover${b ? ' · 1 blank' : ''}`);
  },
  async run(g, setup) {
    const mode = setup.opts.wordLang;
    const seats = g.range();
    const [zh, en] = g.draw(withPack(themed(setup.opts.theme).pairs, packPairs(setup), setup.opts.words));
    const flip = random() < 0.5 ? 1 : 0;
    const civWord = [zh[flip], en[flip]];
    const ucWord = [zh[1 - flip], en[1 - flip]];
    const nU = g.n >= 13 ? 3 : g.n >= 8 ? 2 : 1;
    const nB = setup.opts.blank && g.n >= 6 ? 1 : 0;
    const order = shuffle(seats);
    const role = Object.fromEntries(seats.map((s) => [s, 'civilian']));
    order.slice(0, nU).forEach((s) => { role[s] = 'undercover'; });
    order.slice(nU, nU + nB).forEach((s) => { role[s] = 'blank'; });
    const wordOf = (s) => (role[s] === 'civilian' ? civWord : role[s] === 'undercover' ? ucWord : null);
    for (const s of seats) {
      g.card(s, role[s] === 'blank'
        ? { emoji: '⬜', title: tx('白板', 'Blank'), team: 'neutral', body: [tx('你沒有詞語。聽其他人描述，假裝你也知道！', 'You have no word. Listen to the others and bluff!')] }
        : { emoji: '📝', title: wordText(wordOf(s), mode), team: 'neutral', body: [tx('大部分人拿到同一個詞語，少數臥底拿到相似但不同的詞語。你自己也可能是臥底！', 'Most players share this word; the undercover got a similar one. You might be undercover yourself!')] });
    }
    g.phase(tx('查看詞語', 'Your word'));
    await lookAtCards(g, tx('每人手機上有一個詞語。偷偷查看，記住後按「我記住了」。', 'Everyone has a word on their phone. Look secretly and tap "Got it".'));

    const out = [];
    const winnerNow = () => {
      const alive = seats.filter((s) => !out.includes(s) && !g.isGone(s)); // someone who left counts as out
      const bad = alive.filter((s) => role[s] !== 'civilian').length;
      if (bad === 0) return 'civilian';
      if (alive.length - bad <= bad || alive.length <= 2) return 'undercover';
      return null;
    };
    let winner = null;
    let lastVotes = new Map();
    for (let round = 1; !winner; round++) {
      g.setRound(round);
      g.phase(tx(`第 ${round} 輪描述`, `Round ${round}: describe`));
      const alive = g.alive();
      let start = randomStart(alive);
      if (role[start[0]] === 'blank' && start.length > 1) start = [...start.slice(1), start[0]];
      await g.say(tx(`第 ${round} 輪。每人用一句話描述自己的詞語，不可以直接說出詞語。`, `Round ${round}. Describe your word in one sentence without saying it.`));
      await takeTurns(g, start, setup.opts.speak);
      g.phase(tx(`第 ${round} 輪投票`, `Round ${round}: vote`));
      lastVotes = await vote(g, { text: tx('投票選出你認為是臥底的人。', 'Vote for who you think is undercover.') });
      const { top } = tally(lastVotes, alive);
      const s = top.length === 1 ? top[0] : top.length ? await tieBreak(g, top, setup.opts.speak) : null;
      if (s === null) {
        await g.say(tx('沒有人投票，這一輪沒有人出局。', 'Nobody voted, so nobody is out this round.'));
      } else {
        out.push(s);
        g.setOut(out);
        const who = role[s] === 'civilian' ? tx('平民', 'a civilian') : role[s] === 'undercover' ? tx('臥底', 'undercover') : tx('白板', 'the Blank');
        await g.say(setup.opts.reveal ? tx(`${g.name(s)} 出局，身份是${who.zh}。`, `${g.name(s)} is out. They were ${who.en}.`) : tx(`${g.name(s)} 出局。`, `${g.name(s)} is out.`));
      }
      winner = winnerNow();
    }
    const team = winner === 'civilian' ? 'good' : 'evil';
    g.setResult(team);
    teamOutcomes(g, (s) => (role[s] === 'civilian' ? 'good' : 'evil'), team);
    g.board({ kind: 'words', cols: 2, items: [{ label: tx(`平民：${wordText(civWord, mode).zh}`, `Civilians: ${wordText(civWord, mode).en}`) }, { label: tx(`臥底：${wordText(ucWord, mode).zh}`, `Undercover: ${wordText(ucWord, mode).en}`), tone: 'evil' }] });
    g.reveal({
      rows: seats.map((s) => ({
        seat: s, name: g.name(s), team: role[s] === 'civilian' ? 'good' : 'evil', dead: out.includes(s) || g.isGone(s),
        main: role[s] === 'blank' ? tx('⬜ 白板', '⬜ Blank') : role[s] === 'undercover' ? tx(`🕵️ 臥底 · ${wordText(ucWord, mode).zh}`, `🕵️ Undercover · ${wordText(ucWord, mode).en}`) : tx(`🙂 平民 · ${wordText(civWord, mode).zh}`, `🙂 Civilian · ${wordText(civWord, mode).en}`),
      })),
      winner: winner === 'civilian' ? tx('🎉 平民勝利！', '🎉 The civilians win!') : tx('🕵️ 臥底勝利！', '🕵️ The undercover wins!'),
      team,
    });
    await g.say(winner === 'civilian' ? tx('所有臥底已經出局，平民勝利！', 'All undercover players are out. The civilians win!') : tx('臥底勝利！', 'The undercover wins!'));
  },
});

// ------------------------------------------------------------------ Chameleon
export const chameleon = engine({
  id: 'chameleon', min: 3, max: 20,
  options: [
    { id: 'clueSec', label: tx('每人說線索時間', 'Time per clue'), min: 5, max: 40, step: 5, unit: 'sec', default: 15 },
    { id: 'talk', label: tx('討論時間', 'Discussion time'), min: 1, max: 5, step: 1, unit: 'min', default: 2 },
    wordLangOption, themeOption,
  ],
  summary: (s, n) => tx(`${n} 位玩家 · 1 條變色龍`, `${n} players · 1 Chameleon`),
  async run(g, setup) {
    const mode = setup.opts.wordLang;
    const seats = g.range();
    const topic = g.draw(themed(setup.opts.theme).topics);
    const secret = g.draw(topic.words);
    const cham = pick(seats);
    const topicName = tx(topic.name[0], topic.name[1]);
    for (const s of seats) {
      g.card(s, s === cham
        ? { emoji: '🦎', title: tx('你是變色龍', 'You are the Chameleon'), team: 'evil', body: [tx('你不知道秘密詞語。聽其他人的線索，說一個不會被揭穿的詞。', 'You do not know the secret word. Listen to the clues and blend in.')] }
        : { emoji: '🔑', title: wordText(secret, mode), team: 'good', body: [tx('這是秘密詞語。輪到你時說一個相關的詞，不要太明顯讓變色龍猜到。', 'This is the secret word. Say one related word, but not so obvious that the Chameleon gets it.')] });
    }
    const board = (mark) => ({ kind: 'words', title: tx(`主題：${topic.name[0]}`, `Topic: ${topic.name[1]}`), cols: 4, items: topic.words.map((w) => ({ label: wordText(w, mode), mark: mark && w === secret })) });
    g.board(board(false));
    g.phase(tx('查看身份', 'Your card'));
    await lookAtCards(g, tx(`主題是「${topicName.zh}」。每人手機上有秘密詞語，只有變色龍不知道。查看後按「我記住了」。`, `The topic is ${topicName.en}. Everyone except the Chameleon sees the secret word. Look and tap "Got it".`));
    g.phase(tx('說線索', 'Clues'));
    await g.say(tx('每人輪流說一個和秘密詞語有關的詞。', 'Each player says one word related to the secret word.'));
    await takeTurns(g, randomStart(seats), setup.opts.clueSec, { title: tx('🎤 說一個詞', '🎤 Say one word'), text: tx('說完按「說完了」。', 'Tap "Done" when you have said it.') });
    g.phase(tx('討論', 'Discussion'));
    await discuss(g, setup.opts.talk * 60, tx('討論誰是變色龍。', 'Discuss who the Chameleon is.'));
    g.phase(tx('投票', 'Vote'));
    const votes = await vote(g, { text: tx('投票選出變色龍。', 'Vote for the Chameleon.') });
    const { top } = tally(votes, seats);
    let chamWins = true;
    if (top.length === 1 && top[0] === cham) {
      await g.say(tx(`${g.name(cham)} 就是變色龍！變色龍可以猜一次秘密詞語。`, `${g.name(cham)} is the Chameleon! They get one guess at the secret word.`));
      const i = await pickWord(g, cham, { list: topic.words, mode, title: tx('🎯 秘密詞語是？', '🎯 What is the secret word?') });
      chamWins = i !== null && topic.words[i] === secret;
      await g.say(chamWins ? tx('猜中了！變色龍逃脫。', 'Correct! The Chameleon escapes.') : tx('猜錯了！', 'Wrong!'));
    } else {
      await g.say(top.length === 1 ? tx(`${g.name(top[0])} 不是變色龍！`, `${g.name(top[0])} is not the Chameleon!`) : tx('票數相同，變色龍逃脫了。', 'A tie, the Chameleon escapes.'));
    }
    const winner = chamWins ? 'evil' : 'good';
    g.setResult(winner);
    teamOutcomes(g, (s) => (s === cham ? 'evil' : 'good'), winner);
    g.board(board(true));
    g.reveal({
      rows: voteRows(g, votes).map((r) => ({ ...r, team: r.seat === cham ? 'evil' : 'good', main: r.seat === cham ? tx('🦎 變色龍', '🦎 Chameleon') : tx('🔑 知道詞語', '🔑 Knew the word') })),
      winner: chamWins ? tx(`🦎 變色龍勝利！秘密詞語是「${secret[0]}」`, `🦎 The Chameleon wins! The word was "${secret[1]}"`) : tx('🎉 大家勝利，抓到變色龍！', '🎉 Everyone else wins!'),
      team: winner,
    });
  },
});

// ------------------------------------------------------------------ Insider
export const insider = engine({
  id: 'insider', min: 4, max: 20,
  options: [
    { id: 'guess', label: tx('猜詞時間', 'Guessing time'), min: 3, max: 10, step: 1, unit: 'min', default: 5 },
    { id: 'talk', label: tx('找內鬼討論時間', 'Time to find the Insider'), min: 1, max: 5, step: 1, unit: 'min', default: 2 },
    wordLangOption, wordsOption, themeOption,
  ],
  summary: (s, n) => tx(`${n} 位玩家 · 主持 1 · 內鬼 1`, `${n} players · 1 Master · 1 Insider`),
  async run(g, setup) {
    const mode = setup.opts.wordLang;
    const seats = g.range();
    const word = g.draw(withPack(themed(setup.opts.theme).words, packWords(setup), setup.opts.words));
    const [master, ins] = shuffle(seats);
    for (const s of seats) {
      if (s === master) g.card(s, { emoji: '🎩', title: tx('主持', 'Master'), team: 'good', body: [tx('答案：', 'The word: '), wordText(word, mode), tx('大家問是非題，你只可以答「是／不是／不知道」。猜中後按「猜中了」。', 'Answer yes/no questions only. Tap "Guessed!" when someone says it.')] });
      else if (s === ins) g.card(s, { emoji: '🤫', title: tx('內鬼', 'Insider'), team: 'evil', body: [tx('答案：', 'The word: '), wordText(word, mode), tx('暗中引導大家猜中答案，但不要被發現。', 'Secretly steer everyone to the word without being caught.')] });
      else g.card(s, { emoji: '🙂', title: tx('平民', 'Common'), team: 'good', body: [tx('問主持是非題，在限時內猜出答案。之後找出誰是內鬼。', 'Ask the Master yes/no questions and find the word in time. Then find the Insider.')] });
    }
    g.phase(tx('查看身份', 'Your card'));
    await lookAtCards(g, tx(`${g.name(master)} 是主持。每人查看自己的身份，然後按「我記住了」。`, `${g.name(master)} is the Master. Check your card and tap "Got it".`));
    g.phase(tx('猜詞', 'Find the word'));
    g.spotlight([master]);
    g.board({ kind: 'text', emoji: '🎩', title: tx('主持', 'Master'), big: g.name(master), sub: tx('只答「是／不是／不知道」', 'Answers only yes / no / not sure') });
    let guessed = false;
    g.panels((s) => (s === master ? buttonsPanel('got', tx('🎩 你是主持', '🎩 You are the Master'), [tx('答案：', 'Word: '), wordText(word, mode)], [{ id: 'yes', label: tx('🎯 猜中了！', '🎯 Guessed!'), style: 'primary' }]) : null));
    g.handle((s, a) => { if (s === master && a === 'got') guessed = true; });
    await g.say(tx(`開始問主持是非題，${setup.opts.guess} 分鐘內猜出答案！`, `Ask the Master yes/no questions. You have ${setup.opts.guess} minutes!`));
    await g.timer(setup.opts.guess * 60, { label: tx('猜詞', 'Guessing'), until: () => guessed, warn: true });
    g.handle(null);
    g.clearPanels();
    g.spotlight(null);
    g.board({ kind: 'text', emoji: '🔑', title: tx('答案', 'The word'), big: wordText(word, mode) });
    let votes = new Map();
    let winner;
    if (!guessed) {
      winner = 'none';
      await g.say(tx('時間到，沒有人猜中，所有人都輸了！', 'Time is up and nobody found the word. Everyone loses!'));
      for (const s of seats) g.outcome(s, 'lose');
    } else {
      await g.say(tx('猜中了！現在找出內鬼。', 'Found it! Now find the Insider.'));
      g.phase(tx('找內鬼', 'Find the Insider'));
      await discuss(g, setup.opts.talk * 60, tx('討論誰在暗中引導大家。', 'Discuss who was secretly steering.'));
      votes = await vote(g, { candidates: seats.filter((s) => s !== master), voters: seats, text: tx('投票選出內鬼。', 'Vote for the Insider.') });
      let { top } = tally(votes, seats);
      if (top.length > 1) {
        await g.say(tx('票數相同，由主持決定。', 'A tie: the Master decides.'));
        const p = pickPanel({ id: 'tie', title: tx('由你決定誰是內鬼', 'You decide who the Insider is'), items: playerItems(g, top), rules: [{ group: 'p', count: 1 }], confirm: tx('確定', 'Confirm') });
        const ans = await collect(g, { seats: [master], action: 'tie', sec: 30, panel: () => p, validate: (s, d) => (checkPick(p, d.picked) ? seatOf(d.picked[0]) : null) });
        top = [ans.get(master) ?? pick(top)];
      }
      const caught = top[0] === ins;
      winner = caught ? 'good' : 'evil';
      teamOutcomes(g, (s) => (s === ins ? 'evil' : 'good'), winner);
      await g.say(caught ? tx(`${g.name(ins)} 就是內鬼！大家勝利！`, `${g.name(ins)} is the Insider! Everyone else wins!`) : tx(`${g.name(top[0])} 不是內鬼。內鬼是 ${g.name(ins)}，內鬼勝利！`, `${g.name(top[0])} is not the Insider. It was ${g.name(ins)}, who wins!`));
    }
    g.setResult(winner);
    g.reveal({
      rows: seats.map((s) => ({ seat: s, name: g.name(s), team: s === ins ? 'evil' : 'good', main: s === master ? tx('🎩 主持', '🎩 Master') : s === ins ? tx('🤫 內鬼', '🤫 Insider') : tx('🙂 平民', '🙂 Common'), votes: votes.size ? tally(votes, seats).count[s] : null })),
      winner: winner === 'none' ? tx('⌛ 沒有猜中，大家都輸了', '⌛ Not found, everyone loses') : winner === 'good' ? tx('🎉 抓到內鬼！', '🎉 Insider caught!') : tx('🤫 內鬼勝利！', '🤫 The Insider wins!'),
      team: winner === 'none' ? 'none' : winner,
    });
  },
});

// ------------------------------------------------------------------ Werewords
const TOKENS = {
  yes: { label: tx('✅ 是', '✅ Yes'), short: tx('是', 'Yes') },
  no: { label: tx('❌ 不是', '❌ No'), short: tx('不是', 'No') },
  maybe: { label: tx('🤷 也許', '🤷 Maybe'), short: tx('也許', 'Maybe') },
  close: { label: tx('🔥 很接近', '🔥 So close'), short: tx('很接近', 'So close') },
  far: { label: tx('🧊 差很遠', '🧊 Way off'), short: tx('差很遠', 'Way off') },
};

export const werewords = engine({
  id: 'werewords', min: 4, max: 20,
  options: [
    { id: 'minutes', label: tx('猜詞時間', 'Guessing time'), min: 3, max: 8, step: 1, unit: 'min', default: 4 },
    { id: 'seer', type: 'toggle', label: tx('加入預言家', 'Include the Seer'), default: true },
    wordLangOption, wordsOption, themeOption,
  ],
  summary: (s, n) => tx(`${n} 位玩家 · 狼人 ${n >= 13 ? 3 : n >= 7 ? 2 : 1}${s.opts.seer ? ' · 預言家 1' : ''}`, `${n} players · ${n >= 13 ? 3 : n >= 7 ? 2 : 1} werewolf${s.opts.seer ? ' · 1 Seer' : ''}`),
  async run(g, setup) {
    const mode = setup.opts.wordLang;
    const seats = g.range();
    const nW = g.n >= 13 ? 3 : g.n >= 7 ? 2 : 1;
    const order = shuffle(seats);
    const wolves = order.slice(0, nW);
    const seer = setup.opts.seer ? order[nW] : null;
    const role = (s) => (wolves.includes(s) ? 'wolf' : s === seer ? 'seer' : 'villager');
    const mayor = pick(seats);
    const nextWord = g.deck(withPack(themed(setup.opts.theme).words, packWords(setup), setup.opts.words));
    const choices = [nextWord(), nextWord(), nextWord()];

    g.phase(tx('夜晚', 'Night'), { night: true });
    await g.say(tx(`${g.name(mayor)} 是村長。村長請在手機上選擇或者自己輸入秘密詞語。`, `${g.name(mayor)} is the Mayor. Mayor, choose or type the magic word on your phone.`));
    const word = await mayorWord(g, mayor, choices, mode);
    const R = {
      wolf: { emoji: '🐺', title: tx('狼人', 'Werewolf'), team: 'evil', body: [tx('秘密詞語：', 'Magic word: '), wordText(word, mode), tx('誤導大家，不讓他們猜中。被猜中的話，你們可以找出預言家反勝。', 'Mislead everyone. If they find the word, you can still win by finding the Seer.')] },
      seer: { emoji: '🔮', title: tx('預言家', 'Seer'), team: 'good', body: [tx('秘密詞語：', 'Magic word: '), wordText(word, mode), tx('暗中幫大家猜中，但不要被狼人發現。', 'Help the village find the word without the werewolves spotting you.')] },
      villager: { emoji: '🙂', title: tx('村民', 'Villager'), team: 'good', body: [tx('問村長是非題，在限時內猜出秘密詞語。', 'Ask the Mayor yes/no questions and find the word in time.')] },
    };
    const others = (s) => wolves.filter((w) => w !== s);
    // Night info lives on the card itself: notes are hidden while the night screen is up.
    const mates = (s) => (wolves.includes(s) && others(s).length ? [tx(`其他狼人：${g.names(others(s)).zh}`, `Other werewolves: ${g.names(others(s)).en}`)] : []);
    for (const s of seats) {
      const c = R[role(s)];
      g.card(s, s === mayor ? { ...c, body: [tx('你是村長，也有自己的身份：', 'You are the Mayor and also have a role:'), c.title, tx('秘密詞語：', 'Magic word: '), wordText(word, mode), ...mates(s), tx('用手機按鈕回答大家的問題。', 'Answer questions with the buttons on your phone.')] } : { ...c, body: [...c.body, ...mates(s)] });
    }
    for (const w of wolves) for (const line of mates(w)) g.note(w, line);
    await lookAtCards(g, tx('每人查看自己的身份，然後按「我記住了」。', 'Check your card and tap "Got it".'));

    g.phase(tx('猜詞', 'Questions'));
    g.spotlight([mayor]);
    const log = [];
    const count = { yes: 0, no: 0, maybe: 0, close: 0, far: 0 };
    let left = 36;
    let found = false;
    const showLog = () => g.board([
      { kind: 'text', emoji: '🎩', title: tx('村長', 'Mayor'), big: g.name(mayor), small: true, sub: tx(`剩餘是／不是標記：${left}`, `Yes/No tokens left: ${left}`) },
      { kind: 'list', title: tx('村長的回答', "Mayor's answers"), rows: log.slice(-8).reverse(), empty: tx('問村長是非題吧！', 'Ask the Mayor yes/no questions!') },
    ]);
    const mayorPanel = () => buttonsPanel('tok', tx('🎩 回答問題', '🎩 Answer'), [tx('詞語：', 'Word: '), wordText(word, mode), tx(`已回答 ${log.length} 次`, `${log.length} answers so far`)],
      [...Object.keys(TOKENS).map((k) => ({ id: k, label: TOKENS[k].label })), { id: 'correct', label: tx('🎯 猜中了！', '🎯 Correct!'), style: 'primary' }]);
    showLog();
    const surePanel = () => buttonsPanel('tok', tx('🎯 確定有人猜中？', '🎯 Did someone say the word?'), [tx('詞語：', 'Word: '), wordText(word, mode), tx('確定後猜詞會立即結束。', 'Guessing ends as soon as you confirm.')],
      [{ id: 'sure', label: tx('✅ 確定猜中', '✅ Yes, they got it'), style: 'primary' }, { id: 'back', label: tx('↩️ 返回', '↩️ Back') }]);
    g.panels((s) => (s === mayor ? mayorPanel() : null));
    g.handle((s, a, d) => {
      if (s !== mayor || a !== 'tok') return;
      if (d.choice === 'correct') { g.panel(mayor, surePanel()); return; }
      if (d.choice === 'sure') { found = true; return; }
      if (d.choice === 'back') { g.panel(mayor, mayorPanel()); return; }
      if (!TOKENS[d.choice]) return;
      count[d.choice]++;
      if (d.choice === 'yes' || d.choice === 'no') left--;
      log.push({ text: TOKENS[d.choice].short, mark: `#${log.length + 1}` });
      showLog();
      g.panel(mayor, mayorPanel());
    });
    await g.say(tx(`問村長是非題，${setup.opts.minutes} 分鐘內猜出秘密詞語！`, `Ask the Mayor yes/no questions and find the word in ${setup.opts.minutes} minutes!`));
    await g.timer(setup.opts.minutes * 60, { label: tx('猜詞', 'Guessing'), until: () => found || left <= 0, warn: true });
    g.handle(null);
    g.clearPanels();
    g.spotlight(null);
    g.board({ kind: 'text', emoji: '🔑', title: tx('秘密詞語', 'The magic word'), big: wordText(word, mode) });

    let winner;
    let votes = new Map();
    if (found) {
      await g.say(seer ? tx('猜中了！狼人請公開身份，一起商量誰是預言家，然後每位狼人都在手機投同一個人。', 'Found it! Werewolves, reveal yourselves, agree out loud on who the Seer is, then all vote for that player on your phones.') : tx('猜中了！村民勝利！', 'Found it! The village wins!'));
      if (seer) {
        g.phase(tx('狼人找預言家', 'Werewolves hunt the Seer'));
        votes = await vote(g, { voters: wolves, candidates: seats.filter((s) => !wolves.includes(s)), sec: 60, title: tx('🐺 誰是預言家？', '🐺 Who is the Seer?'), text: null });
        const { top } = tally(votes, seats);
        winner = top.length === 1 && top[0] === seer ? 'evil' : 'good';
        await g.say(winner === 'evil' ? tx(`狼人找到了預言家 ${g.name(seer)}，狼人勝利！`, `The werewolves found the Seer, ${g.name(seer)}. Werewolves win!`) : tx('狼人找錯了，村民勝利！', 'The werewolves missed. The village wins!'));
      } else winner = 'good';
    } else {
      await g.say(tx('沒有猜中！所有人投票找出狼人。', 'Nobody found it! Everyone votes for a werewolf.'));
      g.phase(tx('找狼人', 'Find a werewolf'));
      votes = await vote(g, { text: null, title: tx('🗳️ 誰是狼人？', '🗳️ Who is a werewolf?') });
      const { top } = tally(votes, seats);
      winner = top.length === 1 && wolves.includes(top[0]) ? 'good' : 'evil';
      await g.say(winner === 'good' ? tx(`${g.name(top[0])} 是狼人，村民勝利！`, `${g.name(top[0])} is a werewolf. The village wins!`) : tx('沒有找到狼人，狼人勝利！', 'No werewolf found. The werewolves win!'));
    }
    g.setResult(winner);
    teamOutcomes(g, (s) => (wolves.includes(s) ? 'evil' : 'good'), winner);
    g.reveal({
      rows: seats.map((s) => ({ seat: s, name: g.name(s), team: wolves.includes(s) ? 'evil' : 'good', main: tx(`${R[role(s)].emoji} ${R[role(s)].title.zh}${s === mayor ? '（村長）' : ''}`, `${R[role(s)].emoji} ${R[role(s)].title.en}${s === mayor ? ' (Mayor)' : ''}`), votes: votes.size ? tally(votes, seats).count[s] : null })),
      winner: winner === 'good' ? tx('🎉 村民勝利！', '🎉 The village wins!') : tx('🐺 狼人勝利！', '🐺 The werewolves win!'),
      team: winner,
    });
  },
});
