// Team mission games in a room: The Resistance, Avalon, Secret Hitler.
// Leaders pick teams on their phone, everyone votes on their phone, mission cards are played secretly.

import { tx, shuffle, pick } from '../../util.js';
import { EVIL_BY_N, QUESTS } from '../../games/avalon.js';
import { LIBERALS, powers } from '../../games/secret-hitler.js';
import { pickPanel, infoPanel, buttonsPanel, checkPick } from '../runtime.js';
import { engine, lookAtCards, discuss, collect, playerItems, seatOf, teamOutcomes, randomStart } from './common.js';

const okBtn = (id, label, style = '') => ({ id, label, style });

/** The leader (or president) picks `count` players. With no time limit; the host can skip to pick at random. */
async function pickPlayers(g, seat, { count, among, title, text, say }) {
  const p = pickPanel({ id: 'team', title, text, items: playerItems(g, among), rules: [{ group: 'p', count }], confirm: tx('確定', 'Confirm') });
  const ans = await collect(g, { seats: [seat], action: 'team', panel: () => p, say, validate: (s, d) => (checkPick(p, d.picked) ? d.picked.map(seatOf) : null), label: tx('選擇中', 'Choosing') });
  return ans.get(seat) || shuffle(among).slice(0, count);
}

/** Everyone votes approve / reject on their phone; votes are shown openly afterwards. */
async function teamVote(g, voters, { title, text, yes = tx('👍 同意', '👍 Approve'), no = tx('👎 反對', '👎 Reject') }) {
  const ans = await collect(g, {
    seats: voters, action: 'v', sec: 60, label: tx('已投票', 'Voted'),
    panel: () => buttonsPanel('v', title, text, [okBtn('yes', yes, 'primary'), okBtn('no', no)]),
    validate: (s, d) => (d.choice === 'yes' || d.choice === 'no' ? d.choice : null),
    done: (s, v) => infoPanel(tx('🗳️ 已投票', '🗳️ Vote cast'), v === 'yes' ? yes : no, 'done'),
  });
  for (const s of voters) if (!ans.has(s)) ans.set(s, 'yes'); // no answer counts as approve
  return ans;
}

const voteBoard = (g, votes, title) => ({
  kind: 'list', title,
  rows: [...votes].map(([s, v]) => ({ name: g.name(s), text: v === 'yes' ? tx('👍 同意', '👍 Approve') : tx('👎 反對', '👎 Reject'), tone: v === 'yes' ? 'good' : 'evil' })),
});

/** The same votes in two lines, kept on the board afterwards: who voted what is the main clue. */
const voteLines = (g, votes, title) => {
  const side = (v) => g.names([...votes].filter(([, x]) => x === v).map(([s]) => s));
  return [title, tx(`👍 ${side('yes').zh}`, `👍 ${side('yes').en}`), tx(`👎 ${side('no').zh}`, `👎 ${side('no').en}`)];
};

// ------------------------------------------------------------------ Resistance & Avalon
const AV = {
  merlin: { name: tx('梅林', 'Merlin'), team: 'good', emoji: '🧙', desc: tx('知道壞人是誰（莫德雷德除外），但不能暴露自己。', 'Knows the evil players (except Mordred). Must stay hidden.') },
  percival: { name: tx('派西維爾', 'Percival'), team: 'good', emoji: '🛡️', desc: tx('看到梅林（和莫甘娜），要分辨誰是真梅林。', 'Sees Merlin (and Morgana) but not which is which.') },
  servant: { name: tx('亞瑟的忠臣', 'Loyal Servant'), team: 'good', emoji: '⚔️', desc: tx('普通好人。', 'A loyal knight.') },
  assassin: { name: tx('刺客', 'Assassin'), team: 'evil', emoji: '🗡️', desc: tx('好人完成三個任務後，可以刺殺梅林反敗為勝。', 'If good wins three quests, may assassinate Merlin to steal the win.') },
  morgana: { name: tx('莫甘娜', 'Morgana'), team: 'evil', emoji: '🔮', desc: tx('在派西維爾眼中扮成梅林。', 'Appears as Merlin to Percival.') },
  mordred: { name: tx('莫德雷德', 'Mordred'), team: 'evil', emoji: '👑', desc: tx('梅林看不到他。', 'Hidden from Merlin.') },
  oberon: { name: tx('奧伯倫', 'Oberon'), team: 'evil', emoji: '🌑', desc: tx('不認識其他壞人，其他壞人也不認識他。', 'Does not know the other evil players, and they do not know him.') },
  minion: { name: tx('莫德雷德的爪牙', 'Minion of Mordred'), team: 'evil', emoji: '😈', desc: tx('普通壞人。', 'A plain evil player.') },
  resist: { name: tx('抵抗組織', 'Resistance'), team: 'good', emoji: '✊', desc: tx('完成三個任務。', 'Complete three missions.') },
  spy: { name: tx('間諜', 'Spy'), team: 'evil', emoji: '🕶️', desc: tx('令三個任務失敗。', 'Make three missions fail.') },
};

