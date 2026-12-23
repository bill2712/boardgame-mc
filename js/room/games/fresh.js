// More phone-only party games that play well with a small group (5 or so) and scale up to 20.
// Each runs round after round until the host taps "Finish", with a running score.

import { tx, shuffle } from '../../util.js';
import { pickPanel, infoPanel, buttonsPanel, inputPanel, checkPick } from '../runtime.js';
import { engine, collect, nextRound, finalScores, randomStart, sameWord } from './common.js';
import { BLANKS, ESTIMATES, STORY_STARTS } from './prompts.js';

const T = (w) => tx(w[0], w[1]);
/** A fill-in prompt for the screen: the blank and its brackets never break across lines. */
const B = (w) => tx(w[0].replace(/「?＿＿」?/g, (m) => [...m].join('\u2060')), w[1]);
const letter = (i) => String.fromCharCode(65 + (i % 26));
/** 12345 → "12,345". */
const grouped = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');


/** Play rounds until the host finishes, then show the final table. */
export async function endlessLoop(g, playRound, { pause = 8 } = {}) {
  g.showScores();
  for (let round = 1; ; round++) {
    g.setRound(round);
    await playRound(round);
    g.spotlight(null);
    if (!(await nextRound(g, pause))) break;
  }
  await finalScores(g);
}

/** The seats still in the game. */
export const here = (g, seats) => seats.filter((s) => !g.isGone(s));

// ------------------------------------------------------------------ Fill in the blank
export const blanks = engine({
  id: 'blanks', min: 3, max: 20, endless: true,
  options: [
    { id: 'writeSec', label: tx('寫答案時間', 'Time to write'), min: 20, max: 120, step: 5, unit: 'sec', default: 60 },
    { id: 'sec', label: tx('投票時間', 'Time to vote'), min: 10, max: 90, step: 5, unit: 'sec', default: 30 },
  ],
  summary: (s, n) => tx(`${n} 位玩家 · 每得一票得 1 分`, `${n} players · 1 point per vote`),
  async run(g, setup) {
    const next = g.deck(BLANKS);
    await endlessLoop(g, async (round) => {
      const seats = here(g, g.range());
      const q = next();
      g.phase(tx(`第 ${round} 題`, `Prompt ${round}`));
      g.board({ kind: 'text', emoji: '✏️', title: tx('爆笑填充', 'Fill in the blank'), big: B(q), small: true });
      const ans = await collect(g, {
        seats, action: 'a', sec: setup.opts.writeSec, label: tx('已寫好', 'Written'),
        say: tx(`${q[0].replace(/＿＿/g, '……')}。寫一個最好笑的答案！`, `${q[1].replace(/___/g, 'blank')}. Write the funniest answer!`),
        panel: () => inputPanel({ id: 'a', title: B(q), text: tx('寫一個最好笑的答案。之後大家不記名投票。', 'Write the funniest answer. Then everyone votes, without names.'), placeholder: tx('你的答案', 'Your answer'), max: 40, button: tx('提交', 'Send'), focus: true }),
        validate: (s, d) => String(d.value || '').trim().slice(0, 40) || null,
      });
      const entries = shuffle([...ans].map(([s, text]) => ({ s, text })));
      if (entries.length < 2) {
        g.board({ kind: 'text', emoji: '😶', big: tx('答案太少，這題跳過。', 'Not enough answers. Skipping.') });
        await g.say(tx('答案太少，這題跳過。', 'Not enough answers. Skipping this one.'));
        return;
      }
      g.board([
        { kind: 'text', emoji: '✏️', big: B(q), small: true },
        { kind: 'list', title: tx('大家的答案（不記名）', 'Answers (no names)'), rows: entries.map((e, i) => ({ name: letter(i), text: e.text })) },
      ]);
      const panelFor = (s) => {
        const p = pickPanel({
          id: 'v', title: tx('😂 哪一個最好笑？', '😂 Which is funniest?'), text: tx('不可以投自己的答案。', 'You cannot vote for your own.'),
          items: entries.map((e, i) => ({ id: `e${i}`, label: `${letter(i)}. ${e.text}`, sub: e.s === s ? tx('你的答案', 'Yours') : null, group: 'e', disabled: e.s === s })),
          rules: [{ group: 'e', count: 1 }], confirm: tx('投票', 'Vote'),
        });
        p.layout = 'words';
        p.cols = { e: 1 };
        return p;
      };
      const voters = here(g, seats).filter((s) => entries.some((e) => e.s !== s));
      const votes = await collect(g, {
        seats: voters, action: 'v', sec: setup.opts.sec, label: tx('已投票', 'Voted'),
        say: tx('投票選出最好笑的答案！', 'Vote for the funniest answer!'),
        panel: panelFor,
        validate: (s, d) => (checkPick(panelFor(s), d.picked) ? Number(d.picked[0].slice(1)) : null),
      });
      const got = entries.map(() => 0);
      for (const v of votes.values()) got[v]++;
      entries.forEach((e, i) => { if (got[i]) g.addPoints(e.s, got[i]); });
      const max = Math.max(...got);
      const top = max ? entries.filter((_, i) => got[i] === max) : [];
      g.spotlight(top.map((e) => e.s));
      g.board([
        { kind: 'text', emoji: top.length ? '😂' : '🤷', title: B(q), big: top.length ? top.map((e) => e.text).join(' ／ ') : tx('沒有人投票', 'No votes'), sub: top.length ? tx(`${g.names(top.map((e) => e.s)).zh} · ${max} 票`, `${g.names(top.map((e) => e.s)).en} · ${max} vote${max > 1 ? 's' : ''}`) : null },
        { kind: 'list', title: tx('誰寫了甚麼', 'Who wrote what'), rows: entries.map((e, i) => ({ e, i })).sort((a, b) => got[b.i] - got[a.i]).map(({ e, i }) => ({ name: g.name(e.s), text: e.text, mark: got[i] ? `+${got[i]}` : '', tone: got[i] === max && max ? 'gold' : null })) },
      ]);
      await g.say(top.length ? tx(`最多票的是 ${g.names(top.map((e) => e.s)).zh}！`, `Most votes: ${g.names(top.map((e) => e.s)).en}!`) : tx('沒有人投票。', 'Nobody voted.'));
    }, { pause: 10 });
  },
});

