// Cheese Thief in a room: digital dice and roles, every player uses their own phone.
// The phones show who else is awake, so nobody needs to open their eyes at the table.

import { tx, shuffle, randInt } from '../../util.js';
import { DICE, R, RESULT, withFall, SPREAD_LABEL, rollDice, followerRule, followerCount, cheeseWinner } from '../../games/cheese-thief.js';
import { pickPanel, infoPanel, buttonsPanel, checkPick } from '../runtime.js';
import { lookAtCards, discuss, vote, tally, playerItems, seatOf } from './common.js';

const dieText = (d) => `${DICE[d]} ${d}`;

/** Did this seat win? */
export function cheesePersonal(role, follower, winner) {
  if (winner === 'neutral') return role === 'fall';
  if (winner === 'good') return role === 'sleepy' && !follower;
  return role === 'thief' || follower;
}

const FALL_FOLLOWER = tx('你仍然是背鍋鼠：自己得到最高票，就會獨自勝利。', 'You are still the Fall Mouse: with the most votes you win alone.');

export default {
  id: 'cheese-thief',
  min: 4,
  max: 10,
  roles: [],
  options: [
    { id: 'hourSec', label: tx('每個時間醒來多久', 'Time awake at each hour'), min: 6, max: 20, step: 1, unit: 'sec', default: 12 },
    { id: 'talk', label: tx('白天討論時間', 'Discussion time'), min: 1, max: 10, step: 1, unit: 'min', default: 3 },
    { id: 'fall', type: 'toggle', label: tx('加入背鍋鼠（6 人或以上）', 'Add the Fall Mouse (6 or more players)'), default: false },
    { id: 'spread', type: 'toggle', label: SPREAD_LABEL, default: true },
  ],
  defaults() { return {}; },
  check(setup, n) {
    const errors = [];
    const warnings = [];
    if (n < this.min) errors.push(tx(`最少要 ${this.min} 位玩家（現在 ${n} 位）。`, `Needs at least ${this.min} players (now ${n}).`));
    if (n > this.max) errors.push(tx(`最多 ${this.max} 位玩家（現在 ${n} 位）。`, `At most ${this.max} players (now ${n}).`));
    if (setup.opts.fall && n < 6) warnings.push(tx('背鍋鼠要 6 人或以上才會加入，這局不會使用。', 'The Fall Mouse is only used with 6 or more players, so not this game.'));
    return { errors, warnings, summary: n >= this.min && n <= this.max ? withFall(followerRule(n, setup.opts.spread !== false), setup.opts.fall && n >= 6) : tx(`${n} 位玩家`, `${n} players`) };
  },

  async run(g, setup) {
    const n = g.n;
    const seats = g.range();
    const four = n === 4;
    const fall = setup.opts.fall && n >= 6;
    const roles = shuffle(['thief', ...(fall ? ['fall'] : []), ...Array(n - 1 - (fall ? 1 : 0)).fill('sleepy')]);
    const spread = setup.opts.spread !== false;
    const dice = rollDice(n, spread);
    const witness5rule = n === 5 && !spread; // whoever sees the theft becomes a Follower
    const picksFollower = n >= 6 || (n === 5 && spread); // the thief picks before dawn
    const thief = roles.indexOf('thief') + 1;
    const roleOf = (s) => roles[s - 1];
    const who = (s) => g.name(s);
    const wake = Object.fromEntries(seats.map((s) => [s, roleOf(s) === 'thief' || !four ? [...new Set(dice[s - 1])] : [dice[s - 1][0]]]));
    const followers = [];
    const log = [];
    let stolen = null; // { hour, witnesses }

    const cardFor = (s) => {
      const id = roleOf(s);
      const d = dice[s - 1];
      const f = followers.includes(s);
      const diceLine = four
        ? (id === 'thief'
          ? tx(`你的骰子：${dieText(d[0])} 和 ${dieText(d[1])}。兩個時間你都會醒來，選其中一個偷芝士。`, `Your dice: ${dieText(d[0])} and ${dieText(d[1])}. You wake at both hours and steal at one of them.`)
          : tx(`你的骰子：${dieText(d[0])} 和 ${dieText(d[1])}。${wake[s].length === 1 && d[0] !== d[1] ? `你選了 ${wake[s][0]} 點醒來。` : ''}`, `Your dice: ${dieText(d[0])} and ${dieText(d[1])}.${wake[s].length === 1 && d[0] !== d[1] ? ` You wake at ${wake[s][0]} o'clock.` : ''}`))
        : tx(`你的骰子：${dieText(d[0])}，你會在 ${d[0]} 點醒來。`, `Your die: ${dieText(d[0])}. You wake at ${d[0]} o'clock.`);
      return {
        emoji: f ? '🤝' : R[id].emoji,
        title: f ? tx(`${R[id].name.zh}（已成為共犯）`, `${R[id].name.en} (now a Follower)`) : R[id].name,
        team: f ? 'evil' : R[id].team,
        body: [diceLine, f ? tx('你是芝士大盜的共犯：芝士大盜沒有被投中，你就勝利。', 'You are a Follower: you win if the Cheese Thief is not caught.') : R[id].desc, ...(f && id === 'fall' ? [FALL_FOLLOWER] : [])],
      };
    };
    for (const s of seats) g.card(s, cardFor(s));

    g.phase(tx('查看身份', 'Your role'));
    await lookAtCards(g, withFall(tx('每部手機已經派了身份，也擲好了骰子。請偷偷查看，記住後按「我記住了」。請在桌子中間放一件小物品當作芝士。',
      'Every phone has a role and a dice roll. Look secretly and tap "Got it". Put a small object in the middle as the cheese.'), fall));

    // 4 players: each Sleepyhead with two different numbers picks one wake-up hour.
    if (four) {
      const choosers = seats.filter((s) => roleOf(s) !== 'thief' && dice[s - 1][0] !== dice[s - 1][1]);
      if (choosers.length) {
        const chosen = new Set();
        g.phase(tx('選擇醒來時間', 'Pick your hour'));
        g.panels((s) => {
          if (!choosers.includes(s)) return infoPanel(tx('⏳ 請稍等', '⏳ Please wait'), tx('其他玩家正在選擇醒來時間。', 'The others are picking their hour.'));
          return buttonsPanel('hour', tx('⏰ 選擇醒來時間', '⏰ Pick your hour'), tx('你擲了兩顆骰子，選其中一個點數作為醒來時間。', 'You rolled two dice. Pick one of them as your wake-up hour.'),
            dice[s - 1].map((d) => ({ id: String(d), label: tx(`${dieText(d)} 點`, `${dieText(d)} o'clock`), style: 'primary' })));
        });
        // Everyone gets a panel, so nobody can tell the thief from the waiting screen.
        g.handle((s, a, data) => {
          if (a !== 'hour' || !choosers.includes(s) || chosen.has(s)) return;
          const hour = Number(data.choice);
          if (!dice[s - 1].includes(hour)) return;
          wake[s] = [hour];
          chosen.add(s);
          g.card(s, cardFor(s));
          g.panel(s, infoPanel(tx('⏰ 已選擇', '⏰ Done'), tx(`你會在 ${hour} 點醒來。`, `You will wake at ${hour} o'clock.`), 'done'));
        });
        await g.say(tx('擲了兩顆不同點數的玩家，請在手機選擇醒來時間。', 'If your two dice differ, pick your wake-up hour on your phone.'));
        await g.waitFor(() => chosen.size >= choosers.length);
        g.handle(null);
        g.clearPanels();
      }
    }

    // ---------- night ----------
    g.phase(tx('夜晚', 'Night'), { night: true });
    const steps = [1, 2, 3, 4, 5, 6].map((x) => ({ id: x, icon: DICE[x], label: tx(`${x} 點`, `${x} o'clock`) }));
    if (picksFollower) steps.push({ id: 'f', icon: '🤝', label: tx('共犯', 'Followers') });
    g.track(steps, null);
    await g.say(four
      ? tx('天黑了，所有人請閉上眼睛。叫到你的時間時，睜開眼睛看手機。4 人遊戲不可以偷看骰子。', 'Night falls. Everyone, close your eyes. When your hour is called, open your eyes and look at your phone. No peeking in a 4-player game.')
      : tx('天黑了，所有人請閉上眼睛。叫到你的時間時，睜開眼睛看手機。只有你一個人醒來的話，可以偷看一位玩家的骰子。',
        'Night falls. Everyone, close your eyes. When your hour is called, open your eyes and look at your phone. If you are awake alone, you may peek at one die.'));
    await g.wait(2);

    const sec = setup.opts.hourSec;
    for (let hour = 1; hour <= 6; hour++) {
      const awake = seats.filter((s) => wake[s].includes(hour));
      const peeked = new Set();
      let choosing = null; // 5 players: witnesses the thief picks a Follower from
      let pickedBy = null; // 5 players with several witnesses: 'thief' or 'phone' once the Follower is picked
      g.phase(tx(`夜晚 · ${hour} 點`, `Night · ${hour} o'clock`), { night: true });
      g.track(steps, hour);

      const steal = () => {
        stolen = { hour, witnesses: awake.filter((x) => x !== thief) };
        log.push(stolen.witnesses.length
          ? tx(`${hour} 點：${who(thief)} 偷走了芝士，被 ${g.names(stolen.witnesses).zh} 看到`, `${hour} o'clock: ${who(thief)} stole the cheese, seen by ${g.names(stolen.witnesses).en}`)
          : tx(`${hour} 點：${who(thief)} 偷走了芝士，沒有人看到`, `${hour} o'clock: ${who(thief)} stole the cheese unseen`));
        g.note(thief, tx(`${hour} 點：你偷走了芝士。`, `${hour} o'clock: you stole the cheese.`));
        for (const s of stolen.witnesses) g.note(s, tx(`${hour} 點：你看到 ${who(thief)} 偷走了芝士！`, `${hour} o'clock: you saw ${who(thief)} steal the cheese!`));
        if (witness5rule && stolen.witnesses.length === 1) makeFollower5(stolen.witnesses[0]);
        if (witness5rule && stolen.witnesses.length > 1) choosing = stolen.witnesses;
      };
      const makeFollower5 = (s) => {
        followers.push(s);
        g.card(s, cardFor(s));
        g.note(s, tx(`你成為了芝士大盜 ${who(thief)} 的共犯！`, `You are now the Follower of the Cheese Thief, ${who(thief)}!`));
        g.note(thief, tx(`${who(s)} 成為了你的共犯。`, `${who(s)} is now your Follower.`));
        log.push(tx(`${who(s)} 成為共犯`, `${who(s)} became a Follower`));
      };

      // The thief steals at their hour; with 4 players and two hours they may wait for the second one.
      const lastThiefHour = Math.max(...wake[thief]);
      const thiefChooses = four && awake.includes(thief) && !stolen && hour !== lastThiefHour;
      for (const s of awake) g.note(s, awakeLine(s));
      if (awake.includes(thief) && !stolen && !thiefChooses) steal();

      function awakeLine(s) {
        const mates = awake.filter((x) => x !== s);
        return mates.length
          ? tx(`${hour} 點：和你一起醒來的是 ${g.names(mates).zh}。`, `${hour} o'clock: awake with you: ${g.names(mates).en}.`)
          : tx(`${hour} 點：只有你一個人醒來。`, `${hour} o'clock: you were awake alone.`);
      }
      const closeEyes = tx('記住後閉上眼睛。', 'Remember it and close your eyes.');
      const saw = tx(`🧀 你看到 ${who(thief)} 偷走了芝士！`, `🧀 You saw ${who(thief)} steal the cheese!`);
      const panelFor = (s) => {
        const mates = awake.filter((x) => x !== s);
        const lines = [awakeLine(s)];
        const witness5 = witness5rule && stolen?.hour === hour && stolen.witnesses.includes(s);
        // 5 players: the witnesses must know at once whether they changed sides, so that comes first and big.
        if (witness5 && followers.includes(s)) {
          return infoPanel(tx('🤝 你成為了共犯！', '🤝 You are now a Follower!'), [
            stolen.witnesses.length === 1
              ? tx(`只有你看到 ${who(thief)} 偷芝士，所以你成為了芝士大盜的共犯。`, `Only you saw ${who(thief)} steal the cheese, so you are now the Cheese Thief's Follower.`)
              : pickedBy === 'phone'
                ? tx(`時間到，手機替芝士大盜 ${who(thief)} 選了你做共犯。`, `Time ran out, so the phone picked you as the Follower of the Cheese Thief, ${who(thief)}.`)
                : tx(`芝士大盜 ${who(thief)} 選了你做共犯。`, `The Cheese Thief, ${who(thief)}, picked you as the Follower.`),
            tx('你現在和芝士大盜同一隊：大盜沒有被投中，你就勝利。', 'You are now on the thief\'s side: you win if the thief is not caught.'),
            awakeLine(s), closeEyes]);
        }
        if (witness5 && choosing) {
          return infoPanel(tx('⏳ 芝士大盜正在選共犯', '⏳ The thief is picking a Follower'), [
            tx(`大盜會在 ${g.names(choosing).zh} 之中選一位做共犯。請看著手機，結果很快會出現。`, `The thief picks one of ${g.names(choosing).en} as the Follower. Keep watching your phone for the result.`),
            saw, awakeLine(s)]);
        }
        if (witness5 && followers.length) {
          const f = followers[followers.length - 1];
          return infoPanel(tx('😴 你沒有被選中', '😴 You were not picked'), [
            tx(`共犯是 ${who(f)}。你仍然是貪睡鼠，和其他貪睡鼠同一隊。`, `The Follower is ${who(f)}. You are still a Sleepyhead, on the Sleepyheads' side.`),
            saw, awakeLine(s), closeEyes]);
        }
        if (stolen?.hour === hour) {
          lines.push(s === thief ? tx('🧀 你偷走了芝士。', '🧀 You stole the cheese.') : saw);
          if (s === thief && witness5rule && followers.length) lines.unshift(tx(`🤝 你的共犯是 ${who(followers[followers.length - 1])}。`, `🤝 Your Follower is ${who(followers[followers.length - 1])}.`));
        }
        const title = tx(`⏰ ${hour} 點，你醒來了`, `⏰ ${hour} o'clock, you are awake`);
        if (s === thief && choosing) {
          return pickPanel({ id: 'follower', title, text: [...lines, tx('選一位看到你的玩家成為共犯。', 'Pick one of the players who saw you to be your Follower.')], items: playerItems(g, choosing), rules: [{ group: 'p', count: 1 }], confirm: tx('確認', 'Confirm') });
        }
        if (s === thief && thiefChooses && !stolen) {
          return buttonsPanel('steal', title, [...lines, tx(`你在 ${wake[thief].join(' 點和 ')} 點都會醒來。現在偷芝士，還是等下一個時間？`, `You wake at ${wake[thief].join(' and ')} o'clock. Steal now, or wait for your next hour?`)],
            [{ id: 'now', label: tx('🧀 現在偷', '🧀 Steal now'), style: 'primary' }, { id: 'wait', label: tx('⏳ 等下一個時間', '⏳ Wait') }]);
        }
        if (!mates.length && !four && !peeked.has(s)) {
          return pickPanel({ id: 'peek', title, text: [...lines, tx('你可以偷看一位玩家的骰子（只可以看一次）。', "You may peek at one player's die (once).")], items: playerItems(g, seats.filter((x) => x !== s)), rules: [{ group: 'p', count: 1 }] });
        }
        return infoPanel(title, [...lines, closeEyes]);
      };
      const paint = () => { for (const s of awake) g.panel(s, panelFor(s)); };
      paint();

      g.handle((s, a, data) => {
        if (!awake.includes(s)) return;
        if (a === 'peek' && !peeked.has(s) && checkPick(panelFor(s), data.picked)) {
          peeked.add(s);
          const x = seatOf(data.picked[0]);
          const line = tx(`${who(x)} 的骰子：${dice[x - 1].map(dieText).join('、')}`, `${who(x)}'s die: ${dice[x - 1].map(dieText).join(', ')}`);
          g.note(s, line);
          log.push(tx(`${hour} 點：${who(s)} 偷看了 ${who(x)} 的骰子`, `${hour} o'clock: ${who(s)} peeked at ${who(x)}'s die`));
          g.panel(s, infoPanel(tx(`⏰ ${hour} 點`, `⏰ ${hour} o'clock`), [line, tx('記住後閉上眼睛。', 'Remember it and close your eyes.')], 'done'));
        } else if (a === 'steal' && s === thief && thiefChooses && !stolen) {
          if (data.choice === 'now') steal();
          else g.note(thief, tx(`${hour} 點：你決定等下一個時間才偷。`, `${hour} o'clock: you chose to wait.`));
          if (data.choice === 'now') paint();
          else g.panel(thief, infoPanel(tx(`⏰ ${hour} 點`, `⏰ ${hour} o'clock`), tx('你會在下一個時間偷芝士。', 'You will steal at your next hour.'), 'done'));
        } else if (a === 'follower' && s === thief && choosing && checkPick(panelFor(s), data.picked)) {
          const f = seatOf(data.picked[0]);
          choosing = null;
          pickedBy = 'thief';
          makeFollower5(f);
          paint();
        }
      });

      await g.say(tx(`${hour} 點。擲出 ${hour} 點的玩家請睜開眼睛，看你的手機。`, `${hour} o'clock. Players who rolled ${hour}, open your eyes and look at your phone.`));
      await g.timer(sec, { label: tx(`${hour} 點`, `${hour} o'clock`) });
      g.handle(null);
      if (choosing) { // time ran out: the phone picks for the thief, and everyone awake gets a moment to read it
        const f = choosing[randInt(0, choosing.length - 1)];
        choosing = null;
        pickedBy = 'phone';
        makeFollower5(f);
        paint();
      }
      if (pickedBy) { // the pick may land in the last second: keep the result up long enough to read
        if (pickedBy === 'phone') await g.say(tx('時間到，手機已經替芝士大盜選了共犯。醒著的玩家請看手機。', 'Time is up: the phone picked the Follower for the thief. If you are awake, look at your phone.'));
        await g.timer(6, { label: tx('看結果', 'Read it') });
      }
      for (const s of awake) g.panel(s, null);
      await g.say(tx(`${hour} 點的玩家請閉上眼睛。`, `${hour} o'clock players, close your eyes.`), { after: 0.8 });
    }

    // ---------- Followers (6 or more players, or 5 with different hours) ----------
    if (picksFollower) {
      const k = followerCount(n);
      g.phase(tx('夜晚 · 選共犯', 'Night · Followers'), { night: true });
      g.track(steps, 'f');
      const cands = seats.filter((s) => s !== thief);
      const panel = pickPanel({
        id: 'pick', title: tx('🧀 選共犯', '🧀 Pick your Followers'),
        text: k === 1 ? tx('選一位玩家成為你的共犯。', 'Pick one player to be your Follower.') : tx(`選${k === 2 ? '兩' : '三'}位玩家成為你的共犯。`, `Pick ${k === 2 ? 'two' : 'three'} players to be your Followers.`),
        items: playerItems(g, cands), rules: [{ group: 'p', count: k }], confirm: tx('確認', 'Confirm'),
      });
      g.panel(thief, panel);
      let picked = null;
      g.handle((s, a, data) => {
        if (s !== thief || a !== 'pick' || picked || !checkPick(panel, data.picked)) return;
        picked = data.picked.map(seatOf);
        g.panel(thief, infoPanel(panel.title, tx(`你選了 ${g.names(picked).zh}。`, `You picked ${g.names(picked).en}.`), 'done'));
      });
      await g.say(tx('芝士大盜請睜開眼睛，在手機選擇共犯。', 'Cheese Thief, open your eyes and pick your Followers on your phone.'));
      await g.timer(k > 2 ? 20 : 15, { label: tx('選共犯', 'Followers'), until: () => !!picked });
      g.handle(null);
      picked ??= shuffle(cands).slice(0, k);
      followers.push(...picked);
      log.push(tx(`芝士大盜選了 ${g.names(picked).zh} 做共犯`, `The thief picked ${g.names(picked).en} as Followers`));
      g.note(thief, tx(`你的共犯：${g.names(picked).zh}${n === 7 ? '（他們不知道你是誰）' : ''}`, `Your Followers: ${g.names(picked).en}${n === 7 ? ' (they do not know who you are)' : ''}`));
      const others = (list) => (list.length === 1 ? tx(`另一位共犯是 ${g.names(list).zh}。`, `the other Follower is ${g.names(list).en}.`) : tx(`其他共犯是 ${g.names(list).zh}。`, `the other Followers are ${g.names(list).en}.`));
      for (const f of picked) {
        const mate = picked.filter((x) => x !== f);
        const line = n <= 6
          ? tx(`你是共犯！芝士大盜是 ${who(thief)}。`, `You are a Follower! The Cheese Thief is ${who(thief)}.`)
          : n === 7
            ? tx(`你是共犯！另一位共犯是 ${g.names(mate).zh}。你不知道誰是芝士大盜。`, `You are a Follower! The other Follower is ${g.names(mate).en}. You do not know who the thief is.`)
            : tx(`你是共犯！芝士大盜是 ${who(thief)}，${others(mate).zh}`, `You are a Follower! The Cheese Thief is ${who(thief)} and ${others(mate).en}`);
        g.note(f, line);
        g.card(f, cardFor(f));
      }
      // Nobody can know they were picked with their eyes closed, so every phone gets an answer at the
      // same moment and everyone looks: the table cannot tell the Followers from the rest.
      const close = tx('記住後閉上眼睛。', 'Remember it and close your eyes.');
      g.panels((s) => {
        if (picked.includes(s)) {
          const mate = picked.filter((x) => x !== s);
          return infoPanel(tx('🤝 你被選中做共犯！', '🤝 You were picked as a Follower!'), [
            n <= 6 ? tx(`芝士大盜是 ${who(thief)}。`, `The Cheese Thief is ${who(thief)}.`)
              : n === 7 ? tx(`另一位共犯是 ${g.names(mate).zh}。你不知道誰是芝士大盜。`, `The other Follower is ${g.names(mate).en}. You do not know who the thief is.`)
                : tx(`芝士大盜是 ${who(thief)}，${others(mate).zh}`, `The Cheese Thief is ${who(thief)} and ${others(mate).en}`),
            tx('你現在和芝士大盜同一隊：大盜沒有被投中，你就勝利。', 'You are now on the thief\'s side: you win if the thief is not caught.'), ...(roleOf(s) === 'fall' ? [FALL_FOLLOWER] : []), close]);
        }
        if (s === thief) return infoPanel(tx('🤝 你的共犯', '🤝 Your Followers'), [tx(`你的共犯：${g.names(picked).zh}`, `Your Followers: ${g.names(picked).en}`), close]);
        return infoPanel(tx('😴 你沒有被選中', '😴 You were not picked'), [tx('你不是共犯，身份沒有改變。', 'You are not a Follower; your role has not changed.'), close]);
      });
      await g.say(tx('芝士大盜請閉上眼睛。所有人請睜開眼睛，用手遮住手機，看看自己有沒有被選中做共犯。', 'Cheese Thief, close your eyes. Now everyone open your eyes, shield your phone and see whether you were picked as a Follower.'));
      await g.timer(8, { label: tx('共犯', 'Followers') });
      g.clearPanels();
      await g.say(tx('所有人請閉上眼睛。', 'Everyone, close your eyes.'), { after: 0.8 });
    }

    // ---------- day ----------
    g.track(null);
    g.phase(tx('白天', 'Day'));
    await discuss(g, setup.opts.talk * 60, withFall(tx('天亮了！所有人請睜開眼睛。芝士不見了！開始討論誰是芝士大盜。', 'Dawn! Everyone open your eyes. The cheese is gone! Discuss who the Cheese Thief is.'), fall));
    g.phase(tx('投票', 'Vote'));
    const votes = await vote(g, { text: tx('投票時間！請在手機選擇你認為是芝士大盜的玩家。', 'Time to vote! Pick the Cheese Thief on your phone.') });

    // ---------- result ----------
    g.phase(tx('結算', 'Result'));
    const { count, top } = tally(votes, seats);
    const winner = cheeseWinner(roles, top);
    g.setResult(winner);
    for (const s of seats) g.outcome(s, cheesePersonal(roleOf(s), followers.includes(s), winner) ? 'win' : 'lose');
    g.reveal({
      rows: seats.map((s) => ({
        seat: s, name: who(s), team: followers.includes(s) ? 'evil' : R[roleOf(s)].team, top: top.includes(s), dead: false,
        main: tx(`${R[roleOf(s)].emoji} ${R[roleOf(s)].name.zh}${followers.includes(s) ? '（共犯）' : ''}`, `${R[roleOf(s)].emoji} ${R[roleOf(s)].name.en}${followers.includes(s) ? ' (Follower)' : ''}`),
        sub: dice[s - 1].map(dieText).join('  '),
        votes: count[s],
        votedFor: votes.has(s) ? who(votes.get(s)) : null,
      })),
      log,
      winner: RESULT[winner],
      team: winner,
    });
    await g.say(tx(`芝士大盜是 ${who(thief)}！`, `The Cheese Thief was ${who(thief)}!`));
    await g.say(RESULT[winner]);
  },
};
