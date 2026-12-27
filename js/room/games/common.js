// Steps shared by the room games: look at your card, take turns speaking,
// answer on your phone, vote, keep score over many rounds.

import { T2S_FROM, T2S_TO } from '../../t2s-map.js';
import { tx, shuffle, random } from '../../util.js';
import { pickPanel, infoPanel, buttonsPanel, checkPick } from '../runtime.js';

export const playerItems = (g, seats) => seats.map((s) => ({ id: `p${s}`, label: g.name(s), sub: String(s), group: 'p' }));
export const seatOf = (id) => Number(String(id).slice(1));

/** A word given as [中文, English] shown the way the room chose: 'ui' (each phone's language), 'zh', 'en' or 'both'. */
export function wordText(w, mode = 'ui') {
  if (!w) return tx('—', '—');
  const [zh, en] = w;
  if (zh === en) return tx(zh, zh); // a typed-in word has one spelling
  if (mode === 'zh') return tx(zh, zh);
  if (mode === 'en') return tx(en, en);
  if (mode === 'both') return tx(`${zh} ${en}`, `${en} ${zh}`);
  return tx(zh, en);
}

/** Which word list a word game uses: built-in, the room's own word pack, or both. */
export const wordsOption = {
  id: 'words', type: 'select', label: tx('詞庫', 'Word list'), default: 'builtin', pack: true,
  choices: [
    { value: 'builtin', label: tx('內置詞庫', 'Built-in') },
    { value: 'mix', label: tx('內置＋房間詞庫', 'Built-in + room words') },
    { value: 'custom', label: tx('只用房間詞庫', 'Room words only') },
  ],
};
export const packOption = { ...wordsOption, id: 'pack' };

/** Built-in word theme: everything, or Hong Kong only (food, MTR stations, sights, films…). */
export const themeOption = {
  id: 'theme', type: 'select', label: tx('內置詞主題', 'Built-in theme'), default: 'all',
  choices: [
    { value: 'all', label: tx('全部', 'Everything') },
    { value: 'hk', label: tx('🇭🇰 香港主題', '🇭🇰 Hong Kong') },
  ],
};

/** Lines of the room word pack. "A/B" lines are pairs (Undercover); others are single words. */
const SEP = /\s*[\/|，,、]\s*/;
export function packWords(setup) {
  const out = [];
  for (const line of setup.custom || []) for (const w of line.split(SEP)) if (w.trim()) out.push([w.trim(), w.trim()]);
  return out;
}
export function packPairs(setup) {
  return (setup.custom || []).map((line) => line.split(SEP).map((x) => x.trim()).filter(Boolean))
    .filter((p) => p.length >= 2).map(([a, b]) => [[a, b], [a, b]]);
}
/** Built-in list, the room words, or both (the room words alone only when there are enough). */
export function withPack(list, custom, mode, need = 1) {
  if (mode === 'custom' && custom.length >= need) return custom;
  if (mode === 'mix' || mode === 'custom') return [...list, ...custom];
  return list;
}

/** The usual word-language option for room word games. */
export const wordLangOption = {
  id: 'wordLang', type: 'select', label: tx('詞語語言', 'Word language'), default: 'ui',
  choices: [
    { value: 'ui', label: tx('跟各自手機的介面語言', "Each phone's own language") },
    { value: 'zh', label: tx('中文', 'Chinese') },
    { value: 'en', label: tx('英文', 'English') },
    { value: 'both', label: tx('中英對照', 'Both') },
  ],
};

/** Everyone looks at their card on their own phone and taps "Got it". */
export async function lookAtCards(g, text, seats = g.range()) {
  const ready = new Set();
  const label = tx('已記住身份', 'Ready');
  g.panels((s) => (seats.includes(s) ? { kind: 'card', id: 'ready', button: tx('✅ 我記住了', '✅ Got it') } : null));
  g.progress({ done: 0, total: seats.length, label });
  g.handle((seat, a) => {
    if (a !== 'ready' || ready.has(seat) || !seats.includes(seat)) return;
    ready.add(seat);
    g.panel(seat, { kind: 'card', done: true, text: tx('等待其他玩家…', 'Waiting for the others…') });
    g.progress({ done: ready.size, total: seats.length, label });
  });
  await g.say(text);
  await g.waitFor(() => ready.size >= seats.length);
  g.handle(null);
  g.progress(null);
  g.clearPanels();
}