// ------------------------------------------------------------------ Mind meld (two players find the same word)
const MELD_TRIES = 6;

export const mindMeld = engine({
  id: 'mind-meld', min: 3, max: 20, endless: true,
  options: [{ id: 'sec', label: tx('每次作答時間', 'Time per try'), min: 10, max: 60, step: 5, unit: 'sec', default: 25 }],
  summary: (s, n) => tx(`${n} 位玩家輪流兩人一組 · 越快想到同一個詞分數越高`, `${n} players, two at a time · match sooner to score more`),
  async run(g, setup) {
    const ring = randomStart(g.range());
    await endlessLoop(g, async (round) => {
      const live = here(g, ring);
      if (live.length < 2) return;
      const i = (round - 1) % live.length;
      const pair = [live[i], live[(i + 1) % live.length]];
      const [a, b] = pair;
      const watchers = live.filter((s) => !pair.includes(s));
      g.phase(tx(`${g.name(a)} ＋ ${g.name(b)}`, `${g.name(a)} + ${g.name(b)}`));
      g.spotlight(pair);
      const tries = [];
      let won = 0;
      let silent = 0;
      await g.say(tx(`這回合由 ${g.name(a)} 和 ${g.name(b)} 合作。兩人同時寫一個詞，寫出同一個詞就成功！其他人猜他們會不會成功。`, `${g.name(a)} and ${g.name(b)}, write a word at the same time and try to write the same one! Everyone else bets on whether they will.`));
      while (!won && tries.length < MELD_TRIES) {
        const t = tries.length + 1;
        const last = tries.at(-1);
        const goal = last ? tx(`「${last.wa}」＋「${last.wb}」`, `"${last.wa}" + "${last.wb}"`) : tx('隨便寫一個詞！', 'Any word!');
        g.board([
          { kind: 'text', emoji: '🧠', title: tx(`第 ${t} 次（最多 ${MELD_TRIES} 次）`, `Try ${t} of ${MELD_TRIES}`), big: goal, sub: last ? tx('想一個同時連繫這兩個詞的詞。', 'Think of one word that links both.') : tx('第一次可以寫任何詞。', 'The first try can be any word.') },
          tries.length ? { kind: 'list', title: tx('之前寫過', 'So far'), rows: tries.map((x, k) => ({ name: String(k + 1), text: `${x.wa} ／ ${x.wb}` })) } : null,
        ].filter(Boolean));
        const ans = await collect(g, {
          seats: [...pair, ...here(g, watchers)], action: 'w', sec: setup.opts.sec, label: tx('已作答', 'Answered'),
          panel: (s) => (pair.includes(s)
            ? inputPanel({ id: 'w', title: last ? tx(`🧠 連繫「${last.wa}」和「${last.wb}」`, `🧠 Link "${last.wa}" and "${last.wb}"`) : tx('🧠 隨便寫一個詞', '🧠 Write any word'), text: tx(`和 ${g.name(s === a ? b : a)} 寫出同一個詞就成功！`, `Write the same word as ${g.name(s === a ? b : a)} to win!`), placeholder: tx('一個詞', 'One word'), max: 16, button: tx('提交', 'Send'), focus: true })
            : buttonsPanel('w', tx('🔮 他們這次會成功嗎？', '🔮 Will they match this time?'), tx(`${g.name(a)} 和 ${g.name(b)} 正在寫。猜對得 1 分。`, `${g.name(a)} and ${g.name(b)} are writing. A right guess scores 1.`), [{ id: 'y', label: tx('✅ 會成功', '✅ They will'), style: 'primary' }, { id: 'n', label: tx('❌ 不會', '❌ They won\'t') }])),
          validate: (s, d) => (pair.includes(s) ? String(d.value || '').trim().slice(0, 16) || null : d.choice === 'y' || d.choice === 'n' ? d.choice : null),
        });
        const missing = pair.filter((s) => !ans.has(s));
        if (missing.length) {
          // A try without both words does not count for anyone and does not use up a try; the same
          // two words stay to link. A second silent try ends the round so nobody waits forever.
          silent++;
          const again = silent < 2;
          g.board({ kind: 'text', emoji: '⏰', title: tx(`第 ${t} 次`, `Try ${t}`), big: tx(`${g.names(missing).zh} 沒有寫`, `${g.names(missing).en} did not write a word`), sub: again ? tx('這次不計，再試一次。', 'This try does not count. Again.') : null });
          await g.say(again ? tx(`${g.names(missing).zh} 沒有寫，這次不計，再試一次。`, `${g.names(missing).en} did not write a word. That one does not count. Again.`) : tx(`${g.names(missing).zh} 又沒有寫。這回合結束。`, `${g.names(missing).en} did not write a word again. This round is over.`), { after: 1 });
          if (!again) break;
          continue;
        }
        const wa = ans.get(a);
        const wb = ans.get(b);
        const match = sameWord(wa, wb);
        const right = watchers.filter((s) => ans.has(s) && (ans.get(s) === 'y') === match);
        for (const s of right) g.addPoints(s, 1);
        tries.push({ wa, wb });
        if (match) {
          won = t;
          const pts = Math.max(1, MELD_TRIES + 1 - t);
          for (const s of pair) g.addPoints(s, pts);
          g.board([
            { kind: 'text', emoji: '🎉', title: t === 1 ? tx('第 1 次就成功！', 'Matched on the first try!') : tx(`第 ${t} 次成功了！`, `Matched on try ${t}!`), big: wa, sub: [tx(`${g.name(a)} 和 ${g.name(b)} 各得 ${pts} 分`, `${g.name(a)} and ${g.name(b)} score ${pts} each`), right.length ? tx(`猜中的人：${g.names(right).zh}（+1）`, `Right bets: ${g.names(right).en} (+1)`) : null].filter(Boolean) },
            { kind: 'list', title: tx('過程', 'How it went'), rows: tries.map((x, k) => ({ name: String(k + 1), text: `${x.wa} ／ ${x.wb}`, tone: k === tries.length - 1 ? 'gold' : null })) },
          ]);
          await g.say(tx(`成功了！兩人都寫了「${wa}」！`, `They did it! Both wrote "${wa}"!`));
        } else {
          g.board({ kind: 'words', title: tx(`第 ${t} 次：不一樣`, `Try ${t}: no match`), cols: 2, items: [{ label: wa, sub: g.name(a), tone: 'blue' }, { label: wb, sub: g.name(b), tone: 'red' }] });
          await g.say(t < MELD_TRIES ? tx(`「${wa}」和「${wb}」。再試一次，想一個連繫兩者的詞！`, `"${wa}" and "${wb}". Again: find a word that links them!`) : tx(`「${wa}」和「${wb}」。這回合未能成功。`, `"${wa}" and "${wb}". Not this time.`), { after: 1.2 });
        }
      }
    }, { pause: 8 });
  },
});

