// Phony Experts: everyone claims to know what a rare term means, but only one player really does.
// Runs round after round until the host taps "Finish", with a running score.

import { tx, shuffle, random } from '../../util.js';
import { pickPanel, infoPanel, buttonsPanel, checkPick } from '../runtime.js';
import { engine, playerItems, seatOf, randomStart } from './common.js';
import { endlessLoop, here } from './fresh.js';
import { TOPICS, ANGLES } from './topics.js';

const T = (w) => tx(w[0], w[1]);
const MAX_SWAPS = 3; // per round, when the judge already knows the term

export const PTS = { judge: 2, real: 2, phony: 3 };

export const phonyExperts = engine({
  id: 'phony-experts', min: 4, max: 12, endless: true,
  options: [
    { id: 'prepSec', label: tx('準備時間', 'Time to prepare'), min: 20, max: 120, step: 10, unit: 'sec', default: 50 },
    { id: 'talkSec', label: tx('每人解釋時間', 'Time to explain (each)'), min: 15, max: 90, step: 5, unit: 'sec', default: 30 },
    { id: 'judgeSec', label: tx('追問和選擇時間', 'Time for questions and the choice'), min: 30, max: 240, step: 15, unit: 'sec', default: 90 },
    { id: 'hints', type: 'toggle', label: tx('給冒牌專家一個靈感', 'Give phony experts an idea'), default: true },
  ],
  summary: (s, n) => tx(`${n} 位玩家 · 每題 1 位評審、1 位真專家、${n - 2} 位冒牌專家`, `${n} players · 1 judge, 1 real expert and ${n - 2} phony experts per term`),
  async run(g, setup) {
    const next = g.deck(TOPICS);
    const { prepSec, talkSec, judgeSec, hints } = setup.opts;
    const queue = randomStart(g.range()); // who judges: round the table from a random player
    const judged = new Map(queue.map((s) => [s, 0]));

    await endlessLoop(g, async (round) => {
      const seats = here(g, g.range());
      if (seats.length < 3) { await g.say(tx('人數不夠，這題跳過。', 'Not enough players. Skipping this one.')); return; }
      const present = queue.filter((s) => seats.includes(s));
      const judge = present.reduce((a, s) => (judged.get(s) < judged.get(a) ? s : a));
      judged.set(judge, judged.get(judge) + 1);
      const experts = seats.filter((s) => s !== judge);
      let topic;
      let real;
      g.phase(tx(`第 ${round} 題`, `Term ${round}`));
      g.spotlight([judge]);
      const showTerm = (sub) => g.board({ kind: 'text', emoji: '🎓', title: tx(`評審：${g.name(judge)}`, `Judge: ${g.name(judge)}`), big: T(topic.t), sub });
      const cards = (text) => (s) => (s === judge ? null : { kind: 'card', done: true, text });

      // ---- everyone prepares; the judge may ask for another term
      for (let swaps = 0; ; swaps++) {
        topic = next();
        real = experts[Math.floor(random() * experts.length)];
        const ideas = shuffle(ANGLES);
        // The two cards look alike, so a glance at someone's phone does not give them away.
        experts.forEach((s, i) => g.card(s, s === real
          ? { emoji: '🎓', title: tx('真專家', 'Real expert'), team: 'neutral', body: [T(topic.d), tx('用自己的話解釋，要令評審相信你！', 'Explain it in your own words and get the judge to believe you!')] }
          : { emoji: '🎭', title: tx('冒牌專家', 'Phony expert'), team: 'neutral', body: [
            tx('你不知道這個詞的意思。編一個可信的解釋，騙過評審！', 'You do not know what it means. Make up a believable explanation and fool the judge!'),
            ...(hints ? [tx(`沒有頭緒？可以說它是${ideas[i % ideas.length][0]}。`, `No idea? You could say it is ${ideas[i % ideas.length][1]}.`)] : []),
          ] }));
        g.card(judge, null);
        const waiting = new Set(seats);
        let swap = false;
        const label = tx('準備好', 'Ready');
        showTerm(tx('這是甚麼意思？只有一位專家真的知道！', 'What does it mean? Only one expert really knows!'));
        g.panels((s) => (s === judge
          ? buttonsPanel('know', tx('🧐 你是評審', '🧐 You are the judge'), tx('稍後聽大家解釋，找出真專家。你本來就知道這個詞的意思嗎？', 'You will hear everyone explain it, then find the real expert. Do you already know this term?'), [
            { id: 'new', label: tx('👌 不知道，開始吧', '👌 No, let us start'), style: 'primary' },
            ...(swaps < MAX_SWAPS ? [{ id: 'swap', label: tx('🔄 知道，換一個詞', '🔄 Yes, change it') }] : []),
          ])
          : { kind: 'card', id: 'ready', title: tx('🎓 你是專家……真的嗎？', '🎓 You are an expert... or are you?'), text: tx('不要讓別人看到，按一下卡片查看，然後想想怎樣解釋。之後隨時可以再看。', 'Keep your phone to yourself. Tap the card to look, then think about your explanation. You can look again at any time.'), button: tx('✅ 我想好了', '✅ I am ready') }));
        g.progress({ done: 0, total: seats.length, label });
        g.handle((s, a, d) => {
          if (!waiting.has(s)) return;
          if (s === judge) {
            if (a !== 'know') return;
            if (d.choice === 'swap' && swaps < MAX_SWAPS) { swap = true; return; }
            if (d.choice !== 'new') return;
            g.panel(s, infoPanel(tx('🧐 你是評審', '🧐 You are the judge'), tx('等一等，專家們正在準備……', 'One moment, the experts are preparing...'), 'done'));
          } else {
            if (a !== 'ready') return;
            g.panel(s, cards(tx('等待其他玩家…', 'Waiting for the others…'))(s));
          }
          waiting.delete(s);
          g.progress({ done: seats.length - waiting.size, total: seats.length, label });
        });
        await g.say(swaps
          ? tx(`換一個詞：「${topic.t[0]}」。請再看自己的卡片，身份可能已經改變！`, `A new term: "${topic.t[1]}". Look at your card again: your role may have changed!`)
          : tx(`這題的評審是 ${g.name(judge)}。題目是「${topic.t[0]}」。其他人請看自己的卡片，準備一個解釋。`, `The judge is ${g.name(judge)}. The term is "${topic.t[1]}". Everyone else, look at your card and prepare an explanation.`));
        await g.timer(prepSec, { label: tx('準備', 'Prepare'), until: () => swap || !waiting.size }); // phones lock while people think: nobody loses time
        g.handle(null);
        g.progress(null);
        if (!swap) break;
      }

      // ---- one by one, the experts explain
      const order = randomStart(experts);
      for (const [i, s] of order.entries()) {
        if (g.isGone(s)) continue;
        let done = false;
        const after = order.slice(i + 1).find((x) => !g.isGone(x));
        g.spotlight([s]);
        showTerm(tx(`🎤 ${g.name(s)} 解釋中（${i + 1}／${order.length}）`, `🎤 ${g.name(s)} is explaining (${i + 1}/${order.length})`));
        g.panels((x) => (x === judge
          ? infoPanel(tx('🧐 你是評審', '🧐 You are the judge'), [tx(`${g.name(s)} 正在解釋`, `${g.name(s)} is explaining`), tx('聽清楚每個人的說法，稍後可以追問，然後選出真專家。', 'Listen to everyone. You can ask questions afterwards, then choose the real expert.')])
          : x === s
            ? { ...buttonsPanel('turnDone', tx('🎤 輪到你解釋！', '🎤 Your turn to explain!'), tx('說完可以按「說完了」。', 'Tap "Done" when you finish.'), [{ id: 'done', label: tx('✅ 說完了', '✅ Done'), style: 'primary' }]), card: true }
            : cards(x === after ? tx('下一位就是你，準備好！', 'You are next. Get ready!') : tx('聽聽其他專家怎樣說……', 'Hear what the other experts say...'))(x)));
        g.handle((x, a) => { if (x === s && a === 'turnDone') done = true; });
        await g.say(i
          ? tx(`下一位專家，${g.name(s)}。`, `Next expert: ${g.name(s)}.`)
          : tx(`專家們，請解釋甚麼是「${topic.t[0]}」。由 ${g.name(s)} 開始。`, `Experts, what is "${topic.t[1]}"? ${g.name(s)} goes first.`), { after: 0.2 });
        await g.timer(talkSec, { label: tx('解釋', 'Explain'), until: () => done, talk: true });
        g.handle(null);
      }

      // ---- the judge asks and chooses
      const left = () => experts.filter((s) => !g.isGone(s));
      let choice = null;
      if (!g.isGone(judge) && !g.isGone(real) && left().length > 1) {
        const choose = pickPanel({
          id: 'judge', title: tx('🧐 誰是真專家？', '🧐 Who is the real expert?'),
          text: tx('可以先追問任何人。選好後按確認，確認後不可以更改。', 'You may question anyone first. Pick a player, then confirm. You cannot change it afterwards.'),
          items: playerItems(g, left()), rules: [{ group: 'p', count: 1 }], confirm: tx('就是這位！', 'This one!'),
        });
        g.phase(tx('評審選擇', 'The choice'));
        g.spotlight([judge]);
        showTerm(tx('評審可以追問任何一位專家，然後選出真專家。', 'The judge may question any expert, then chooses the real one.'));
        g.panels((s) => (s === judge ? choose : cards(tx('評審可能會追問你，堅持你的說法！', 'The judge may question you. Stick to your story!'))(s)));
        g.handle((s, a, d) => { if (s === judge && a === 'judge' && checkPick(choose, d.picked)) choice = seatOf(d.picked[0]); });
        const until = () => choice != null;
        await g.say(tx(`${g.name(judge)}，你可以追問任何人，然後在手機選出真專家。`, `${g.name(judge)}, question anyone you like, then choose the real expert on your phone.`));
        // The judge's phone may lock while people talk, so an offline judge still gets the full time.
        await g.timer(judgeSec, { label: tx('追問和選擇', 'Questions and choice'), until, warn: true });
        if (!until() && !g.isGone(judge) && !g.wantsFinish) {
          await g.say(tx(`時間到！${g.name(judge)}，請立即選擇。`, `Time is up! ${g.name(judge)}, choose now.`));
          await g.timer(20, { label: tx('立即選擇', 'Choose now'), until });
        }
        g.handle(null);
      }
      g.clearPanels();

      // ---- the answer
      const right = choice === real;
      const got = new Map();
      if (right) { got.set(judge, PTS.judge); got.set(real, PTS.real); } else if (choice != null) got.set(choice, PTS.phony);
      for (const [s, p] of got) g.addPoints(s, p);
      for (const s of seats) g.card(s, null);
      g.phase(tx('答案', 'The answer'));
      g.spotlight([real]);
      const verdict = choice == null ? tx('🤷 評審沒有選擇，這題沒有人得分。', '🤷 The judge did not choose, so nobody scores.')
        : right ? tx(`🎯 評審選對了！${g.name(judge)} 和 ${g.name(real)} 各得 ${PTS.judge} 分。`, `🎯 The judge got it right! ${g.name(judge)} and ${g.name(real)} score ${PTS.judge} each.`)
          : tx(`🎭 評審被騙了！冒牌專家 ${g.name(choice)} 得 ${PTS.phony} 分。`, `🎭 The judge was fooled! ${g.name(choice)}, a phony expert, scores ${PTS.phony}.`);
      g.board([
        { kind: 'text', emoji: '🎓', title: tx('真專家是', 'The real expert was'), big: tx(g.name(real), g.name(real)), sub: verdict },
        { kind: 'text', emoji: '📖', title: tx('真正的意思', 'What it really means'), big: T(topic.t), small: true, sub: T(topic.d) },
      ]);
      // Two short lines instead of a long one; the emoji is not read out.
      await g.say(tx(`真專家是 ${g.name(real)}！${verdict.zh.slice(3)}`, `The real expert was ${g.name(real)}! ${verdict.en.slice(3)}`));
      await g.say(tx(`「${topic.t[0]}」真正的意思是：${topic.d[0]}`, `"${topic.t[1]}" really means: ${topic.d[1]}`));
    }, { pause: 15 });
  },
});
