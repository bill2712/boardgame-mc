// One Night Ultimate Werewolf in a room: every player uses their own phone.
// Cards are dealt by the host phone; each role acts on its own phone at night.

import { tx, shuffle, pick } from '../../util.js';
import { ROLES, BY_ID, onuwWinner, defaultRoles, ONUW_LINES } from '../../games/one-night.js';
import { pickPanel, infoPanel, checkPick } from '../runtime.js';
import { lookAtCards, discuss, vote, tally, playerItems, seatOf } from './common.js';

const ORDER = ['werewolf', 'minion', 'mason', 'seer', 'robber', 'troublemaker', 'drunk', 'insomniac'];
const CENTER = [tx('左', 'left'), tx('中', 'middle'), tx('右', 'right')];
const nameOf = (id) => tx(`${BY_ID[id].emoji} ${BY_ID[id].name.zh}`, `${BY_ID[id].emoji} ${BY_ID[id].name.en}`);
const centerItems = () => [0, 1, 2].map((i) => ({ id: `c${i}`, label: '🂠', sub: CENTER[i], group: 'c' }));

/** Did this seat win? role = final card, dead = did this seat die. */
export function onuwPersonal(role, why, dead) {
  const team = BY_ID[role].team;
  switch (why) {
    case 'wolfDied': return team === 'good';
    case 'wolfAndTanner': return team === 'good' || (role === 'tanner' && dead);
    case 'tanner': return role === 'tanner' && dead;
    case 'wolvesLive': return role === 'werewolf' || role === 'minion';
    case 'noWolvesNoDeath': return team === 'good';
    case 'minion': return role === 'minion';
    default: return false;
  }
}

