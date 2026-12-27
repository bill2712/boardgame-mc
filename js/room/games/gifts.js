// Gift Swap Mayhem: everyone brings a real wrapped gift. The phones number them, hand them out at random,
// deal the party cards that force people to swap, and run the votes for the best and the worst gift.
// Only the phones know who brought what until the very end.

import { tx, shuffle, pick, randInt, ucfirst } from '../../util.js';
import { pickPanel, inputPanel, infoPanel, buttonsPanel, checkPick } from '../runtime.js';
import { engine, collect, tally, randomStart } from './common.js';
import { here } from './fresh.js';

export const PTS = { best: 3, funny: 2, heart: 2, guess: 2 };
const TURN_SEC = 30;   // choosing a card or a player
const SHIELD_SEC = 10; // answering a forced swap

/** Small acts for "earn your swap". Nothing embarrassing, nothing that needs a prop. */
export const ACTS = [
  ['用歌聲讚美你想要的禮物十秒', 'Sing the praises of the gift you want for ten seconds'],
  ['扮電視購物主持，推銷自己手上的禮物', 'Sell the gift you hold like a shopping channel host'],
  ['假裝收到世界上最好的禮物，表演你的反應', 'Act out getting the best gift in the world'],
  ['假裝收到不喜歡的禮物，但要保持禮貌', 'Act out getting a gift you dislike while staying polite'],
  ['用慢動作表演拆禮物', 'Unwrap an invisible gift in slow motion'],
  ['抱著禮物跳十秒舞', 'Dance with your gift for ten seconds'],
  ['不說話，用動作求大家讓你換禮物', 'Beg for a swap without saying a word'],
  ['用三個原因說服大家，你值得更好的禮物', 'Give three reasons why you deserve a better gift'],
  ['扮聖誕老人笑三聲，再講一句祝福', 'Laugh like Santa and give a blessing'],
  ['為自己手上的禮物編一個感人的小故事', 'Make up a touching little story about the gift you hold'],
  ['扮機械人派禮物', 'Be a robot delivering presents'],
  ['用新聞報道員的語氣，報道這場交換禮物大亂鬥', 'Report on this gift swap like a news anchor'],
  ['說出五種你一定不想收到的禮物，限時十五秒', 'Name five gifts you never want, in fifteen seconds'],
  ['對著手上的禮物深情告白', 'Declare your love to the gift you hold'],
  ['扮一種動物，然後保護你的禮物', 'Be an animal guarding its gift'],
  ['帶領大家一起倒數，再一起歡呼', 'Lead everyone in a countdown and a cheer'],
  ['扮時裝模特兒，拿著禮物走一圈', 'Walk the catwalk with your gift'],
  ['用唱歌的方式說出你今天做過的三件事', 'Sing three things you did today'],
  ['讚美左邊和右邊的玩家各一句', 'Pay a compliment to the players on your left and right'],
  ['扮演一份等了很久都沒有人拆的禮物', 'Be a gift that nobody has opened for ages'],
  ['擺三個不同的拍照姿勢', 'Strike three different photo poses'],
  ['用廣告口吻介紹房間裡的任何一件東西', 'Advertise any object in the room'],
  ['模仿一種交通工具的聲音，讓大家猜', 'Imitate the sound of a vehicle until someone guesses it'],
  ['說一個很冷的笑話', 'Tell a really bad joke'],
];

/** For whoever brought the worst gift: quick, kind and funny. */
export const FORFEITS = [
  ['為在場每一位玩家斟一次飲品', 'Pour everyone a drink'],
  ['用最誠懇的語氣，向收到禮物的人道歉', 'Apologise to the person who got it, as sincerely as you can'],
  ['用三十秒推銷這份禮物，直到有人說想要', 'Sell this gift for thirty seconds, or until someone wants it'],
  ['唱一句生日歌，但是要唱得很傷心', 'Sing one line of Happy Birthday as sadly as you can'],
  ['擺一個得獎姿勢，讓大家拍照', 'Strike a winner\'s pose for a photo'],
  ['發表二十秒「最差禮物」得獎感言', 'Give a twenty-second acceptance speech for the worst gift'],
  ['讚美收到禮物的人三次', 'Pay three compliments to the person who got it'],
  ['做五下深蹲，每一下說一個優點', 'Do five squats and name something good about the gift each time'],
  ['用動作表演這份禮物的用法，不可以說話', 'Show how to use the gift without a word'],
  ['為大家拍一張集體照', 'Take a group photo of everyone'],
  ['跳十秒最誇張的舞', 'Do your wildest dance for ten seconds'],
  ['下一次聚會負責帶零食', 'Bring the snacks to the next party'],
  ['扮這份禮物，介紹自己的優點', 'Speak as the gift and list your own good points'],
  ['和收到禮物的人擊掌三次', 'High-five the person who got it three times'],
  ['用非常感動的語氣，讀出禮物包裝上的任何文字', 'Read any words on the packaging as if you were deeply moved'],
  ['為最差的禮物即興作一句廣告歌', 'Make up a one-line jingle for the worst gift'],
  ['閉上眼睛轉兩圈，然後說「我下次會努力」', 'Spin twice with your eyes closed and promise to do better'],
  ['由大家決定你要扮哪一種動物十秒', 'The table picks an animal for you to be for ten seconds'],
];

/** The party cards. w: how many are in the deck; c: colours. */
export const CARDS = {
  force: { e: '🫳', w: 6, c: ['#c2185b', '#c92a2a', '#b34700'], t: ['強搶！', 'Force a swap!'], d: ['選一位玩家，迫對方和你交換禮物', 'Pick a player and make them swap with you'] },
  match: { e: '💘', w: 3, c: ['#c2185b', '#8e24aa', '#5f3dc4'], t: ['亂點鴛鴦', 'Matchmaker'], d: ['選另外兩位玩家，迫他們互相交換', 'Pick two other players and make them swap with each other'] },
  storm: { e: '🌀', w: 1, c: ['#1864ab', '#0b7285', '#5f3dc4'], t: ['十號風球', 'Typhoon'], d: ['全場的禮物重新洗牌！上了鎖的不受影響', 'All the gifts are shuffled! Locked ones stay put'] },
  duel: { e: '✊', w: 3, c: ['#c92a2a', '#8e24aa', '#1864ab'], t: ['猜拳決鬥', 'Duel'], d: ['選一位對手猜拳，贏的人決定換不換', 'Play rock-paper-scissors; the winner decides whether to swap'] },
  shake: { e: '👂', w: 2, c: ['#23722f', '#0b7285', '#1864ab'], t: ['搖一搖', 'Shake it'], d: ['拿起一份禮物搖一搖、聽一聽，然後決定要不要搶', 'Pick up a gift, shake it, listen, then decide whether to take it'] },
  fate: { e: '🎯', w: 2, c: ['#5f3dc4', '#1864ab', '#c2185b'], t: ['命運輪盤', 'Wheel of fate'], d: ['手機隨機選一位玩家和你交換，護盾也擋不住', 'The phone picks who swaps with you. Shields do not help'] },
  hint: { e: '🔍', w: 2, c: ['#0b7285', '#23722f', '#8a5a00'], t: ['逼供', 'Spill it'], d: ['選一份禮物，神秘送禮者要寫一個新提示，然後你決定要不要搶', 'Pick a gift: its secret giver must write a new hint, then you decide whether to take it'] },
  act: { e: '🎤', w: 3, c: ['#b34700', '#c2185b', '#8e24aa'], t: ['才藝交換', 'Earn it'], d: ['表演一個小任務，大家滿意的話，你可以和任何人交換，護盾也擋不住', 'Do a small act. If the crowd approves, swap with anyone, and shields do not help'] },
  lock: { e: '🔒', w: 2, c: ['#3b4a63', '#1864ab', '#0b7285'], t: ['上鎖', 'Lock'], d: ['下次輪到你之前，沒有人可以動你的禮物', 'Nobody can touch your gift until your next turn'] },
  steal: { e: '🥷', w: 1, c: ['#343a40', '#8e24aa', '#c2185b'], t: ['偷護盾', 'Shield thief'], d: ['偷走一位玩家的護盾', 'Steal a shield from another player'] },
  chain: { e: '⛓️', w: 2, c: ['#b34700', '#c92a2a', '#8e24aa'], t: ['連鎖反應', 'Chain reaction'], d: ['迫一位玩家和你交換，然後輪到對方去迫另一位', 'Make a player swap with you. Then they force somebody else'] },
  crowd: { e: '📣', w: 2, c: ['#8a5a00', '#c92a2a', '#c2185b'], t: ['全民公審', 'Crowd decides'], d: ['大家投票，決定誰要和你交換，護盾也擋不住', 'Everyone votes on who swaps with you. Shields do not help'] },
  dare: { e: '😈', w: 3, c: ['#8e24aa', '#c2185b', '#b34700'], t: ['交換或表演', 'Swap or show'], d: ['選一位玩家：對方要和你交換，或者表演一個小任務', 'Pick a player: they swap with you or perform a small act'] },
  merry: { e: '🎠', w: 1, c: ['#c2185b', '#5f3dc4', '#0b7285'], t: ['旋轉木馬', 'Merry-go-round'], d: ['所有沒有上鎖的禮物，一起傳給名單上的下一位', 'Every unlocked gift moves on to the next player on the list'] },
  spy: { e: '🕵️', w: 2, c: ['#343a40', '#1864ab', '#23722f'], t: ['內幕消息', 'Inside info'], d: ['選一份禮物，手機會偷偷告訴你是誰送的', 'Pick a gift and your phone secretly tells you who brought it'] },
  charm: { e: '🛡️', w: 1, c: ['#1864ab', '#5f3dc4', '#8e24aa'], t: ['護身符', 'Lucky charm'], d: ['多拿一個護盾，保護你的禮物', 'Get one more shield to protect your gift'] },
};
const T = (w) => tx(w[0], w[1]);
const cardName = (k) => tx(`${CARDS[k].e} ${CARDS[k].t[0]}`, `${CARDS[k].e} ${CARDS[k].t[1]}`);

