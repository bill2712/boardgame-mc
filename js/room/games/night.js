// Werewolf and Mafia in a room. At night EVERY phone shows a choice (villagers pick a suspect
// just for fun), so nobody can tell who has a power from who is tapping.

import { tx, shuffle, pick } from '../../util.js';
import { WW_ROLES, resolveNight, checkWin, defaultRoles } from '../../games/werewolf.js';
import { mafiaWinner } from '../../games/mafia.js';
import { pickPanel, infoPanel, buttonsPanel, checkPick } from '../runtime.js';
import { engine, lookAtCards, discuss, takeTurns, vote, tally, collect, playerItems, seatOf, randomStart, teamOutcomes } from './common.js';

const MAFIA_ROLES = {
  killer: { name: tx('殺手', 'Mafia'), team: 'evil', emoji: '🔪', desc: tx('每晚和同伴一起殺一位玩家。', 'Each night, choose a victim with your partners.') },
  police: { name: tx('警察', 'Detective'), team: 'good', emoji: '👮', desc: tx('每晚查驗一位玩家是不是殺手。', 'Each night, check whether a player is Mafia.') },
  doctor: { name: tx('醫生', 'Doctor'), team: 'good', emoji: '🩺', desc: tx('每晚救一位玩家，被殺手選中也不會死。', 'Each night, protect one player from the Mafia.') },
  civilian: { name: tx('平民', 'Civilian'), team: 'good', emoji: '🙂', desc: tx('靠討論和投票找出殺手。', 'Find the Mafia by talking and voting.') },
};

