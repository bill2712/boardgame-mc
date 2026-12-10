import { tx, shuffle, ucfirst } from '../util.js';
import { nightTrack, pickSeats } from './night-ui.js';

const ROLES = [
  { id: 'doppelganger', emoji: '👻', name: tx('化身幽靈', 'Doppelgänger'), team: 'neutral', max: 1, desc: tx('查看一位玩家的卡並變成該角色。', 'Looks at another card and becomes that role.') },
  { id: 'werewolf', emoji: '🐺', name: tx('狼人', 'Werewolf'), team: 'evil', max: 2, desc: tx('互相確認；只有一隻狼人時可以看中間一張卡。', 'See each other; a lone wolf may view one center card.') },
  { id: 'minion', emoji: '😈', name: tx('爪牙', 'Minion'), team: 'evil', max: 1, desc: tx('知道誰是狼人，幫狼人獲勝。', 'Knows the werewolves and helps them win.') },
  { id: 'mason', emoji: '🤝', name: tx('守夜人', 'Mason'), team: 'good', max: 2, desc: tx('兩位守夜人互相確認。', 'The two Masons see each other.') },
  { id: 'seer', emoji: '🔮', name: tx('預言家', 'Seer'), team: 'good', max: 1, desc: tx('查看一位玩家的卡，或中間兩張卡。', "Views one player's card or two center cards.") },
  { id: 'robber', emoji: '🦹', name: tx('強盜', 'Robber'), team: 'good', max: 1, desc: tx('和一位玩家交換卡，然後查看新卡。', 'Swaps with another player and views the new card.') },
  { id: 'troublemaker', emoji: '😜', name: tx('搗蛋鬼', 'Troublemaker'), team: 'good', max: 1, desc: tx('交換另外兩位玩家的卡（不可查看）。', "Swaps two other players' cards without looking.") },
  { id: 'drunk', emoji: '🍺', name: tx('酒鬼', 'Drunk'), team: 'good', max: 1, desc: tx('和中間一張卡交換，不可查看。', 'Swaps with a center card without looking.') },
  { id: 'insomniac', emoji: '🦉', name: tx('失眠者', 'Insomniac'), team: 'good', max: 1, desc: tx('最後查看自己的卡。', 'Looks at their own card at the end of the night.') },
  { id: 'villager', emoji: '🧑‍🌾', name: tx('村民', 'Villager'), team: 'good', max: 3, desc: tx('沒有特殊能力。', 'No special ability.') },
  { id: 'hunter', emoji: '🏹', name: tx('獵人', 'Hunter'), team: 'good', max: 1, desc: tx('如果你被投死，你指著的玩家也會死。', 'If you die, the player you voted for dies too.') },
  { id: 'tanner', emoji: '🧵', name: tx('皮匠', 'Tanner'), team: 'neutral', max: 1, desc: tx('想死：被投死就獨贏。', 'Hates his job: wins only if he dies.') },
];

const BY_ID = Object.fromEntries(ROLES.map((r) => [r.id, r]));

/**
 * Who wins, from the cards players hold at the end and the seats that died.
 * final: role id per seat (index 0 = seat 1). dead: seat numbers.
 * Returns { winner: 'good' | 'evil' | 'neutral' | null, why } following the official rules.
 */
export function onuwWinner(final, dead) {
  const deadRoles = dead.map((n) => final[n - 1]);
  const wolvesInPlay = final.includes('werewolf');
  if (deadRoles.includes('werewolf')) {
    return { winner: 'good', why: deadRoles.includes('tanner') ? 'wolfAndTanner' : 'wolfDied' };
  }
  if (deadRoles.includes('tanner')) return { winner: 'neutral', why: 'tanner' };
  if (wolvesInPlay) return { winner: 'evil', why: 'wolvesLive' };
  // No werewolf among the players.
  if (!dead.length) return { winner: 'good', why: 'noWolvesNoDeath' };
  if (final.includes('minion') && !deadRoles.includes('minion')) return { winner: 'evil', why: 'minion' };
  return { winner: null, why: 'nobody' };
}

// Order in which extra cards are added for bigger groups.
const ADD_ORDER = ['villager', 'insomniac', 'drunk', 'minion', 'mason', 'mason', 'tanner', 'hunter', 'villager', 'villager', 'doppelganger'];