function avalonDeck(setup, n) {
  const evil = EVIL_BY_N[n];
  const r = setup.roles;
  const good = ['merlin', 'percival'].filter((id) => r[id]);
  const bad = ['assassin', 'morgana', 'mordred', 'oberon'].filter((id) => r[id]);
  return [...good, ...Array(Math.max(0, n - evil - good.length)).fill('servant'), ...bad, ...Array(Math.max(0, evil - bad.length)).fill('minion')];
}

async function questGame(g, setup, avalon) {
  const n = g.n;
  const seats = g.range();
  const deck = shuffle(avalon ? avalonDeck(setup, n) : [...Array(n - EVIL_BY_N[n]).fill('resist'), ...Array(EVIL_BY_N[n]).fill('spy')]);
  const role = Object.fromEntries(seats.map((s, i) => [s, deck[i]]));
  const evil = (s) => AV[role[s]].team === 'evil';
  const with_ = (ids) => seats.filter((s) => ids.includes(role[s]));
  const nm = (list) => g.names(list);
  for (const s of seats) {
    const r = AV[role[s]];
    const body = [r.desc];
    if (evil(s) && role[s] !== 'oberon') {
      const mates = seats.filter((x) => x !== s && evil(x) && role[x] !== 'oberon');
      if (mates.length) body.push(tx(`你的同伴：${nm(mates).zh}`, `Your partners: ${nm(mates).en}`));
    }
    if (role[s] === 'merlin') body.push(tx(`壞人：${nm(seats.filter((x) => evil(x) && role[x] !== 'mordred')).zh || '—'}`, `Evil: ${nm(seats.filter((x) => evil(x) && role[x] !== 'mordred')).en || '—'}`));
    if (role[s] === 'percival') {
      const m = shuffle(with_(['merlin', 'morgana']));
      body.push(tx(`梅林是：${nm(m).zh || '—'}${m.length > 1 ? '（其中一個是莫甘娜）' : ''}`, `Merlin is: ${nm(m).en || '—'}${m.length > 1 ? ' (one of them is Morgana)' : ''}`));
    }
    g.card(s, { emoji: r.emoji, title: r.name, team: r.team, body });
    body.slice(1).forEach((b) => g.note(s, b));
  }
  g.phase(tx('查看身份', 'Your role'));
  await lookAtCards(g, tx('每人查看自己的身份。壞人和特殊角色看到的資訊會顯示在卡上。看完按「我記住了」。', 'Check your role. Anything your role knows is shown on the card. Tap "Got it" when done.'));

  const sizes = QUESTS[n];
  const results = [];
  let rejects = 0;
  let winner = null;
  let why = null;
  const order = randomStart(seats);
  let li = 0;
  let lady = setup.opts.lady && n >= 7 ? order[order.length - 1] : null;
  const ladyUsed = new Set(lady ? [lady] : []);
  let lastVote = [];
  const board = (team = null, leader = null) => g.board([
    { kind: 'tracks', title: avalon ? tx('任務', 'Quests') : tx('任務', 'Missions'), tracks: [
      { label: tx('任務人數（★ = 需要兩張失敗）', 'Team size (★ = needs two fails)'), slots: sizes.map((sz, i) => ({ text: `${sz}${i === 3 && n >= 7 ? '★' : ''}`, state: results[i] || null, now: i === results.length })) },
      { label: tx(`連續否決（5 次 = 壞人勝）`, 'Rejected in a row (5 = evil wins)'), slots: [1, 2, 3, 4, 5].map((i) => ({ text: String(i), state: i <= rejects ? 'evil' : null })) },
    ], sub: [leader ? tx(`隊長：${g.name(leader)}`, `Leader: ${g.name(leader)}`) : null, team ? tx(`隊員：${nm(team).zh}`, `Team: ${nm(team).en}`) : null, lady ? tx(`🌊 湖中仙女：${g.name(lady)}`, `🌊 Lady of the Lake: ${g.name(lady)}`) : null, ...lastVote].filter(Boolean) },
  ]);

  while (!winner) {
    const q = results.length;
    const size = sizes[q];
    const leader = order[li++ % n];
    g.phase(tx(`第 ${q + 1} 個任務`, `Mission ${q + 1}`));
    g.spotlight([leader]);
    board(null, leader);
    if (setup.opts.talk) await discuss(g, setup.opts.talk * 60, tx(`第 ${q + 1} 個任務需要 ${size} 人。隊長是 ${g.name(leader)}，大家先討論。`, `Mission ${q + 1} needs ${size}. ${g.name(leader)} leads. Discuss first.`), { title: tx('💬 組隊討論', '💬 Discuss the team') });
    const team = await pickPlayers(g, leader, {
      count: size, among: seats, title: tx(`👑 選 ${size} 位隊員`, `👑 Pick ${size} players`), text: tx('可以包括自己。', 'You may include yourself.'),
      say: tx(`隊長 ${g.name(leader)}，請在手機選 ${size} 位隊員。`, `Leader ${g.name(leader)}, pick ${size} players on your phone.`),
    });
    board(team, leader);
    const votes = await teamVote(g, seats, {
      title: tx('🗳️ 同意這支隊伍嗎？', '🗳️ Approve this team?'), text: tx(`隊員：${nm(team).zh}`, `Team: ${nm(team).en}`),
    });
    const yes = [...votes.values()].filter((v) => v === 'yes').length;
    g.board([voteBoard(g, votes, tx(`投票結果：${yes} 同意 · ${n - yes} 反對`, `Votes: ${yes} approve · ${n - yes} reject`))]);
    lastVote = voteLines(g, votes, tx(`上次投票（隊長 ${g.name(leader)}；隊員 ${nm(team).zh}）：`, `Last vote (leader ${g.name(leader)}; team ${nm(team).en}):`));
    if (yes * 2 <= n) {
      rejects++;
      await g.say(tx(`隊伍被否決（${yes} 比 ${n - yes}）。這是連續第 ${rejects} 次否決。`, `Rejected, ${yes} to ${n - yes}. That is ${rejects} in a row.`));
      await g.wait(3);
      if (rejects >= 5) { winner = 'evil'; why = 'rejects'; }
      continue;
    }
    rejects = 0;
    await g.say(tx(`隊伍通過（${yes} 比 ${n - yes}）。隊員請在手機秘密出任務卡。`, `Approved, ${yes} to ${n - yes}. Team members, play your mission card secretly.`));
    await g.wait(2);
    board(team, leader);
    g.spotlight(team);
    const cards = await collect(g, {
      seats: team, action: 'm', sec: 60, label: tx('已出卡', 'Played'),
      panel: (s) => buttonsPanel('m', tx('🃏 秘密出卡', '🃏 Play a card'), evil(s) ? tx('你是壞人，可以選擇成功或失敗。', 'You are evil: you may succeed or fail.') : tx('好人只可以出成功。', 'Good players can only succeed.'),
        evil(s) ? [okBtn('ok', tx('✅ 成功', '✅ Success'), 'primary'), okBtn('fail', tx('❌ 失敗', '❌ Fail'), 'danger')] : [okBtn('ok', tx('✅ 成功', '✅ Success'), 'primary')]),
      validate: (s, d) => (d.choice === 'ok' || (d.choice === 'fail' && evil(s)) ? d.choice : null),
      idle: () => infoPanel(tx('⏳ 任務進行中', '⏳ Mission in progress'), tx(`等待 ${nm(team).zh} 出卡。`, `Waiting for ${nm(team).en}.`)),
    });
    const fails = [...cards.values()].filter((c) => c === 'fail').length;
    const failed = fails >= (q === 3 && n >= 7 ? 2 : 1);
    results.push(failed ? 'evil' : 'good');
    g.spotlight(null);
    board(team, leader);
    await g.say(failed ? tx(`任務失敗！有 ${fails} 張失敗卡。`, `Mission failed! ${fails} fail card${fails > 1 ? 's' : ''}.`) : tx(`任務成功！${fails ? `有 ${fails} 張失敗卡，但不足以令任務失敗。` : ''}`, `Mission succeeded!${fails ? ` ${fails} fail card, not enough to fail it.` : ''}`));
    if (results.filter((r) => r === 'evil').length >= 3) { winner = 'evil'; why = 'quests'; break; }
    if (results.filter((r) => r === 'good').length >= 3) { winner = 'good'; break; }
    if (lady && q >= 1 && q <= 3) {
      const choices = seats.filter((s) => !ladyUsed.has(s));
      const [t] = await pickPlayers(g, lady, { count: 1, among: choices, title: tx('🌊 湖中仙女：查看誰？', '🌊 Lady of the Lake: check whom?'), say: tx(`湖中仙女 ${g.name(lady)}，選一位玩家查看陣營。`, `Lady of the Lake ${g.name(lady)}, choose a player to check.`) });
      g.note(lady, tx(`🌊 ${g.name(t)} 是${evil(t) ? '壞人' : '好人'}`, `🌊 ${g.name(t)} is ${evil(t) ? 'evil' : 'good'}`));
      g.panel(lady, infoPanel(tx('🌊 結果', '🌊 Result'), tx(`${g.name(t)} 是${evil(t) ? '😈 壞人' : '😇 好人'}`, `${g.name(t)} is ${evil(t) ? '😈 evil' : '😇 good'}`)));
      await g.say(tx(`湖中仙女查看了 ${g.name(t)}。湖中仙女交給 ${g.name(t)}。`, `The Lady checked ${g.name(t)} and passes to them.`));
      await g.wait(4);
      g.clearPanels();
      ladyUsed.add(t);
      lady = t;
    }
  }

  if (avalon && winner === 'good' && with_(['assassin']).length) {
    const assassin = with_(['assassin'])[0];
    g.phase(tx('刺殺梅林', 'Assassinate Merlin'));
    await g.say(tx('好人完成了三個任務！壞人現在可以討論，然後由刺客刺殺梅林。', 'Good completed three quests! Evil may now discuss, then the Assassin strikes.'));
    await g.timer(60, { label: tx('壞人討論', 'Evil discusses') });
    const [hit] = await pickPlayers(g, assassin, { count: 1, among: seats.filter((s) => s !== assassin), title: tx('🗡️ 誰是梅林？', '🗡️ Who is Merlin?'), say: tx(`刺客 ${g.name(assassin)}，請選擇刺殺對象。`, `Assassin ${g.name(assassin)}, choose your target.`) });
    if (role[hit] === 'merlin') { winner = 'evil'; why = 'assassin'; }
    await g.say(role[hit] === 'merlin' ? tx(`${g.name(hit)} 就是梅林！壞人勝利！`, `${g.name(hit)} is Merlin! Evil wins!`) : tx(`${g.name(hit)} 不是梅林，好人勝利！`, `${g.name(hit)} is not Merlin. Good wins!`));
  }
  g.spotlight(null);
  g.setResult(winner);
  teamOutcomes(g, (s) => AV[role[s]].team, winner);
  lastVote = [];
  board();
  const why2 = { rejects: tx('（連續五次否決）', ' (five rejections in a row)'), assassin: tx('（刺中梅林）', ' (Merlin was assassinated)'), quests: tx('（三個任務失敗）', ' (three missions failed)') }[why] || tx('', '');
  g.reveal({
    rows: seats.map((s) => ({ seat: s, name: g.name(s), team: AV[role[s]].team, main: tx(`${AV[role[s]].emoji} ${AV[role[s]].name.zh}`, `${AV[role[s]].emoji} ${AV[role[s]].name.en}`) })),
    winner: winner === 'good' ? tx(`😇 ${avalon ? '好人' : '抵抗組織'}勝利！`, `😇 ${avalon ? 'Good' : 'The Resistance'} wins!`) : tx(`😈 ${avalon ? '壞人' : '間諜'}勝利！${why2.zh}`, `😈 ${avalon ? 'Evil' : 'The spies'} win!${why2.en}`),
    team: winner,
  });
}

