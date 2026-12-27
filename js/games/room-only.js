// Games that are played only as phone rooms (everyone answers on their own phone).
// The single-device page shows the rules and a button to open a room.

import { tx } from '../util.js';

function roomOnly({ id, emoji, name, tagline, min = 2, max = 20, def = 8, time = '15+', rules }) {
  return {
    id, emoji, name, tagline, roomOnly: true,
    players: { min, max, default: def },
    time,
    rules,
    roles: [],
    options: [],
    defaults() { return { roles: {} }; },
    deck() { return []; },
    check(s) { return { errors: [], warnings: [], summary: tx(`${s.n} 位玩家，每人一部手機`, `${s.n} players, one phone each`) }; },
    async run(ctx) {
      await ctx.say(tx('這個遊戲要每人用自己的手機玩。請按「每人用自己的手機玩（開房）」，其他人用 PIN 加入。', 'This game is played on everyone\'s phone. Tap "Everyone uses their own phone (create a room)" and the others join with the PIN.'));
    },
  };
}

const ENDLESS = tx('一直玩下去，房主按「🏁 結算」就會顯示總分和冠軍。', 'Rounds keep coming until the host taps "🏁 Finish" to show the final scores.');

export const ROOM_ONLY_GAMES = [
  roomOnly({
    id: 'draw-guess', emoji: '🖌️', min: 3, def: 6, name: tx('你畫我猜', 'Draw & Guess'), tagline: tx('在手機上畫，大家在自己手機看畫和搶答', 'Draw on your phone; everyone watches and races to guess'),
    rules: {
      zh: ['每回合輪到一人做畫家，從三個詞語中選一個。', '畫家在手機上畫畫，其他人的手機會即時看到畫作。不可以寫字。', '其他人在手機輸入答案，可以猜很多次。越早猜中分數越高（5、4、3、2、1 分），畫家每有一人猜中得 1 分。', ENDLESS.zh],
      en: ['Each round one player is the artist and picks one of three words.', "The artist draws on their phone and everyone else sees it live on theirs. No letters.", 'Everyone else types guesses, as many as they like. Earlier correct guesses score more (5, 4, 3, 2, 1); the artist scores 1 per correct guesser.', ENDLESS.en],
    },
  }),
  roomOnly({
    id: 'most-likely', emoji: '👉', min: 3, def: 8, name: tx('誰最有可能', 'Most Likely To'), tagline: tx('「誰最有可能遲到？」大家秘密投票，猜中大多數就得分', '"Who is most likely to be late?" Vote secretly and match the group'),
    rules: {
      zh: ['每回合出現一條「誰最有可能……」的題目。', '每人在手機秘密投票選一位玩家，可以選自己。', '公布結果：得票最多的人會在畫面顯示，所有投給他們的人各得 1 分。', ENDLESS.zh],
      en: ['Each round shows a "Who is most likely to…" question.', 'Everyone secretly votes for one player on their phone, themselves included.', 'The most-voted player is revealed, and everyone who voted for them scores 1.', ENDLESS.en],
    },
  }),
  roomOnly({
    id: 'herd', emoji: '🐑', min: 3, def: 8, name: tx('心有靈犀', 'Herd Mind'), tagline: tx('寫出大多數人會寫的答案，和大家想法一致就得分', 'Write what everyone else will write and score with the herd'),
    rules: {
      zh: ['每回合有一條開放問題，例如「說出一種水果」。', '每人在手機輸入答案。', '答案相同（大小寫、空格不計）的人歸為一群；人數最多、而且不平手的那一群每人得 1 分。', ENDLESS.zh],
      en: ['Each round asks an open question such as "Name a fruit".', 'Everyone types an answer on their phone.', 'Matching answers (ignoring case and spaces) form a herd; everyone in the single biggest herd scores 1. Ties score nothing.', ENDLESS.en],
    },
  }),
  roomOnly({
    id: 'would-rather', emoji: '⚖️', min: 2, def: 8, name: tx('二選一', 'Would You Rather'), tagline: tx('兩個選擇選一個，和大多數人同一邊得分', 'Pick one of two, side with the majority to score'),
    rules: {
      zh: ['每回合出現兩個選擇，例如「可以飛」還是「可以隱形」。', '每人在手機秘密選一邊。', '公布每一邊有誰；人數較多那一邊每人得 1 分，平手沒有分。', '玩完可以聊聊為甚麼這樣選，這才是最好玩的部分！', ENDLESS.zh],
      en: ['Each round shows two options, such as "fly" or "be invisible".', 'Everyone secretly picks a side on their phone.', 'Both sides are revealed with names; the bigger side scores 1 each. A tie scores nothing.', 'Talk about why you chose it: that is the best part!', ENDLESS.en],
    },
  }),
  roomOnly({
    id: 'two-truths', emoji: '🤥', min: 3, def: 6, name: tx('兩真一假', 'Two Truths and a Lie'), tagline: tx('說三件關於自己的事，大家猜哪一句是假', 'Share three facts about yourself; the others spot the lie'),
    rules: {
      zh: ['每回合輪到一人，在手機寫三句關於自己的事：兩句真、一句假，並標記哪一句是假。', '三句話會顯示在所有手機上。大家可以向這位玩家提問。', '其他人在手機選出謊話：猜中得 1 分；每騙到一人，說故事的人得 1 分。', ENDLESS.zh],
      en: ['Each round one player writes three things about themselves on their phone, two true and one false, and marks the lie.', 'The three statements appear on every phone. Ask them questions.', 'Everyone picks the lie: a correct guess scores 1, and the storyteller scores 1 for each player fooled.', ENDLESS.en],
    },
  }),
  roomOnly({
    id: 'truth-dare', emoji: '🔥', min: 2, def: 6, name: tx('真心話大冒險', 'Truth or Dare'), tagline: tx('隨機抽中一人，選真心話還是大冒險', 'A random player chooses truth or dare'),
    rules: {
      zh: ['每回合隨機抽中一位玩家（不會連續兩次抽中同一人）。', '被抽中的人在手機選「真心話」或「大冒險」，題目會顯示在所有手機上。', '完成後按「完成」得 1 分；也可以按「放棄」。', '題目都是適合朋友聚會的輕鬆內容，可以隨時跳過。', ENDLESS.zh],
      en: ['Each round picks a random player (never the same one twice in a row).', 'They choose Truth or Dare on their phone, and the prompt appears on every phone.', 'Tap "Done" to score 1, or chicken out.', 'Prompts are light-hearted and party-friendly; skip any time.', ENDLESS.en],
    },
  }),
  roomOnly({
    id: 'reaction', emoji: '⚡', min: 2, def: 8, name: tx('快手反應王', 'Reaction Race'), tagline: tx('畫面變綠就按！看誰的反應最快', 'Tap the moment it turns green. Who is fastest?'),
    rules: {
      zh: ['所有手機同時顯示紅色畫面。', '過了隨機的幾秒，畫面會變綠色，立刻按！', '最快的三人得 3、2、1 分；變綠之前就按的人扣 1 分。', '每部手機量度自己的反應時間，網絡速度不影響結果。', ENDLESS.zh],
      en: ['Every phone shows a red screen.', 'After a random few seconds it turns green. Tap at once!', 'The three fastest score 3, 2 and 1; tapping before green costs 1 point.', 'Each phone times its own reaction, so network speed does not matter.', ENDLESS.en],
    },
  }),
  roomOnly({
    id: 'lowest', emoji: '🔢', min: 3, def: 8, name: tx('最小唯一數字', 'Lowest Unique Number'), tagline: tx('選一個最小、而且沒有人重複的數字', 'Pick the lowest number that nobody else picks'),
    rules: {
      zh: ['每人在手機秘密選一個數字（1 至玩家人數加 5）。', '公布後，沒有人重複的數字之中最小的那個勝出，得 2 分。', '選 1 很誘人，但很多人也會這樣想……', ENDLESS.zh],
      en: ['Everyone secretly picks a number (1 to the number of players plus 5).', 'The lowest number that only one player chose wins 2 points.', 'Picking 1 is tempting, but so does everyone else...', ENDLESS.en],
    },
  }),
  roomOnly({
    id: 'rps', emoji: '✊', min: 2, def: 10, name: tx('剪刀石頭布大逃殺', 'Rock Paper Scissors Royale'), tagline: tx('所有人同時出拳，一直淘汰到最後一人', 'Everyone throws at once until one player is left'),
    rules: {
      zh: ['所有人同時在手機出剪刀、石頭或布。', '只出現兩種手勢時，輸的一方全部出局。', '三種手勢都出現時，人數最少的那種手勢出局；如果最少的有兩種一樣多，就重新出拳。', '最後生還的一人得 3 分，然後開始新的一場。', ENDLESS.zh],
      en: ['Everyone throws rock, paper or scissors on their phone at the same time.', 'With two shapes, everyone on the losing shape is out.', 'With all three, the least-thrown shape is out; if two shapes tie for least, throw again.', 'The last player standing scores 3, then a new battle starts.', ENDLESS.en],
    },
  }),
  roomOnly({
    id: 'liars-dice', emoji: '🎲', min: 2, def: 6, name: tx('大話骰', "Liar's Dice"), tagline: tx('每人五顆骰子只有自己看到，叫骰、開骰，被揭穿就罰', 'Five secret dice each. Bid, bluff, call, and the loser takes a penalty'),
    rules: {
      zh: ['每人有 5 顆骰子，只在自己手機看到。', '輪流叫「全場最少有多少顆某點數」，例如「7 個 4 點」。下一位要叫更多顆，或同樣顆數但更大點數（1 點最大）。', '覺得上一手是吹牛就按「開！」。數一數全場的骰：夠數就是開的人輸，不夠就是叫的人輸。', '預設 1 點是萬能，可以當任何點數；叫 1 點時就不算萬能。', '輸的人罰 1 分並開始下一局。結算時罰分最少的人勝出。'],
      en: ['Everyone has 5 dice, visible only on their own phone.', 'Take turns bidding how many of a face are on the whole table, e.g. "seven 4s". The next bid needs more dice, or the same number of a higher face (1 is highest).', 'Think it is a bluff? Tap "Call! (Liar)". Count every die: if there are enough, the caller loses; otherwise the bidder loses.', 'By default 1s are wild and count as any face, except when 1s were bid.', 'The loser takes a penalty point and starts the next round. Fewest penalties at the end wins.'],
    },
  }),
  roomOnly({
    id: 'number-bomb', emoji: '💣', min: 2, def: 8, name: tx('數字炸彈', 'Number Bomb'), tagline: tx('炸彈藏在 1 至 100 之間，輪流猜，踩中就爆', 'A bomb hides between 1 and 100. Take turns guessing; hit it and boom'),
    rules: {
      zh: ['房主手機秘密選一個炸彈數字。', '輪流在手機輸入範圍內的數字；沒有爆的話，範圍會縮小到那個數字為止。', '踩中炸彈的人罰 1 分，然後開始新的炸彈。', '結算時罰分最少的人勝出。'],
      en: ['The host phone secretly picks a bomb number.', 'Take turns typing a number inside the range; if it is safe, the range shrinks to it.', 'Whoever hits the bomb takes a penalty, then a new bomb is set.', 'Fewest penalties at the end wins.'],
    },
  }),
  roomOnly({
    id: 'blanks', emoji: '✏️', min: 3, def: 5, name: tx('爆笑填充', 'Fill in the Blank'), tagline: tx('題目留了空格，寫出最好笑的答案，大家不記名投票', 'Fill the blank with the funniest answer; everyone votes without names'),
    rules: {
      zh: ['每回合出現一條有空格的題目，例如「最差的生日禮物：＿＿」。', '每人在手機寫一個答案，越好笑越好。', '所有答案不記名顯示，每人投一票給最好笑的答案（不可以投自己）。', '每得一票得 1 分，然後公開誰寫了甚麼。', ENDLESS.zh],
      en: ['Each round shows a prompt with a blank, such as "The worst birthday present: ___".', 'Everyone writes an answer on their phone. Funnier is better.', 'Answers are shown without names and everyone votes for the funniest (not their own).', 'Each vote is 1 point, then everyone sees who wrote what.', ENDLESS.en],
    },
  }),
  roomOnly({
    id: 'mind-meld', emoji: '🧠', min: 3, def: 5, name: tx('默契拍檔', 'Mind Meld'), tagline: tx('兩人同時寫一個詞，一直試到寫出同一個詞為止', 'Two players write a word at once and keep going until they match'),
    rules: {
      zh: ['每回合輪到兩位玩家合作。兩人同時在手機寫任何一個詞。', '如果不一樣，兩個詞會公開；兩人再同時寫一個能連繫這兩個詞的詞，例如「海灘」和「雪糕」→「夏天」。', '一直試到寫出同一個詞（最多 6 次）。越早成功分數越高：第 1 次 6 分，第 6 次 1 分。', '其他人每次猜兩人會不會成功，猜對得 1 分。', ENDLESS.zh],
      en: ['Each round two players team up. Both write any word on their phone at the same time.', 'If the words differ, both are shown; then both write a word that links them, e.g. "beach" and "ice cream" → "summer".', 'Keep going until you write the same word (up to 6 tries). Sooner scores more: 6 points on try 1, down to 1 on try 6.', 'Everyone else bets each time on whether the pair will match; a right bet scores 1.', ENDLESS.en],
    },
  }),
  roomOnly({
    id: 'estimate', emoji: '🎯', min: 2, def: 5, name: tx('估算王', 'Estimation'), tagline: tx('「珠穆朗瑪峰有多高？」估計一個數字，最接近的人得分', '"How tall is Everest?" Guess a number; the closest scores'),
    rules: {
      zh: ['每回合有一條答案是數字的問題，例如「鋼琴有多少個琴鍵？」。', '每人在手機輸入估計的數字。', '最接近的得 3 分、第二 2 分、第三 1 分（一樣接近的人名次相同）；完全正確再加 2 分。', ENDLESS.zh],
      en: ['Each round asks a question with a number for an answer, such as "How many keys does a piano have?".', 'Everyone types a guess on their phone.', 'Closest scores 3, then 2, then 1 (equally close guesses share a place); an exact answer adds 2.', ENDLESS.en],
    },
  }),
  roomOnly({
    id: 'story-chain', emoji: '📜', min: 3, def: 5, name: tx('故事接龍', 'Story Chain'), tagline: tx('輪流寫一句，但只看到上一句，最後讀出整個故事', 'Take turns writing a line, seeing only the one before; then hear the whole story'),
    rules: {
      zh: ['手機給出故事的第一句。', '每人輪流寫下一句，但只會看到上一句，看不到整個故事。', '大家都寫完後，整個故事會顯示出來並讀出。', '每人選出最喜歡的一句（不可以選自己的），每得一票得 1 分。', ENDLESS.zh],
      en: ['The phone gives the first line of a story.', 'Take turns writing the next line, seeing only the line before, never the whole story.', 'When everyone has written, the whole story is shown and read aloud.', 'Everyone votes for their favourite line (not their own); each vote is 1 point.', ENDLESS.en],
    },
  }),
  roomOnly({
    id: 'picture-chain', emoji: '🖼️', min: 4, def: 9, time: '20', name: tx('圖畫傳話', 'Picture Telephone'), tagline: tx('看詞畫畫、看畫猜詞，一直傳下去，最後看看走樣成怎樣', 'Draw the word, guess the drawing, pass it on, then see how wrong it went'),
    rules: {
      zh: ['每人有一本畫冊，所有人同時進行，不用等。', '第一步：在自己手機把派到的詞畫出來（也可以設定為自己寫題目）。', '畫冊傳給下一位：對方只看到你的畫，要寫出畫的是甚麼。再傳給下一位，照著那個答案來畫，如此類推。', '最後逐本翻開，看看題目怎樣一步一步走樣。', '每幅畫被猜中，畫的人和猜的人各得 2 分。', ENDLESS.zh],
      en: ['Everyone has a book and everyone plays at the same time, so nobody waits.', 'First, draw the word on your phone (or let players write their own).', 'The book moves on: the next player sees only your drawing and writes what it is. The one after draws that answer, and so on.', 'At the end the books are opened one by one to show how the word changed.', 'When a drawing is guessed right, the artist and the guesser score 2 each.', ENDLESS.en],
    },
  }),
  roomOnly({
    id: 'odd-question', emoji: '🥸', min: 4, def: 9, name: tx('問題臥底', 'Odd Question Out'), tagline: tx('有人收到的問題和大家不同，看答案把對方找出來', 'Someone was asked a different question. Spot them by their answer'),
    rules: {
      zh: ['每人在手機收到一條問題並秘密作答。', '大部分人的問題一樣，但有 1 個人（8 人或以上有 2 個）收到另一條相似的問題，而且自己不知道。', '所有答案和大部分人的問題會一起公開。收到另一條問題的人這時才發現，要想辦法解釋自己的答案。', '討論後投票。投中臥底得 1 分；臥底如果不是最高票，得 3 分。', ENDLESS.zh],
      en: ['Everyone gets a question on their phone and answers in secret.', 'Most questions are the same, but 1 player (2 with 8 or more) gets a similar, different one without being told.', "All answers are shown together with the question most players got. Only now does the odd one out find out, and has to explain their answer.", 'Discuss, then vote. Finding an odd one out scores 1; an odd one out who is not among the most voted scores 3.', ENDLESS.en],
    },
  }),
  roomOnly({
    id: 'minority', emoji: '🛟', min: 3, def: 9, time: '10', name: tx('少數派生存戰', 'Minority Survives'), tagline: tx('每次二選一，人數較少的一邊才可以留下來', 'Pick one of two. Only the smaller side stays in'),
    rules: {
      zh: ['每次出現兩個選擇，例如「貓，還是狗？」，所有人同時秘密選一邊。', '人數較少的一邊留下來，較多的一邊出局。人數一樣或者全部選同一邊，就再選一次。', '選擇前可以討論，也可以說謊。', '出局的人繼續猜哪一邊人數較少，猜對得 1 分。', '最後剩 1 人得 5 分，剩 2 人每人得 3 分，然後所有人復活，開始新的一場。', ENDLESS.zh],
      en: ['Each time there are two choices, such as "Cat or dog?", and everyone secretly picks a side at once.', 'The smaller side stays in and the bigger side is out. If the sides are equal, or everyone picks the same one, choose again.', 'You may talk before choosing, and you may lie.', 'Players who are out keep guessing which side will be smaller, for 1 point.', 'A single survivor scores 5; two survivors score 3 each. Then everyone is back for a new battle.', ENDLESS.en],
    },
  }),
  roomOnly({
    id: 'squads', emoji: '🤝', min: 4, def: 9, name: tx('同心小隊', 'Same Mind Squads'), tagline: tx('分成幾隊，不可以商量，和隊友寫出同一個答案', 'Split into squads and write the same answer as your squad without talking'),
    rules: {
      zh: ['手機把大家分成約 3 人一隊（9 人就是 3 隊）。', '每題有一個題目，例如「火鍋必點的配料」。不可以商量，每人在手機寫一個答案。', '全隊寫一樣得 3 分；只有部分隊友一樣（最少兩人）得 1 分。', '如果沒有其他隊伍也靠同一個答案得分，再加 1 分。', '分數是每人自己的，每 3 題就換一次隊友。', ENDLESS.zh],
      en: ['The phone splits everyone into squads of about 3 (9 players make 3 squads).', 'Each question gives a prompt, such as "A must-have hot pot ingredient". Without talking, everyone writes an answer.', 'If the whole squad matches, each member scores 3; if only some match (at least two), 1.', 'If no other squad scored with the same answer, add 1 more.', 'Points are personal, and squads change every 3 questions.', ENDLESS.en],
    },
  }),
  roomOnly({
    id: 'phony-experts', emoji: '🎓', min: 4, max: 12, def: 9, time: '20+', name: tx('冒牌專家', 'Phony Experts'), tagline: tx('人人都說自己知道這個冷門詞的意思，但只有一位說真話', 'Everyone claims to know the rare term, but only one is telling the truth'),
    rules: {
      zh: ['每題有一位評審（輪流擔任），其他人都是專家。大家會看到一個很少人知道的詞，例如「和尚跳海」。', '只有一位真專家會在自己的手機看到真正的意思，其他都是冒牌專家，要自己編一個可信的解釋。', '如果評審本來就知道這個詞，可以換一個。', '專家逐一解釋，評審可以追問，然後在手機選出誰是真專家。', '選對：評審和真專家各得 2 分。選錯：被選中的冒牌專家得 3 分。', '最後手機會公開並讀出真正的意思。內置 250 個題目，有香港舊事、美食，也有世界各地的趣聞。', ENDLESS.zh],
      en: ['Each round has a judge (everyone takes turns) and the rest are experts. A term few people know appears, such as "Monk Jumps into the Sea".', 'Only the real expert sees the true meaning on their phone. The others are phony experts who must make up a believable explanation.', 'If the judge already knows the term, they can change it.', 'The experts explain one by one, the judge may question them, then chooses the real expert on their phone.', 'Right: the judge and the real expert score 2 each. Wrong: the phony expert who was chosen scores 3.', 'Then the true meaning is shown and read aloud. There are 250 built-in terms: old Hong Kong, food and curious things from around the world.', ENDLESS.en],
    },
  }),
  roomOnly({
    id: 'gift-swap', emoji: '🎁', min: 3, def: 8, time: '30+', name: tx('交換禮物大亂鬥', 'Gift Swap Mayhem'), tagline: tx('帶一份真禮物來，用派對卡迫人交換，最後投票選出最好和最差', 'Bring a real gift, force people to swap with party cards, then vote for the best and the worst'),
    rules: {
      zh: ['每人帶一份包好的禮物。手機會給每份禮物一個秘密號碼，寫在紙上貼好，偷偷放到桌子中間，還可以寫一句提示（真假都可以）。', '手機隨機分配禮物，一定不會抽到自己那份。暫時不可以拆！', '輪流從兩張派對卡中選一張，一共有十六種：強搶、亂點鴛鴦、連鎖反應、全民公審、交換或表演、十號風球、旋轉木馬、猜拳決鬥、逼供、內幕消息……', '每人有一個護盾，可以擋住強搶。選「上鎖」就沒有人可以動你的禮物。', '最後全民公投，決定要不要再來一場十號風球。如果有人拿回自己的禮物，手機會安排命運交換。', '逐份拆開，猜猜是誰送的，再投票選出最搞笑、最有心思、最差和最好的禮物。', '最好的禮物，送禮者得 3 分；最搞笑和最有心思各 2 分；猜中送禮者得 2 分。最好和最差如果平手，會再投一次。最差的禮物，送禮者要接受小懲罰，拿到它的人可以再交換一次。', '拆開之後換到哪一份，就帶哪一份回家！'],
      en: ['Everyone brings a wrapped gift. The phone gives each one a secret number: write it on a piece of paper, stick it on, and sneak the gift into the middle. You may add a teaser, true or false.', 'The phones hand out the gifts at random, never your own. No opening yet!', 'In turn, choose one of two party cards. There are sixteen: force a swap, matchmaker, chain reaction, crowd decides, swap or show, typhoon, merry-go-round, duel, spill it, inside info and more.', 'Everyone has a shield that blocks a forced swap. Play "Lock" and nobody can touch your gift.', 'A final vote decides whether one last typhoon hits. If someone has their own gift back, the phone arranges one more swap.', 'Open the gifts one by one, guess who gave you yours, then vote for the funniest, the most thoughtful, the worst and the best.', 'The best gift earns its giver 3 points; the funniest and the most thoughtful 2 each; a right guess 2. A tie for best or worst gets one more vote. The giver of the worst gift does a small forfeit, and whoever got it may swap once more.', 'Whatever you hold at the end is yours to take home!'],
    },
  }),
];