/** Backdrops: every turn and every step of the party has its own three colours. */
const TINTS = [['#ff3d81', '#ffb300', '#7c4dff'], ['#00c2ff', '#7c4dff', '#ff4fa3'], ['#00d68f', '#00b8ff', '#ffe14d'], ['#ff6b2c', '#ff2e63', '#ffd23f'], ['#b14dff', '#ff4fa3', '#4dd2ff'],
  ['#ffd23f', '#ff6b2c', '#00d68f'], ['#ff4fa3', '#4d7cff', '#4dffd2'], ['#8be300', '#00c2ff', '#ff3d81'], ['#4d7cff', '#00d68f', '#ffb300'], ['#ff2e63', '#b14dff', '#ffe14d']];

const RPS = { r: ['✊', '石頭', 'Rock', 's'], p: ['✋', '布', 'Paper', 'r'], s: ['✌️', '剪刀', 'Scissors', 'p'] };

const RPS_C = { r: ['#c92a2a', '#c2185b', '#b34700'], p: ['#23722f', '#0b7285', '#1864ab'], s: ['#5f3dc4', '#8e24aa', '#c2185b'] };

const BUDGET = [['any', '沒有限制', 'No limit'], ['50', '$50 或以下', 'Up to $50'], ['100', '$100 或以下', 'Up to $100'], ['200', '$200 或以下', 'Up to $200'], ['0', '不用花錢（家裡找）', 'Free (find it at home)']];
const THEME = [['any', '甚麼都可以', 'Anything goes'], ['weird', '越奇怪越好', 'The weirder the better'], ['useful', '實用', 'Useful'], ['handmade', '親手做', 'Handmade'], ['snack', '好吃的', 'Something tasty'], ['colour', '指定顏色：紅色', 'Something red'], ['nostalgia', '童年回憶', 'Childhood memories']];
const select = (id, label, list) => ({ id, type: 'select', label, default: 'any', choices: list.map(([value, zh, en]) => ({ value, label: tx(zh, en) })) });
const labelOf = (list, v) => { const x = list.find((y) => y[0] === v) || list[0]; return tx(x[1], x[2]); };

const clean = (v, max) => [...String(v ?? '').replace(/\s+/g, ' ').trim()].slice(0, max).join('');
const same = (s) => tx(s, s);

/** About how long a game takes, to the nearest five minutes. */
export const minutes = (o, n) => Math.max(10, Math.round((n * (o.rounds || 1) * 45 + n * (o.open === 'all' ? 6 : 35) + 300) / 60 / 5) * 5);