export default {
  id: 'one-night',
  min: 3,
  max: 10,
  roles: ROLES.filter((r) => r.id !== 'doppelganger'),
  options: [
    { id: 'nightSec', label: tx('每個角色行動時間', 'Time for each role'), min: 8, max: 30, step: 1, unit: 'sec', default: 15 },
    { id: 'talk', label: tx('白天討論時間', 'Discussion time'), min: 1, max: 15, step: 1, unit: 'min', default: 5 },
  ],
  defaults(n) {
    const roles = defaultRoles(Math.max(3, n));
    roles.doppelganger = 0;
    return roles;
  },
  deck(setup) { return this.roles.flatMap((r) => Array(setup.roles[r.id] || 0).fill(r.id)); },
  check(setup, n) {
    const total = this.deck(setup).length;
    const errors = [];
    const warnings = [];
    if (n < this.min) errors.push(tx(`最少要 ${this.min} 位玩家（現在 ${n} 位）。`, `Needs at least ${this.min} players (now ${n}).`));
    if (n > this.max) errors.push(tx(`最多 ${this.max} 位玩家（現在 ${n} 位）。`, `At most ${this.max} players (now ${n}).`));
    if (total !== n + 3) errors.push(tx(`卡牌總數要等於玩家人數 + 3（現在 ${total} 張，需要 ${n + 3} 張）。`, `Total cards must be players + 3 (now ${total}, need ${n + 3}).`));
    if (setup.roles.mason === 1) warnings.push(tx('守夜人通常兩張一起使用。', 'Masons are normally used as a pair.'));
    if (!setup.roles.werewolf) warnings.push(tx('沒有狼人卡。', 'No Werewolf cards.'));
    return { errors, warnings, summary: tx(`${n} 位玩家 · ${n + 3} 張卡（中間 3 張）`, `${n} players · ${n + 3} cards (3 in the center)`) };
  },

  async run(g, setup) {
    const n = g.n;
    const seats = g.range();
    const deck = this.deck(setup);
    const has = (id) => deck.includes(id);
    const cards = shuffle(deck);       // 0..n-1 = seats 1..n, n..n+2 = center
    const start = cards.slice();
    const log = [];
    const who = (s) => g.name(s);
    const holders = (id) => seats.filter((s) => start[s - 1] === id);
    const others = (me) => seats.filter((s) => s !== me);

    for (const s of seats) {
      const id = start[s - 1];
      g.card(s, {
        emoji: BY_ID[id].emoji, title: BY_ID[id].name, team: BY_ID[id].team,
        body: [BY_ID[id].desc, tx('卡牌晚上可能會被交換，最後以天亮時你手上的卡為準。', 'Cards may be swapped at night; your final role is the card you hold at dawn.')],
      });
    }

    g.phase(tx('查看身份', 'Your card'));
    await lookAtCards(g, tx('每部手機已經派了一張身份卡，中間三張由房主手機保管。請偷偷查看自己的卡，記住後按「我記住了」。',
      'Every phone has been dealt a card; the three center cards stay on the host phone. Look at your card secretly and tap "Got it".'));

    // ---------- night ----------
    const order = ORDER.filter(has);
    const steps = order.map((id) => ({ id, icon: BY_ID[id].emoji, label: BY_ID[id].name }));
    g.phase(tx('夜晚', 'Night'), { night: true });
    g.track(steps, null);
    await g.say(tx('天黑了，所有人請閉上眼睛。叫到你的角色時，睜開眼睛看自己的手機，做完再閉上眼睛。',
      'Night falls. Everyone, close your eyes. When your role is called, open your eyes and use your own phone, then close them again.'));
    await g.wait(2);

    const panels = {
      werewolf(me) {
        const wolves = holders('werewolf');
        if (wolves.length >= 2) {
          const mates = wolves.filter((x) => x !== me);
          const line = tx(`狼人同伴：${g.names(mates).zh}`, `Your fellow werewolves: ${g.names(mates).en}`);
          g.note(me, line);
          return infoPanel(tx('🐺 狼人', '🐺 Werewolf'), line);
        }
        return pickPanel({
          id: 'act', title: tx('🐺 你是唯一的狼人', '🐺 You are the only werewolf'),
          text: tx('可以查看中間一張卡。', 'You may look at one center card.'),
          items: centerItems(), rules: [{ group: 'c', count: 1 }],
        });
      },
      minion(me) {
        const wolves = holders('werewolf');
        const line = wolves.length ? tx(`狼人是：${g.names(wolves).zh}`, `The werewolves are: ${g.names(wolves).en}`) : tx('沒有玩家拿著狼人卡。', 'No player has a Werewolf card.');
        g.note(me, line);
        return infoPanel(tx('😈 爪牙', '😈 Minion'), line);
      },
      mason(me) {
        const mates = holders('mason').filter((x) => x !== me);
        const inDeck = deck.filter((id) => id === 'mason').length;
        const line = mates.length ? tx(`另一位守夜人：${g.names(mates).zh}`, `The other Mason: ${g.names(mates).en}`)
          : inDeck > 1 ? tx('只有你一位守夜人，另一張在中間。', 'You are the only Mason; the other card is in the center.')
          : tx('這局只有你一位守夜人。', 'You are the only Mason in this game.');
        g.note(me, line);
        return infoPanel(tx('🤝 守夜人', '🤝 Mason'), line);
      },
      seer(me) {
        return pickPanel({
          id: 'act', title: tx('🔮 預言家', '🔮 Seer'),
          text: tx('查看一位玩家的卡，或者中間兩張卡。', "Look at one player's card, or two center cards."),
          items: [...playerItems(g, others(me)), ...centerItems()], rules: [{ group: 'p', count: 1 }, { group: 'c', count: 2 }],
        });
      },
      robber(me) {
        return pickPanel({
          id: 'act', title: tx('🦹 強盜', '🦹 Robber'),
          text: tx('選一位玩家交換卡，然後會看到你的新卡。也可以不交換。', 'Pick a player to swap cards with; you will see your new card. Or do nothing.'),
          items: playerItems(g, others(me)), rules: [{ group: 'p', count: 1 }], none: tx('不交換', 'Do nothing'),
        });
      },
      troublemaker(me) {
        return pickPanel({
          id: 'act', title: tx('😜 搗蛋鬼', '😜 Troublemaker'),
          text: tx('選兩位其他玩家，交換他們的卡（你不會看到卡）。也可以不交換。', 'Pick two other players to swap their cards (you will not see them). Or do nothing.'),
          items: playerItems(g, others(me)), rules: [{ group: 'p', count: 2 }], none: tx('不交換', 'Do nothing'), confirm: tx('交換', 'Swap'),
        });
      },
      drunk() {
        return pickPanel({
          id: 'act', title: tx('🍺 酒鬼', '🍺 Drunk'),
          text: tx('一定要選一張中間的卡和你交換。你不會看到新卡。', 'You must pick a center card to swap with yours. You will not see it.'),
          items: centerItems(), rules: [{ group: 'c', count: 1 }],
        });
      },
      insomniac(me) {
        const line = tx(`你現在的卡：${nameOf(cards[me - 1]).zh}`, `Your card now: ${nameOf(cards[me - 1]).en}`);
        g.note(me, line);
        return infoPanel(tx('🦉 失眠者', '🦉 Insomniac'), line);
      },
    };

    // What happens when a role taps. Returns the result line shown to that player.
    const act = {
      werewolf(me, ids) {
        const i = Number(ids[0].slice(1));
        log.push(tx(`狼人 ${who(me)} 查看了中間${CENTER[i].zh}邊的卡：${nameOf(cards[n + i]).zh}`, `The lone werewolf ${who(me)} looked at the ${CENTER[i].en} center card: ${nameOf(cards[n + i]).en}`));
        return tx(`中間${CENTER[i].zh}邊的卡：${nameOf(cards[n + i]).zh}`, `The ${CENTER[i].en} center card: ${nameOf(cards[n + i]).en}`);
      },
      seer(me, ids) {
        if (ids[0][0] === 'p') {
          const x = seatOf(ids[0]);
          log.push(tx(`預言家 ${who(me)} 查看了 ${who(x)} 的卡：${nameOf(cards[x - 1]).zh}`, `The Seer ${who(me)} looked at ${who(x)}'s card: ${nameOf(cards[x - 1]).en}`));
          return tx(`${who(x)} 的卡：${nameOf(cards[x - 1]).zh}`, `${who(x)}'s card: ${nameOf(cards[x - 1]).en}`);
        }
        const [a, b] = ids.map((x) => Number(x.slice(1))).sort();
        const zh = `中間${CENTER[a].zh}邊：${nameOf(cards[n + a]).zh}；${CENTER[b].zh}邊：${nameOf(cards[n + b]).zh}`;
        const en = `Center ${CENTER[a].en}: ${nameOf(cards[n + a]).en}; ${CENTER[b].en}: ${nameOf(cards[n + b]).en}`;
        log.push(tx(`預言家 ${who(me)} 查看了中間兩張卡（${zh}）`, `The Seer ${who(me)} looked at two center cards (${en})`));
        return tx(zh, en);
      },
      robber(me, ids) {
        if (!ids.length) return tx('你沒有交換。', 'You did not swap.');
        const x = seatOf(ids[0]);
        [cards[me - 1], cards[x - 1]] = [cards[x - 1], cards[me - 1]];
        log.push(tx(`強盜 ${who(me)} 和 ${who(x)} 交換了卡，拿到${nameOf(cards[me - 1]).zh}`, `The Robber ${who(me)} swapped with ${who(x)} and took ${nameOf(cards[me - 1]).en}`));
        return tx(`你和 ${who(x)} 交換了卡。你現在是：${nameOf(cards[me - 1]).zh}`, `You swapped with ${who(x)}. You are now: ${nameOf(cards[me - 1]).en}`);
      },
      troublemaker(me, ids) {
        if (!ids.length) return tx('你沒有交換。', 'You did not swap.');
        const [a, c] = ids.map(seatOf);
        [cards[a - 1], cards[c - 1]] = [cards[c - 1], cards[a - 1]];
        log.push(tx(`搗蛋鬼 ${who(me)} 交換了 ${who(a)} 和 ${who(c)} 的卡`, `The Troublemaker ${who(me)} swapped ${who(a)} and ${who(c)}`));
        return tx(`你交換了 ${who(a)} 和 ${who(c)} 的卡。`, `You swapped the cards of ${who(a)} and ${who(c)}.`);
      },
      drunk(me, ids) {
        const i = Number(ids[0].slice(1));
        [cards[me - 1], cards[n + i]] = [cards[n + i], cards[me - 1]];
        log.push(tx(`酒鬼 ${who(me)} 和中間${CENTER[i].zh}邊的卡交換，變成${nameOf(cards[me - 1]).zh}`, `The Drunk ${who(me)} swapped with the ${CENTER[i].en} center card and became ${nameOf(cards[me - 1]).en}`));
        return tx(`你和中間${CENTER[i].zh}邊的卡交換了。你不知道自己現在是什麼角色。`, `You swapped with the ${CENTER[i].en} center card. You do not know what you are now.`);
      },
    };

    const sec = setup.opts.nightSec;
    for (const id of order) {
      const actors = holders(id);
      const done = new Set();
      const role = BY_ID[id];
      g.phase(tx(`夜晚 · ${role.name.zh}`, `Night · ${role.name.en}`), { night: true });
      g.track(steps, id);
      for (const s of actors) g.panel(s, panels[id](s));
      g.handle((seat, a, data) => {
        if (a !== 'act' || !actors.includes(seat) || done.has(seat) || !act[id]) return;
        const panel = g.priv.get(seat).panel;
        if (!checkPick(panel, data.picked)) return;
        done.add(seat);
        const line = act[id](seat, data.picked);
        g.note(seat, line);
        g.panel(seat, infoPanel(panel.title, [line, tx('記住後閉上眼睛。', 'Remember it and close your eyes.')], 'done'));
      });
      await g.say(tx(`${role.name.zh}請睜開眼睛，看你的手機。`, `${role.name.en}, open your eyes and look at your phone.`));
      // Every step lasts the same time whether or not anyone holds the card, so timing gives nothing away.
      await g.timer(sec, { label: role.name });
      g.handle(null);
      if (id === 'drunk') {
        for (const s of actors) {
          if (done.has(s)) continue;
          const line = act.drunk(s, [pick(['c0', 'c1', 'c2'])]);
          g.note(s, tx(`（時間到，手機替你選了）${line.zh}`, `(Time was up, so the phone picked for you) ${line.en}`));
        }
      }
      for (const s of actors) g.panel(s, null);
      await g.say(tx(`${role.name.zh}請閉上眼睛。`, `${role.name.en}, close your eyes.`), { after: 0.8 });
    }

    // ---------- day ----------
    g.track(null);
    g.phase(tx('白天', 'Day'));
    await discuss(g, setup.opts.talk * 60, tx('天亮了！所有人請睜開眼睛，開始討論誰是狼人。', 'Wake up, everyone! Discuss who the werewolves are.'));

    g.phase(tx('投票', 'Vote'));
    const votes = await vote(g, { text: tx('投票時間！請在手機選擇你要投的玩家。', 'Time to vote! Pick a player on your phone.') });

    // ---------- result ----------
    g.phase(tx('結算', 'Result'));
    const { count, max, top } = tally(votes, seats);
    const dead = max >= 2 ? [...top] : [];
    // A dead Hunter takes the player they voted for.
    for (const s of [...dead]) {
      if (cards[s - 1] === 'hunter' && votes.has(s) && !dead.includes(votes.get(s))) dead.push(votes.get(s));
    }
    const final = cards.slice(0, n);
    const { winner, why } = onuwWinner(final, dead);
    if (winner) g.setResult(winner);
    for (const s of seats) {
      const won = onuwPersonal(final[s - 1], why, dead.includes(s));
      g.outcome(s, won ? 'win' : 'lose');
    }

    g.reveal({
      rows: seats.map((s) => ({
        seat: s, name: who(s), team: BY_ID[final[s - 1]].team, dead: dead.includes(s), top: top.includes(s) && max >= 2,
        main: nameOf(final[s - 1]),
        from: start[s - 1] !== final[s - 1] ? nameOf(start[s - 1]) : null,
        votes: count[s],
        votedFor: votes.has(s) ? who(votes.get(s)) : null,
      })),
      center: [0, 1, 2].map((i) => nameOf(cards[n + i])),
      log,
      winner: ONUW_LINES[why],
      team: winner,
    });

    const hunterShot = dead.filter((s) => !top.includes(s) || max < 2);
    await g.say(dead.length
      ? tx(`公開所有卡牌！${g.names(dead).zh}死亡。`, `All cards revealed! ${g.names(dead).en} died.`)
      : tx('公開所有卡牌！沒有人得到兩票或以上，今晚沒有人死亡。', 'All cards revealed! Nobody got two or more votes, so nobody dies.'));
    if (hunterShot.length) await g.say(tx(`獵人死了，獵人投票的${g.names(hunterShot).zh}也一起死亡。`, `The Hunter died and took ${g.names(hunterShot).en} too.`));
    await g.say(ONUW_LINES[why]);
  },
};