// ------------------------------------------------------------------ Estimation
export const estimate = engine({
  id: 'estimate', min: 2, max: 20, endless: true,
  options: [{ id: 'sec', label: tx('每題作答時間', 'Answer time per question'), min: 10, max: 90, step: 5, unit: 'sec', default: 30 }],
  summary: (s, n) => tx(`${n} 位玩家 · 最接近 3 分、第二 2 分、第三 1 分 · 完全正確再加 2 分`, `${n} players · closest 3, then 2, then 1 · exact answer +2`),
  async run(g, setup) {
    const next = g.deck(ESTIMATES);
    await endlessLoop(g, async (round) => {
      const seats = here(g, g.range());
      const [zq, eq, answer, zu, eu] = next();
      const unit = zu && eu ? tx(zu, eu) : null; // years have no unit in English
      const num = zu === '年' && !eu ? String : grouped; // the year 1997, not 1,997
      g.phase(tx(`第 ${round} 題`, `Question ${round}`));
      g.board({ kind: 'text', emoji: '🎯', title: tx('估算王', 'Estimation'), big: tx(zq, eq), small: true, sub: unit ? tx(`單位：${zu}`, `Unit: ${eu}`) : null });
      const ans = await collect(g, {
        seats, action: 'n', sec: setup.opts.sec, label: tx('已作答', 'Answered'),
        say: tx(`${zq}估計一個數字，最接近的人得分！`, `${eq} Guess a number; the closest wins!`),
        panel: () => inputPanel({ id: 'n', title: tx(zq, eq), text: unit ? tx(`單位：${zu}。只可以輸入整數。`, `Unit: ${eu}. Whole numbers only.`) : tx('只可以輸入整數。', 'Whole numbers only.'), placeholder: tx('你的估計', 'Your guess'), max: 9, numeric: true, button: tx('確定', 'Lock in'), focus: true }),
        validate: (s, d) => { const v = Number(d.value); return Number.isInteger(v) && v >= 0 && v < 1e9 ? v : null; },
      });
      const rows = [...ans].map(([s, v]) => ({ s, v, off: Math.abs(v - answer) })).sort((x, y) => x.off - y.off);
      // Tied guesses share a place (1, 2, 2, 4 …); places 1–3 score 3, 2, 1.
      const place = (r) => 1 + rows.filter((o) => o.off < r.off).length;
      for (const r of rows) {
        r.pts = Math.max(0, 4 - place(r)) + (r.off === 0 ? 2 : 0);
        if (r.pts) g.addPoints(r.s, r.pts);
      }
      const best = rows[0];
      g.spotlight(rows.filter((r) => best && r.off === best.off).map((r) => r.s));
      g.board([
        { kind: 'text', emoji: '🎯', title: tx(zq, eq), big: num(answer), sub: unit },
        { kind: 'list', title: tx('大家的估計', 'Everyone\'s guess'), rows: rows.map((r) => ({ name: g.name(r.s), text: tx(`${num(r.v)}（差 ${grouped(r.off)}）`, `${num(r.v)} (off by ${grouped(r.off)})`), mark: r.pts ? `+${r.pts}` : '', tone: r.off === 0 ? 'good' : place(r) === 1 ? 'gold' : null })), empty: tx('沒有人作答', 'No guesses') },
      ]);
      const exact = rows.filter((r) => r.off === 0);
      await g.say(tx(
        `答案是 ${answer}${zu}！${exact.length ? `${g.names(exact.map((r) => r.s)).zh} 完全正確！` : best ? `最接近的是 ${g.names(rows.filter((r) => r.off === best.off).map((r) => r.s)).zh}。` : ''}`,
        `The answer is ${answer}${eu ? ` ${eu}` : ''}! ${exact.length ? `${g.names(exact.map((r) => r.s)).en} got it exactly!` : best ? `Closest: ${g.names(rows.filter((r) => r.off === best.off).map((r) => r.s)).en}.` : ''}`,
      ));
    }, { pause: 8 });
  },
});