export const resistance = engine({
  id: 'resistance', min: 5, max: 10,
  options: [{ id: 'talk', label: tx('每次組隊前討論（0 = 不計時）', 'Discussion before each team (0 = off)'), min: 0, max: 5, step: 1, unit: 'min', default: 0 }],
  summary: (s, n) => tx(`${n} 位玩家 · ${n - (EVIL_BY_N[n] || 0)} 抵抗組織 · ${EVIL_BY_N[n] || 0} 間諜`, `${n} players · ${n - (EVIL_BY_N[n] || 0)} resistance · ${EVIL_BY_N[n] || 0} spies`),
  run: (g, setup) => questGame(g, { ...setup, opts: { ...setup.opts, lady: false } }, false),
});

export const avalon = engine({
  id: 'avalon', min: 5, max: 10,
  roles: ['merlin', 'percival', 'assassin', 'morgana', 'mordred', 'oberon'].map((id) => ({ id, ...AV[id], max: 1 })),
  options: [
    { id: 'lady', type: 'toggle', label: tx('湖中仙女（7 人或以上）', 'Lady of the Lake (7+ players)'), default: false },
    { id: 'talk', label: tx('每次組隊前討論（0 = 不計時）', 'Discussion before each team (0 = off)'), min: 0, max: 5, step: 1, unit: 'min', default: 0 },
  ],
  defaults(n) {
    const r = { merlin: 1, percival: 1, assassin: 1, morgana: 1, mordred: 0, oberon: 0 };
    if (n === 7) r.oberon = 1;
    if (n >= 9) r.mordred = 1;
    return r;
  },
  extraCheck(setup, n, errors, warnings) {
    const evilN = EVIL_BY_N[n];
    const bad = ['assassin', 'morgana', 'mordred', 'oberon'].filter((id) => setup.roles[id]).length;
    if (bad > evilN) errors.push(tx(`${n} 人只有 ${evilN} 個壞人，特殊壞人角色太多。`, `${n} players have only ${evilN} evil; too many evil roles.`));
    if (setup.roles.merlin && !setup.roles.assassin) warnings.push(tx('有梅林但沒有刺客，好人會比較容易贏。', 'Merlin without the Assassin makes good much stronger.'));
    if (setup.roles.percival && !setup.roles.merlin) warnings.push(tx('派西維爾需要梅林才有作用。', 'Percival needs Merlin.'));
  },
  summary: (s, n) => tx(`${n} 位玩家 · 好人 ${n - (EVIL_BY_N[n] || 0)} · 壞人 ${EVIL_BY_N[n] || 0}`, `${n} players · ${n - (EVIL_BY_N[n] || 0)} good · ${EVIL_BY_N[n] || 0} evil`),
  run: (g, setup) => questGame(g, setup, true),
});