/**
 * Ask several seats at once and wait for their answers.
 * panel(seat) builds the question; validate(seat, data) returns the answer, or null to ignore the tap.
 * Ends when everyone answered, the time is up or the host skips. Returns Map seat → answer.
 */
export async function collect(g, { seats = g.alive(), panel, action, sec = null, say = null,
  label = seats.length === 1 ? tx('進行中', 'In progress') : tx('已回答', 'Answered'), // one person's turn: nobody has answered yet
  validate = (s, d) => d, done = () => infoPanel(tx('✅ 已提交', '✅ Sent'), tx('等待其他玩家…', 'Waiting for the others…'), 'done'), idle = null, timerLabel = null, keep = false }) {
  const answers = new Map();
  g.panels((s) => (seats.includes(s) ? panel(s) : idle ? idle(s) : null));
  g.progress({ done: 0, total: seats.length, label });
  g.handle((s, a, data) => {
    if (a !== action || !seats.includes(s) || answers.has(s)) return;
    const v = validate(s, data);
    if (v === null || v === undefined || v === false) return;
    answers.set(s, v);
    g.panel(s, done(s, v));
    g.progress({ done: answers.size, total: seats.length, label });
  });
  if (say) await g.say(say);
  const all = () => answers.size >= seats.length;
  if (sec) await g.timer(sec, { label: timerLabel || label, until: all, skipAbsent: true });
  else await g.waitFor(all);
  g.handle(null);
  g.progress(null);
  if (!keep) g.clearPanels();
  return answers;
}

/** Discussion with a shared countdown. Ends early when everyone taps "Ready to vote". */
export async function discuss(g, sec, intro, { seats = g.alive(), title = tx('☀️ 討論時間', '☀️ Discussion') } = {}) {
  const ready = new Set();
  const label = tx('準備投票', 'Ready to vote');
  const waiting = () => seats.filter((s) => !g.isGone(s)); // someone who left does not hold up the vote
  const readyNow = () => waiting().filter((s) => ready.has(s)).length;
  const btn = () => buttonsPanel('readyVote', title,
    tx('大家討論完，所有人都按「準備投票」就會提早投票。', 'When everyone taps "Ready to vote", voting starts early.'),
    [{ id: 'yes', label: tx('🗳️ 準備投票', '🗳️ Ready to vote'), style: 'primary' }]);
  g.panels((s) => (seats.includes(s) ? btn() : null));
  g.progress({ done: 0, total: waiting().length, label });
  g.handle((seat, a) => {
    if (a !== 'readyVote' || !seats.includes(seat)) return;
    if (ready.has(seat)) {
      ready.delete(seat);
      g.panel(seat, btn());
    } else {
      ready.add(seat);
      g.panel(seat, { ...buttonsPanel('readyVote', tx('🗳️ 已準備投票', '🗳️ Ready to vote'),
        tx('等待其他玩家。想再討論可以取消。', 'Waiting for the others. Tap to cancel if you want more time.'),
        [{ id: 'no', label: tx('↩️ 取消', '↩️ Cancel') }]), tone: 'done' });
    }
    g.progress({ done: readyNow(), total: waiting().length, label });
  });
  await g.say(intro);
  await g.timer(sec, { label: tx('討論', 'Discussion'), until: () => ready.size > 0 && readyNow() >= waiting().length, warn: true, talk: true });
  g.handle(null);
  g.progress(null);
  g.clearPanels();
}

/**
 * Players speak one at a time in the given order, each with a countdown.
 * The speaker can tap "Done" to pass to the next player.
 */
export async function takeTurns(g, order, sec, { line = (s) => tx(`${g.name(s)} 發言。`, `${g.name(s)}, your turn.`), title = tx('🎤 輪到你', '🎤 Your turn'), text = tx('說完可以按「說完了」。', 'Tap "Done" when you finish.'), label = tx('發言', 'Speaking') } = {}) {
  for (const s of order) {
    if (g.wantsFinish) break;
    if (g.isGone(s)) continue; // left the game
    let done = false;
    g.spotlight([s]);
    g.panels((x) => (x === s ? buttonsPanel('turnDone', title, text, [{ id: 'done', label: tx('✅ 說完了', '✅ Done'), style: 'primary' }]) : null));
    g.handle((x, a) => { if (x === s && a === 'turnDone') done = true; });
    await g.say(line(s), { after: 0.2 });
    await g.timer(sec, { label, until: () => done, talk: true });
    g.handle(null);
  }
  g.spotlight(null);
  g.clearPanels();
}