// ------------------------------------------------------------------ Story chain
export const storyChain = engine({
  id: 'story-chain', min: 3, max: 20, endless: true,
  options: [
    { id: 'lines', type: 'select', label: tx('每人每個故事寫幾句', 'Lines per player per story'), default: 'auto', choices: [{ value: 'auto', label: tx('自動（6 人或以上寫 1 句，否則 2 句）', 'Automatic (1 with 6 or more players, otherwise 2)') }, ...[1, 2, 3].map((k) => ({ value: String(k), label: tx(`${k} 句`, `${k}`) }))] },
    { id: 'sec', label: tx('每句寫作時間', 'Time per line'), min: 20, max: 120, step: 10, unit: 'sec', default: 60 },
    { id: 'voteSec', label: tx('投票時間', 'Time to vote'), min: 10, max: 90, step: 5, unit: 'sec', default: 30 },
  ],
  summary: (s, n) => tx(`${n} 位玩家 · 每人只看到上一句 · 選出最好的一句`, `${n} players · each sees only the line before · vote for the best line`),
  async run(g, setup) {
    const next = g.deck(STORY_STARTS);
    const per = Math.min(3, Number(setup.opts.lines) || (g.n >= 6 ? 1 : 2)); // a big table would wait too long for its turn
    await endlessLoop(g, async (round) => {
      const start = T(next());
      const lines = [{ s: null, text: null, start }];
      const order = randomStart(here(g, g.range()));
      const turns = [];
      for (let k = 0; k < per; k++) turns.push(...order);
      g.phase(tx(`第 ${round} 個故事`, `Story ${round}`));
      await g.say(tx('故事接龍！每人輪流寫一句，但只會看到上一句。寫完才公開整個故事。', 'Story chain! Take turns writing one line each, seeing only the line before. The whole story is revealed at the end.'));
      for (const [k, s] of turns.entries()) {
        if (g.isGone(s)) continue;
        const prev = lines.at(-1);
        const prevText = prev.start || tx(prev.text, prev.text);
        g.spotlight([s]);
        g.board({ kind: 'text', emoji: '📜', title: tx(`故事接龍 · 第 ${k + 1}／${turns.length} 句`, `Story chain · line ${k + 1} of ${turns.length}`), big: tx(`${g.name(s)} 正在寫……`, `${g.name(s)} is writing…`), sub: tx('只有寫的人看到上一句，故事最後才公開。', 'Only the writer sees the line before. The story is revealed at the end.') });
        const res = await collect(g, {
          seats: [s], action: 'l', sec: setup.opts.sec, label: tx('寫作中', 'Writing'),
          say: k === 0 ? tx(`由 ${g.name(s)} 開始。`, `${g.name(s)} goes first.`) : tx(`輪到 ${g.name(s)}。`, `${g.name(s)}'s turn.`),
          panel: () => inputPanel({ id: 'l', title: tx('📜 接下去寫一句', '📜 Write the next line'), text: [tx('上一句：', 'The line before:'), prevText], placeholder: tx('寫一句（最多 60 字）', 'One line (up to 60 characters)'), max: 60, button: tx('完成', 'Done'), focus: true }),
          idle: () => infoPanel(tx('📜 故事接龍', '📜 Story chain'), tx(`${g.name(s)} 正在寫第 ${k + 1} 句。輪到你時，你只會看到上一句。`, `${g.name(s)} is writing line ${k + 1}. When it is your turn you will see only the line before.`)),
          validate: (seat, d) => String(d.value || '').trim().slice(0, 60) || null,
        });
        if (res.has(s)) lines.push({ s, text: res.get(s) });
      }
      g.spotlight(null);
      const written = lines.filter((l) => l.s);
      if (!written.length) { await g.say(tx('沒有人寫，這個故事跳過。', 'Nobody wrote anything. Skipping.')); return; }
      const story = lines.map((l, i) => ({ name: i ? g.name(l.s) : tx('開頭', 'Start'), text: l.start || l.text }));
      g.board({ kind: 'list', title: tx('📜 完整的故事', '📜 The whole story'), rows: story });
      const read = written.map((l) => l.text).join(' ').slice(0, 600);
      await g.say(tx(`故事完成了！${start.zh}${read}`, `The story is done! ${start.en} ${read}`));
      const panelFor = (seat) => {
        const p = pickPanel({
          id: 'b', title: tx('⭐ 最好的一句', '⭐ Best line'), text: tx('不可以選自己寫的句子。', 'You cannot pick your own line.'),
          items: written.map((l, i) => ({ id: `b${i}`, label: l.text, sub: l.s === seat ? tx('你寫的', 'Yours') : null, group: 'b', disabled: l.s === seat })),
          rules: [{ group: 'b', count: 1 }], confirm: tx('投票', 'Vote'),
        });
        p.layout = 'words';
        p.cols = { b: 1 };
        return p;
      };
      const voters = here(g, g.range()).filter((seat) => written.some((l) => l.s !== seat));
      const votes = await collect(g, {
        seats: voters, action: 'b', sec: setup.opts.voteSec, label: tx('已投票', 'Voted'),
        say: tx('選出你最喜歡的一句！', 'Vote for your favourite line!'),
        panel: panelFor,
        validate: (seat, d) => (checkPick(panelFor(seat), d.picked) ? Number(d.picked[0].slice(1)) : null),
      });
      const got = written.map(() => 0);
      for (const v of votes.values()) got[v]++;
      written.forEach((l, i) => { if (got[i]) g.addPoints(l.s, got[i]); });
      const max = Math.max(0, ...got);
      g.board([
        { kind: 'list', title: tx('📜 完整的故事', '📜 The whole story'), rows: [story[0], ...written.map((l, i) => ({ name: g.name(l.s), text: l.text, mark: got[i] ? `⭐${got[i]}` : '', tone: max && got[i] === max ? 'gold' : null }))] },
      ]);
      const best = written.filter((_, i) => max && got[i] === max);
      g.spotlight(best.map((l) => l.s));
      await g.say(best.length ? tx(`最受歡迎的一句來自 ${g.names([...new Set(best.map((l) => l.s))]).zh}！`, `The favourite line came from ${g.names([...new Set(best.map((l) => l.s))]).en}!`) : tx('沒有人投票。', 'Nobody voted.'));
    }, { pause: 10 });
  },
});
