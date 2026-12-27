import { tx, shuffle, randInt, ucfirst } from '../util.js';
import { nightTrack, pickSeats } from './night-ui.js';

export const DICE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

export const SPREAD_LABEL = tx('電子骰點數不重複（7 人或以上時最多兩人相同）', 'No repeated dice numbers (with 7 or more players, at most two share one)');

export const R = {
  thief: { name: tx('芝士大盜', 'Cheese Thief'), team: 'evil', emoji: '🧀', desc: tx('醒來時一定要偷走芝士。不要被大家投中。', 'When you wake you must steal the cheese. Avoid getting the most votes.') },
  sleepy: { name: tx('貪睡鼠', 'Sleepyhead'), team: 'good', emoji: '😴', desc: tx('如果獨自醒來，可以偷看另一位玩家的骰子。投中芝士大盜即獲勝。', 'If you wake alone you may peek at one other die. Vote out the Cheese Thief to win.') },
  fall: { name: tx('背鍋鼠', 'Fall Mouse'), team: 'neutral', emoji: '🙈', desc: tx('和貪睡鼠一樣行動，但你要令自己得到最高票才獲勝（獨贏）。', 'Acts like a Sleepyhead, but you win alone if you get the most votes.') },
};

/**
 * Everyone's dice (two each with 4 players, otherwise one).
 * spread: like dealing numbered cards. Up to 6 players all get different hours; with 7 to 10 (only
 * six hours exist) no more than two share one. With 4 players nobody holds the same number twice
 * and no number is dealt more than twice. Without it: real dice, where any number can repeat.
 */
export function rollDice(n, spread = true) {
  const six = [1, 2, 3, 4, 5, 6];
  const four = n === 4;
  if (!spread) return Array.from({ length: n }, () => (four ? [randInt(1, 6), randInt(1, 6)] : [randInt(1, 6)]));
  if (!four) return shuffle(n <= 6 ? six : [...six, ...shuffle(six).slice(0, n - 6)]).slice(0, n).map((d) => [d]);
  for (;;) {
    const d = shuffle([...six, ...shuffle(six).slice(0, 2)]);
    const pairs = [0, 2, 4, 6].map((i) => [d[i], d[i + 1]]);
    if (pairs.every(([a, b]) => a !== b)) return pairs;
  }
}

/** How many Followers the thief picks before dawn (9 and 10 players are this app's own extension of the game). */
export const followerCount = (n) => (n <= 6 ? 1 : n <= 9 ? 2 : 3);

/** spread: everyone wakes at a different hour (see rollDice), so with 5 players nobody can catch the thief and become a Follower. */
export function followerRule(n, spread = false) {
  if (n === 5 && spread) return tx('5 人：每人在不同時間醒來。天亮前，芝士大盜選 1 個共犯，兩人互相認識。', '5 players: everyone wakes at a different hour. Before dawn the thief picks 1 Follower; they see each other.');
  if (n <= 4) return tx('4 人：沒有共犯；每人擲兩顆骰子，獨自醒來也不可以偷看。', '4 players: no Followers; everyone rolls two dice and nobody may peek.');
  if (n === 5) return tx('5 人：芝士大盜偷芝士時，一起醒來的貪睡鼠會變成共犯（多於一個就由大盜指定一個）。', '5 players: a Sleepyhead awake when the thief steals becomes a Follower (if several, the thief points at one).');
  if (n === 6) return tx('6 人：天亮前，芝士大盜選 1 個共犯，兩人互相認識。', '6 players: before dawn the thief picks 1 Follower; they see each other.');
  if (n === 7) return tx('7 人：天亮前，芝士大盜選 2 個共犯；兩個共犯互相認識，但不知道誰是大盜。', '7 players: the thief picks 2 Followers who see each other but not the thief.');
  if (n <= 9) return tx(`${n} 人：天亮前，芝士大盜選 2 個共犯，三人互相認識。`, `${n} players: the thief picks 2 Followers, and all three see each other.`);
  return tx(`${n} 人：天亮前，芝士大盜選 3 個共犯，四人互相認識。`, `${n} players: the thief picks 3 Followers, and all four see each other.`);
}

/** Everybody should know that the Fall Mouse is in the game (not who it is). */
const FALL_LINE = tx('這局有一隻背鍋鼠：得到最高票的話，背鍋鼠會獨自勝利。', 'The Fall Mouse is in this game: it wins alone by getting the most votes.');
export const withFall = (t, fall) => (fall ? tx(`${t.zh}${FALL_LINE.zh}`, `${t.en} ${FALL_LINE.en}`) : t);