async function nightGame(g, setup, cfg) {
  const R = cfg.roles;
  const seats = g.range();
  // Specials first, then fill with the plain role.
  const specials = Object.entries(setup.roles).flatMap(([id, k]) => Array(k || 0).fill(id));
  const cards = shuffle([...specials, ...Array(Math.max(0, g.n - specials.length)).fill(cfg.plain)]);
  const role = Object.fromEntries(seats.map((s, i) => [s, cards[i]]));
  const killers = seats.filter((s) => role[s] === cfg.killer);
  const has = (r) => seats.find((s) => role[s] === r) ?? null;
  const seer = has(cfg.seer);
  const guard = has(cfg.guard);
  const witch = cfg.witch ? has('witch') : null;
  const hunter = cfg.hunter ? has('hunter') : null;
  const idiot = cfg.idiot ? has('idiot') : null;
  const out = [];
  // Someone who left the room counts as out.
  const alive = () => seats.filter((s) => !out.includes(s) && !g.isGone(s));
  const isAlive = (s) => !out.includes(s) && !g.isGone(s);
  for (const s of seats) {
    const r = R[role[s]];
    const body = [r.desc];
    if (role[s] === cfg.killer && killers.length > 1) body.push(tx(`你的同伴：${g.names(killers.filter((x) => x !== s)).zh}`, `Your partners: ${g.names(killers.filter((x) => x !== s)).en}`));
    g.card(s, { emoji: r.emoji, title: r.name, team: r.team, body });
    if (body[1]) g.note(s, body[1]);
  }
  g.phase(tx('查看身份', 'Your role'));
  await lookAtCards(g, tx('每人查看自己的身份，看完按「我記住了」。', 'Check your role and tap "Got it".'));

  let antidote = !!witch;
  let poison = !!witch;
  let lastGuard = null;
  let idiotShown = false;
  let winner = null;
  const killedBy = {};
  const roleText = (s) => tx(`${R[role[s]].emoji} ${R[role[s]].name.zh}`, `${R[role[s]].emoji} ${R[role[s]].name.en}`);
  const win = () => cfg.win(seats.map((s) => ({ seat: s, role: role[s], alive: isAlive(s) })), setup.opts.win);
  const kill = (list, how) => {
    for (const s of list) { if (!out.includes(s)) { out.push(s); killedBy[s] = how; } }
    g.setOut(out);
  };
  const announce = (s) => (setup.opts.reveal ? tx(`${g.name(s)}（${roleText(s).zh}）`, `${g.name(s)} (${roleText(s).en})`) : tx(g.name(s), g.name(s)));
  const hunterShot = async (s) => {
    if (s !== hunter || killedBy[s] === 'poison') return;
    g.phase(tx('獵人開槍', 'The Hunter shoots'));
    const p = pickPanel({ id: 'shoot', title: tx('🏹 帶走一位玩家？', '🏹 Take someone with you?'), items: playerItems(g, alive()), rules: [{ group: 'p', count: 1 }], confirm: tx('開槍', 'Shoot'), none: tx('不開槍', 'Do not shoot') });
    const ans = await collect(g, { seats: [s], action: 'shoot', sec: 30, panel: () => p, say: tx(`${g.name(s)} 是獵人，可以開槍帶走一位玩家。`, `${g.name(s)} is the Hunter and may shoot someone.`),
      validate: (x, d) => { const grp = checkPick(p, d.picked); return grp === 'none' ? 'none' : grp ? seatOf(d.picked[0]) : null; } });
    const t = ans.get(s);
    if (t && t !== 'none') {
      kill([t], 'shot');
      await g.say(tx(`獵人帶走了 ${announce(t).zh}。`, `The Hunter shot ${announce(t).en}.`));
    }
  };

  for (let night = 1; !winner; night++) {
    g.setRound(night);
    // ---------- night ----------
    g.phase(tx(`第 ${night} 晚`, `Night ${night}`), { night: true });
    const living = alive();
    const killerPicks = new Map();
    let guarded = null;
    const kPanel = (s) => pickPanel({
      id: 'n', title: tx(`${R[cfg.killer].emoji} 今晚殺誰？`, `${R[cfg.killer].emoji} Who dies tonight?`),
      text: killers.length > 1 ? tx(`同伴的選擇：${[...killerPicks].filter(([k]) => k !== s).map(([k, t]) => `${g.name(k)} → ${t ? g.name(t) : '—'}`).join('、') || '未選'}`, `Partners: ${[...killerPicks].filter(([k]) => k !== s).map(([k, t]) => `${g.name(k)} → ${t ? g.name(t) : '—'}`).join(', ') || 'none yet'}`) : null,
      items: playerItems(g, living), rules: [{ group: 'p', count: 1 }], confirm: tx('確定', 'Confirm'), none: tx('今晚不殺人', 'No kill tonight'),
    });
    const seerPanel = () => pickPanel({ id: 'n', title: tx(`${R[cfg.seer].emoji} 查驗誰？`, `${R[cfg.seer].emoji} Check whom?`), items: playerItems(g, living.filter((x) => x !== seer)), rules: [{ group: 'p', count: 1 }], confirm: tx('查驗', 'Check') });
    const guardPanel = () => pickPanel({ id: 'n', title: tx(`${R[cfg.guard].emoji} 保護誰？`, `${R[cfg.guard].emoji} Protect whom?`),
      text: cfg.guard === 'guard' ? tx('不可以連續兩晚保護同一人。', 'Not the same player two nights in a row.') : setup.opts.selfSave ? null : tx('不可以保護自己。', 'You cannot protect yourself.'),
      items: playerItems(g, living.filter((x) => (cfg.guard === 'guard' ? x !== lastGuard : setup.opts.selfSave || x !== guard))), rules: [{ group: 'p', count: 1 }], confirm: tx('保護', 'Protect'), none: tx('今晚不保護', 'Protect nobody') });
    const funPanel = (s) => pickPanel({ id: 'n', title: tx('🤔 你懷疑誰？', '🤔 Who do you suspect?'), text: tx('（只是記錄你的想法，不會影響遊戲。）', '(Just a note for yourself; it does not affect the game.)'), items: playerItems(g, living.filter((x) => x !== s)), rules: [{ group: 'p', count: 1 }], confirm: tx('記下', 'Note it'), none: tx('跳過', 'Skip') });
    const panelFor = (s) => (role[s] === cfg.killer ? kPanel(s) : s === seer ? seerPanel() : s === guard ? guardPanel() : funPanel(s));
    await collect(g, {
      seats: living, action: 'n', sec: setup.opts.nightSec, label: tx('已行動', 'Acted'), timerLabel: tx('夜晚', 'Night'),
      say: tx('天黑請閉眼……不用真的閉眼，看著自己的手機，完成你的夜晚行動。', 'Night falls. Look only at your own phone and make your night move.'),
      panel: panelFor,
      validate: (s, d) => {
        const grp = checkPick(panelFor(s), d.picked);
        if (!grp) return null;
        const t = grp === 'none' ? null : seatOf(d.picked[0]);
        if (role[s] === cfg.killer) {
          killerPicks.set(s, t);
          for (const k of killers) if (k !== s && isAlive(k) && !killerPicks.has(k)) g.panel(k, kPanel(k)); // partners see the pick live
          return { kill: t };
        }
        if (s === seer && t) {
          const evil = R[role[t]].team === 'evil';
          const res = tx(`${g.name(t)} 是${evil ? '壞人 👎' : '好人 👍'}`, `${g.name(t)} is ${evil ? 'evil 👎' : 'good 👍'}`);
          g.note(s, tx(`第 ${night} 晚：${res.zh}`, `Night ${night}: ${res.en}`));
          return { res };
        }
        if (s === guard) { guarded = t; return 'g'; }
        return 'x';
      },
      done: (s, v) => (v?.res ? infoPanel(tx('🔮 查驗結果', '🔮 Result'), v.res, 'done')
        : v && typeof v === 'object' && 'kill' in v ? infoPanel(tx('🔪 已選擇', '🔪 Chosen'), v.kill ? tx(`你選了 ${g.name(v.kill)}。同伴票數最多的人會死。`, `You chose ${g.name(v.kill)}. The most-picked player dies.`) : tx('你選擇今晚不殺人。', 'You chose no kill.'), 'done')
          : infoPanel(tx('✅ 已完成', '✅ Done'), tx('等待天亮。', 'Wait for dawn.'), 'done')),
    });
    // Killers who did not finish: use what they picked.
    const kp = killers.filter(isAlive).map((k) => killerPicks.get(k)).filter((t) => t != null);
    let target = null;
    if (kp.length) {
      const count = {};
      for (const t of kp) count[t] = (count[t] || 0) + 1;
      const max = Math.max(...Object.values(count));
      target = Number(pick(Object.keys(count).filter((t) => count[t] === max)));
    }
    let saved = false;
    let poisoned = null;
    if (witch) {
      // The witch step always runs while the witch is in the game, so its length does not reveal
      // whether the witch is alive or has potions left.
      await g.say(tx('女巫請看手機。', 'Witch, check your phone.'), { after: 0.3 });
      let asked = false;
      if (isAlive(witch) && (antidote || poison)) {
        const canSave = antidote && target != null && (setup.opts.selfSave || target !== witch);
        const news = target == null ? tx('今晚沒有人被殺。', 'Nobody was attacked tonight.')
          : target === witch ? tx('今晚你被殺。', 'You were attacked tonight.')
            : tx(`今晚 ${g.name(target)} 被殺。`, `${g.name(target)} was attacked tonight.`);
        if (canSave) {
          asked = true;
          const a = await collect(g, { seats: [witch], action: 'save', sec: setup.opts.nightSec,
            panel: () => buttonsPanel('save', tx('🧪 解藥', '🧪 Healing potion'), tx(`${news.zh}要用解藥救嗎？`, `${news.en} Use the healing potion?`), [{ id: 'yes', label: tx('💚 救', '💚 Save'), style: 'primary' }, { id: 'no', label: tx('不救', 'No') }]),
            validate: (s, d) => d.choice || null });
          if (a.get(witch) === 'yes') { saved = true; antidote = false; }
        }
        if (poison && !saved) {
          asked = true;
          const why = antidote && target === witch && !setup.opts.selfSave ? tx(`${news.zh}女巫不可以救自己。`, `${news.en} The witch cannot save themselves.`) : news;
          const p = pickPanel({ id: 'poison', title: tx('☠️ 毒藥：毒誰？', '☠️ Poison: whom?'), text: canSave ? null : why, items: playerItems(g, alive().filter((x) => x !== witch)), rules: [{ group: 'p', count: 1 }], confirm: tx('下毒', 'Poison'), none: tx('不用毒藥', 'Do not poison') });
          const a = await collect(g, { seats: [witch], action: 'poison', sec: setup.opts.nightSec, panel: () => p, validate: (s, d) => { const grp = checkPick(p, d.picked); return grp === 'none' ? 'none' : grp ? seatOf(d.picked[0]) : null; } });
          const t = a.get(witch);
          if (t && t !== 'none') { poisoned = t; poison = false; }
        }
        if (!asked) g.panel(witch, infoPanel(tx('🧪 女巫', '🧪 Witch'), [news, tx('你今晚沒有可用的藥。', 'You have no potion to use tonight.')]));
      }
      if (!asked) { await g.wait(7); g.clearPanels(); }
    }
    if (cfg.guard === 'guard') lastGuard = guarded;
    const dead = resolveNight({ wolfTarget: target, guardTarget: guarded, saved, poisonTarget: poisoned }).sort((a, b) => a - b); // seat order, so the order says nothing about who was poisoned
    for (const s of dead) { out.push(s); killedBy[s] = s === poisoned ? 'poison' : 'night'; }
    g.setOut(out);

    // ---------- day ----------
    g.phase(tx(`第 ${night} 天`, `Day ${night}`));
    await g.say(dead.length ? tx(`天亮了。昨晚死亡的是：${g.names(dead).zh}${setup.opts.reveal ? `（${dead.map((s) => roleText(s).zh).join('、')}）` : ''}。`, `Morning. Last night ${g.names(dead).en} died${setup.opts.reveal ? ` (${dead.map((s) => roleText(s).en).join(', ')})` : ''}.`) : tx('天亮了。昨晚是平安夜，沒有人死亡。', 'Morning. Nobody died last night.'));
    for (const s of dead) await hunterShot(s);
    winner = win();
    if (winner) break;
    g.phase(tx(`第 ${night} 天 · 發言`, `Day ${night}: talk`));
    if (setup.opts.speak) await takeTurns(g, randomStart(alive()), setup.opts.speak, { label: tx('發言', 'Speaking') });
    else await discuss(g, setup.opts.talk * 60, tx('自由討論，找出壞人。', 'Discuss and find the bad guys.'));
    g.phase(tx(`第 ${night} 天 · 投票`, `Day ${night}: vote`));
    const voters = alive().filter((s) => !(s === idiot && idiotShown));
    const votes = await vote(g, { voters, candidates: alive(), text: tx('投票放逐一位玩家。', 'Vote to banish a player.'), skip: tx('棄權', 'Abstain') });
    const { top, count } = tally(votes, alive());
    g.board({ kind: 'list', title: tx('投票結果', 'Votes'), rows: alive().filter((s) => count[s]).sort((a, b) => count[b] - count[a]).map((s) => ({ name: g.name(s), text: [...votes].filter(([, t]) => t === s).map(([v]) => g.name(v)).join('、'), mark: `🗳️ ${count[s]}` })), empty: tx('沒有人投票。', 'Nobody voted.') });
    if (top.length !== 1) {
      await g.say(tx('平票，今天沒有人被放逐。', 'A tie: nobody is banished today.'));
    } else {
      const s = top[0];
      if (s === idiot && !idiotShown) {
        idiotShown = true;
        await g.say(tx(`${g.name(s)} 翻牌：是白痴！免於出局，但之後不能投票。`, `${g.name(s)} reveals: the Idiot! They survive but can no longer vote.`));
      } else {
        kill([s], 'vote');
        await g.say(tx(`${announce(s).zh} 被放逐。`, `${announce(s).en} is banished.`));
        await hunterShot(s);
      }
    }
    g.board(null);
    winner = win();
  }
  g.setRound(null);
  g.setResult(winner);
  teamOutcomes(g, (s) => R[role[s]].team, winner);
  g.reveal({
    rows: seats.map((s) => ({ seat: s, name: g.name(s), team: R[role[s]].team, dead: out.includes(s), main: roleText(s) })),
    winner: winner === 'good' ? tx('😇 好人勝利！', '😇 The good side wins!') : tx(`${R[cfg.killer].emoji} ${cfg.evilWin.zh}`, `${R[cfg.killer].emoji} ${cfg.evilWin.en}`),
    team: winner,
  });
  await g.say(winner === 'good' ? tx('好人勝利！', 'The good side wins!') : cfg.evilWin);
}