export function defaultRoles(n) {
  const roles = Object.fromEntries(ROLES.map((r) => [r.id, 0]));
  roles.werewolf = 2; roles.seer = 1; roles.robber = 1; roles.troublemaker = 1;
  let total = 5;
  for (const id of ADD_ORDER) {
    if (total >= n + 3) break;
    roles[id]++;
    total++;
  }
  return roles;
}

export default {
  id: 'one-night',
  emoji: '🌕',
  name: tx('一夜終極狼人', 'One Night Ultimate Werewolf'),
  tagline: tx('只有一晚！夜晚換卡，十分鐘決勝負', 'One night, swapped cards, ten minutes to find the wolf'),
  players: { min: 3, max: 10, default: 6 },
  time: '10',
  rules: {
    zh: [
      '卡牌數量 = 玩家人數 + 3：每人一張，中間放三張。',
      '夜晚各角色按次序醒來行動，卡牌可能被交換，你最後的身份以面前的卡為準。',
      '天亮後討論，時間到所有人同時指向一位玩家，最高票（至少 2 票）的玩家死亡。',
      '死者之中有狼人，村民陣營勝；沒有狼人死，狼人陣營勝；皮匠死則皮匠獨贏。',
    ],
    en: [
      'Use player count + 3 cards: one for each player and three in the center.',
      'At night roles wake in order. Cards may get swapped, and your final role is the card in front of you.',
      'At dawn, discuss. When time is up everyone points at once; the player with the most votes (at least 2) dies.',
      'If a Werewolf dies, the village wins. If no Werewolf dies, the werewolves win. If the Tanner dies, the Tanner wins.',
    ],
  },
  roles: ROLES,
  options: [
    { id: 'talk', type: 'number', label: tx('白天討論時間', 'Discussion time'), min: 1, max: 15, step: 1, unit: 'min', default: 5 },
    { id: 'nightSec', type: 'number', label: tx('每個角色行動時間', 'Time for each role'), min: 4, max: 20, step: 1, unit: 'sec', default: 8 },
    { id: 'digital', type: 'toggle', label: tx('電子卡牌（不需要實體卡，晚上在手機上行動）', 'Digital cards (no cards needed; act on the phone at night)'), default: false },
  ],
  defaults(n) { return { roles: defaultRoles(n) }; },
  deck(s) {
    return ROLES.flatMap((r) => Array(s.roles[r.id] || 0).fill(r.id));
  },
  check(s) {
    const total = this.deck(s).length;
    const need = s.n + 3;
    const errors = [];
    const warnings = [];
    if (total !== need) errors.push(tx(`卡牌總數要等於玩家人數 + 3（現在 ${total} 張，需要 ${need} 張）。`, `Total cards must be players + 3 (now ${total}, need ${need}).`));
    if (s.roles.mason === 1) warnings.push(tx('守夜人通常兩張一起使用。', 'Masons are normally used as a pair.'));
    if (!s.roles.werewolf) warnings.push(tx('沒有狼人卡。', 'No Werewolf cards.'));
    if (s.opts.digital && s.roles.doppelganger) errors.push(tx('電子卡牌暫時不支援化身幽靈，請移除或改用實體卡。', 'Digital cards do not support the Doppelgänger yet. Remove it or use real cards.'));
    return { errors, warnings, summary: s.opts.digital
      ? tx(`${s.n} 位玩家 · 電子卡牌 ${need} 張（中間 3 張）`, `${s.n} players · ${need} digital cards (3 in the center)`)
      : tx(`${s.n} 位玩家 · ${need} 張卡（中間 3 張）`, `${s.n} players · ${need} cards (3 in the center)`) };
  },


  async run(ctx, s) {
    const { h, L } = ctx;
    const n = s.n;
    const has = (id) => (s.roles[id] || 0) > 0;
    const digital = !!s.opts.digital;
    const sec = s.opts.nightSec;
    const nm = (id) => BY_ID[id].name;
    const show = (id) => `${BY_ID[id].emoji} ${L(nm(id))}`;
    const who = (x) => ctx.seat(x);
    const Who = (x) => ucfirst(ctx.seat(x).en);

    // The night order, shown on the board so everyone can follow along.
    const order = ['doppelganger', 'werewolf', 'minion', 'mason', 'seer', 'robber', 'troublemaker', 'drunk', 'insomniac'].filter(has);
    const track = (id) => { if (order.length) ctx.board(nightTrack(ctx, order.map((r) => ({ id: r, icon: BY_ID[r].emoji, label: nm(r) })), id)); };

    // Digital cards: index 0..n-1 belong to the players, n..n+2 are the center.
    let cards = null;
    let start = null;
    const log = [];
    if (digital) {
      cards = shuffle(this.deck(s));
      start = cards.slice();
      await ctx.say(tx('手機會派卡：每人一張，另外三張放在中間由手機保管。請輪流查看自己的卡。',
        'The phone deals the cards: one each, and three in the center that the phone keeps. Take turns viewing your card.'));
      await ctx.deal(start.slice(0, n).map((id, i) => ({
        seat: i + 1, title: nm(id), emoji: BY_ID[id].emoji, team: BY_ID[id].team,
        body: [BY_ID[id].desc, tx('卡牌晚上可能會被交換，最後以天亮時你手上的卡為準。', 'Cards may be swapped at night; your final role is the card you hold at dawn.')],
      })));
      await ctx.say(tx('請把手機放在桌子中間。晚上輪到你的角色時，睜開眼睛在手機上行動，然後放回中間。',
        'Put the phone in the middle of the table. When your role is called at night, open your eyes, act on the phone, then put it back.'));
    } else {
      await ctx.say(tx('洗勻卡牌，每人發一張，中間放三張。請秘密查看自己的卡，然後蓋好放在面前。準備好就按繼續。',
        'Shuffle the cards, deal one to each player and three to the center. Look at your card secretly, then put it face down in front of you. Tap continue when ready.'));
      await ctx.ready();
    }

    ctx.phase(tx('夜晚', 'Night'), { night: true });
    track(null);
    await ctx.say(tx('所有人請閉上眼睛。', 'Everyone, close your eyes.'));
    await ctx.act(2);

    if (digital) await digitalNight();
    else await physicalNight();

    ctx.phase(tx('白天', 'Day'));
    ctx.board(null);
    await ctx.say(tx('天亮了！所有人請睜開眼睛，開始討論。', 'Wake up, everyone! Start discussing.'));
    await ctx.timer(s.opts.talk * 60, { title: tx('討論時間', 'Discussion') });
    await ctx.say(tx('三、二、一，所有人同時指向你要投票的玩家！', 'Three, two, one: everyone point at the player you vote for!'), { after: 1 });
    ctx.phase(tx('結算', 'Result'));
    if (!digital) {
      await ctx.say(tx('最高票而且至少兩票的玩家死亡，請翻開所有卡牌。有狼人死，村民勝利；沒有狼人死，狼人勝利；皮匠死，皮匠勝利。',
        'The player with the most votes, at least two, dies. Flip all cards. If a werewolf died, the village wins. If not, the werewolves win. If the Tanner died, the Tanner wins.'));
      return;
    }
    await digitalResult();

    // ---------- night with real cards ----------
    async function physicalNight() {
      const step = async (id, open, close, mult = 1) => {
        track(id);
        await ctx.say(open);
        await ctx.act(sec * mult);
        await ctx.say(close);
      };
      if (has('doppelganger')) {
        track('doppelganger');
        await ctx.say(tx('化身幽靈請睜開眼睛，查看另一位玩家的卡。你現在變成該角色。', "Doppelgänger, wake up and look at another player's card. You are now that role."));
        await ctx.act(sec);
        await ctx.say(tx('如果你看到的是預言家、強盜、搗蛋鬼或者酒鬼，請立即執行該角色的行動。', 'If you viewed the Seer, Robber, Troublemaker or Drunk card, do your action now.'));
        await ctx.act(sec);
        await ctx.say(tx('化身幽靈請閉上眼睛。', 'Doppelgänger, close your eyes.'));
        if (has('minion')) {
          await step('doppelganger',
            tx('如果化身幽靈變成了爪牙，請睜開眼睛。狼人請豎起大拇指。', 'If the Doppelgänger is now a Minion, open your eyes. Werewolves, stick out your thumb.'),
            tx('狼人請收起大拇指。化身幽靈請閉上眼睛。', 'Werewolves, put your thumbs away. Doppelgänger, close your eyes.'), 0.7);
        }
      }
      if (has('werewolf')) {
        await step('werewolf',
          tx('狼人請睜開眼睛，互相確認。如果只有你一隻狼人，可以查看中間的一張卡。', 'Werewolves, wake up and look for other werewolves. If you are the only werewolf, you may look at one center card.'),
          tx('狼人請閉上眼睛。', 'Werewolves, close your eyes.'));
      }
      if (has('minion')) {
        await step('minion',
          tx('爪牙請睜開眼睛。狼人請豎起大拇指，讓爪牙知道你們是誰。', 'Minion, wake up. Werewolves, stick out your thumb so the Minion can see who you are.'),
          tx('狼人請收起大拇指。爪牙請閉上眼睛。', 'Werewolves, put your thumbs away. Minion, close your eyes.'));
      }
      if (has('mason')) await step('mason', tx('守夜人請睜開眼睛，互相確認。', 'Masons, wake up and look for the other Mason.'), tx('守夜人請閉上眼睛。', 'Masons, close your eyes.'));
      if (has('seer')) await step('seer', tx('預言家請睜開眼睛。你可以查看另一位玩家的卡，或者中間的兩張卡。', "Seer, wake up. You may look at another player's card or two of the center cards."), tx('預言家請閉上眼睛。', 'Seer, close your eyes.'));
      if (has('robber')) await step('robber', tx('強盜請睜開眼睛。你可以將自己的卡和另一位玩家交換，然後查看你的新卡。', "Robber, wake up. You may exchange your card with another player's card, and then view your new card."), tx('強盜請閉上眼睛。', 'Robber, close your eyes.'));
      if (has('troublemaker')) await step('troublemaker', tx('搗蛋鬼請睜開眼睛。你可以交換另外兩位玩家的卡，但不可以查看。', 'Troublemaker, wake up. You may exchange cards between two other players without looking.'), tx('搗蛋鬼請閉上眼睛。', 'Troublemaker, close your eyes.'));
      if (has('drunk')) await step('drunk', tx('酒鬼請睜開眼睛，將你的卡和中間的一張卡交換，不可以查看。', 'Drunk, wake up and exchange your card with a card from the center without looking.'), tx('酒鬼請閉上眼睛。', 'Drunk, close your eyes.'));
      if (has('insomniac')) {
        await step('insomniac', tx('失眠者請睜開眼睛，查看你自己的卡。', 'Insomniac, wake up and look at your card.'), tx('失眠者請閉上眼睛。', 'Insomniac, close your eyes.'), 0.7);
        if (has('doppelganger')) {
          await step('insomniac', tx('如果化身幽靈變成了失眠者，請睜開眼睛查看你自己的卡。', 'Doppelgänger, if you viewed the Insomniac card, wake up and look at your card.'), tx('化身幽靈請閉上眼睛。', 'Doppelgänger, close your eyes.'), 0.7);
        }
      }
    }

    // ---------- night on the phone ----------
    async function digitalNight() {
      // Every step lasts the same time whether or not the card is in play, so the timing gives nothing away.
      const dsec = Math.max(12, Math.round(sec * 1.5));
      const holders = (id) => start.slice(0, n).map((c, i) => (c === id ? i + 1 : 0)).filter(Boolean);
      const others = (me) => ctx.range(1, n).filter((x) => x !== me);
      const CENTER = [tx('左', 'Left'), tx('中', 'Middle'), tx('右', 'Right')];
      const text = (t) => h('div', { class: 'panel-text' }, L(t));
      const result = (t) => h('div', { class: 'act-result' }, L(t));
      const putBack = () => h('div', { class: 'muted small' }, L(tx('記住後，把手機放回中間，閉上眼睛。', 'Remember it, put the phone back and close your eyes.')));
      const seatBtn = (x, onclick) => h('button', { class: 'cell', onclick },
        h('span', { class: 'cell-main' }, String(x)), ctx.name(x) ? h('span', { class: 'cell-name' }, ctx.name(x)) : null);
      const centerBtn = (i, onclick) => h('button', { class: 'cell center-card', onclick },
        h('span', { class: 'cell-main' }, '🂠'), h('span', { class: 'cell-sub' }, L(CENTER[i])));
      const faceUp = (btn, id) => { btn.replaceChildren(h('span', { class: 'cell-main' }, BY_ID[id].emoji), h('span', { class: 'cell-sub' }, L(nm(id)))); btn.classList.add('sel'); };
      const panel = (id, ...kids) => h('div', { class: 'panel night-act' }, h('div', { class: 'panel-title' }, `${BY_ID[id].emoji} ${L(nm(id))}`), ...kids);
      const nameOf = (id) => tx(`${BY_ID[id].emoji} ${nm(id).zh}`, `${BY_ID[id].emoji} ${nm(id).en}`);
      const step = async (id, open, close, build) => {
        track(id);
        await ctx.say(open);
        await ctx.act(dsec, { widget: build() });
        await ctx.say(close);
      };

      const wolfPanel = () => {
        const wolves = holders('werewolf');
        if (wolves.length >= 2) {
          return panel('werewolf', result(tx(`狼人同伴：${ctx.seats(wolves).zh}`, `The werewolves: ${ctx.seats(wolves).en}`)), putBack());
        }
        // A lone wolf may look at one center card.
        const box = h('div', { class: 'act-box' });
        const grid = h('div', { class: 'grid three' }, [0, 1, 2].map((i) => {
          const b = centerBtn(i, () => {
            if (box.dataset.used) return;
            box.dataset.used = '1';
            faceUp(b, cards[n + i]);
            if (wolves[0]) log.push(tx(`狼人（${who(wolves[0]).zh}）查看了中間${CENTER[i].zh}邊的卡：${nameOf(cards[n + i]).zh}`, `The lone werewolf (${who(wolves[0]).en}) looked at the ${CENTER[i].en.toLowerCase()} center card: ${nameOf(cards[n + i]).en}`));
          });
          return b;
        }));
        box.append(text(tx('你是唯一的狼人，可以查看中間一張卡。', 'You are the only werewolf. You may look at one center card.')), grid, putBack());
        return panel('werewolf', box);
      };
      const minionPanel = () => {
        const wolves = holders('werewolf');
        return panel('minion', result(wolves.length
          ? tx(`狼人是：${ctx.seats(wolves).zh}`, `The werewolves are: ${ctx.seats(wolves).en}`)
          : tx('沒有玩家拿著狼人卡。', 'No player has a Werewolf card.')), putBack());
      };
      const masonPanel = () => {
        const m = holders('mason');
        return panel('mason', result(m.length >= 2
          ? tx(`守夜人：${ctx.seats(m).zh}`, `The Masons: ${ctx.seats(m).en}`)
          : tx('只有你一位守夜人，另一張在中間。', 'You are the only Mason; the other card is in the center.')), putBack());
      };
      const seerPanel = () => {
        const me = holders('seer')[0];
        const box = h('div', { class: 'act-box' });
        const lookCenter = () => {
          const seen = [];
          const grid = h('div', { class: 'grid three' }, [0, 1, 2].map((i) => {
            const b = centerBtn(i, () => {
              if (seen.includes(i) || seen.length >= 2) return;
              seen.push(i);
              faceUp(b, cards[n + i]);
              if (seen.length === 2 && me) log.push(tx(`預言家（${who(me).zh}）查看了中間兩張卡`, `The Seer (${who(me).en}) looked at two center cards`));
            });
            return b;
          }));
          box.replaceChildren(text(tx('選兩張中間的卡。', 'Pick two center cards.')), grid, putBack());
        };
        box.append(text(tx('查看一位玩家的卡，或者中間兩張卡。', "Look at one player's card, or two center cards.")),
          h('div', { class: 'grid' }, others(me).map((x) => seatBtn(x, () => {
            box.replaceChildren(result(tx(`${who(x).zh}的卡：${nameOf(cards[x - 1]).zh}`, `${Who(x)}'s card: ${nameOf(cards[x - 1]).en}`)), putBack());
            if (me) log.push(tx(`預言家（${who(me).zh}）查看了${who(x).zh}的卡：${nameOf(cards[x - 1]).zh}`, `The Seer (${who(me).en}) looked at ${who(x).en}'s card: ${nameOf(cards[x - 1]).en}`));
          }))),
          h('button', { class: 'btn', onclick: lookCenter }, L(tx('🂠 改為查看中間兩張卡', '🂠 Look at two center cards instead'))));
        return panel('seer', box);
      };
      const robberPanel = () => {
        const me = holders('robber')[0];
        const box = h('div', { class: 'act-box' });
        box.append(text(tx('選一位玩家交換卡，然後查看你的新卡。也可以不交換。', 'Pick a player to swap cards with, then see your new card. Or do nothing.')),
          h('div', { class: 'grid' }, others(me).map((x) => seatBtn(x, () => {
            if (!me) return;
            [cards[me - 1], cards[x - 1]] = [cards[x - 1], cards[me - 1]];
            box.replaceChildren(result(tx(`你和${who(x).zh}交換了卡。你現在是：${nameOf(cards[me - 1]).zh}`, `You swapped with ${who(x).en}. You are now: ${nameOf(cards[me - 1]).en}`)), putBack());
            log.push(tx(`強盜（${who(me).zh}）和${who(x).zh}交換了卡，拿到${nameOf(cards[me - 1]).zh}`, `The Robber (${who(me).en}) swapped with ${who(x).en} and took ${nameOf(cards[me - 1]).en}`));
          }))));
        return panel('robber', box);
      };
      const troublePanel = () => {
        const me = holders('troublemaker')[0];
        const box = h('div', { class: 'act-box' });
        const picked = [];
        box.append(text(tx('選兩位其他玩家，交換他們的卡（你不會看到卡）。也可以不交換。', 'Pick two other players to swap their cards (you will not see them). Or do nothing.')),
          h('div', { class: 'grid' }, others(me).map((x) => {
            const b = seatBtn(x, () => {
              if (picked.includes(x) || picked.length >= 2) return;
              picked.push(x);
              b.classList.add('sel');
              if (picked.length < 2 || !me) return;
              const [a, c] = picked;
              [cards[a - 1], cards[c - 1]] = [cards[c - 1], cards[a - 1]];
              box.replaceChildren(result(tx(`已交換${who(a).zh}和${who(c).zh}的卡。`, `Swapped the cards of ${who(a).en} and ${who(c).en}.`)), putBack());
              log.push(tx(`搗蛋鬼（${who(me).zh}）交換了${who(a).zh}和${who(c).zh}的卡`, `The Troublemaker (${who(me).en}) swapped ${who(a).en} and ${who(c).en}`));
            });
            return b;
          })));
        return panel('troublemaker', box);
      };
      const drunkPanel = () => {
        const me = holders('drunk')[0];
        const box = h('div', { class: 'act-box' });
        box.append(text(tx('選一張中間的卡和你交換，你不可以查看新卡。', 'Pick a center card to swap with yours. You may not look at it.')),
          h('div', { class: 'grid three' }, [0, 1, 2].map((i) => centerBtn(i, () => {
            if (!me) return;
            [cards[me - 1], cards[n + i]] = [cards[n + i], cards[me - 1]];
            box.replaceChildren(result(tx('已交換。你不知道自己現在是什麼角色。', 'Swapped. You do not know what you are now.')), putBack());
            log.push(tx(`酒鬼（${who(me).zh}）和中間${CENTER[i].zh}邊的卡交換，變成${nameOf(cards[me - 1]).zh}`, `The Drunk (${who(me).en}) swapped with the ${CENTER[i].en.toLowerCase()} center card and became ${nameOf(cards[me - 1]).en}`));
          }))));
        return panel('drunk', box);
      };
      const insomniacPanel = () => {
        const me = holders('insomniac')[0];
        return panel('insomniac', result(me
          ? tx(`你現在的卡：${nameOf(cards[me - 1]).zh}`, `Your card now: ${nameOf(cards[me - 1]).en}`)
          : tx('你現在的卡：—', 'Your card now: —')), putBack());
      };

      const open = (zh, en) => tx(`${zh}請睜開眼睛，看桌子中間的手機。`, `${en}, open your eyes and use the phone in the middle.`);
      const close = (zh, en) => tx(`${zh}請把手機放回中間，閉上眼睛。`, `${en}, put the phone back and close your eyes.`);
      if (has('werewolf')) await step('werewolf', open('狼人', 'Werewolves'), close('狼人', 'Werewolves'), wolfPanel);
      if (has('minion')) await step('minion', open('爪牙', 'Minion'), close('爪牙', 'Minion'), minionPanel);
      if (has('mason')) await step('mason', open('守夜人', 'Masons'), close('守夜人', 'Masons'), masonPanel);
      if (has('seer')) await step('seer', open('預言家', 'Seer'), close('預言家', 'Seer'), seerPanel);
      if (has('robber')) await step('robber', open('強盜', 'Robber'), close('強盜', 'Robber'), robberPanel);
      if (has('troublemaker')) await step('troublemaker', open('搗蛋鬼', 'Troublemaker'), close('搗蛋鬼', 'Troublemaker'), troublePanel);
      if (has('drunk')) await step('drunk', open('酒鬼', 'Drunk'), close('酒鬼', 'Drunk'), drunkPanel);
      if (has('insomniac')) await step('insomniac', open('失眠者', 'Insomniac'), close('失眠者', 'Insomniac'), insomniacPanel);
    }

    // ---------- result with digital cards ----------
    async function digitalResult() {
      const top = await pickSeats(ctx, {
        title: tx('誰得最高票？', 'Who got the most votes?'),
        text: tx('平手就全部選上。如果最高票只有 1 票，按「沒有人死」。', 'Select everyone tied for the most. If the top count is just 1 vote, tap "Nobody dies".'),
        seats: ctx.range(1, n),
        none: tx('沒有人死', 'Nobody dies'),
      });
      const dead = [...top];
      for (const hs of top.filter((x) => cards[x - 1] === 'hunter')) {
        await ctx.say(tx(`${who(hs).zh}是獵人！獵人投票指著的玩家也會一起死。`, `${Who(hs)} is the Hunter! The player the Hunter voted for dies too.`));
        const more = await pickSeats(ctx, {
          title: tx('獵人指著誰？', 'Who did the Hunter vote for?'),
          seats: ctx.range(1, n).filter((x) => !dead.includes(x)), max: 1, none: tx('沒有人', 'Nobody'),
        });
        dead.push(...more);
      }
      const final = cards.slice(0, n);
      const { winner, why } = onuwWinner(final, dead);
      if (winner) ctx.result(winner);

      ctx.board(h('div', { class: 'onuw-reveal' },
        h('div', { class: 'reveal-list' }, final.map((id, i) => h('div', { class: `reveal team-${BY_ID[id].team} ${dead.includes(i + 1) ? 'dead' : ''}` },
          h('b', {}, L(who(i + 1))), ' ',
          start[i] !== id ? h('span', { class: 'muted' }, `${show(start[i])} → `) : null,
          show(id), dead.includes(i + 1) ? ' 💀' : ''))),
        h('div', { class: 'center-row' }, h('span', { class: 'muted small' }, L(tx('中間：', 'Center: '))), [0, 1, 2].map((i) => h('span', { class: 'center-chip' }, show(cards[n + i])))),
        log.length ? h('details', { class: 'night-log', open: true },
          h('summary', {}, L(tx('🌙 昨晚發生了什麼', '🌙 What happened last night'))),
          h('ol', {}, log.map((x) => h('li', {}, L(x))))) : null));

      await ctx.say(dead.length
        ? tx(`翻開所有卡牌！${ctx.seats(dead).zh}死亡。`, `Flip all the cards! ${ucfirst(ctx.seats(dead).en)} died.`)
        : tx('翻開所有卡牌！今晚沒有人死亡。', 'Flip all the cards! Nobody died.'));
      const LINES = {
        wolfDied: tx('有狼人死了，村民陣營勝利！', 'A werewolf died. The village wins!'),
        wolfAndTanner: tx('有狼人死了，村民陣營勝利！皮匠也死了，皮匠同樣勝利！', 'A werewolf died, so the village wins! The Tanner died too, so the Tanner also wins!'),
        tanner: tx('皮匠死了，皮匠獨自勝利！', 'The Tanner died. The Tanner wins alone!'),
        wolvesLive: tx('沒有狼人死，狼人陣營勝利！', 'No werewolf died. The werewolves win!'),
        noWolvesNoDeath: tx('玩家之中沒有狼人，而且沒有人死，村民陣營勝利！', 'No player was a werewolf and nobody died. The village wins!'),
        minion: tx('玩家之中沒有狼人，但有人死了，爪牙勝利！', 'No player was a werewolf, but someone died. The Minion wins!'),
        nobody: tx('玩家之中沒有狼人，但有人死了，所有人都輸了！', 'No player was a werewolf, but someone died. Everyone loses!'),
      };
      await ctx.say(LINES[why]);
    }
  },
};