/**
 * Who wins, from the seats tied for the most votes.
 * Fall Mouse among them wins alone; otherwise the Sleepyheads win if the thief is there.
 */
export function cheeseWinner(roles, top) {
  const topRoles = top.map((n) => roles[n - 1]);
  if (topRoles.includes('fall')) return 'neutral';
  return topRoles.includes('thief') ? 'good' : 'evil';
}

/** Seats awake at an hour (digital dice, one die each). */
export function awakeAt(dice, hour) {
  return dice.map((d, i) => (d[0] === hour ? i + 1 : 0)).filter(Boolean);
}

export default {
  id: 'cheese-thief',
  emoji: '🧀',
  name: tx('芝士大盜', 'Cheese Thief'),
  tagline: tx('擲骰決定幾點醒來，找出偷芝士的老鼠', 'Roll to see when you wake. Who stole the cheese?'),
  players: { min: 4, max: 10, default: 6 },
  time: '10',
  rules: {
    zh: [
      '每人擲骰（4 人時擲兩顆），偷看點數：點數就是你夜晚醒來的時間（1 至 6 點）。',
      '如果某個時間只有你一個人醒來，可以偷看另一位玩家的骰子（4 人遊戲不可以）。',
      '芝士大盜醒來時，無論有沒有其他人，都一定要偷走芝士。',
      '天亮後討論，然後所有人同時指向一位玩家。最高票（包括平手）中有芝士大盜，貪睡鼠勝；否則芝士大盜和共犯勝。',
      '背鍋鼠（6 人或以上可選）：只要自己得到最高票就獨贏。',
    ],
    en: [
      'Everyone rolls a die (two dice with 4 players) and peeks: that number is the hour you wake up (1 to 6).',
      'If you are the only one awake at your hour, you may peek at one other player\'s die (not in 4-player games).',
      'The Cheese Thief must steal the cheese when they wake, even if others are watching.',
      'At dawn, discuss and then everyone points at one player at once. If the thief is among the most-voted, the Sleepyheads win; otherwise the thief and Followers win.',
      'Fall Mouse (optional, 6 or more players): wins alone by getting the most votes.',
    ],
  },
  roles: [
    { id: 'thief', ...R.thief, fixed: true },
    { id: 'sleepy', ...R.sleepy, auto: true },
    { id: 'fall', ...R.fall, max: 1 },
  ],
  options: [
    { id: 'hourSec', type: 'number', label: tx('每個時間醒來多久', 'Time awake at each hour'), min: 5, max: 20, step: 1, unit: 'sec', default: 10 },
    { id: 'talk', type: 'number', label: tx('白天討論時間', 'Discussion time'), min: 1, max: 10, step: 1, unit: 'min', default: 3 },
    { id: 'digital', type: 'toggle', label: tx('電子派牌＋電子骰（不需要實體卡和骰子）', 'Digital roles and dice (no cards or dice needed)'), default: false },
    { id: 'spread', type: 'toggle', label: SPREAD_LABEL, default: true, showIf: (s) => !!s.opts.digital },
  ],
  defaults(n) {
    return { roles: { thief: 1, fall: 0 } };
  },
  deck(s) {
    const fall = s.n >= 6 && s.roles.fall ? 1 : 0;
    return ['thief', ...Array(fall).fill('fall'), ...Array(s.n - 1 - fall).fill('sleepy')];
  },
  check(s) {
    const errors = [];
    if (s.roles.fall && s.n < 6) errors.push(tx('背鍋鼠要 6 人或以上才可以使用。', 'The Fall Mouse needs 6 or more players.'));
    return { errors, warnings: [], summary: withFall(followerRule(s.n, !!s.opts.digital && s.opts.spread !== false), s.roles.fall && s.n >= 6) };
  },

  async run(ctx, s) {
    const { n } = s;
    const sec = s.opts.hourSec;
    const four = n === 4;
    const spread = !!s.opts.digital && s.opts.spread !== false;
    const picksFollower = n >= 6 || (n === 5 && spread);
    let dice = null;
    let roles = null;

    if (s.opts.digital) {
      roles = shuffle(this.deck(s));
      dice = rollDice(n, spread);
      await ctx.say(tx('請在桌子中間放一件小物品當作芝士。然後輪流查看自己的身份和骰子。', 'Put a small object in the middle of the table as the cheese. Then take turns viewing your role and dice.'));
      await ctx.deal(roles.map((id, i) => {
        const d = dice[i];
        const diceLine = four
          ? (id === 'thief'
            ? tx(`你的骰子：${DICE[d[0]]} ${d[0]} 和 ${DICE[d[1]]} ${d[1]}。兩個時間你都會醒來，選其中一個偷芝士。`, `Your dice: ${DICE[d[0]]} ${d[0]} and ${DICE[d[1]]} ${d[1]}. You wake at both hours; steal at one of them.`)
            : tx(`你的骰子：${DICE[d[0]]} ${d[0]} 和 ${DICE[d[1]]} ${d[1]}。請選其中一個作為醒來時間。`, `Your dice: ${DICE[d[0]]} ${d[0]} and ${DICE[d[1]]} ${d[1]}. Pick one of them as your wake-up hour.`))
          : tx(`你的骰子：${DICE[d[0]]} ${d[0]}，你會在 ${d[0]} 點醒來。`, `Your die: ${DICE[d[0]]} ${d[0]}. You wake at ${d[0]} o'clock.`);
        return { seat: i + 1, title: R[id].name, emoji: R[id].emoji, team: R[id].team, body: [diceLine, R[id].desc] };
      }));
    } else {
      await ctx.say(four
        ? tx('每人抽一張角色卡，擲兩顆骰子，偷偷查看，然後蓋好骰盅。貪睡鼠請選其中一個點數作為醒來時間。芝士放在桌子中間。',
          'Everyone take a role card, roll two dice, peek, and cover them. Sleepyheads, pick one of your numbers as your wake-up hour. Put the cheese in the middle.')
        : tx('每人抽一張角色卡，擲骰子，偷偷查看點數，然後蓋好骰盅。芝士放在桌子中間。',
          'Everyone take a role card, roll your die, peek at it, and cover it. Put the cheese in the middle.'));
      await ctx.ready();
    }

    await ctx.say(four
      ? tx('提示：4 人遊戲獨自醒來都不可以偷看骰子。芝士大盜醒來時必須偷走芝士。', 'Reminder: in a 4-player game nobody may peek. The Cheese Thief must steal the cheese when awake.')
      : tx('提示：如果只有你一個人醒來，可以偷看另一位玩家的骰子。芝士大盜醒來時必須偷走芝士。', 'Reminder: if you are the only one awake, you may peek at one other die. The Cheese Thief must steal the cheese when awake.'));
    if (n === 5) await ctx.say(followerRule(5, spread));

    ctx.phase(tx('夜晚', 'Night'), { night: true });
    await ctx.say(tx('天黑了，所有人請閉上眼睛。', 'Night falls. Everyone, close your eyes.'));
    await ctx.act(2);

    // Big dice track on the board so everyone can see which hour it is.
    const steps = [1, 2, 3, 4, 5, 6].map((x) => ({ id: x, icon: DICE[x], label: tx(`${x} 點`, `${x} o'clock`) }));
    if (picksFollower) steps.push({ id: 'f', icon: '🤝', label: tx('共犯', 'Followers') });
    const track = (id) => ctx.board(nightTrack(ctx, steps, id));
    track(null);

    for (let hour = 1; hour <= 6; hour++) {
      ctx.phase(tx(`夜晚 · ${hour} 點`, `Night · ${hour} o'clock`), { night: true });
      track(hour);
      await ctx.say(tx(`${hour} 點。擲出 ${hour} 點的玩家請睜開眼睛。`, `${hour} o'clock. Players who rolled ${hour}, open your eyes.`));
      const widget = s.opts.digital && !four ? peekPanel(ctx, dice, roles, hour) : null;
      await ctx.act(sec, { widget });
      await ctx.say(tx(`${hour} 點的玩家請閉上眼睛。`, `${hour} o'clock players, close your eyes.`));
    }

    let followers = [];
    if (picksFollower) {
      ctx.phase(tx('夜晚 · 選共犯', 'Night · Followers'), { night: true });
      track('f');
      // With digital roles the thief can also tap the chosen seats, so the final reveal shows the Followers.
      const thiefSeat = roles ? roles.indexOf('thief') + 1 : 0;
      const k = followerCount(n);
      const followerPanel = () => {
        if (!roles) return null;
        const { h, L } = ctx;
        const picked = [];
        const cells = ctx.range(1, n).filter((x) => x !== thiefSeat).map((x) => {
          const b = h('button', { class: 'cell', onclick: () => {
            if (picked.includes(x)) { picked.splice(picked.indexOf(x), 1); b.classList.remove('sel'); } else if (picked.length < k) { picked.push(x); b.classList.add('sel'); }
            followers = [...picked];
          } }, h('span', { class: 'cell-main' }, String(x)), ctx.name(x) ? h('span', { class: 'cell-name' }, ctx.name(x)) : null);
          return b;
        });
        return h('div', { class: 'panel night-act' },
          h('div', { class: 'panel-title' }, L(tx('🧀 芝士大盜：選共犯', '🧀 Cheese Thief: Followers'))),
          h('div', { class: 'panel-text' }, L(k === 1
            ? tx('觸碰共犯的手之後，也在這裡點一下對方的座位（完場公開身份時會顯示）。', 'After touching your Follower\'s hand, also tap their seat here (it shows in the final reveal).')
            : tx(`觸碰${k === 2 ? '兩' : '三'}位共犯的手之後，也在這裡點一下他們的座位（完場公開身份時會顯示）。`, 'After touching your Followers\' hands, also tap their seats here (they show in the final reveal).'))),
          h('div', { class: 'grid' }, cells));
      };
      await ctx.say(tx('所有人請閉著眼，把一隻手伸向桌子中間。', 'Everyone, keep your eyes closed and stretch one hand toward the middle of the table.'));
      await ctx.act(2);
      if (n <= 6) {
        await ctx.say(tx('芝士大盜請睜開眼睛，輕輕觸碰一位玩家的手，對方會成為你的共犯。', 'Cheese Thief, open your eyes and gently touch one player\'s hand. They become your Follower.'));
        await ctx.act(roles ? 9 : 5, { widget: followerPanel() });
        await ctx.say(tx('被觸碰的玩家請睜開眼睛，和芝士大盜互相確認。', 'The touched player, open your eyes and look at the Cheese Thief.'));
        await ctx.act(5);
      } else if (n === 7) {
        await ctx.say(tx('芝士大盜請睜開眼睛，輕輕觸碰兩位玩家的手，他們會成為你的共犯。', 'Cheese Thief, open your eyes and gently touch two players\' hands. They become your Followers.'));
        await ctx.act(roles ? 10 : 5, { widget: followerPanel() });
        await ctx.say(tx('芝士大盜請閉上眼睛。被觸碰的兩位共犯請睜開眼睛，互相確認。', 'Cheese Thief, close your eyes. The two touched players, open your eyes and look at each other.'));
        await ctx.act(5);
      } else {
        const [zk, ek, za, ea] = k === 2 ? ['兩', 'two', '三', 'three'] : ['三', 'three', '四', 'four'];
        await ctx.say(tx(`芝士大盜請睜開眼睛，輕輕觸碰${zk}位玩家的手，他們會成為你的共犯。`, `Cheese Thief, open your eyes and gently touch ${ek} players' hands. They become your Followers.`));
        await ctx.act(roles ? 6 + k * 2 : 3 + k, { widget: followerPanel() });
        await ctx.say(tx(`被觸碰的${zk}位共犯請睜開眼睛，${za}人互相確認。`, `The ${ek} touched players, open your eyes. All ${ea} of you, look at each other.`));
        await ctx.act(5);
      }
      await ctx.say(tx('所有人請閉上眼睛，收回你的手。', 'Everyone, close your eyes and take your hand back.'));
      await ctx.act(2);
    }

    ctx.phase(tx('白天', 'Day'));
    ctx.board(null);
    await ctx.say(withFall(tx('天亮了！所有人請睜開眼睛。芝士不見了！開始討論誰是芝士大盜。', 'Dawn! Everyone open your eyes. The cheese is gone! Discuss who the Cheese Thief is.'), s.roles.fall && n >= 6));
    await ctx.timer(s.opts.talk * 60, { title: tx('討論時間', 'Discussion') });
    await ctx.say(tx('準備投票。三、二、一，所有人同時指向你認為是芝士大盜的玩家！', 'Get ready to vote. Three, two, one: everyone point at the Cheese Thief!'), { after: 1 });
    ctx.phase(tx('結算', 'Result'));
    const hasFall = roles ? roles.includes('fall') : !!(s.roles.fall && n >= 6);
    if (!roles) {
      // Real cards: the players flip the top-voted cards and tell the phone what they saw.
      await ctx.say(tx('得票最多的玩家請翻開身份卡。', 'The most-voted player or players, reveal your cards.'));
      const r = await ctx.buttons({
        title: tx('最高票的玩家之中…', 'Among the most-voted players…'),
        buttons: [
          { id: 'good', label: tx('🧀 有芝士大盜', '🧀 The thief is there'), style: 'good' },
          { id: 'evil', label: tx('😴 沒有芝士大盜', '😴 No thief'), style: 'evil' },
          ...(hasFall ? [{ id: 'neutral', label: tx('🙈 有背鍋鼠', '🙈 The Fall Mouse is there') }] : []),
        ],
      });
      ctx.result(r);
      await ctx.say(RESULT[r]);
      return;
    }
    const top = await pickSeats(ctx, {
      title: tx('誰得最高票？', 'Who got the most votes?'),
      text: tx('數一數大家指著誰。平手就全部選上。', 'Count who everyone pointed at. Select everyone tied for the most.'),
      seats: ctx.range(1, n),
    });
    const w = cheeseWinner(roles, top);
    ctx.result(w);
    ctx.board(ctx.h('div', { class: 'reveal-list' }, roles.map((id, i) => ctx.h('div', { class: `reveal team-${followers.includes(i + 1) ? 'evil' : R[id].team} ${top.includes(i + 1) ? 'voted' : ''}` },
      ctx.h('b', {}, ctx.L(ctx.seat(i + 1))), ' ', R[id].emoji, ' ', ctx.L(R[id].name),
      followers.includes(i + 1) ? ctx.L(tx('（共犯）', ' (Follower)')) : '',
      ' · ', dice[i].map((d) => `${DICE[d]} ${d}`).join('  '),
      top.includes(i + 1) ? ' 👉' : ''))));
    const thief = roles.indexOf('thief') + 1;
    await ctx.say(tx(`芝士大盜是${ctx.seat(thief).zh}！`, `The Cheese Thief was ${ctx.seat(thief).en}!`));
    await ctx.say(RESULT[w]);
  },
};