const commonOpts = [
  { id: 'nightSec', label: tx('夜晚行動時間', 'Night action time'), min: 15, max: 60, step: 5, unit: 'sec', default: 30 },
  { id: 'speak', label: tx('每人發言時間（0 = 自由討論）', 'Speech per player (0 = free talk)'), min: 0, max: 120, step: 15, unit: 'sec', default: 0 },
  { id: 'talk', label: tx('自由討論時間', 'Free discussion time'), min: 1, max: 15, step: 1, unit: 'min', default: 4, showIf: (s) => !s.opts.speak },
  { id: 'reveal', type: 'toggle', label: tx('死亡時公開身份', 'Reveal roles on death'), default: false },
];

export const werewolf = engine({
  id: 'werewolf', min: 6, max: 20,
  roles: ['wolf', 'seer', 'witch', 'hunter', 'guard', 'idiot'].map((id) => ({ id, ...WW_ROLES[id], max: id === 'wolf' ? 6 : 1 })),
  options: [
    { id: 'win', type: 'select', label: tx('勝利條件', 'Win condition'), default: 'side', choices: [
      { value: 'side', label: tx('屠邊（殺光神職或村民）', 'Kill a side (all powers or all villagers)') },
      { value: 'all', label: tx('屠城（殺光所有好人）', 'Kill everyone good') }] },
    { id: 'selfSave', type: 'toggle', label: tx('女巫可以自救', 'Witch may save herself'), default: false },
    ...commonOpts,
  ],
  defaults: (n) => defaultRoles(Math.max(6, n)),
  extraCheck(setup, n, errors, warnings) {
    const sp = Object.values(setup.roles).reduce((a, b) => a + (b || 0), 0);
    if (!setup.roles.wolf) errors.push(tx('至少要有 1 隻狼人。', 'Needs at least one werewolf.'));
    if (sp > n) errors.push(tx(`角色太多：${sp} 個特殊角色，但只有 ${n} 位玩家。`, `Too many roles: ${sp} for ${n} players.`));
    if (setup.roles.wolf * 2 >= n) warnings.push(tx('狼人太多，好人很難贏。', 'Too many werewolves for good to win.'));
    if (setup.opts.win === 'side' && sp === n) warnings.push(tx('沒有村民，「屠邊」只看神職。', 'No villagers: "kill a side" only counts the powers.'));
  },
  summary: (s, n) => tx(`${n} 位玩家 · 狼人 ${s.roles.wolf || 0} · 村民 ${Math.max(0, n - Object.values(s.roles).reduce((a, b) => a + (b || 0), 0))}`, `${n} players · ${s.roles.wolf || 0} werewolves · ${Math.max(0, n - Object.values(s.roles).reduce((a, b) => a + (b || 0), 0))} villagers`),
  run: (g, setup) => nightGame(g, setup, { roles: WW_ROLES, plain: 'villager', killer: 'wolf', evilWin: tx('狼人勝利！', 'The werewolves win!'), seer: 'seer', guard: 'guard', witch: true, hunter: true, idiot: true, win: checkWin }),
});