export const giftSwap = engine({
  id: 'gift-swap', min: 3, max: 20, party: true,
  options: [
    { id: 'rounds', label: tx('交換回合（每人輪到幾次）', 'Swap rounds (turns each)'), min: 1, max: 4, step: 1, default: 2 },
    { id: 'shields', label: tx('每人護盾數目（可以擋住強搶）', 'Shields each (they block a forced swap)'), min: 0, max: 2, step: 1, default: 1 },
    { id: 'finale', type: 'toggle', label: tx('最後全民公投：要不要再來一場十號風球', 'Final vote: one last typhoon?'), default: true },
    { id: 'open', type: 'select', label: tx('拆禮物方式', 'Opening the gifts'), default: 'one', choices: [{ value: 'one', label: tx('逐份拆，一起看', 'One by one') }, { value: 'all', label: tx('一起拆（較快）', 'All at once (faster)') }] },
    { id: 'guess', type: 'toggle', label: tx('猜猜誰送的', 'Guess who gave it'), default: true },
    { id: 'more', type: 'toggle', label: tx('加投「最搞笑」和「最有心思」', 'Also vote for the funniest and the most thoughtful'), default: true },
    { id: 'forfeit', type: 'toggle', label: tx('最差禮物的送禮者要接受小懲罰', 'A small forfeit for the worst gift'), default: true },
    { id: 'comfort', type: 'toggle', label: tx('拿到最差禮物的人可以最後交換一次', 'Whoever got the worst gift may swap one last time'), default: true },
    select('budget', tx('禮物預算', 'Budget'), BUDGET),
    select('theme', tx('禮物主題', 'Gift theme'), THEME),
  ],
  summary(s, n) {
    const o = s.opts;
    const min = minutes(o, n);
    const b = labelOf(BUDGET, o.budget);
    const t = labelOf(THEME, o.theme);
    return tx(`${n} 份禮物 · 每人輪到 ${o.rounds} 次 · 大約 ${min} 分鐘${min >= 45 ? '（想快一點，可以減少回合或選「一起拆」）' : ''} · 預算：${b.zh} · 主題：${t.zh}`, `${n} gifts · ${o.rounds} turn${o.rounds === 1 ? '' : 's'} each · about ${min} min${min >= 45 ? ' (for a faster game, use fewer rounds or open all at once)' : ''} · budget: ${b.en} · theme: ${t.en}`);
  },

  finish: { icon: '🎁', label: tx('拆禮物', 'Open now'), done: tx('準備拆', 'Opening') },

  async run(g, setup) {
    const o = setup.opts;
    const all = g.range();
    const live = () => here(g, all);
    const numbers = shuffle(all.map((_, i) => i + 1));
    const brought = new Map(all.map((s, i) => [s, numbers[i]])); // seat → the number of the gift they brought
    const giver = new Map(all.map((s) => [brought.get(s), s]));  // number → who brought it (secret)
    const held = new Map();                                      // seat → the number they hold
    const hints = new Map();                                     // number → what its giver says about it
    const what = new Map();                                      // number → what it turned out to be
    const opened = new Set();
    const shields = new Map(all.map((s) => [s, o.shields]));
    const locks = new Set();
    const known = new Set();                                     // numbers whose giver is public
    const log = [];
    let burst = 0;

    const no = (k) => tx(`${k} 號`, `No. ${k}`);
    const gift = (k) => (what.get(k) ? tx(`${k} 號「${what.get(k)}」`, `No. ${k} "${what.get(k)}"`) : tx(`${k} 號禮物`, `gift No. ${k}`));
    const holder = (k) => [...held].find(([, x]) => x === k)?.[0];
    const targets = (s) => live().filter((x) => x !== s && !locks.has(x));

    /** Every gift on the table: its box, who holds it and what its giver says. */
    const table = (moved = [], title = null) => ({
      kind: 'gifts', title,
      items: live().filter((s) => held.has(s)).map((s) => {
        const k = held.get(s);
        return {
          n: k, seat: s, who: g.name(s), hint: opened.has(k) ? null : hints.get(k) || null, open: opened.has(k), what: what.get(k) || null,
          lock: locks.has(s), shields: opened.size ? 0 : shields.get(s), moved: moved.includes(s), by: known.has(k) ? g.name(giver.get(k)) : null,
        };
      }).sort((a, b) => a.n - b.n),
    });
    const show = (top, moved) => g.board([top, table(moved)].filter(Boolean));
    const act = (e, big, sub = null, c = ['#5f3dc4', '#c2185b', '#b34700'], more = {}) => ({ kind: 'act', emoji: e, big, sub, c, ...more });
    /** Confetti and flying emoji on every phone, once per board. */
    const boom = (...fx) => ({ burst: ++burst, fx });
    let shade = randInt(0, TINTS.length - 1);
    const phase = (title) => g.phase(title, { tint: TINTS[shade++ % TINTS.length] });
    const wait = (title, text) => infoPanel(title, text, 'done');

    /** Gifts change hands: every phone involved says what goes where, until they have done it. */
    async function move(to, say, top = null) {
      const old = new Map(held);
      const moved = [...to.keys()].filter((s) => old.get(s) !== to.get(s));
      if (!moved.length) return;
      for (const s of moved) held.set(s, to.get(s));
      const [a, b] = moved;
      show(top || (moved.length === 2 ? { kind: 'swap', ...boom('🎁', '🔁', '✨'), a: { who: g.name(a), n: old.get(a) }, b: { who: g.name(b), n: old.get(b) } } : null), moved);
      await collect(g, {
        seats: moved, action: 'moved', sec: moved.length > 2 ? 40 : 20, say, label: tx('已換好', 'Swapped'),
        panel: (s) => buttonsPanel('moved', tx('🔁 交換禮物！', '🔁 Swap!'), [
          tx(`把 ${old.get(s)} 號交給 ${g.name(holder(old.get(s)))}。`, `Hand No. ${old.get(s)} to ${g.name(holder(old.get(s)))}.`),
          tx(`你現在的禮物是 ${held.get(s)} 號。`, `Your gift is now No. ${held.get(s)}.`),
        ], [{ id: 'ok', label: tx('✅ 換好了', '✅ Done'), style: 'primary' }]),
        validate: (s, d) => (d.choice === 'ok' ? true : null),
        done: () => wait(tx('✅ 換好了', '✅ Done'), tx('拿好你的新禮物，暫時不要拆！', 'Hold on to your new gift. No opening yet!')),
      });
    }
    /** Two players swap. False if one of them has left in the meantime. */
    async function swap(a, b, how, say) {
      if (g.isGone(a) || g.isGone(b)) { await g.say(tx('有玩家離開了，這次不用交換。', 'Somebody has left, so there is no swap.')); return false; }
      log.push(tx(`${how.zh}：${g.name(a)} 和 ${g.name(b)} 交換了`, `${how.en}: ${g.name(a)} and ${g.name(b)} swapped`));
      await move(new Map([[a, held.get(b)], [b, held.get(a)]]), say);
      return true;
    }
    /** Everybody's gift goes to somebody else, in one big random circle. */
    const circle = (seats) => { const r = shuffle(seats); return new Map(r.map((s, i) => [s, held.get(r[(i + 1) % r.length])])); };

    /** A gift in a list to pick from: its holder and shield, or what it is once it has been opened. */
    const giftItem = (x) => {
      const k = held.get(x);
      const name = g.name(x);
      if (opened.has(k)) return { gift: k, open: true, label: what.get(k) ? same(what.get(k)) : no(k), sub: tx(`${k} 號 · ${name}`, `No. ${k} · ${name}`) };
      const sh = '🛡️'.repeat(shields.get(x));
      return { gift: k, label: same(name), sub: tx(`${k} 號 ${sh}`.trim(), `No. ${k} ${sh}`.trim()) };
    };
    /** One player picks one or more gifts (shown as boxes with the holder's name). Returns seats, or null. */
    async function choose(s, { seats, count = 1, title, text, none = null, say = null, sec = TURN_SEC, item = giftItem }) {
      const panel = pickPanel({
        id: 'gift', title, text, rules: [{ group: 'g', count }], none, confirm: tx('✅ 決定了', '✅ Confirm'),
        items: seats.map((x) => ({ id: `g${x}`, group: 'g', ...item(x) })),
      });
      const ans = await collect(g, {
        seats: [s], action: 'gift', sec, say, panel: () => panel,
        validate: (_, d) => { const r = checkPick(panel, d.picked); return r === 'none' ? 'none' : r ? d.picked.map((x) => Number(x.slice(1))) : null; },
        done: () => wait(tx('✅ 決定了', '✅ Done'), tx('看看會發生甚麼事……', 'Let us see what happens...')),
      });
      const v = ans.get(s);
      return Array.isArray(v) ? v : v === 'none' ? 'none' : null;
    }
    /** A yes/no question for one player. */
    async function ask(s, title, text, yes, nope, say = null, silent = false) {
      const ans = await collect(g, {
        seats: [s], action: 'ask', sec: TURN_SEC, say,
        panel: () => buttonsPanel('ask', title, text, [{ id: 'yes', label: yes, style: 'primary' }, { id: 'no', label: nope }]),
        validate: (_, d) => (['yes', 'no'].includes(d.choice) ? d.choice : null),
      });
      return ans.has(s) ? ans.get(s) === 'yes' : silent; // silent: what no answer means
    }

    /** Anyone about to lose their gift may use a shield. Returns the seat that blocked, or null. */
    async function blocked(seats, say) {
      const can = seats.filter((s) => shields.get(s) > 0 && !g.isGone(s));
      if (!can.length) { await g.say(say); return null; }
      const ans = await collect(g, {
        seats: can, action: 'shield', sec: SHIELD_SEC, say, timerLabel: tx('用不用護盾？', 'Shield?'),
        panel: (s) => buttonsPanel('shield', tx('😱 有人要動你的禮物！', '😱 Somebody is after your gift!'), tx(`你有 ${shields.get(s)} 個護盾。要用嗎？`, `You have ${shields.get(s)} shield${shields.get(s) === 1 ? '' : 's'}. Use one?`), [
          { id: 'block', label: tx('🛡️ 用護盾擋住！', '🛡️ Block it!'), style: 'primary' }, { id: 'take', label: tx('😌 接受命運', '😌 Let it happen') }]),
        validate: (_, d) => (['block', 'take'].includes(d.choice) ? d.choice : null),
      });
      const by = can.find((s) => ans.get(s) === 'block');
      if (by == null) return null;
      shields.set(by, shields.get(by) - 1);
      log.push(tx(`${g.name(by)} 用護盾擋住了交換`, `${g.name(by)} blocked a swap with a shield`));
      show(act('🛡️', tx('擋住了！', 'Blocked!'), tx(`${g.name(by)} 用了一個護盾`, `${g.name(by)} used a shield`), ['#1864ab', '#0b7285', '#5f3dc4'], boom('🛡️', '💥', '✨')));
      await g.say(tx(`${g.name(by)} 用護盾擋住了！`, `${g.name(by)} blocked it with a shield!`), { after: 1 });
      return by;
    }
    async function force(s, t, k) {
      show(act('😱', tx(`${g.name(s)} ➜ ${g.name(t)}`, `${g.name(s)} ➜ ${g.name(t)}`), tx(`想要 ${held.get(t)} 號禮物！`, `Wants gift No. ${held.get(t)}!`), CARDS[k].c, boom(CARDS[k].e, '😱', '🎁')));
      if (await blocked([t], tx(`${g.name(s)} 要搶 ${g.name(t)} 的 ${held.get(t)} 號禮物！`, `${g.name(s)} wants ${g.name(t)}'s gift, No. ${held.get(t)}!`)) != null) return false;
      return swap(s, t, T(CARDS[k].t), tx(`${g.name(s)} 和 ${g.name(t)}，交換禮物！`, `${g.name(s)} and ${g.name(t)}, swap gifts!`));
    }
    /** One player performs a small act, for as long as they like up to a minute. */
    async function perform(s, k) {
      const task = g.draw(ACTS);
      show(act('🎤', T(task), tx(`${g.name(s)} 的才藝時間`, `${g.name(s)} takes the stage`), CARDS[k].c, boom('🎤', '🎶', '⭐')));
      let done = false;
      g.panels((x) => (x === s ? buttonsPanel('acted', tx('🎤 輪到你表演！', '🎤 Your show!'), T(task), [{ id: 'ok', label: tx('🎬 表演完了', '🎬 Done'), style: 'primary' }]) : null));
      g.handle((x, a) => { if (x === s && a === 'acted') { done = true; g.panel(s, wait(tx('🎬 表演完了', '🎬 Done'), tx('辛苦了！', 'Well done!'))); } });
      await g.say(tx(`${g.name(s)} 的任務：${task[0]}！`, `${g.name(s)}, your task: ${task[1]}!`));
      await g.timer(60, { label: tx('表演', 'Show'), until: () => done, talk: true });
      g.handle(null);
      g.clearPanels();
    }

    // ---------- the cards ----------
    const play = {
      async force(s) {
        const v = await choose(s, { seats: targets(s), title: tx('🫳 要搶誰的禮物？', '🫳 Whose gift do you want?'), text: o.shields ? tx('對方有護盾的話，可能會擋住你。', 'Someone with a shield may block you.') : null });
        if (v) await force(s, v[0], 'force');
        return !!v;
      },
      async match(s) {
        const v = await choose(s, { seats: targets(s), count: 2, title: tx('💘 要誰和誰交換？', '💘 Who swaps with whom?'), text: tx('選兩位玩家，迫他們互相交換。', 'Pick two players and make them swap.') });
        if (!v) return false;
        const [a, b] = v;
        show(act('💘', tx(`${g.name(a)} ❤️ ${g.name(b)}`, `${g.name(a)} ❤️ ${g.name(b)}`), tx('天生一對，快點交換！', 'Made for each other. Swap!'), CARDS.match.c, boom('💘', '💖', '💕')));
        if (await blocked([a, b], tx(`${g.name(s)} 要 ${g.name(a)} 和 ${g.name(b)} 交換禮物！`, `${g.name(s)} wants ${g.name(a)} and ${g.name(b)} to swap!`)) != null) return true;
        await swap(a, b, T(CARDS.match.t), tx(`${g.name(a)} 和 ${g.name(b)}，交換禮物！`, `${g.name(a)} and ${g.name(b)}, swap gifts!`));
        return true;
      },
      async storm() { await typhoon(live().filter((x) => !locks.has(x))); return true; },
      async duel(s) {
        const v = await choose(s, { seats: targets(s), title: tx('✊ 要和誰決鬥？', '✊ Who do you challenge?'), text: tx('贏的人決定換不換，護盾沒有用。', 'The winner decides whether to swap. Shields do not help.') });
        if (!v) return false;
        const t = v[0];
        let win = null;
        for (let k = 0; k < 3 && win == null; k++) {
          show(act('✊✋✌️', tx(`${g.name(s)} 對 ${g.name(t)}`, `${g.name(s)} vs ${g.name(t)}`), k ? tx('平手，再來！', 'A draw. Again!') : tx('猜拳決鬥！', 'Rock, paper, scissors!'), CARDS.duel.c, k ? {} : boom('✊', '✋', '✌️')));
          const ans = await collect(g, {
            seats: [s, t], action: 'rps', sec: 12, label: tx('已出拳', 'Thrown'),
            say: k ? tx('平手！再來一次！', 'A draw! Again!') : tx(`${g.name(s)} 挑戰 ${g.name(t)}！剪刀、石頭、布！`, `${g.name(s)} challenges ${g.name(t)}! Rock, paper, scissors!`),
            panel: () => buttonsPanel('rps', k ? tx(`出拳！（第 ${k + 1} 次）`, `Throw! (try ${k + 1})`) : tx('出拳！', 'Throw!'), null, Object.entries(RPS).map(([id, x]) => ({ id, label: tx(`${x[0]} ${x[1]}`, `${x[0]} ${x[2]}`), sub: null, c: RPS_C[id] }))),
            validate: (_, d) => (RPS[d.choice] ? d.choice : null),
          });
          const [a, b] = [s, t].map((x) => ans.get(x) || pick(Object.keys(RPS)));
          show(act(`${RPS[a][0]} ${RPS[b][0]}`, tx(`${g.name(s)} 對 ${g.name(t)}`, `${g.name(s)} vs ${g.name(t)}`), null, CARDS.duel.c));
          if (a !== b) win = RPS[a][3] === b ? s : t; else await g.wait(1.5);
        }
        win ??= pick([s, t]);
        const swapIt = await ask(win, tx('🏆 你贏了決鬥！', '🏆 You won the duel!'), tx('要不要交換你們的禮物？', 'Swap your gifts?'), tx('🔁 交換！', '🔁 Swap!'), tx('🙅 保留我的', '🙅 Keep mine'), tx(`${g.name(win)} 勝出！由你決定換不換。`, `${g.name(win)} wins! Swap or keep?`));
        if (swapIt) await swap(s, t, T(CARDS.duel.t), tx('決定交換！', 'They swap!')); else await g.say(tx('決定不換，各自保留禮物。', 'No swap. Everyone keeps their gift.'));
        return true;
      },
      async shake(s) {
        const v = await choose(s, { seats: targets(s), title: tx('👂 想研究哪一份？', '👂 Which gift will you inspect?'), text: tx('你可以拿起這份禮物，搖一搖、秤一秤，但不可以拆。', 'You may pick it up, shake it and weigh it, but not open it.') });
        if (!v) return false;
        const t = v[0];
        show(act('👂', tx(`${g.name(s)} 正在搖 ${held.get(t)} 號`, `${g.name(s)} is shaking No. ${held.get(t)}`), tx('會是甚麼呢？', 'What could it be?'), CARDS.shake.c));
        const yes = await ask(s, tx(`👂 聽聽 ${held.get(t)} 號`, `👂 Listen to No. ${held.get(t)}`), tx('搖完之後，要不要搶過來？', 'Shaken it? Do you want it?'), tx('🫳 我要這份！', '🫳 I want it!'), tx('🙅 還給對方', '🙅 Give it back'), tx(`${g.name(t)}，請把 ${held.get(t)} 號借給 ${g.name(s)} 搖一搖。`, `${g.name(t)}, lend No. ${held.get(t)} to ${g.name(s)} for a shake.`));
        if (yes) await force(s, t, 'shake'); else await g.say(tx(`${g.name(s)} 還是喜歡自己那份。`, `${g.name(s)} prefers their own.`));
        return true;
      },
      async fate(s) {
        const t = pick(targets(s));
        show(act('🎯', tx('命運選中了……', 'Fate has chosen...'), null, CARDS.fate.c, { spin: true, ...boom('🎯', '🔮', '⭐') }));
        await g.say(tx('命運輪盤轉動中……', 'The wheel of fate is spinning...'), { after: 1.5 });
        await swap(s, t, T(CARDS.fate.t), tx(`命運選中了 ${g.name(t)}！兩位交換禮物！`, `Fate has chosen ${g.name(t)}! Swap gifts!`));
        return true;
      },
      async hint(s) {
        const v = await choose(s, { seats: targets(s).filter((x) => canHint(s, x)), title: tx('🔍 要問哪一份？', '🔍 Which gift will you ask about?'), text: tx('神秘送禮者會寫一個新提示，可能是真，也可能是假。', 'Its secret giver writes a new hint. It may be true or false.') });
        if (!v) return false;
        const t = v[0];
        const k = held.get(t);
        const by = giver.get(k);
        show(act('🔍', tx(`${k} 號是甚麼？`, `What is No. ${k}?`), tx('神秘送禮者正在寫提示……', 'The secret giver is writing a hint...'), CARDS.hint.c));
        // Everybody types something, so nobody can see whose gift it is.
        // The step ends when everyone has sent something, never on the giver's own tap: that would point at them.
        let got = false;
        const sent = new Set();
        const typing = () => live().filter((x) => x !== s && !g.absent(x));
        g.panels((x) => (x === s ? wait(tx('🔍 逼供中', '🔍 Asking'), tx('等待神秘送禮者回答……', 'Waiting for the secret giver...'))
          : inputPanel({
            id: 'newhint', max: 24, button: tx('✍️ 送出', '✍️ Send'), placeholder: tx('例如：你會用到它', 'e.g. You will use it'),
            title: x === by ? tx(`🤫 ${k} 號是你送的！`, `🤫 No. ${k} is yours!`) : tx('🤫 假裝在寫提示', '🤫 Pretend to write a hint'),
            text: x === by ? tx('寫一個新提示，真假都可以。', 'Write a new hint, true or false.') : tx('這份禮物不是你送的。隨便寫幾個字，不要讓別人看出來，內容不會公開。', 'It is not your gift. Type anything, so nobody can tell. It will not be shown.'),
          })));
        g.handle((x, a, d) => {
          if (a !== 'newhint' || x === s) return;
          const text = clean(d.value, 24);
          if (!text || sent.has(x)) return;
          sent.add(x);
          g.progress({ done: sent.size, total: Math.max(sent.size, live().length - 1), label: tx('已寫好', 'Written') });
          if (x === by) { hints.set(k, text); got = true; }
          g.panel(x, wait(tx('✍️ 已送出', '✍️ Sent'), tx('保持神秘的表情。', 'Keep a straight face.')));
        });
        await g.say(tx(`${k} 號的神秘送禮者，請寫一個新提示。其他人請假裝在寫！`, `Secret giver of No. ${k}, write a new hint. Everyone else, pretend to write!`));
        await g.timer(35, { label: tx('寫提示', 'Hint'), until: () => typing().every((x) => sent.has(x)) });
        g.handle(null);
        g.progress(null);
        g.clearPanels();
        show(act('🔍', got ? same(`「${hints.get(k)}」`) : tx('沒有回答', 'No answer'), tx(`${k} 號的新提示`, `New hint for No. ${k}`), CARDS.hint.c));
        const yes = await ask(s, tx(`🔍 要不要 ${k} 號？`, `🔍 Do you want No. ${k}?`), got ? tx(`新提示：「${hints.get(k)}」`, `New hint: "${hints.get(k)}"`) : tx('送禮者沒有回答。', 'The giver did not answer.'), tx('🫳 我要這份！', '🫳 I want it!'), tx('🙅 不用了', '🙅 No thanks'),
          got ? tx(`新提示是：${hints.get(k)}。`, `The new hint: ${hints.get(k)}.`) : tx('送禮者保持沉默。', 'The giver stays silent.'));
        if (yes) await force(s, t, 'hint'); else await g.say(tx(`${g.name(s)} 決定不換。`, `${g.name(s)} decides not to swap.`));
        return true;
      },
      async act(s) {
        await perform(s, 'act');
        const jury = live().filter((x) => x !== s);
        const ans = await collect(g, {
          seats: jury, action: 'jury', sec: 15, say: tx('大家滿意嗎？請在手機評分！', 'Was it good enough? Vote on your phones!'), label: tx('已評分', 'Voted'),
          panel: () => buttonsPanel('jury', tx('👏 滿意嗎？', '👏 Good enough?'), tx(`過關的話，${g.name(s)} 可以和任何人交換。`, `If it passes, ${g.name(s)} may swap with anyone.`), [{ id: 'up', label: tx('👍 過關！', '👍 Pass!'), style: 'primary' }, { id: 'down', label: tx('👎 不夠好', '👎 Not enough') }]),
          validate: (_, d) => (['up', 'down'].includes(d.choice) ? d.choice : null),
        });
        const up = [...ans.values()].filter((x) => x === 'up').length;
        const pass = up * 2 >= ans.size;
        show(act(pass ? '👏' : '🙈', pass ? tx('過關！', 'Passed!') : tx('未能過關', 'Not this time'), tx(`👍 ${up}　👎 ${ans.size - up}`, `👍 ${up}  👎 ${ans.size - up}`), CARDS.act.c, pass ? boom('👏', '🎉', '⭐') : boom('🙈', '🍅')));
        if (!pass) { await g.say(tx('觀眾不滿意，不可以交換！', 'The crowd is not convinced. No swap!')); return true; }
        const v = await choose(s, { seats: targets(s), title: tx('🎁 要和誰交換？', '🎁 Swap with whom?'), text: tx('護盾擋不住你！', 'Shields cannot stop you!'), none: tx('🙅 保留我的', '🙅 Keep mine'), say: tx(`過關！${g.name(s)} 可以和任何人交換！`, `Passed! ${g.name(s)} may swap with anyone!`) });
        if (Array.isArray(v)) await swap(s, v[0], T(CARDS.act.t), tx(`${g.name(s)} 選了 ${g.name(v[0])}，交換禮物！`, `${g.name(s)} picks ${g.name(v[0])}. Swap gifts!`)); else await g.say(tx('決定保留自己的禮物。', 'They keep their gift.'));
        return true;
      },
      async lock(s) {
        locks.add(s);
        show(act('🔒', tx('鎖好了！', 'Locked!'), tx(`在 ${g.name(s)} 下次行動或交換結束之前，沒有人可以動 ${held.get(s)} 號`, `Nobody can touch No. ${held.get(s)} until ${g.name(s)} plays again or the swaps end`), CARDS.lock.c, boom('🔒', '⛓️')), [s]);
        await g.say(tx(`${g.name(s)} 把 ${held.get(s)} 號鎖起來了！`, `${g.name(s)} locks up No. ${held.get(s)}!`), { after: 1 });
        return true;
      },
      async steal(s) {
        const v = await choose(s, { seats: live().filter((x) => x !== s && shields.get(x) > 0), title: tx('🥷 要偷誰的護盾？', '🥷 Whose shield will you steal?'), text: tx('對方會少一個護盾，你會多一個。', 'They lose a shield and you gain one.'), item: (x) => ({ label: same(g.name(x)), sub: tx('🛡️'.repeat(shields.get(x)), '🛡️'.repeat(shields.get(x))) }) });
        if (!v) return false;
        shields.set(v[0], shields.get(v[0]) - 1);
        shields.set(s, shields.get(s) + 1);
        show(act('🥷', tx('護盾不見了！', 'Shield gone!'), tx(`${g.name(s)} 偷走了 ${g.name(v[0])} 的護盾`, `${g.name(s)} stole a shield from ${g.name(v[0])}`), CARDS.steal.c, boom('🥷', '🛡️', '💨')), [s, v[0]]);
        await g.say(tx(`${g.name(s)} 偷走了 ${g.name(v[0])} 的護盾！`, `${g.name(s)} stole ${g.name(v[0])}'s shield!`), { after: 1 });
        return true;
      },
      async chain(s) {
        const v = await choose(s, { seats: targets(s), title: tx('⛓️ 先迫誰交換？', '⛓️ Who swaps with you first?'), text: tx('換完之後，對方可以再迫另一位玩家。', 'After the swap, they force somebody else.') });
        if (!v) return false;
        const t = v[0];
        if (!(await force(s, t, 'chain')) || g.isGone(t)) return true;
        const seats = targets(t).filter((x) => x !== s);
        if (!seats.length) return true;
        const w = await choose(t, { seats, title: tx('⛓️ 輪到你去搶！', '⛓️ Your turn to grab!'), text: tx('選另一位玩家，迫對方和你交換。', 'Pick another player and make them swap with you.'), none: tx('🙅 到此為止', '🙅 It stops here'), say: tx(`連鎖反應！${g.name(t)} 可以去迫另一位玩家！`, `Chain reaction! ${g.name(t)} may force somebody else!`) });
        if (Array.isArray(w)) await force(t, w[0], 'chain'); else await g.say(tx('連鎖反應到此為止。', 'The chain stops here.'));
        return true;
      },
      async crowd(s) {
        const seats = targets(s);
        const panel = pickPanel({ id: 'crowd', title: tx(`📣 誰要和 ${g.name(s)} 交換？`, `📣 Who swaps with ${g.name(s)}?`), text: tx(`${g.name(s)} 手上是 ${held.get(s)} 號。`, `${g.name(s)} holds No. ${held.get(s)}.`), rules: [{ group: 'g', count: 1 }], confirm: tx('🗳️ 投票', '🗳️ Vote'), items: seats.map((x) => ({ id: `g${x}`, group: 'g', ...giftItem(x) })) });
        const votes = await collect(g, {
          seats: live().filter((x) => x !== s), action: 'crowd', sec: 25, label: tx('已投票', 'Voted'), panel: () => panel,
          say: tx(`全民公審！請投票決定誰要和 ${g.name(s)} 交換禮物！`, `The crowd decides! Vote on who swaps with ${g.name(s)}!`),
          validate: (_, d) => (checkPick(panel, d.picked) ? Number(d.picked[0].slice(1)) : null),
        });
        const { top, max } = tally(votes, seats);
        const t = pick(top.length ? top : seats);
        show(act('📣', tx(`${g.name(t)}！`, `${g.name(t)}!`), top.length ? tx(`${max} 票${top.length > 1 ? '，平手，由手機決定' : ''}`, `${max} vote${max === 1 ? '' : 's'}${top.length > 1 ? ', a tie, so the phone decides' : ''}`) : tx('沒有人投票，由手機決定', 'Nobody voted, so the phone decides'), CARDS.crowd.c, boom('📣', '🗳️', '🎉')));
        await swap(s, t, T(CARDS.crowd.t), tx(`大家選了 ${g.name(t)}！和 ${g.name(s)} 交換禮物！`, `The crowd picks ${g.name(t)}! Swap gifts with ${g.name(s)}!`));
        return true;
      },
      async dare(s) {
        const v = await choose(s, { seats: targets(s), title: tx('😈 要考驗誰？', '😈 Who will you test?'), text: tx('對方要和你交換，或者表演一個小任務。', 'They swap with you or perform a small act.') });
        if (!v) return false;
        const t = v[0];
        show(act('😈', tx(`${g.name(t)}，交換還是表演？`, `${g.name(t)}: swap or show?`), tx(`${g.name(s)} 想要 ${held.get(t)} 號`, `${g.name(s)} wants No. ${held.get(t)}`), CARDS.dare.c, boom('😈', '🎭', '🔥')));
        const yields = await ask(t, tx('😈 交換還是表演？', '😈 Swap or show?'), tx(`${g.name(s)} 手上是 ${held.get(s)} 號。表演小任務就可以保住你的禮物。`, `${g.name(s)} holds No. ${held.get(s)}. Perform a small act and you keep your gift.`), tx('🔁 交換吧', '🔁 Swap'), tx('🎤 我要表演', '🎤 I will perform'), tx(`${g.name(t)}，你要交換，還是表演？`, `${g.name(t)}, swap or show?`), true);
        if (yields) { await swap(s, t, T(CARDS.dare.t), tx(`${g.name(t)} 選擇交換！`, `${g.name(t)} chooses to swap!`)); return true; }
        await perform(t, 'dare');
        log.push(tx(`${g.name(t)} 用表演保住了禮物`, `${g.name(t)} performed to keep their gift`));
        await g.say(tx(`${g.name(t)} 保住了 ${held.get(t)} 號！`, `${g.name(t)} keeps No. ${held.get(t)}!`));
        return true;
      },
      async merry() {
        const ring = live().filter((x) => !locks.has(x));
        show(act('🎠', tx('旋轉木馬！', 'Merry-go-round!'), tx('禮物一起傳給下一位', 'All the gifts move on'), CARDS.merry.c, { spin: true, ...boom('🎠', '🎁', '🎶') }));
        log.push(tx('🎠 旋轉木馬，禮物傳給下一位', '🎠 The gifts moved on to the next player'));
        await move(new Map(ring.map((x, i) => [ring[(i + 1) % ring.length], held.get(x)])), tx('旋轉木馬開動！請看手機，把禮物傳給下一位。', 'The merry-go-round is turning! Look at your phone and pass your gift on.'), act('🎠', tx('傳給下一位……', 'Pass it on...'), null, CARDS.merry.c));
        return true;
      },
      async spy(s) {
        const v = await choose(s, { seats: secrets(s), title: tx('🕵️ 想知道哪一份是誰送的？', '🕵️ Whose secret do you want?'), text: tx('答案只會在你的手機出現，之後猜送禮者時很有用。', 'Only your phone shows the answer. It helps when you guess the giver later.') });
        if (!v) return false;
        const k = held.get(v[0]);
        const by = giver.get(k);
        told.get(s).add(k);
        g.note(s, tx(`🕵️ ${k} 號是 ${g.name(by)} 送的（不要告訴別人）。`, `🕵️ No. ${k} was brought by ${g.name(by)} (keep it secret).`));
        show(act('🕵️', tx('內幕消息！', 'Inside info!'), tx(`${g.name(s)} 知道 ${k} 號是誰送的了`, `${g.name(s)} now knows who brought No. ${k}`), CARDS.spy.c, boom('🕵️', '🔍', '❓')));
        await collect(g, {
          seats: [s], action: 'told', sec: 15, say: tx(`${g.name(s)} 知道 ${k} 號是誰送的了！`, `${g.name(s)} now knows who brought No. ${k}!`),
          panel: () => buttonsPanel('told', tx(`🕵️ ${k} 號的秘密`, `🕵️ The secret of No. ${k}`), tx(`是 ${g.name(by)} 送的！`, `${g.name(by)} brought it!`), [{ id: 'ok', label: tx('🤐 知道了', '🤐 Got it'), style: 'primary' }]), validate: () => true,
        });
        return true;
      },
      async charm(s) {
        shields.set(s, shields.get(s) + 1);
        show(act('🛡️', tx('護盾加一！', 'One more shield!'), tx(`${g.name(s)} 現在有 ${shields.get(s)} 個護盾`, `${g.name(s)} now has ${shields.get(s)} shield${shields.get(s) === 1 ? '' : 's'}`), CARDS.charm.c, boom('🛡️', '🍀', '✨')), [s]);
        await g.say(tx(`${g.name(s)} 多了一個護盾！`, `${g.name(s)} gets one more shield!`), { after: 1 });
        return true;
      },
    };
    /** Gifts whose giver this player could still learn. */
    const told = new Map(all.map((s) => [s, new Set()]));
    const secrets = (s) => live().filter((x) => giver.get(held.get(x)) !== s && !told.get(s).has(held.get(x)));
    async function typhoon(seats) {
      show(act('🌀', tx('十號風球！', 'Typhoon!'), tx('全場禮物重新洗牌', 'Every gift is on the move'), CARDS.storm.c, { spin: true, ...boom('🌀', '💨', '🌪️', '☔') }));
      await g.say(tx('十號風球襲港！全場禮物重新洗牌！', 'A typhoon hits! Every gift is on the move!'), { after: 1 });
      log.push(tx('🌀 十號風球，禮物重新洗牌', '🌀 A typhoon shuffled the gifts'));
      await move(circle(seats), tx('請看手機，把禮物交給新主人。', 'Look at your phone and hand your gift to its new owner.'), act('🌀', tx('交換中……', 'Everybody swap...'), null, CARDS.storm.c));
    }
    /** Can s ask about the gift x holds? Not about the one s brought: that would give it away. */
    const canHint = (s, x) => { const by = giver.get(held.get(x)); return by !== s && !g.isGone(by); };
    const usable = {
      force: (s) => targets(s).length > 0,
      match: (s) => targets(s).length > 1,
      storm: () => live().filter((x) => !locks.has(x)).length > 2,
      duel: (s) => targets(s).length > 0,
      shake: (s) => targets(s).length > 0,
      fate: (s) => targets(s).length > 0,
      hint: (s) => targets(s).some((x) => canHint(s, x)),
      act: (s) => targets(s).length > 0,
      lock: () => true,
      steal: (s) => live().some((x) => x !== s && shields.get(x) > 0),
      chain: (s) => targets(s).length > 1,
      crowd: (s) => targets(s).length > 1,
      dare: (s) => targets(s).length > 0,
      merry: () => live().filter((x) => !locks.has(x)).length > 2,
      spy: (s) => o.guess && secrets(s).length > 0,
      charm: (s) => o.shields > 0 && shields.get(s) < 3,
    };
    let pile = [];
    /** Two different cards that can do something for this player. */
    const offer = (s) => {
      const out = [];
      for (let k = 0; k < 80 && out.length < 2; k++) {
        if (!pile.length) pile = shuffle(Object.entries(CARDS).flatMap(([id, c]) => Array(c.w).fill(id)));
        const id = pile.pop();
        if (!out.includes(id) && usable[id](s)) out.push(id);
      }
      return out;
    };

    // ---------- 1. every gift gets a number ----------
    phase(tx('準備禮物', 'Get the gifts ready'));
    for (const s of all) {
      g.note(s, tx(`你帶來的禮物是 ${brought.get(s)} 號（不要告訴別人）。`, `The gift you brought is No. ${brought.get(s)} (keep it secret).`));
      g.privBoard(s, { kind: 'gift-one', n: brought.get(s), title: tx('🤫 你帶來的禮物', '🤫 The gift you brought') });
    }
    await collect(g, {
      seats: all, action: 'hint', label: tx('已放好', 'Ready'),
      say: tx('歡迎來到交換禮物大亂鬥！請把手機上的號碼寫在紙上，貼在你帶來的禮物，再偷偷放到桌子中間。', 'Welcome to Gift Swap Mayhem! Write the number on your phone on a piece of paper, stick it on your gift, and sneak it into the middle.'),
      panel: (s) => inputPanel({
        id: 'hint', max: 24, title: tx(`你的禮物是 ${brought.get(s)} 號`, `Your gift is No. ${brought.get(s)}`),
        text: [tx('寫好號碼，貼在禮物上，放到桌子中間，不要讓別人知道是你的。', 'Put the number on your gift and place it in the middle. Do not let anyone see it is yours.'), tx('然後寫一句提示吸引大家，真假都可以！', 'Then write a teaser for it, true or false!')],
        placeholder: tx('例如：會令你尖叫', 'e.g. It will make you scream'), button: tx('✅ 已放好，送出提示', '✅ In place, send the teaser'), skip: tx('已放好，不寫提示', 'In place, no teaser'),
      }),
      validate: (s, d) => { const v = clean(d.value, 24); return d.skip ? true : v ? { v } : null; },
      done: (s, v) => { if (v.v) hints.set(brought.get(s), v.v); return wait(tx('✅ 已放好', '✅ In place'), tx('等待其他玩家…', 'Waiting for the others…')); },
    });
    for (const s of all) g.privBoard(s, null);

    // ---------- 2. a random gift for everyone, never your own ----------
    for (const s of live()) held.set(s, brought.get(s));
    for (const [s, k] of circle(live())) held.set(s, k);
    phase(tx('抽禮物', 'The draw'));
    g.board({ kind: 'act', emoji: '🎁', big: tx('準備抽禮物！', 'Time to draw!'), sub: tx('不會抽到自己的禮物', 'You never draw your own'), c: ['#c2185b', '#5f3dc4', '#1864ab'], ...boom('🎁', '🎀', '✨') });
    await collect(g, {
      seats: live(), action: 'draw', sec: 30, label: tx('已抽', 'Drawn'),
      say: tx('抽禮物時間！按一下手機，看看你抽到哪一份。', 'Time to draw! Tap your phone to see which gift you get.'),
      panel: () => buttonsPanel('draw', tx('🎁 你會抽到哪一份？', '🎁 Which gift will you get?'), null, [{ id: 'go', label: tx('🎲 抽！', '🎲 Draw!'), style: 'primary' }]),
      validate: () => true,
      done: (s) => { g.privBoard(s, { kind: 'gift-one', n: held.get(s), title: tx('🎉 你抽到了', '🎉 You drew'), hint: hints.get(held.get(s)) || null }); return wait(tx(`你抽到 ${held.get(s)} 號！`, `You drew No. ${held.get(s)}!`), tx('請到桌子中間拿走這份禮物，暫時不要拆。', 'Take it from the middle. No opening yet.')); },
    });
    show(null, live());
    for (const s of all) g.privBoard(s, null);
    await g.say(tx('請拿走自己的禮物。可以搖一搖，但不可以拆！', 'Take your gift. You may shake it, but do not open it!'));
    await g.timer(20, { label: tx('拿禮物', 'Take your gift') });

    // ---------- 3. party cards ----------
    let order = randomStart(all);
    g.canCut = true;               // the host may stop the swaps and open the gifts
    const total = o.rounds * all.length;
    let turn = 0;
    for (let round = 1; round <= o.rounds && !g.wantsFinish; round++) {
      for (const s of order) {
        turn++;
        if (g.wantsFinish) break;
        if (g.isGone(s) || live().length < 2) continue;
        locks.delete(s);
        const cards = offer(s);
        phase(tx(`交換 ${turn}／${total}`, `Swaps ${turn}/${total}`));
        g.spotlight([s]);
        show(act('🃏', tx(`輪到 ${g.name(s)}`, `${g.name(s)}'s turn`), tx('二選一派對卡', 'Choose one of two party cards')));
        const ans = await collect(g, {
          seats: [s], action: 'card', sec: TURN_SEC,
          say: turn === 1 ? tx(`開始交換！輪到 ${g.name(s)}，請選一張派對卡。`, `Let the swapping begin! ${g.name(s)}, choose a party card.`) : tx(`輪到 ${g.name(s)}。`, `${g.name(s)}, your turn.`),
          panel: () => buttonsPanel('card', tx('🃏 選一張派對卡', '🃏 Choose a party card'), tx(`你手上是 ${held.get(s)} 號。`, `You hold No. ${held.get(s)}.`), [
            ...cards.map((id) => ({ id, label: cardName(id), sub: T(CARDS[id].d), c: CARDS[id].c })),
            { id: 'pass', label: tx('🙅 不用了，我喜歡這份', '🙅 No thanks, I like this one') },
          ]),
          validate: (_, d) => (d.choice === 'pass' || cards.includes(d.choice) ? d.choice : null),
          done: () => wait(tx('🃏 已選擇', '🃏 Chosen'), tx('看看會發生甚麼事……', 'Let us see what happens...')),
        });
        const id = ans.get(s);
        if (!id || id === 'pass') {
          await g.say(id ? tx(`${g.name(s)} 很滿意 ${held.get(s)} 號！`, `${g.name(s)} is happy with No. ${held.get(s)}!`) : tx('時間到，跳過。', 'Time is up. Next!'));
          continue;
        }
        show(act(CARDS[id].e, T(CARDS[id].t), T(CARDS[id].d), CARDS[id].c));
        await g.say(tx(`${g.name(s)} 出「${CARDS[id].t[0].replace('！', '')}」！`, `${g.name(s)} plays "${CARDS[id].t[1].replace('!', '')}"!`));
        // Nobody chosen in time, or everybody left meanwhile: nothing happens.
        if (!usable[id](s) || !(await play[id](s))) await g.say(tx('沒有選擇，跳過。', 'Nobody was chosen. Next!'));
      }
      order = [...order.slice(1), order[0]]; // somebody else starts the next round
    }
    g.canCut = false;
    g.spotlight(null);
    locks.clear();

    // ---------- 4. one last typhoon? ----------
    if (o.finale && live().length > 2) {
      phase(tx('全民公投', 'The final vote'));
      show(act('🗳️', tx('再來一場十號風球？', 'One last typhoon?'), tx('多數人贊成，全場禮物就會重新洗牌', 'If most say yes, every gift is shuffled'), CARDS.storm.c));
      const ans = await collect(g, {
        seats: live(), action: 'storm', sec: 20, label: tx('已投票', 'Voted'),
        say: tx('最後機會！要不要再來一場十號風球？請在手機投票。', 'Last chance! One final typhoon? Vote on your phones.'),
        panel: (s) => buttonsPanel('storm', tx('🌀 再來一場十號風球？', '🌀 One last typhoon?'), tx(`你手上是 ${held.get(s)} 號。`, `You hold No. ${held.get(s)}.`), [{ id: 'yes', label: tx('🌀 要！全部洗牌', '🌀 Yes, shuffle!'), style: 'primary' }, { id: 'no', label: tx('🙅 不要，我滿意', '🙅 No, I am happy') }]),
        validate: (_, d) => (['yes', 'no'].includes(d.choice) ? d.choice : null),
      });
      const yes = [...ans.values()].filter((x) => x === 'yes').length;
      const line = tx(`${yes} 票贊成，${ans.size - yes} 票反對`, `${yes} for, ${ans.size - yes} against`);
      if (yes * 2 > ans.size) { await g.say(tx(`${line.zh}。風暴要來了！`, `${line.en}. Here it comes!`)); await typhoon(live()); } else await g.say(tx(`${line.zh}。風平浪靜！`, `${line.en}. All is calm!`));
    }
    // Nobody goes home with what they brought: a swap with anyone at all always puts that right.
    if (live().length > 1) {
      const fix = new Map(live().map((s) => [s, held.get(s)]));
      let any = false;
      for (const s of live()) {
        if (giver.get(fix.get(s)) !== s) continue;
        const t = pick(live().filter((x) => x !== s));
        const mine = fix.get(s);
        fix.set(s, fix.get(t));
        fix.set(t, mine);
        any = true;
      }
      if (any) {
        log.push(tx('💫 有人拿回自己的禮物，手機安排了命運交換', '💫 Somebody had their own gift back, so the phone arranged a swap'));
        await move(fix, tx('等一等！有人拿回自己的禮物。命運安排最後一次交換！', 'Wait! Somebody has their own gift back. Fate arranges one last swap!'), act('💫', tx('命運交換！', 'A twist of fate!'), tx('不可以帶自己的禮物回家', 'Nobody takes their own gift home'), CARDS.fate.c));
      }
    }

    // ---------- 5. open them ----------
    phase(tx('拆禮物', 'Opening the gifts'));
    const whatPanel = (s) => inputPanel({
      id: 'what', max: 16, title: tx(`🎉 拆開 ${held.get(s)} 號！`, `🎉 Open No. ${held.get(s)}!`), text: tx('拆開給大家看，然後寫下是甚麼。', 'Open it, show everyone, then write down what it is.'),
      placeholder: tx('例如：香薰蠟燭', 'e.g. Scented candle'), button: tx('✅ 拆完了', '✅ Opened'), skip: tx('拆完了，不寫', 'Opened, nothing to write'),
    });
    const whatOf = (s, d) => { const v = clean(d.value, 16); return d.skip ? { v: '' } : v ? { v } : null; };
    const open = (s, v) => { const k = held.get(s); opened.add(k); if (v?.v) what.set(k, v.v); };
    if (o.open === 'all') {
      show(act('🎉', tx('一起拆！', 'Open them all!'), null, ['#c2185b', '#b34700', '#8e24aa'], boom('🎁', '🎉', '🎊')));
      const ans = await collect(g, { seats: live(), action: 'what', sec: 120, label: tx('已拆', 'Opened'), say: tx('三、二、一，一起拆禮物！', 'Three, two, one, open your gifts!'), panel: whatPanel, validate: whatOf });
      for (const s of live()) open(s, ans.get(s));
      show(null, live());
      await g.say(tx('看看大家拆到甚麼！', 'See what everyone got!'));
      await g.timer(30, { label: tx('欣賞禮物', 'Admire the gifts') });
    } else {
      for (const [i, s] of randomStart(live()).entries()) {
        if (g.isGone(s)) continue;
        const k = held.get(s);
        g.spotlight([s]);
        show({ kind: 'gift-one', n: k, title: tx(`${g.name(s)} 的禮物`, `${g.name(s)}'s gift`), hint: hints.get(k) || null });
        const ans = await collect(g, {
          seats: [s], action: 'what', sec: 90, panel: whatPanel, validate: whatOf,
          say: tx(`${i ? '下一位' : '開始拆禮物'}！${g.name(s)}，請拆開 ${k} 號！`, `${i ? 'Next' : 'Time to open the gifts'}! ${g.name(s)}, open No. ${k}!`),
        });
        open(s, ans.get(s));
        show({ kind: 'gift-one', n: k, open: true, title: tx(`${g.name(s)} 拆到`, `${g.name(s)} got`), what: what.get(k) || null, ...boom('🎁', '🎉', '✨') }, [s]);
        await g.say(what.get(k) ? tx(`${g.name(s)} 拆到${what.get(k)}！`, `${g.name(s)} got: ${what.get(k)}!`) : tx(`${g.name(s)} 拆好了！`, `${g.name(s)} has opened it!`), { after: 1.5 });
      }
      g.spotlight(null);
    }

    // ---------- 6. who gave it? ----------
    const guesses = new Map();      // seat → who they think brought their gift
    const guessedGift = new Map();  // seat → the gift they were asked about (it may move once more)
    if (o.guess && live().length > 1) {
      phase(tx('猜送禮者', 'Who gave it?'));
      show(act('🕵️', tx('你的禮物是誰送的？', 'Who gave you your gift?'), tx(`猜中得 ${PTS.guess} 分`, `${PTS.guess} points if you are right`), CARDS.hint.c));
      const panel = (s) => pickPanel({
        id: 'who', title: tx(`🕵️ 誰送了 ${held.get(s)} 號？`, `🕵️ Who brought No. ${held.get(s)}?`), text: tx('猜猜你手上的禮物是誰帶來的。', 'Guess who brought the gift you hold.'),
        items: all.filter((x) => x !== s).map((x) => ({ id: `p${x}`, label: g.name(x), sub: String(x), group: 'p' })), rules: [{ group: 'p', count: 1 }], confirm: tx('✅ 就是這位', '✅ This one'),
      });
      const ans = await collect(g, {
        seats: live(), action: 'who', sec: 40, label: tx('已猜', 'Guessed'), panel, say: tx('猜一猜，你手上的禮物是誰送的？', 'Take a guess: who gave you your gift?'),
        validate: (s, d) => (checkPick(panel(s), d.picked) ? Number(d.picked[0].slice(1)) : null),
      });
      for (const [s, x] of ans) { guesses.set(s, x); guessedGift.set(s, held.get(s)); }
    }

    // ---------- 7. the votes ----------
    const badges = new Map();
    /** Everyone votes for one gift, never the one they brought. A tie for best or worst gets one run-off. Returns the winning numbers. */
    async function voteGift({ e, zh, en, say, pts = 0, c, runoff = false }) {
      const all = live().map((s) => held.get(s)).filter((k) => opened.has(k)).sort((a, b) => a - b);
      phase(tx(`投票：${zh}`, `Vote: ${en}`));
      const ballot = async (list, line, again) => {
        const voters = live().filter((s) => list.some((k) => giver.get(k) !== s));
        if (!voters.length) return null;
        show(act(e, again ? tx('平手！再投一次', 'A tie! Vote again') : tx(`${zh}的禮物？`, `The ${en} gift?`), tx('不可以投自己帶來的', 'Not the one you brought'), c, again ? boom('⚖️', e) : {}));
        const panel = (s) => pickPanel({
          id: 'best', title: again ? tx(`${e} 決選：哪份${zh}？`, `${e} Run-off: the ${en}?`) : tx(`${e} 哪份${zh}？`, `${e} The ${en} gift?`), rules: [{ group: 'g', count: 1 }], confirm: tx('🗳️ 投票', '🗳️ Vote'),
          items: list.filter((k) => giver.get(k) !== s && holder(k) != null).map((k) => ({ id: `g${k}`, group: 'g', ...giftItem(holder(k)) })),
        });
        const votes = await collect(g, {
          seats: voters, action: 'best', sec: 30 + list.length * 2, label: tx('已投票', 'Voted'), panel, say: line,
          validate: (s, d) => (checkPick(panel(s), d.picked) ? Number(d.picked[0].slice(1)) : null),
        });
        return tally(votes, list);
      };
      let res = await ballot(all, tx(say[0], say[1]), false);
      if (!res?.top.length) { await g.say(tx('沒有人投票，跳過。', 'Nobody voted. Skipping.')); return []; }
      if (runoff && res.top.length > 1) {
        const second = await ballot(res.top, tx('平手！請在這幾份之中再投一次。', 'A tie! Vote again between these.'), true);
        if (second?.top.length) res = second;
      }
      const { count, top, max } = res;
      if (!pts && top.length > 1 && top.length === all.length) { // everything is the worst, so nothing is
        show(act('😇', tx('票數完全一樣！', 'All level!'), tx(`沒有${zh}的禮物`, `No ${en} gift today`), ['#23722f', '#0b7285', '#1864ab'], boom('😇', '🎉')));
        await g.say(tx(`票數完全一樣，沒有${zh}的禮物！`, `All level, so there is no ${en} gift!`));
        return [];
      }
      show(act('🥁', tx(`${zh}的禮物是……`, `The ${en} gift is...`), null, c, { spin: true }));
      await g.say(tx(`${zh}的禮物是……`, `The ${en} gift is...`), { after: 1.2 });
      const givers = top.map((k) => giver.get(k));
      for (const k of top) {
        known.add(k);
        badges.set(k, [...(badges.get(k) || []), e]);
        if (pts) g.addPoints(giver.get(k), pts);
      }
      const names = top.map((k) => gift(k));
      const join = { zh: names.map((x) => x.zh).join('、'), en: names.map((x) => x.en).join(', ') };
      const by = g.names(givers);
      show({ kind: 'award', emoji: e, title: tx(`${zh}的禮物`, `The ${en} gift`), gifts: top.map((k) => ({ n: k, what: what.get(k) || null })), sub: [tx(`${max} 票${pts ? ` · 送禮者 +${pts} 分` : ''}`, `${max} vote${max === 1 ? '' : 's'}${pts ? ` · +${pts} for the giver` : ''}`), tx(`送禮者：${by.zh}`, `Brought by: ${by.en}`)], c, ...boom(e, '🎉', e, '⭐') }, top.map(holder));
      log.push(tx(`${e} ${zh}：${join.zh}（${count[top[0]]} 票）`, `${e} The ${en}: ${join.en} (${count[top[0]]} vote${count[top[0]] === 1 ? '' : 's'})`));
      await g.say(tx(`${join.zh}！送禮者是 ${by.zh}！`, `${ucfirst(join.en)}! It came from ${by.en}!`), { after: 2 });
      return top;
    }
    if (o.more) {
      await voteGift({ e: '😂', zh: '最搞笑', en: 'funniest', pts: PTS.funny, c: ['#b34700', '#c2185b', '#8a5a00'], say: ['投票時間！哪一份禮物最搞笑？', 'Time to vote! Which gift is the funniest?'] });
      await voteGift({ e: '💝', zh: '最有心思', en: 'most thoughtful', pts: PTS.heart, c: ['#c2185b', '#8e24aa', '#c92a2a'], say: ['哪一份禮物最有心思？', 'Which gift is the most thoughtful?'] });
    }
    const worst = await voteGift({ e: '💩', zh: '最差', en: 'worst', c: ['#6b4226', '#8a5a00', '#23722f'], runoff: true, say: ['來了！哪一份禮物最差？', 'Here it comes! Which gift is the worst?'] });
    if (worst.length && o.forfeit) {
      const who = worst.map((k) => giver.get(k)).filter((s) => !g.isGone(s));
      if (who.length) {
        const task = g.draw(FORFEITS);
        show(act('😈', T(task), tx(`${g.names(who).zh} 的小懲罰`, `A forfeit for ${g.names(who).en}`), ['#c92a2a', '#8e24aa', '#b34700'], boom('😈', '🔥', '😂')));
        await collect(g, {
          seats: who, action: 'paid', sec: 60, say: tx(`${g.names(who).zh}，小懲罰來了：${task[0]}！`, `${g.names(who).en}, here is your forfeit: ${task[1]}!`), timerLabel: tx('小懲罰', 'Forfeit'), label: tx('完成', 'Done'),
          panel: () => buttonsPanel('paid', tx('😈 你的小懲罰', '😈 Your forfeit'), T(task), [{ id: 'ok', label: tx('😇 做完了', '😇 Done'), style: 'primary' }]), validate: () => true,
        });
      }
    }
    if (worst.length && o.comfort) {
      for (const s of worst.map(holder)) {
        if (s == null || g.isGone(s)) continue;
        const seats = live().filter((x) => x !== s && giver.get(held.get(x)) !== s && giver.get(held.get(s)) !== x);
        if (!seats.length) continue;
        phase(tx('安慰獎', 'Last swap'));
        show(act('🫂', tx(`${g.name(s)} 可以再換一次`, `${g.name(s)} may swap once more`), tx('拿到最差禮物的安慰獎，護盾沒有用', 'Consolation for the worst gift. No shields'), CARDS.match.c));
        const v = await choose(s, {
          seats, title: tx('🫂 要換走哪一份？', '🫂 Which gift will you take?'), text: tx('禮物都已經拆開，選你最喜歡的！', 'They are all open. Take the one you like best!'), none: tx('💖 不換，我喜歡這份', '💖 No, I like mine'),
          say: tx(`安慰獎！${g.name(s)} 可以和任何人交換一次。`, `A consolation prize! ${g.name(s)} may swap with anyone.`), sec: 45,
        });
        if (Array.isArray(v)) await swap(s, v[0], tx('安慰獎', 'Consolation'), tx(`${g.name(s)} 和 ${g.name(v[0])}，交換禮物！`, `${g.name(s)} and ${g.name(v[0])}, swap gifts!`)); else await g.say(tx(`${g.name(s)} 決定留下這份禮物，真愛！`, `${g.name(s)} keeps it. That is true love!`));
      }
    }
    await voteGift({ e: '🏆', zh: '最好', en: 'best', pts: PTS.best, c: ['#8a5a00', '#c2185b', '#5f3dc4'], runoff: true, say: ['壓軸投票！哪一份禮物最好？', 'The big one! Which gift is the best?'] });

    // ---------- 8. everything comes out ----------
    phase(tx('大揭秘', 'The big reveal'));
    for (const k of giver.keys()) known.add(k);
    const right = [...guesses].filter(([s, x]) => x === giver.get(guessedGift.get(s))).map(([s]) => s);
    for (const s of right) g.addPoints(s, PTS.guess);
    g.showScores();
    const lines = right.length ? tx(`猜中送禮者：${g.names(right).zh}（+${PTS.guess} 分）`, `Guessed right: ${g.names(right).en} (+${PTS.guess})`) : null;
    show(act('🤫', tx('神秘送禮者現身！', 'The givers revealed!'), lines, ['#5f3dc4', '#c2185b', '#0b7285'], boom('🤫', '💌', '🎁', '🎉')));
    await g.say(tx(`神秘送禮者現身！${right.length ? `${g.names(right).zh} 猜中了！` : ''}看看是誰送給你，記得說謝謝！`, `The givers are revealed! ${right.length ? `${g.names(right).en} guessed right! ` : ''}See who gave you yours, and say thank you!`));
    await g.timer(20, { label: tx('說謝謝', 'Say thank you') });

    const best = Math.max(...all.map((s) => g.points[s]));
    const stars = best > 0 ? all.filter((s) => g.points[s] === best) : [];
    for (const s of all) g.outcome(s, !stars.length ? 'draw' : stars.includes(s) ? 'win' : 'lose');
    g.setResult('scores');
    const rows = [...all].sort((a, b) => g.points[b] - g.points[a]).map((s) => {
      const k = held.get(s);
      const gone = k == null || g.isGone(s);
      const mine = brought.get(s);
      const won = (badges.get(mine) || []).join('');
      return {
        seat: s, name: g.name(s), gift: gone ? null : k, star: stars.includes(s), team: stars.includes(s) ? 'good' : 'none', top: false, votes: null,
        main: gone ? tx('提早離開', 'Left early') : tx(`🎁 ${gift(k).zh}`, `🎁 ${ucfirst(gift(k).en)}`),
        sub: gone ? tx(`${g.points[s]} 分`, `${g.points[s]} pts`) : tx(`${g.name(giver.get(k))} 送的 · ${g.points[s]} 分${won ? ` · 送出 ${won}` : ''}`, `From ${g.name(giver.get(k))} · ${g.points[s]} pts${won ? ` · gave ${won}` : ''}`),
      };
    });
    g.board(null);
    g.reveal({
      rows, log, logTitle: tx('🔁 交換過程', '🔁 How the gifts moved'), party: true, team: stars.length ? 'good' : 'none',
      winner: stars.length ? tx(`🌟 派對之星：${g.names(stars).zh}（${best} 分）`, `🌟 Star of the party: ${g.names(stars).en} (${best} pts)`) : tx('🎁 人人有禮物，皆大歡喜！', '🎁 A gift for everyone!'),
    });
    await g.say(stars.length ? tx(`派對之星是 ${g.names(stars).zh}！祝大家玩得開心！`, `The star of the party: ${g.names(stars).en}! Enjoy your gifts, everyone!`) : tx('人人有禮物，祝大家玩得開心！', 'A gift for everyone. Enjoy!'));
  },
});