// ------------------------------------------------------------------ Secret Hitler
const POL = { L: { emoji: '🔵', name: tx('自由黨法案', 'Liberal policy') }, F: { emoji: '🔴', name: tx('法西斯法案', 'Fascist policy') } };
const POWER_ICON = { peek: '👁️', investigate: '🔍', special: '🎖️', kill: '💀' };

export const secretHitler = engine({
  id: 'secret-hitler', min: 5, max: 10,
  options: [{ id: 'talk', label: tx('每次提名前討論（0 = 不計時）', 'Discussion before each nomination (0 = off)'), min: 0, max: 5, step: 1, unit: 'min', default: 0 }],
  summary: (s, n) => tx(`${n} 位玩家 · 自由黨 ${LIBERALS[n] || 0} · 法西斯 ${n - (LIBERALS[n] || 0) - 1} · 希特勒 1`, `${n} players · ${LIBERALS[n] || 0} liberals · ${n - (LIBERALS[n] || 0) - 1} fascists · Hitler`),
  async run(g, setup) {
    const n = g.n;
    const seats = g.range();
    const deal = shuffle([...Array(LIBERALS[n]).fill('liberal'), ...Array(n - LIBERALS[n] - 1).fill('fascist'), 'hitler']);
    const role = Object.fromEntries(seats.map((s, i) => [s, deal[i]]));
    const hitler = seats.find((s) => role[s] === 'hitler');
    const fascists = seats.filter((s) => role[s] === 'fascist');
    const party = (s) => (role[s] === 'liberal' ? 'good' : 'evil');
    const R = {
      liberal: { emoji: '🕊️', name: tx('自由黨', 'Liberal'), desc: tx('通過 5 張自由黨法案，或者處決希特勒。', 'Enact 5 Liberal policies or execute Hitler.') },
      fascist: { emoji: '🦅', name: tx('法西斯黨', 'Fascist'), desc: tx('通過 6 張法西斯法案，或者在 3 張法西斯法案後令希特勒當選總理。', 'Enact 6 Fascist policies, or elect Hitler Chancellor after 3 Fascist policies.') },
      hitler: { emoji: '💀', name: tx('希特勒', 'Hitler'), desc: tx('屬於法西斯陣營。隱藏身份，爭取當選總理。', 'On the Fascist team. Stay hidden and get elected Chancellor.') },
    };
    for (const s of seats) {
      const r = R[role[s]];
      const body = [r.desc];
      if (role[s] === 'fascist') body.push(tx(`希特勒：${g.name(hitler)}${fascists.length > 1 ? `；其他法西斯：${g.names(fascists.filter((x) => x !== s)).zh}` : ''}`, `Hitler: ${g.name(hitler)}${fascists.length > 1 ? `; other fascists: ${g.names(fascists.filter((x) => x !== s)).en}` : ''}`));
      if (role[s] === 'hitler' && n <= 6) body.push(tx(`你的法西斯同伴：${g.names(fascists).zh}`, `Your fascist: ${g.names(fascists).en}`));
      g.card(s, { emoji: r.emoji, title: r.name, team: party(s), body });
      body.slice(1).forEach((b) => g.note(s, b));
    }
    g.phase(tx('查看身份', 'Your role'));
    await lookAtCards(g, tx('每人查看自己的身份。法西斯會看到同伴是誰。看完按「我記住了」。', 'Check your role. Fascists see their team. Tap "Got it" when done.'));

    let deck = shuffle([...Array(6).fill('L'), ...Array(11).fill('F')]);
    let discard = [];
    const refill = (k) => { if (deck.length < k) { deck = shuffle([...deck, ...discard]); discard = []; } };
    const draw = (k) => { refill(k); return deck.splice(0, k); };
    const pw = powers(n);
    let lib = 0;
    let fas = 0;
    let tracker = 0;
    const out = [];
    const alive = () => seats.filter((s) => !out.includes(s) && !g.isGone(s)); // someone who left counts as out
    let lastPres = null;
    let lastChan = null;
    let special = null;
    const presOrder = randomStart(seats);
    let pi = 0;
    const investigated = new Set();
    let winner = null;
    let why = null;
    let pres = null;
    let chan = null;
    let lastVote = [];
    const board = () => g.board({ kind: 'tracks', tracks: [
      { label: tx('自由黨法案（5 張勝利）', 'Liberal policies (5 to win)'), slots: [1, 2, 3, 4, 5].map((i) => ({ text: i <= lib ? '🔵' : '', state: i <= lib ? 'good' : null })) },
      { label: tx('法西斯法案（6 張勝利）', 'Fascist policies (6 to win)'), slots: [1, 2, 3, 4, 5, 6].map((i) => ({ text: i <= fas ? '🔴' : POWER_ICON[pw[i - 1]] || '', state: i <= fas ? 'evil' : pw[i - 1] ? 'power' : null })) },
      { label: tx('選舉失敗（3 次 = 自動通過法案）', 'Failed elections (3 = top policy is enacted)'), slots: [1, 2, 3].map((i) => ({ text: String(i), state: i <= tracker ? 'on' : null })) },
    ], sub: [pres ? tx(`總統：${g.name(pres)}`, `President: ${g.name(pres)}`) : null, chan ? tx(`總理：${g.name(chan)}`, `Chancellor: ${g.name(chan)}`) : null, tx(`牌堆：${deck.length} 張`, `Deck: ${deck.length} cards`), ...lastVote].filter(Boolean) });
    const enact = (p) => { if (p === 'L') lib++; else fas++; };
    const checkWin = () => {
      if (lib >= 5) { winner = 'good'; why = 'policies'; }
      if (fas >= 6) { winner = 'evil'; why = 'policies'; }
    };

    while (!winner) {
      let nextPres = special;
      special = null;
      for (let k = 0; !nextPres && k < n; k++) { const s = presOrder[pi++ % n]; if (!out.includes(s) && !g.isGone(s)) nextPres = s; }
      nextPres ??= presOrder[pi++ % n]; // everyone left: keep going, the host can end the game
      pres = nextPres;
      chan = null;
      const living = alive();
      g.phase(tx('選舉', 'Election'));
      g.spotlight([pres]);
      board();
      if (g.wantsFinish) break;
      if (setup.opts.talk) await discuss(g, setup.opts.talk * 60, tx('提名前討論。', 'Discuss before the nomination.'));
      const eligible = living.filter((s) => s !== pres && s !== lastChan && !(living.length > 5 && s === lastPres));
      const [nominee] = await pickPlayers(g, pres, {
        count: 1, among: eligible, title: tx('🎩 提名總理', '🎩 Nominate a Chancellor'), text: tx('上一屆的總理（存活玩家超過 5 人時也包括總統）不能被提名。', 'The last Chancellor (and, with 6+ alive, the last President) cannot be nominated.'),
        say: tx(`總統候選人 ${g.name(pres)}，請在手機提名總理。`, `Presidential candidate ${g.name(pres)}, nominate a Chancellor on your phone.`),
      });
      const votes = await teamVote(g, living, { title: tx('🗳️ 投票', '🗳️ Vote'), text: tx(`總統 ${g.name(pres)} · 總理 ${g.name(nominee)}`, `President ${g.name(pres)} · Chancellor ${g.name(nominee)}`), yes: tx('Ja! 贊成', 'Ja! (Yes)'), no: tx('Nein! 反對', 'Nein! (No)') });
      const ja = [...votes.values()].filter((v) => v === 'yes').length;
      g.board([voteBoard(g, votes, tx(`投票：${ja} 贊成 · ${living.length - ja} 反對`, `Votes: ${ja} Ja · ${living.length - ja} Nein`))]);
      lastVote = voteLines(g, votes, tx(`上次投票（總統 ${g.name(pres)}；總理 ${g.name(nominee)}）：`, `Last vote (President ${g.name(pres)}; Chancellor ${g.name(nominee)}):`));
      if (ja * 2 <= living.length) {
        tracker++;
        await g.say(tx(`政府被否決。選舉失敗 ${tracker} 次。`, `The government is rejected. Failed elections: ${tracker}.`));
        await g.wait(3);
        if (tracker >= 3) {
          const [top] = draw(1);
          enact(top);
          tracker = 0;
          lastPres = null;
          lastChan = null;
          await g.say(tx(`連續三次選舉失敗，自動通過最頂的法案：${POL[top].name.zh}。`, `Three failed elections: the top policy is enacted automatically: ${POL[top].name.en}.`));
          checkWin();
        }
        continue;
      }
      chan = nominee;
      lastPres = pres;
      lastChan = chan;
      tracker = 0;
      board();
      await g.say(tx(`政府通過！總統 ${g.name(pres)}，總理 ${g.name(chan)}。`, `Elected! President ${g.name(pres)}, Chancellor ${g.name(chan)}.`));
      if (fas >= 3 && chan === hitler) { winner = 'evil'; why = 'hitler'; break; }
      if (fas >= 3) await g.say(tx(`${g.name(chan)} 不是希特勒。`, `${g.name(chan)} is not Hitler.`));
      g.phase(tx('立法', 'Legislative session'));
      g.spotlight([pres, chan]);
      const hand = draw(3);
      const cardPanel = (id, cards, title, text, none = null) => pickPanel({ id, title, text, items: cards.map((c, i) => ({ id: `c${i}`, label: `${POL[c].emoji}`, sub: POL[c].name, group: 'c' })), rules: [{ group: 'c', count: 1 }], confirm: tx('確定', 'Confirm'), none });
      const pPanel = cardPanel('drop', hand, tx('🗑 棄掉一張法案', '🗑 Discard one policy'), tx('剩下兩張會交給總理。不可以給別人看。', 'The other two go to the Chancellor. Do not show anyone.'));
      const a1 = await collect(g, { seats: [pres], action: 'drop', sec: 90, panel: () => pPanel, say: tx('總統請在手機棄掉一張法案。', 'President, discard one policy on your phone.'), validate: (s, d) => (checkPick(pPanel, d.picked) ? Number(d.picked[0].slice(1)) : null) });
      const di = a1.get(pres) ?? 0;
      discard.push(hand[di]);
      const two = hand.filter((_, i) => i !== di);
      const veto = fas >= 5;
      const cPanel = cardPanel('pass', two, tx('📜 通過一張法案', '📜 Enact one policy'), veto ? tx('已解鎖否決權：可以要求否決兩張法案。', 'Veto is unlocked: you may ask to veto both.') : null, veto ? tx('✋ 要求否決', '✋ Request a veto') : null);
      const a2 = await collect(g, { seats: [chan], action: 'pass', sec: 90, panel: () => cPanel, say: tx('總理請在手機通過一張法案。', 'Chancellor, enact one policy on your phone.'), validate: (s, d) => { const grp = checkPick(cPanel, d.picked); return grp === 'none' ? 'veto' : grp ? Number(d.picked[0].slice(1)) : null; } });
      let pickI = a2.get(chan) ?? 0;
      if (pickI === 'veto') {
        const agree = await collect(g, { seats: [pres], action: 'veto', sec: 45, say: tx('總理要求否決。總統，同意嗎？', 'The Chancellor requests a veto. President, do you agree?'),
          panel: () => buttonsPanel('veto', tx('✋ 同意否決？', '✋ Agree to the veto?'), null, [okBtn('yes', tx('同意，兩張都棄掉', 'Yes, discard both'), 'primary'), okBtn('no', tx('不同意', 'No'))]), validate: (s, d) => d.choice || null });
        if (agree.get(pres) === 'yes') {
          discard.push(...two);
          tracker++;
          await g.say(tx(`否決成功，兩張法案都棄掉。選舉失敗 ${tracker} 次。`, `Vetoed. Both policies are discarded. Failed elections: ${tracker}.`));
          if (tracker >= 3) {
            const [top] = draw(1);
            enact(top);
            tracker = 0;
            lastPres = null;
            lastChan = null;
            board();
            await g.say(tx(`連續三次選舉失敗，自動通過最頂的法案：${POL[top].name.zh}。`, `Three failed elections: the top policy is enacted automatically: ${POL[top].name.en}.`));
            checkWin();
          }
          continue;
        }
        await g.say(tx('總統不同意，總理必須通過一張法案。', 'The President refuses; the Chancellor must enact one.'));
        const noVeto = cardPanel('pass', two, tx('📜 通過一張法案', '📜 Enact one policy'), null);
        const a3 = await collect(g, { seats: [chan], action: 'pass', sec: 60, panel: () => noVeto, validate: (s, d) => (checkPick(noVeto, d.picked) ? Number(d.picked[0].slice(1)) : null) });
        pickI = a3.get(chan) ?? 0;
      }
      const passed = two[pickI];
      discard.push(two[1 - pickI]);
      enact(passed);
      g.spotlight(null);
      board();
      await g.say(tx(`通過了一張${POL[passed].name.zh}。`, `A ${POL[passed].name.en} was enacted.`));
      checkWin();
      if (winner || passed !== 'F') continue;
      const power = pw[fas - 1];
      if (!power) continue;
      g.phase(tx('總統權力', 'Presidential power'));
      g.spotlight([pres]);
      const others = alive().filter((s) => s !== pres);
      if (power === 'peek') {
        refill(3);
        const top3 = deck.slice(0, 3).map((c) => POL[c].emoji).join(' ');
        g.note(pres, tx(`👁️ 牌堆頂三張：${top3}`, `👁️ Top three: ${top3}`));
        await collect(g, { seats: [pres], action: 'ok', sec: 30, say: tx('總統秘密查看牌堆頂三張法案。', 'The President secretly looks at the top three policies.'),
          panel: () => buttonsPanel('ok', tx('👁️ 牌堆頂三張', '👁️ The top three'), top3, [okBtn('ok', tx('看完了', 'Done'), 'primary')]), validate: () => true });
      } else if (power === 'investigate') {
        const [t] = await pickPlayers(g, pres, { count: 1, among: others.filter((s) => !investigated.has(s)), title: tx('🔍 調查誰的黨派？', "🔍 Investigate whose party?"), say: tx('總統請選擇調查一位玩家的黨派。', "President, choose a player to investigate.") });
        investigated.add(t);
        const ptxt = tx(`${g.name(t)} 是${party(t) === 'good' ? '🕊️ 自由黨' : '🦅 法西斯黨'}`, `${g.name(t)} is ${party(t) === 'good' ? '🕊️ Liberal' : '🦅 Fascist'}`);
        g.note(pres, ptxt);
        await collect(g, { seats: [pres], action: 'ok', sec: 30, panel: () => buttonsPanel('ok', tx('🔍 調查結果', '🔍 Result'), ptxt, [okBtn('ok', tx('知道了', 'Got it'), 'primary')]), validate: () => true });
        await g.say(tx(`總統調查了 ${g.name(t)}。`, `The President investigated ${g.name(t)}.`));
      } else if (power === 'special') {
        const [t] = await pickPlayers(g, pres, { count: 1, among: others, title: tx('🎖️ 指定下一任總統候選人', '🎖️ Choose the next presidential candidate'), say: tx('總統請指定下一任總統候選人。', 'President, choose the next presidential candidate.') });
        special = t;
        await g.say(tx(`特別選舉：下一任總統候選人是 ${g.name(t)}。`, `Special election: ${g.name(t)} is the next candidate.`));
      } else if (power === 'kill') {
        const [t] = await pickPlayers(g, pres, { count: 1, among: others, title: tx('💀 處決一位玩家', '💀 Execute a player'), say: tx('總統請選擇處決一位玩家。', 'President, choose a player to execute.') });
        out.push(t);
        g.setOut(out);
        if (t === hitler) { winner = 'good'; why = 'killed'; }
        await g.say(t === hitler ? tx(`${g.name(t)} 被處決……原來就是希特勒！自由黨勝利！`, `${g.name(t)} is executed... and was Hitler! The Liberals win!`) : tx(`${g.name(t)} 被處決。`, `${g.name(t)} is executed.`));
      }
      g.clearPanels();
    }
    if (!winner) winner = lib >= fas ? 'good' : 'evil';
    g.spotlight(null);
    lastVote = [];
    board();
    g.setResult(winner);
    teamOutcomes(g, party, winner);
    const whyText = { hitler: tx('（希特勒當選總理）', ' (Hitler was elected Chancellor)'), killed: tx('（希特勒被處決）', ' (Hitler was executed)') }[why] || tx('', '');
    g.reveal({
      rows: seats.map((s) => ({ seat: s, name: g.name(s), team: party(s), dead: out.includes(s), main: tx(`${R[role[s]].emoji} ${R[role[s]].name.zh}`, `${R[role[s]].emoji} ${R[role[s]].name.en}`) })),
      winner: winner === 'good' ? tx(`🕊️ 自由黨勝利！${whyText.zh}`, `🕊️ The Liberals win!${whyText.en}`) : tx(`🦅 法西斯勝利！${whyText.zh}`, `🦅 The Fascists win!${whyText.en}`),
      team: winner,
    });
  },
});