export const mafia = engine({
  id: 'mafia', min: 5, max: 20,
  roles: ['killer', 'police', 'doctor'].map((id) => ({ id, ...MAFIA_ROLES[id], max: id === 'killer' ? 6 : 1 })),
  options: [
    { id: 'selfSave', type: 'toggle', label: tx('醫生可以救自己', 'Doctor may protect themselves'), default: true },
    ...commonOpts,
  ],
  defaults: (n) => ({ killer: n <= 6 ? 1 : n <= 10 ? 2 : n <= 14 ? 3 : 4, police: 1, doctor: n >= 6 ? 1 : 0 }),
  extraCheck(setup, n, errors, warnings) {
    const sp = Object.values(setup.roles).reduce((a, b) => a + (b || 0), 0);
    if (!setup.roles.killer) errors.push(tx('至少要有 1 個殺手。', 'Needs at least one Mafia.'));
    if (sp > n) errors.push(tx(`角色太多：${sp} 個特殊角色，但只有 ${n} 位玩家。`, `Too many roles: ${sp} for ${n} players.`));
    if (setup.roles.killer * 2 >= n) warnings.push(tx('殺手太多，好人很難贏。', 'Too many Mafia for the town to win.'));
  },
  summary: (s, n) => tx(`${n} 位玩家 · 殺手 ${s.roles.killer || 0}`, `${n} players · ${s.roles.killer || 0} Mafia`),
  run: (g, setup) => nightGame(g, setup, { roles: MAFIA_ROLES, plain: 'civilian', killer: 'killer', evilWin: tx('殺手勝利！', 'The Mafia win!'), seer: 'police', guard: 'doctor', witch: false, hunter: false, idiot: false, win: (players) => mafiaWinner(players) }),
});