export const RESULT = {
  good: tx('芝士大盜被抓到了，貪睡鼠勝利！', 'The Cheese Thief was caught. The Sleepyheads win!'),
  evil: tx('芝士大盜逃脫了，芝士大盜和共犯勝利！', 'The Cheese Thief got away. The thief and the Followers win!'),
  neutral: tx('背鍋鼠得到最高票，背鍋鼠獨自勝利！', 'The Fall Mouse got the most votes and wins alone!'),
};

// Digital-dice panel shown while players are awake. Only someone awake alone may peek.
function peekPanel(ctx, dice, roles, hour) {
  const { h, L } = ctx;
  const awake = awakeAt(dice, hour);
  const steal = roles && awake.some((x) => roles[x - 1] === 'thief')
    ? h('div', { class: 'msg warn' }, L(tx('🧀 芝士大盜：現在一定要偷走芝士！', '🧀 Cheese Thief: steal the cheese now!')))
    : null;
  if (awake.length !== 1) {
    return h('div', { class: 'panel night-act' },
      h('div', { class: 'panel-title' }, L(tx('👀 不只你一個人醒來', '👀 You are not alone'))),
      h('div', { class: 'panel-text' }, L(tx('這個時間有幾個人一起醒來，不可以偷看骰子。', 'More than one player is awake now, so nobody may peek.'))),
      steal);
  }
  const me = awake[0];
  const out = h('div', { class: 'peek-out' }, L(tx('你獨自醒來，可以偷看一位玩家的骰子（只可以看一次）。', 'You are awake alone. You may peek at one player\'s die (once).')));
  let used = false;
  return h('div', { class: 'panel night-act' },
    h('div', { class: 'panel-title' }, L(tx('🎲 偷看骰子', '🎲 Peek at a die'))),
    steal,
    out,
    h('div', { class: 'grid' }, ctx.range(1, dice.length).filter((x) => x !== me).map((x) => h('button', {
      class: 'cell',
      onclick: () => {
        if (used) return;
        used = true;
        const d = dice[x - 1];
        out.textContent = L(tx(`${ctx.seat(x).zh}的骰子：${DICE[d[0]]} ${d[0]}`, `${ucfirst(ctx.seat(x).en)}'s die: ${DICE[d[0]]} ${d[0]}`));
        out.classList.add('big');
      },
    }, h('span', { class: 'cell-main' }, String(x)), ctx.name(x) ? h('span', { class: 'cell-name' }, ctx.name(x)) : null))),
  );
}