/**
 * Secret vote on every phone. Returns Map seat -> chosen seat ('skip' if they abstained).
 * By default the living players vote for another living player.
 */
export async function vote(g, { sec = 45, text, title = tx('🗳️ 投票', '🗳️ Vote'), voters = g.alive(), candidates = g.alive(), self = false, skip = null, confirm = tx('確認投票', 'Confirm vote') } = {}) {
  const panelFor = (s) => pickPanel({
    id: 'vote', title,
    text: tx('選一位玩家，然後按確認。確認後不可以更改。', 'Pick a player, then confirm. You cannot change it afterwards.'),
    items: playerItems(g, candidates.filter((x) => self || x !== s)),
    rules: [{ group: 'p', count: 1 }],
    confirm, none: skip,
  });
  return collect(g, {
    seats: voters, action: 'vote', sec, say: text, label: tx('已投票', 'Voted'), timerLabel: tx('投票', 'Vote'),
    panel: panelFor,
    validate: (s, d) => {
      const grp = checkPick(panelFor(s), d.picked);
      if (grp === 'none') return 'skip';
      return grp === 'p' ? seatOf(d.picked[0]) : null;
    },
    done: (s, v) => infoPanel(tx('🗳️ 已投票', '🗳️ Vote cast'), v === 'skip' ? tx('你棄權了。等待其他玩家…', 'You abstained. Waiting for the others…') : tx(`你投給了 ${g.name(v)}。等待其他玩家…`, `You voted for ${g.name(v)}. Waiting for the others…`), 'done'),
  });
}

/** Votes received per seat, and the seats tied for the most (empty if nobody voted). */
export function tally(votes, seats) {
  const count = Object.fromEntries(seats.map((s) => [s, 0]));
  for (const t of votes.values()) if (t in count) count[t]++;
  const max = Math.max(0, ...Object.values(count));
  const top = max ? seats.filter((s) => count[s] === max) : [];
  return { count, max, top };
}

/** Who voted for whom, as reveal rows. */
export function voteRows(g, votes, seats = g.range()) {
  const { count, top } = tally(votes, seats);
  return seats.map((s) => ({
    seat: s, name: g.name(s), team: 'none', top: top.includes(s), dead: g.isOut(s),
    main: tx(`${count[s]} 票`, `${count[s]} vote${count[s] === 1 ? '' : 's'}`),
    votes: count[s],
    votedFor: votes.has(s) ? (votes.get(s) === 'skip' ? '—' : g.name(votes.get(s))) : null,
  }));
}

/** Show the scores between rounds. Returns false when the host asked to finish. low: fewer points is better. */
export async function nextRound(g, sec = 12, { text = null, low = false } = {}) {
  if (g.wantsFinish) return false;
  g.showScores();
  // Keep the round's result on screen and add the score table under it.
  const prev = [].concat(g.pub.board || []).filter((b) => b.kind !== 'scores');
  g.board([...prev, { kind: 'scores', low, title: low ? tx('罰分（越少越好）', 'Penalties (fewer is better)') : tx('目前分數', 'Scores') }]);
  if (text) await g.say(text);
  await g.timer(sec, { label: tx('下一回合', 'Next round') });
  return !g.wantsFinish;
}

/** End of a scoring game: leaders win, everyone sees the final table. */
export async function finalScores(g, { lowWins = false } = {}) {
  const pts = g.points;
  const vals = g.range().map((s) => pts[s]);
  const best = lowWins ? Math.min(...vals) : Math.max(...vals);
  const all = g.range().filter((s) => pts[s] === best);
  // Everyone level (e.g. nobody scored at all) is a tie, not a shared win.
  const tie = all.length === g.range().length && all.length > 1;
  const winners = tie ? [] : all;
  const order = [...g.range()].sort((a, b) => (lowWins ? pts[a] - pts[b] : pts[b] - pts[a]));
  // Tied scores share a place (1, 2, 2, 4 …).
  const place = (s) => 1 + order.filter((o) => (lowWins ? pts[o] < pts[s] : pts[o] > pts[s])).length;
  for (const s of g.range()) g.outcome(s, tie ? 'draw' : winners.includes(s) ? 'win' : 'lose');
  g.setResult('scores');
  g.showScores();
  g.reveal({
    rows: order.map((s) => ({ seat: s, name: g.name(s), team: winners.includes(s) ? 'good' : 'none', top: winners.includes(s), main: tx(`第 ${place(s)} 名 · ${pts[s]} 分`, `#${place(s)} · ${pts[s]} pts`), votes: null })),
    winner: tie ? tx(`🤝 平手：全部人都是 ${best} 分`, `🤝 A tie: everyone has ${best} pts`) : tx(`🏆 冠軍：${g.names(winners).zh}（${best} 分）`, `🏆 Winner: ${g.names(winners).en} (${best} pts)`),
    team: tie ? 'none' : 'good',
  });
  await g.say(tie ? tx('遊戲結束！大家平手！', 'Game over! It is a tie!') : tx(`遊戲結束！冠軍是 ${g.names(winners).zh}！`, `Game over! The winner is ${g.names(winners).en}!`));
}

/**
 * Rotate through seats forever: 1, 2, …, n, 1, 2 … starting from a random seat.
 * With the game handle g, players who left the game are skipped.
 */
export function rotation(seats, g = null) {
  const start = Math.floor(random() * seats.length);
  let i = start;
  return () => {
    for (let k = 0; k < seats.length; k++) {
      const s = seats[i++ % seats.length];
      if (!g?.isGone(s)) return s;
    }
    return seats[i++ % seats.length];
  };
}

export const shuffled = (list) => shuffle(list);

/** Loose match for typed answers: case, spaces and punctuation do not matter. */
export const norm = (s) => String(s || '').toLowerCase().normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu, '');
const T2S = new Map([...T2S_FROM].map((c, i) => [c, [...T2S_TO][i]]));
/** norm() that also treats common 繁體 and 简体 forms as the same, for comparing typed words. */
export const wordKey = (s) => [...norm(s)].map((c) => T2S.get(c) || c).join('');
/** Two typed words match (case, spaces, punctuation and 繁/简 do not matter). */
export const sameWord = (a, b) => !!wordKey(a) && wordKey(a) === wordKey(b);

/** Liar's dice: a bid beats the last one with more dice, or the same number of a higher face (1 is the highest). */
export const faceRank = (f) => (f === 1 ? 7 : f);
export const bidAbove = (b, last) => !last || b.q > last.q || (b.q === last.q && faceRank(b.f) > faceRank(last.f));

/**
 * Build a room game from the usual parts: player range, options, an optional role list and the script.
 * party: true gives the game the loud, many-coloured backdrop (see body.party in style.css).
 * finish: { icon, label, done } for a game that is not endless but whose middle part the host may cut short.
 */
export function engine({ id, min, max, options = [], roles = [], endless = false, defaults = () => ({}), deck = null, extraCheck = null, summary = null, finish = null, party = false, run }) {
  const e = {
    id, min, max, options, roles, endless, defaults, finish, party, run,
    check(setup, n) {
      const errors = [];
      const warnings = [];
      if (n < min) errors.push(tx(`最少要 ${min} 位玩家（現在 ${n} 位）。`, `Needs at least ${min} players (now ${n}).`));
      if (n > max) errors.push(tx(`最多 ${max} 位玩家（現在 ${n} 位）。`, `At most ${max} players (now ${n}).`));
      if (!errors.length && extraCheck) extraCheck(setup, n, errors, warnings);
      return { errors, warnings, summary: summary ? summary(setup, n) : tx(`${n} 位玩家${endless ? ' · 無限回合' : ''}`, `${n} players${endless ? ' · endless rounds' : ''}`) };
    },
  };
  if (deck) e.deck = deck;
  return e;
}

/** Everyone gets the same outcome for a whole team. */
export function teamOutcomes(g, teamOf, winner) {
  for (const s of g.range()) g.outcome(s, teamOf(s) === winner ? 'win' : 'lose');
}

/** The first seat in a list, starting from a random one (for "who starts"). */
export function randomStart(list) {
  const i = Math.floor(random() * list.length);
  return [...list.slice(i), ...list.slice(0, i)];
}

/** A colour for each seat (strokes, pins). */
export const seatColor = (s) => `hsl(${(s * 137) % 360} 70% 45%)`;
