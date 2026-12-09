# Advisor notes

Notes from advisor sessions. Each note is signed and dated. Advisors change no app code.

---

## Zugzwang with unlimited fences: where the 11x5 game was lost, and how to find it fast

Game: `harness/map-set/positions/11x5-lost-early.json` (66 plies, he moved first, Expert won).
"Move N" below is the Nth entry of the record, played from position N-1. That is the numbering the brief used.
Scripts are in `harness/advisor/`. Every number below comes from running them on this game on 2026-12-04.

### 1. Ground truth

**He lost the game on move 39 (va11). hc2 or vc3 would have won.** That is proven by exhaustive search.

Before that, the game changed hands seven times between moves 31 and 39. He was winning from ply 20 on.

| Move | By | Played | Verdict | What wins instead | How sure |
|---|---|---|---|---|---|
| 21–27 | both | pawn steps | he is winning throughout | | model, ~90% |
| 29 | he | vb7 | still winning, but d6 (just walk) won with no waiting game at all | d6 | model, ~90% |
| 30 | bot | c6 | bot is lost whatever it plays | none | model, ~90% |
| 31 | he | vc9 | **first slip**, throws the win | hb11 only | theory, ~98% |
| 32 | bot | vd2 | gives it back | hc11 hb10 ha9 vb11 va10 vb9 | theory, ~98% |
| 33 | he | hc10 | throws it again | ha10 only | theory, ~98% |
| 34 | bot | hb11 | gives it back | ha9 only | theory, ~98% |
| 35 | he | hb9 | throws it again | ha10 hb3 hb2 va11 va9 | theory, ~98% (the proof stopped at its 120 million position limit) |
| 36 | bot | hb3 | gives it back | ha2 hc2 | **proven** |
| 37 | he | va9 | fine, keeps the win (18 fences win) | | **proven** |
| 38 | bot | ha2 | lost anyway, every bot move loses | none | **proven** |
| 39 | he | va11 | **the losing move** | **hc2 or vc3** | **proven** |
| 40–66 | both | | bot plays every move right, he is lost | | **proven** |

What "proven" means: `exact.js` searches every legal move of both sides (pawn moves with jumps, every legal
fence) down to the end of the game, and only stores real wins and losses. It solved every position from ply 35 to
ply 65. At ply 38 `validate.js` also solved all 19 of his moves one by one: hc2 and vc3 win, the other 15 fences
lose, and both pawn moves lose. The largest single proof was 30 million positions (100 s).

What "theory" means: the waiting-game value from section 2. It agreed with the exhaustive search on every
position from ply 35 to ply 50 and on all 19 moves at ply 38, with zero disagreements. Plies 30 to 34 are too big
to search exhaustively (the search grows about 3.5x per ply), so they rest on the theory.

What "model" means: the pawn table from section 3. Before ply 30 the pawns were still walking up to each other,
so the answer also depends on pawn moves. I did not cross-check those plies exhaustively.

How the two judges in the brief did:
- Expert playouts at 20,000 said move 31. That is his *first* slip, and it is real. But the bot gave the win back
  three times after it, so it is not where the game was lost.
- Plain analysis-bot playouts said the bot's move 38. Position 37 really is won for him and position 39 really is
  lost. The judge got position 38 wrong, because it could not find hc2 or vc3 for him there. So it blamed the
  move before his.
- Both judges misplay the waiting game. So does the Expert bot, which threw the win away at moves 32, 34 and 36.

### 2. Theory: what this waiting game is

**The position.** From ply 30 the pawns stand at d5 and c6 with d6 between them. Whoever steps onto d6 gets
jumped, and the jump is worth two steps. Both routes are 9 long and neither can be made longer, because every
fence that touches a route would wall a pawn in, which is illegal. So a pawn step loses, and both sides place
fences that change nothing until one side has none left. (Checked: at every ply from 20 on, no legal fence
changes either distance.)

**The fence game is Node Kayles.** Take every free fence slot that is legal right now as a dot. Join two dots
when the fences cross or overlap. A move picks a dot and removes it and its neighbours. The player with no dot
left must step and loses. That game is called Node Kayles. It is an *impartial* game: both sides have the same
moves. Sprague-Grundy theory solves those:
- Every position has a Grundy value g, a small whole number. g = 0 means the side to move loses the wait.
- The dots split into groups with no joins between them. Each group has its own value, and the total is the XOR
  of the group values. This is the "sum of independent regions" in the brief, and it is exact.
- A winning move is any fence that makes the total 0.

**It is not Domineering, and counting does not work.** Domineering and temperature theory are for games where
the two sides have *different* moves. Here they share the moves, so the values are nim values, not move counts.
"Who has more spots" and "is the number of spots odd" are both wrong, because one fence removes up to three
other spots. Ply 38 shows it: 17 spots and only 2 of them win.

**What makes a spot harmless.** It is legal, and it changes neither route's length. What makes a spot dead is
that it would wall a pawn in. A dead spot stays dead while the pawns stand still, since more fences never reopen
a route. So dead spots are simply left out.

**How spots interact.**
1. Crossing and overlap. These are the joins above, and in this game they are the only interaction.
2. Two fences that are each legal but illegal together (the two sides of a loop in a route). In the Kayles
   picture that is one more join between those two dots. It did not occur here, since the only loop (d4 e4 d3 e3)
   has no such pair. A cheap pairwise check adds these joins when they exist.
3. A fence never opens a new option. Only pawn moves do, by changing which fences would wall a pawn in.

**Why the region values can be dropped into the pawn game.** The whole game is not "last mover wins", so it is
fair to ask whether a Grundy value still stands in for the fence regions. It does. If the fences are swapped for
any other fence position of the same value, the winner copies their old strategy: a fence move to a lower value
exists in both, and a move to a higher value can always be answered by moving straight back. So the only fact
about the fences that matters is g. (My proof sketch, not from a paper. The exhaustive runs agree with it.)

**Cost.** Node Kayles is hard in general (PSPACE-complete, Schaefer 1978, from memory, unchecked). On a
Quoridor board the graph has at most three joins per dot and falls into small groups. Measured in node on this
game: the worst position (42 spots, ply 24) took 8 ms and 877 stored subgraphs. From ply 31 on it is 1 ms or
less. That is cheap enough for a phone and for use inside a search.

**Where the theory stops.**
- *Limited fences.* With "∞" nobody runs out. With real counts, a side can also run out of fences, so the two
  sides no longer have the same moves. If both counts are smaller than the number of spots, the wait is a plain
  count: the side with more fences left wins it. In between, the state needs both counts too. Not built.
- *Routes not locked.* If some legal fence still changes a route, that fence is a real move, not a waiting move,
  and normal search is needed. The scripts flag this ("route-changing fences exist").
- *Pawns moving.* The set of legal spots depends on where the pawns stand. The value must be recomputed after
  every real move. That is why plies 20 to 29 are "model", not "theory".

### 3. Design

**The cheap exact method: the race table with one more number.** `src/js/endgame.js` already solves
(pawn, pawn, side to move) when no fences are left. Add g:

    state = (pawn 0 cell, pawn 1 cell, side to move, g)
    moves = any pawn move, or a waiting fence, which lowers g to any smaller value

`nimrace.js` is a working prototype. On this board the whole table plus the Kayles value takes 6 to 40 ms per
position in node, with naive sweeps. It agrees with the exhaustive search at every proven ply. It also gave the
ply 20 to 29 verdicts above, and the "by g" column shows how much each position depends on the wait. At ply 28
it reads WWWWWWWW (he wins whatever g is, by walking d6). At ply 30 it reads LWWWWWWW (he wins unless g is 0).

Rules for building it for real:
- Only use it when the routes are locked (no legal fence changes either distance) and each side has at least as
  many fences left as there are free legal spots. Otherwise fall back to what the app does today.
- Score each real move by its real child. Place the fence, recompute g for that position, then look the child up.
  A fence can raise g as well as lower it (his vb7 took g from 1 to 5), so "moves that lower g" is not the full list.
- The prototype's Kayles code packs spots into 52 bits and hangs above that (ply 16 has more). Solve each group
  on its own and use two words or a BigInt.
- For 9x9 and bigger, fill the table the way `endgame.js` does (backward from finished states), not by sweeping.

**(a) Bot and win chance.**
1. In the bot: when the position is locked, read the move from the table instead of searching. When every move
   loses, play the fence that leaves the opponent the fewest winning replies. The bot's ha2 at move 38 did that
   by luck: he then had 2 winning moves out of 19.
2. In the analysis: a locked position gets chance 1 or 0 with `solved: true`. `settle` already carries solved
   values backward. The graph then shows the seven swings instead of a flat 50%.
3. In the search: when a leaf is locked, use the table's value instead of the evaluator. Cache g by the set of
   free spots in each group. This is what fixes positions a few moves *before* the lock, where a pawn step or a
   fence decides who arrives at the standoff with the right g.

Why search alone reads 50%: the result hangs on a parity-like value at the end of a line about 20 plies long
with about 40 choices per ply. No playout or evaluator sees that, at any practical search count.

**(b) Find where I lost.**
- For every ply that is locked, the verdict is exact and takes milliseconds. The turning point is then read off:
  the last ply where he was winning before his move and losing after it. No playouts, no judge to misplay.
  This game: about 15 to 40 ms per ply in node, so under 2 s for all 66 plies, against 81 s today. The answer is
  move 39, with hc2 and vc3 as the fixes.
- Report more than one point. Here the honest picture is "first slip at move 31, swings at 32 to 36, last chance
  at move 39". "Last chance" is the one that answers "where did I lose it". Halving or a coarse grid is unsound
  for the reason already in the `turningPoint` comment: a game can turn back and forth.
- For plies that are not locked, keep playouts as the fallback, but let the playout bot use the table. Then every
  playout stops the moment it reaches a locked position, with an exact result. That makes them shorter and
  removes the misplay that made the two judges disagree by seven moves.
- General games with no lock at all: the same shape still helps. Walk back from the end, and at each ply try to
  *prove* the result first (exact endgame, locked table). Only where nothing proves it, fall back to playouts.
  The known result adds one sound shortcut: once a ply is proven lost for the loser, every earlier ply where the
  loser was to move and played into a proven-lost position needs only its alternatives checked, not the played move.

**Ranked by value per effort. Build in this order.**
1. **A `waiting` module plus the turning point** (small, highest value). Locked test, Kayles value, table,
   verdict and winning moves for one position. Call it per ply in `turningPoint` before any playout. Add this game
   as a regression test with the table in section 1: lost at move 39, fixes hc2 and vc3, under 2 s. The three
   scripts are the reference to port from.
2. **Bot plays locked positions from the table** (small). Stops Expert throwing won waiting games, and gives the
   analysis graph real values in the locked stretch.
3. **Locked leaves in the search** (medium). Fixes the run-up to the lock.
4. **Pairwise "illegal together" joins** (small, only matters on maps with loops in a route).
5. **Limited fence counts** (medium to large). Needed before any of this applies to standard 10-fence games.

### Scripts (`harness/advisor/`)

- `show.js <game> <ply ...>`: print the board and free slots.
- `regions.js <game> <ply ...>`: which slots touch a route, which are illegal, and the conflict groups.
- `kayles.js <game> <from> <to>`: waiting-game value and winning fences per ply. Milliseconds.
- `nimrace.js <game> <from> <to>`: pawn table with g. The prototype of the cheap method. Use from ply 20 on.
- `exact.js <game> <from> [to] [maxNodes] [order] [bits]`: exhaustive win/loss proof, walking back from `from`.
  `order` 1 tries waiting-game winners first (same answers, fewer nodes). `bits` 27 uses 1.75 GB.
- `validate.js <game> <ply>`: every move at a ply, exhaustive result against the waiting-game value.
- `run-low.ps1`: runs a node script at below-normal priority.

— Fable 5.2, 2026-12-04

---

## 15x15 "Control the center", 100 fences each: Expert was never ahead (game zp0g)

Game: `games/remote/2026-12-04T22-33-48-408Z-zp0g--b4ed7ad4.json` (118 plies, bot moved first, he won by 22).
Ply N is the Nth entry of the record, counted from 0, like the brief. Every number comes from the scripts in
`harness/advisor/` run on 2026-12-04. "Gain" means steps added to the other side's shortest route minus steps added
to your own. A pawn step is a gain of 1.

### 1. Where it lost

**There is no single losing move. Expert was behind in real steps after ply 1 and never caught up.**
Its win % said 54 to 62% in the opening and 98% at ply 20. Those numbers did not measure the race.

| Plies | Steps to goal after (bot, him) | What happened |
|---|---|---|
| 0 to 12 | 18, 9 | **The opening lost it.** Seven bot moves gained -1 step in total. He gained 8 and the bot added 3 to its own route. |
| 14 to 22 | 26, 23 | The bot's best stretch: hg5 +2, he5 +4, hc5 +4. He answered in kind (hk6 +2, hi6 +2, then hc6 +4). |
| 20 to 21 | 26, 19 | he5 gained 4 and threatened vd5, worth 20. He parried with vh6. Not a bot mistake. |
| 24 to 44 | 41, 25 | **The drift.** Eight bot fences gained 0 and three moves were pawn steps, while a +2 or +4 fence was on the board every turn. He added 11. |

The opening moves, one by one (`cost19.js`):
- Ply 0, vg9: gained 0. It also made his reply hh9 worth 4 steps instead of 2. A fence under the goal (hh8, hg8) gained 2.
- Ply 2, hi3: gained 0. hh8 gained 4.
- Ply 4, hi10: **a fence across its own route.** Its distance went from 11 to 13. hh8 or hg3 gained 4.
- Ply 6, hg2: gained 2. hh8 or hg3 gained 4.
- Ply 8, hj7 and ply 10, vh4: gained 0. hh8 gained 4 at ply 8.
- Ply 12, i15: **a pawn step away from the goal.** Its distance went from 17 to 18.

Ply 20 is the move he asked about. he5 was a good move. It gained 4 and set up vd5, which would have sent him the
long way round for 20 more steps. Of his 317 legal fences, 3 stop it (`threat19.js`). vh6 is one. It works by closing
the other way in, so vd5 would shut the goal off from both pawns, which the rules forbid. The 98% was the search
betting he would miss that. Even at 98% the bot was 7 real steps behind (26 against 19).

From ply 30 to ply 44 the fences vc4 and ve4 each gained 4, every turn. The bot never played them. It played vk15,
vk13, vk11 around its own pawn, three pawn steps and two more quiet fences. He closed that chance at ply 45 with vc2.

How sure:
- That these moves gained what the table says: certain. It is counting steps.
- That the opening was the losing stretch: fairly sure. Nothing proves a 9-step deficit is lost with 100 fences
  each. But the bot never got closer than 7, and I found no bot move after ply 13 that changes that.
- That vc4 or ve4 was better than what it played from ply 30: sure. It would not have saved the game from 11 behind.

### 2. Same weakness as the 19x19 game

Yes. It is one term in Expert's evaluation, and it shows up in both games in the same three ways.

The term is `reserveBalance` in `src/js/bot.js` (with `attackPressure` and `State.attackability`). It was added on
2026-12-04 at 00:19 and 03:53, so the bot would stop "building your tunnel for you". When both sides have more than
20 fences, it counts the steps a single fence could add along each route ("cuttable steps") and turns the difference
into a bonus. The bonus is far bigger than the race itself. `evalparts.js` prints the two parts:

| Position | Real lead | Bonus from the term | Evaluation says |
|---|---|---|---|
| 15x15 ply 4, after hi10 (blocks itself) | 6 behind | +27.9 steps | 100% |
| 15x15 ply 4, after hg3 (gains 4) | level | -4.0 steps | 8% |
| 15x15 ply 12, as played | 8 behind | +13.9 steps | 97% |
| 15x15 ply 30, after vk15 (gains 0) | 11 behind | +22.1 steps | 99.7% |
| 15x15 ply 30, after vc4 (gains 4) | 7 behind | +4.8 steps | 19% |
| 19x19 ply 0, after hj15 (blocks itself) | 2 behind | +25.5 steps | 100% |
| 19x19 ply 26, after i19 (as played) | 3 behind | +27.1 steps | 100% |
| 19x19 ply 26, after vb3 (gains 4) | level | 0 | 43% |

The three ways it goes wrong:
1. **A threat is worth more than the same fence placed.** Placing a fence adds real steps but removes cuttable
   steps, and the bonus drops by more than the steps gained. So the bot keeps the threat and never uses it.
2. **Blocking itself looks like protection.** A fence across its own route leaves fewer places to cut, so its own
   cuttable steps fall to 0 and the bonus jumps.
3. **Open ground counts as safe.** The term only counts places where one fence blocks a narrow spot. A route across
   open ground has none, so it reads as 0 cuttable. That is exactly where he builds long walls, 4 steps a fence.

The search cannot correct this, because every position it looks at is scored by the same term. The win % shown
to him is that same score.

Check that the term is the cause: a copy of Expert at 30,000 searches a move plays the game's own move at all six
plies I tried (15x15 plies 0, 4, 12, 30 and 19x19 plies 0, 26), with the same win % to within 2 points. The same
search with the term switched off (`plain` in `players19.js`) picks a fence that gains steps at all eight 15x15
plies I tried (0, 2, 4, 8, 12, 24, 30, 34).

### 3. The fix to try first

**Make the term obey one rule: a gain in hand is never scored below the same gain threatened.** In practice:
- Price a cuttable step below a real step (it still costs a move to collect, and he can answer it).
- Never let a fence on its own route raise the bot's score.
- Then test it against the shipped Expert on these two maps from both seats, and on the positions the term was
  built for (`tests/delay.test.js`, `tests/engine-any.test.js`, `7-corner-run-one-sided.json`), so the tunnel fix
  is not lost.

Switching the term off is the quickest version of this fix and the first thing to measure. Match results for it
are in the 19x19 note below. A simple player that only takes the best one-move fence is **not** the answer: it lost
both test games to Expert on the 19x19 map by 40 steps (`out/duel-greedy-expert.txt`).

About undos: he tried moves, watched the win % jump to 85 to 100%, and took them back. So a plan that needs him to
miss one reply will not work against him. The ply 20 trap cost the bot about six quiet moves to build and he
defused it with one fence. Moves that gain real steps hold up against undos, and traps do not. The win % stays on.

— Fable 5.2, 2026-12-04

---

## Open 19x19, 100 fences each: where Expert lost and why (game a7tn)

Game: `games/remote/2026-12-04T22-16-47-807Z-a7tn--b4ed7ad4.json` (200 plies, bot moved first, he won by 49).
Both goals are the center square j10. Ply N is the Nth entry of the record, counted from 0. "Gain" means steps
added to the other side's shortest route minus steps added to your own. A pawn step gains 1.
Read the 15x15 note above first. It has the cause, and this game is the same cause on a bigger board.

### 1. Where it went wrong

**Three stages. The game was out of reach by ply 23, and plies 26 to 52 turned a loss into a rout.**

| Ply | Bot move | Steps after (bot, him) | What it did | Better | How sure |
|---|---|---|---|---|---|
| 0 | hj15 | 11, 9 | A fence across its own route. Cost 2 steps. | hi10 or hj10 (gain 2), or a step | Certain it lost 2 steps. |
| 2, 4 | vg11, vi10 | 13, 9 | Gained 0 twice. vi10 closed the goal's west door itself. | hi10, hj10 (gain 2) | Fairly sure |
| 5 (his) | vj10 | 17, 9 | He closed the east door. The only way in now faced his side. Bot 8 behind. | | |
| 6, 8 | vi2, vj4 | 17, 9 | Gained 0 twice. At ply 8 hi8, hi7, hj3 and hj2 each gained 4. | any of those | Fairly sure |
| 10, 12 | hi4, hg4 | 17, 17 | Good. 4 steps each. | | |
| 14 | vg6 | 21, 17 | **Biggest single loss.** Gained 0 with he4 (gain 4) on the board, and made his reply hg7 worth 8 instead of 4. | he4 | Sure. Cost 8 steps by a two-move count. |
| 16 to 24 | he4, hc4, vb5, hb6, va7 | 39, 35 | Good stretch: 4, 4, 4, 2, 4. He matched it. | vb3 at ply 22 (4, not 2) | |
| 23 (his) | hb9 | 39, 31 | **He sealed his own route.** From here fences could add about 20 steps to his own part of the route and about 270 to the bot's (`sealed19.js`). | | Judgment, see below |
| 26 to 52 | i19, vi19, va5, vh16, hd3, i18, hb17, he5, hg3, hg15, vi17, hf17, vf15, vm14 | 63, 35 | **Fourteen moves, none used the fence worth 4.** Twelve fences gained 0 and two were pawn steps. A fence worth 4 (vb3, vc3 and others in the strip under its own wall) was on the board every one of those turns. He added 24 steps. | vb3 or vc3, each turn | Certain about the counts |

After ply 52 the bot did take fences worth 2, but his lead was 28 steps by then. He finished 49 ahead.

How sure about the big picture:
- The step counts are exact (`gains19.js`, `cost19.js`).
- "Out of reach by ply 23" is a judgment from structure, not a proof. After his hb9 his route ran through a
  sealed tube and a 3-row strip. The bot's route still crossed the whole open top half. The game then went the way
  that predicts: by ply 61 he had added 40 steps to the bot, and the bot had added 6 to him.
- I could not build a judge stronger than Expert for the opening. My simple fence-gain player lost to Expert 2 of 2
  on this map by 40 steps (`out/duel-greedy-expert.txt`). So "better" in the table for plies 0 to 8 means "gains
  more steps now", which is weaker evidence than a proof.
- Nothing here was exact reasoning with locked routes. The routes never locked until the game was long decided.

### 2. Why it goes wrong on an open board with many fences

It is the fence-reserve term described in the 15x15 note (`reserveBalance` in `src/js/bot.js`). On this board:

| Position | Real lead | Bonus from the term | Evaluation says |
|---|---|---|---|
| Ply 0, after hj15 (blocks itself) | 2 behind | +25.5 steps | 100% |
| Ply 0, after a step (j18) | 1 ahead | +2.4 steps | 83% |
| Ply 0, after hi10 (gains 2) | 2 ahead | -20.5 steps | 0% |
| Ply 26, after i19 (as played) | 3 behind | +27.1 steps | 100% |
| Ply 26, after vb3 (gains 4) | level | 0 | 43% |
| Ply 28, after vi19 (as played) | 3 behind | +27.0 steps | 100% |
| Ply 28, after vb3 (gains 4) | 1 ahead | -12.0 steps | 0.2% |

Ply 14 is the one move these numbers do not explain. The score after he4 (42%) was higher than after vg6. The
search chose vg6 anyway, and I did not trace why.

What the brief's guesses come to:
- *A value net that only knows 9x9.* No. Boards other than 9x9 use no net at all. The score is hand-written.
- *A search too shallow.* No. The fence it missed 14 times is one move deep and the search looks at it. A copy of
  Expert at 30,000 searches plays the same i19 with the same 44.6% the game recorded.
- *The wrong idea of what a fence is worth.* Yes. A fence it could place is priced above a fence it has placed.
- *Poor long-range planning.* Partly. The term has the right idea (a sealed route is safe) but measures it wrong.
  It only counts places where one fence blocks a narrow spot. Open ground has none, so it counts as safe. At ply 26
  it read the bot's own route as "0 steps cuttable". He then added 40 steps to that route.

What he did to win, in order:
1. **Took the door.** vj10 at ply 5 left one way into the goal, on his side.
2. **Walled one side of his lane** (vj8, vj6, vj2), so the bot had to come round the west.
3. **Put his wall high** (vh8, hg7, he7, hc7 on row 7). The bot's wall sat low, on row 4. So his detour ran through
   a 3-row strip at the bottom, and the bot's ran through the open top half.
4. **Sealed himself in** with hb9 at ply 23.
5. **Built a snake in the open** from ply 27: va12 to va18, vb19, vc18, hg18, vh14, hi14, hk14, vl17, hm18, ho19.
   Most of those gained 4 steps each. The bot went from 39 steps to 79.

His rule is simple: a fence that gains 4 gets played, and his own route stays where fences cannot reach it.

### 3. What to build, ranked by value per effort

1. **Repair the term so a gain in hand never scores below the same gain threatened** (small). Switching it off is
   the first version to measure. On the 15x15 map the search without it beat Expert 2 of 2 at 30,000 searches a
   side, one game per seat (leads of 10 and 35 steps, `out/duel15-plain-expert.txt`). It is not a strong player:
   the games ran 222 and 267 plies. I did not finish the same match on the 19x19 map. The command is
   `node harness/advisor/duel19.js <19x19 game> plain:30000 expert:30000 1`, about 25 minutes a game.
   Tests that would prove it:
   - Positions: at 19x19 plies 0, 14, 26, 28 and 15x15 plies 4, 12, 30 the move must not lose steps, and at ply 26
     onward it must be a fence that gains 4. The `bench-elo` set already has plies 20 to 40 of this game.
   - Matches against the shipped Expert on both maps, both seats.
   - The tunnel positions the term was built for (`tests/delay.test.js`, `tests/engine-any.test.js`,
     `harness/map-set/positions/7-corner-run-one-sided.json`) must still pass, or be replaced on purpose.
2. **Measure exposure by rooms and tubes** (medium). `exposure19.js` is a prototype. It splits the board into
   must-pass cells (a tube) and open rooms. A tube cannot be lengthened. A room of n cells can stretch a route to
   at most n - 1 steps. A room both sides cross the same way cancels out. In this game it shows the turn exactly:
   after ply 22 it reads bot +273, him +313. After his hb9 at ply 23 it reads bot +271, him +24. Expert's own
   win % at that moment was 53%. It is an upper bound and I checked it on this one game only. Price it well below
   a real step, so placing a gaining fence always raises the score.
   Test: on his six games on this map, does it name the winner by ply 25, and does a bot using it beat step 1's bot.
3. **Fix the win % by fixing step 1** (free). Above 20 fences a side, the win % is mostly this bonus. The
   `win-calibration` work should check this term before fitting anything.
4. **Train a value net for big boards with many fences** (large). Only after 1 and 2, so the training games are
   not played by a bot that hoards.

Two things not to do:
- A player that only takes the best one-move fence. It lost 2 of 2 to Expert by 40 steps on this map.
- Judge the `maze-bot` branch yet. Its `reserveBalance` still calls the same `attackPressure`, so its planners
  sit on top of the same faulty score. Fix the term first, then rerun its matches.

### 4. For Jason, in plain words

Expert did not lose this game in one move. It lost it in three stages. In the first five moves it put a fence
across its own path and placed two more that did nothing, and you closed the last side door to the goal. After that
the only way in faced you, and it was 8 steps behind. In the middle it fought back well and matched your wall fence
for fence, except on move 14, where its fence gained nothing and made your next one worth 8 steps instead of 4.
Then on move 23 you sealed your own route. From there your part of the route had room for only about 20 more
steps of detour, while its own route still crossed the whole open top half of the board. From move 26 it had a fence worth 4 steps
available every turn for 14 turns and never played it, while you built a snake around its pawn at 4 steps a fence.
The cause is one rule in how it scores positions, added the night before this game. That rule treats a fence it
could place as worth more than a fence it has placed, so it kept saving them. The same rule thinks open ground is
safe and that blocking itself is protection. On an open 19x19 board with 100 fences each that is backwards. Open
ground is where long walls get built, and you built them.

### Scripts added (`harness/advisor/`)

- `big.js`: shared loader and board printer for any board size. `show19.js`, `paths19.js`: move list and boards.
- `gains19.js`: what each move gained against the best fence on the board. `cost19.js`: the same, plus what the
  move handed the other side. `threat19.js`: threats and the replies that stop them.
- `evalparts.js`: Expert's leaf score split into the real lead and the reserve bonus.
- `players19.js`, `duel19.js`, `pick19.js`, `judge19.js`: test players (`expert:N`, `plain:N` with the term off,
  `greedy`) and matches on a saved game's map. These use the any-size engine with no net, so they are right for
  every board except 9x9.
- `exposure19.js`, `sealed19.js`: rooms and tubes. `potential19.js`: greedy fence potential with pawns standing still.
- `nine.js`, `duel9.js`: the same checks for 9x9 games, with the fast engine and the value net the app uses there.

— Fable 5.2, 2026-12-04

---

## 9x9 and 11x11 "Control the center" with 20 fences each: empty fences and a win % that ignores the race

Games: `games/remote/2026-12-04T23-24-20-388Z-pxzu--b4ed7ad4.json` (9x9, he won by 4) and
`games/remote/2026-12-04T23-12-54-169Z-h2p9--b4ed7ad4.json` (11x11). The reserve term is off in both (20 fences).

**One thing to know first: a 9x9 game is not played by the same code as the bigger boards.** On 9x9 the app uses
the fast engine and the learned value net, on custom maps too (`worker.js`). `duel19.js` and `big.js` use the
any-size engine with no net. So an Expert-against-Expert run through `duel19.js` on a 9x9 game tests a different
bot from the one he played. `nine.js` and `duel9.js` use the real 9x9 setup.

### 1. Why Expert places fences that do nothing (9x9)

**It is the value net's judgment. It is not the move priors, the rollout, a tie-break or the fence-count term.**

What I ran (`nine.js`, 60,000 searches):
- A copy of Expert with the net plays hb4 at ply 12, ve9 at ply 20 and vg9 at ply 26, like the game. At ply 18 it
  plays ve9 where the game had vc9. The two had 29% and 24% of the searches and the same value.
- Each time the search values the empty fence 4 to 5 points above the best forward step: 91 against 86, 84
  against 79, 86 against 82, 80 against 75. That is a small but steady preference, so it is not a tie-break.
- The same search with the net swapped for the plain race count picks a pawn step at all four plies.
- The net alone, with no search, scores 8 to 20 empty fences above the best step at plies 12, 18 and 20.
- The fence-count term (`wallWeight`) is not used on 9x9 at all. The net replaces it.
- "A fence is free above 10 in hand" is not the reason either. The net only sees up to 10 fences a side. I made
  each fence past 10 count for its owner and the copy still played hb4 at ply 12.

Why the net does this is a guess: it was trained on standard games, with the goal on the far row and at most 10
fences a side. On a center-goal map its inputs look like nothing it has seen. The bot's back row is the other
side's goal row in a standard game, where late fences are normal. That may be why row 9 attracts them.

Is it a defensive idea that step counting misses? I found no sign of one. The eight empty fences (hb4, hc2, vc9,
ve9, vg9, ve7, ha2, vb9) changed neither route. The bot was 8 steps ahead at ply 12 and lost by 4, so eight wasted
moves is about the whole margin. He walked a sealed 20-step route meanwhile, and placed seven fences worth 2 each
in front of the bot's pawn as it came through open ground.

### 2. Is it the same bug as the 11x11 game?

Not the same code, but the same family: **a score built for standard games misprices fences on these maps.**

The 11x11 game is the clean case (`potential19.js`). At plies 26, 30, 40 and 48 no fence on the board could add 2 steps to
either route. So it was a plain race, and the bot was 3 steps behind. It still showed 63 to 78%. The no-net score
credits 1.8 steps for each spare fence, counting up to 10 a side. The bot held 12 against his 7, so it booked
3 fences, or 5.4 steps, for fences that could do nothing.

### 3. The fix to try first

**For the any-size boards: a fence in hand is worth what it can still add.** When no fence can add 2 steps to the
other side's route, spare fences count as 0 and the score is the race. Test: 11x11 plies 26 to 48 of that game must
read under 15% for the bot. Then check plies 20 to 26, where it went from 2 ahead to 3 behind, for a better move.

**For 9x9 I have no fix that tested well, and I would not ship a quick patch.** Three quick ones against the
Expert copy at 30,000 searches on this map (`duel9.js`):
- A forward step replaces an empty fence when the step is within 8 points: won as the first mover and lost as
  the second, from the start and from ply 12. No change.
- Count fences past 10: the same. No change.
- Drop the net for the race count: won 1 of 4.

These matches are a weak test. The games repeat exactly, so each is one game per seat. And Expert against
Expert does not play his plan, which is to seal his own route, hold his fences, then block the pawn late. From ply
12 the bot's seat won all four games between the Expert copies, with the empty fences. So the real fix is to train the net
on this kind of game: center goals and 20 fences in the "Learn map" data. The test that matters is a sparring
player that plays his plan from ply 12 of this game, where the bot has to turn an 8-step lead into a win.

— Fable 5.2, 2026-12-04

---

## Territory and worst-case routes: why Expert loses on 11x11 center (games 8ol8, j0l8, 4cid, with xtwr and lb7x on 9x9)

Position N is the Nth entry of `positions`, counted from 0, like the brief. Every number comes from the `t-*.js`
scripts in `harness/advisor/`, run on 2026-12-04 with Expert's settings and a fixed number of searches a move.
"Read" means the win % the search gives the side to move.

### 1. The biggest cause is the move list, not the evaluation

**On every board over 81 cells the search throws away most quiet fences before it looks at them, at every depth
and at the root too. His territory moves are among the ones thrown away.**

The rule is `wallCandidates(prune)` in `engine-any.js`. `expandAny` turns it on when `s.H0 > 81`. A fence stays
only if it touches one sample shortest route of either pawn, sits within 2 squares of the mover or 3 of the other
pawn, or wins a 1-in-83 draw. On 11x11 that keeps about 50 to 75 of 140 to 180 legal fences. 9x9 has exactly
81 cells, so it never prunes. That matches the ladder: it beats him on 7x7 and 9x9 and loses on 11x11.
`rootUct` cannot help, because a pruned fence is not a child of the root at all.

Which of the key moves were in the list (`t-pruned.js`):

| Move | In the search's list? |
|---|---|
| hf5, his move at 8ol8 position 5 | **No** |
| hj7, his move at 4cid position 7 | **No** |
| hj6, vg6, vg7, vi6, vi7, the bot's parries at 4cid position 8 | **No, all five** |
| vh6, his parry at position 21 of the 15x15 game zp0g | **No** |
| His other quiet moves in 8ol8 and j0l8 (vf11, hj8, he11, hc11, ve2, hh8, hf8, ve9, hd9) | Yes |

The same search with the pruning switched off (`pruneWalls: false`, 30,000 searches, `t-pick.js`):

| Position | Shipped | With every legal fence in the list |
|---|---|---|
| 8ol8 position 4, bot to move | vf4 at 93% (the game: vg4 at 92%) | vf4 at 56% |
| 8ol8 position 5, his move | hf5 is not searched. His best is 10% | **hf5**, 35% for him |
| 4cid position 6, bot to move | vb7 at 82%, the game move | **hj6** at 65% |
| 4cid position 8, bot to move | hb6 at 0% | **vg6 at 68%**. hj6, vg7, vi6, vi7 at 60% |
| zp0g (15x15) position 20, bot to move | vf6 at 98% | vj5 at 60% |
| j0l8 position 4, bot to move | ve4 at 83% | ve4 at 85%. No change |
| j0l8 position 6, bot to move | hi5 at 65% | hi5 at 73%. No change |

So in 8ol8 and 4cid the search and the evaluation judge the territory moves well enough once they can see them.
The 92% after vg4 was false because hf5 did not exist for the search. The 0% at 4cid position 8 was false for the
same reason. j0l8 is different and needs section 3.

Cost of switching it off, for 20,000 to 30,000 searches (`t-pick.js` and my timing runs):
- 11x11: no change (1.33 s against 1.34 s, 1.52 s against 1.53 s).
- 15x15: 10% slower (3.05 s to 3.36 s).
- 19x19: one position 39% slower (1.6 s to 2.3 s), one 29% faster (4.9 s to 3.5 s).

A middle option for the big boards (`t-keep.js`): keep the shipped list, and add the fences beside both pawns'
routes after each side's worst single block. That kept all eight pruned moves in the table. It adds 14 to 35
fences (60 to 77, 68 to 92, 64 to 84 on 11x11, 103 to 138 on 15x15, 86 to 106 and 97 to 111 on 19x19).

**Correction to my 15x15 note above.** I wrote that the 98% at ply 20 of zp0g was "the search betting he would
miss" vh6. That was wrong. vh6 was not in the move list. With every fence in the list the same search reads 60%.

How sure: the pruned-or-kept facts and the picks are exact and repeatable. **Whether the unpruned bot wins more
games is not shown, and the first sign is against it.** I stopped my match after four games at 8,000 searches a
move (`t-duel.js`). With the pruning fully off it won 1 of 4 against the shipped bot. From the empty board each
bot won once by 4 steps. From 8ol8 position 2 it lost in both seats, by 23 and 24, and ended both games with 7
fences unused while the shipped bot used all of its own. Four games is a small sample. But it says that seeing
every fence, at this few searches, spreads the search too thin, and that being able to find a move in a test
position is not the same as playing better. So the middle keep-list below is the version to test first.

### 2. What territory is, as exactly as I can put it

**The measure.** For a side p, U_p(k) is the longest its shortest route can be made by k legal fences of the other
side, with the pawns standing still. His "upper bound" is U_p(fences the other side holds). Territory is the gap
U_p - route. A route is sealed when that gap is 0.

**Is it exact?** In general it is the "shortest path interdiction" problem, which is hard to solve for many
fences. On these boards:
- One fence is exact and cheap. The engine already does it (`pathAttack`, the `biggest` number).
- Two fences are exact by trying every first fence and then the best second one (`two` in `t-lib.js`).
- Beyond two, the greedy rule (best fence, then best fence again) is a floor, and the rooms count in
  `exposure19.js` is a ceiling. The truth is between them.

**The link to cuts.** To force the route to be at least T steps, the other side must cut every route shorter
than T. The cheapest way is to finish a wall. Fences already on the board and the board's edge are free parts of
that wall. The rule that a pawn may never be shut out means the wall must leave one gap, and the new route runs
through that gap. So the damage a wall does is the walk to its gap. Sealing means making the last gap one the other
side cannot close. His games show three ways to do that:
1. **A tube.** The route is the only route, so any block is illegal. This is the usual picture.
2. **A shared door.** Close the door that only the other side can use, so the one door left is needed by both.
   Then a block there shuts both pawns out and is illegal. That is hf5 in 8ol8. Before it the bot could reach the
   goal's south door and he could not, so the bot threatened to plug the east door (vg6, his route 9 to 17). It is
   also hj6 or vg6 for the bot in 4cid.
3. **A taken slot.** Put your own fence where the block would have to cross it. That is vb6 in lb7x. It crosses
   the slot of hb6, so the bot's way into the tube can never be closed, and his can.

**How it depends on fences in hand.** U_p(k) rises in uneven steps. A wall in open ground adds about 2 steps
a fence. A wall that starts from the edge or from another wall adds about 4. A door plug adds a lot at once. And
the first fence of a pair can add nothing. In 4cid position 6 the greedy bound for both sides is 13, 15, 27, but
the exact two-fence bound is 23, reached by a first fence that adds 0 (hj7, then a plug). That is why the greedy
bound misses his setup moves, and why "no single fence gains" is not the same as sealed. At 8ol8 position 8 greedy
calls his route sealed at 13 and the bot's 15. The game then took his to 19 and the bot's to 21 within nine moves.
A fence also costs a move, so what counts is the gain minus 1 for each fence. With plenty of fences the
ceiling is the room the route can be pushed through. With few fences the ceiling is the fences. A fence in hand is
worth the smaller of the two.

### 3. j0l8: where the evaluation does need a territory term

Greedy bound with 3 fences, net of one step per fence and of the blocker's own added steps (`t-bounds.js`).
"Exposure" is that net number.

| Position | Bot: route, exposure | Him: route, exposure | Bot's latest read in the game |
|---|---|---|---|
| j0l8 4, before the bot's ve4 | 9, +2 | 9, +3 | |
| j0l8 5, after ve4 | 9, **+15** | 11, +3 | 83% |
| j0l8 7 | 9, +11 | 11, +3 | 65% |
| j0l8 8 | 13, +9 | 11, +3 | 60% |
| 4cid 8 | 11, +15 | 11, +9 | 0% |
| xtwr 12, 14, 16 | 12 with +9, +6, +4 | 18, 17, 16 with 0 | |

ve4 gained 2 steps of route and raised the bot's own exposure from 2 to 15. It closed the bot's own second way
to the goal, so two fences (hh7, then hj7) take its route from 9 to 23. The bot read 83%. Switching the pruning off
does not change that read. So this one is the evaluation, and it is his point exactly: his worst case was capped
at +3 and the bot's was not. In xtwr the bot led by 6 steps of route and was 9 behind on exposure.

### 4. What to build, in order

**Step 1. Stop pruning the territory moves (search, small).** Use the middle option on every board over 81
cells: in `wallCandidates`, also mark `nearPath` along both pawns' routes with each side's worst single block
closed. `pathAttack` already returns that fence as `fence`. Switching the pruning off completely is the simpler
change, but it lost 3 of my 4 games, so treat it as the comparison and not the candidate.
Cost per evaluation: two extra route searches per expanded node, which is small next to the rest. Tests:
- Positions, which pass with the pruning fully off and are not yet run with the middle list: 8ol8 position 4
  must read under 70%. At 8ol8 position 5 his side
  must pick hf5. At 4cid position 6 it must not pick vb7. At 4cid position 8 it must read over 50%.
- A match at equal time against 0.17.42 on the 11x11 center map, both seats, from his game starts.
  `node harness/advisor/t-duel.js 8000 8ol8:0 8ol8:2 j0l8:2 4cid:2 4cid:6 j0l8:4` plays 12 games. At below-normal
  priority on a busy machine each game took about 6 minutes.

**Step 2. Priors that see threats (search, medium).** Being in the list is not enough below the root. A quiet
fence there has a prior near 0.3% and waits thousands of visits for a first look. Give each fence x this extra
credit in its prior, in steps: half of S1(x), where S1 is the change x makes to (the best single block against
the other side) minus the change it makes to (the best single block against me). Each block is counted net of
what it costs the blocker's own route. Do it for the root's children always, and for a deeper node once it has
about 200 visits. How well S1 picks his moves out of all legal fences (`t-rank.js`). The last column is the same
test with the greedy 3-fence exposure in place of the single block:

| Move | Rank by route change (today's prior) | Rank by S1 | Rank by greedy-3 |
|---|---|---|---|
| hj7, 4cid position 7 | tied with all 176 | **1** | 1 |
| vb6, lb7x position 6 | tied 2 to 107 | **1** of 108 | 1 |
| hf5, 8ol8 position 5 | tied 3 to 174 | tied 1 to 7 of 179 | 1 to 2 |
| The five parries, 4cid position 8 | tied 2 to 170 | 1 to 5 of 174 | 1 to 5 |
| vf11, hj8, ve9 in j0l8 (positions 9, 11, 17) | tied with nearly all | top 7, top 5, top 4 | top 7, top 3, top 2 |
| ve2, hh8 in j0l8 (positions 5, 13) | | no signal | no signal, and ve2 scores as bad |
| The bot's wasted va4, xtwr position 14 | | last of 78 | 10th |

This is the backup-route idea done differently. `backupCut` gave credit to every fence on the backup route. S1
gives credit only to a fence that is checked to change a threat, sized by how much, and it covers parries, which
`backupCut` did not. Cost: 0.67 ms for one node on 11x11 with the pruned list of about 65 fences, using `attackability(true)` on a
copy. So about 2 ms with all 180, and a hundred such nodes a move is about 0.2 s. Not shown: my test player with this prior at depth 1 hung at one
position and I did not find out why, so the idea is tested by these ranks only, not in a search.

**Step 3. The territory term in the evaluation (medium, and the `territory` branch is already on it).** Use the
greedy exposure difference with 3 fences in place of `potential`, not on top of it. `potential` is the one-fence
version of the same thing. Two fixes to the branch's `territoryBalance`:
- Take off what each block costs the blocker's own route. The plug vg6 at 8ol8 position 5 costs the bot 2.
- Its fast greedy stops early. At 8ol8 position 6 it gives his route 9, 13, 13, 13, 13 where the full scan gives
  9, 13, 15, 19, 23 (`terr.js` in that worktree prints both). `pathAttack` only finds cuts inside one distance band.
Cost per evaluation: the branch's `greedyBound` at 4 fences takes 32 to 85 microseconds a side (`terr.js`, 8ol8
positions 6 and 8). A whole search step takes 45 to 65 today. So an uncached leaf gets about 2.5 to 4 times
slower, and every test of it must be at equal time, not equal searches. Start the price near 0.5 of a step and
tune it. That number is a guess. Tests: at j0l8 position 4 the bot must not play ve4, and at j0l8 position 5 it
must read under 60%. Then the equal-time match.

What I would not build now:
- An exact cut solver in the leaf. It is the right theory and too slow there.
- The rooms count as an 11x11 evaluation term. Until late in the game the whole board is one room.
- More prior credits that are not checked. That is what sank `backupCut`.

### 5. The 11x11 center opening

**The goal has four doors, and his opening is to take them.** In all three games his first fence was hf7, the
door facing the bot. His second was ve6 (8ol8, j0l8) or hd7 (4cid). The bot's first fences in 8ol8 and j0l8 were
beside his pawn (ve2, hg3), which cost him 2 steps each and left the doors to him.
- With the pruning off, the bot's own top choices at the empty board are he6 and hf6, the door facing him, at 63%.
  The shipped list picks hg3 at 67%. That is one run of 30,000 searches, so it is a hint only.
- By the exposure numbers the losing move in j0l8 was ve4 at ply 4, not the first two fences. Exposure was level
  before it (+2 against +3).
- In 4cid the opening was level and symmetric. The first mistake was vb7 at ply 6. Unpruned, the bot plays hj6
  there, which closes his way to the east end of the tube so the west end is the one door both need.

A cheap check worth having in the harness: for each open door of the goal, each side's distance through that
door (two searches from the pawns with the goal square blocked). A door only one side can reach soon is the thing
to close. I did not test this as an evaluation term.

### 6. For Jason, in plain words

On boards bigger than 9x9 the bot has been playing with blinders on. To save time it only considers fences next to
the two current routes or next to a pawn. Your territory moves are quiet fences away from both routes, so it could
not play them and could not imagine you playing them. hf5 in 8ol8, hj7 in 4cid and your parry in the 15x15 game
were all invisible to it. That is where the false 92% and 98% came from. With the blinders off and nothing else
changed, it finds hf5 for your side, drops the 93% to 56%, and at the 4cid position it called 0% it finds a
defence at 68%. That is not yet a stronger bot. In four short test games with the blinders fully off it won one, so the
first version to test lets in only the fences near each side's backup route. Your theory about sealing is right, and it shows up as a number in j0l8. The bot's fence ve4
gained 2 steps and opened its own worst case from 2 extra steps to 15, while yours stayed capped at 3. It read 83%.
The search fix does not cure that one. It needs your upper bound in the score, which the overnight job is building.

### Scripts added (`harness/advisor/`, none touch `src/`)

- `t-lib.js`: load a game by id, best single block, greedy worst case, exact two-fence worst case.
- `t-pruned.js <id:plies[:move+move]>`: is the played move in the search's fence list.
- `t-pick.js <id> <ply> <searches> [moves]`: Expert's pick and read. `PRUNE=0` puts every fence in the list.
- `t-keep.js`: the middle keep-list and what it keeps.
- `t-bounds.js <id> <plies> [k]`: routes, greedy bounds, net exposure, two-fence bound.
- `t-rank.js <id> <ply> [moves]`: rank of a move by route change, by S1, by greedy-3. `t-rank2.js`: by the exact
  two-fence bound (slow, about 3 s a position).
- `t-duel.js <searches> <id:ply> ...`: pruning off against shipped, both seats.

— Fable 5.2, 2026-12-04

---

## Threat, then answer: why the search misreads his cut, parry and lock (py97, cylf)

Games py97 (23 fences) and cylf (20 fences), 11x11 center, bot first, 0.17.43 to 0.17.46. Position N is the Nth
entry of `positions`, counted from 0. "Read" is the win % the search gives the side to move. Every number is from
the `t-*.js` scripts in `harness/advisor/`, run on 2026-12-05 with Expert's settings and a fixed number of searches.

### 1. What the search at ply 18 finds that the vf4 subtree does not

**It is the number of visits each reply gets. It is not a different leaf score and not a different rule.**
After vf4, every bot move is beaten by the same quiet reply, ve11, and the search has to find that reply again
under each bot move separately.

The read at py97 position 18 (bot to move, after vf4) against the number of searches (`t-lines.js`):

| Searches | 100 | 300 | 1,000 | 3,000 | 10,000 | 30,000 |
|---|---|---|---|---|---|---|
| Bot's read | 91% | 94% | 94% | 93% | 72% | 40% |

The line it believes:
- At 3,000 searches, under every top bot move: `vc5 f2 vc3 f3 e11 f4`. He just walks. The bot takes 8 steps with
  two fences and the leaf sees routes of 17 against 24.
- At 30,000 searches, under every top bot move: ve11 first (vd11 after the bot's e11), then hf10 and hh10. For
  example `hc3 ve11 vb5 hf10 vb3 hh10 hd5 vi9`, routes 31 against 31. All six top bot moves read 39 to 40%, each
  with about 1,000 visits. Level routes with the bot to move reading 40% means the search expects his fences to
  go on gaining after that.

Why ve11 is found so late:
- It changes no route, so its prior is 0.007 (`UNDER=` in `t-lines.js`). His forward step has 0.6.
- One visit does not show its worth. The leaf after ve11 looks like the leaf before it. Its worth is the fences
  that follow it, 4 steps each (in the game ve9, hf8 and vg9 took the bot from 17 to 21, 24 and 27).
- So a reply node needs several hundred visits before ve11 gets tried enough. At the root of ply 18 with 30,000
  searches each bot move gets about 1,000. Inside the vf4 subtree at ply 17 the whole subtree had 146 visits, which
  is about 3 for each of the bot's 56 replies. Even the 632 visits of the plain-UCT test are about 11 each.

The same thing one ply higher explains the 84% at ply 16. Under ve4 the search expects him to answer ve11 (19,911
of 22,221 visits, 18% for him), which lets the bot's threat hf5 land. His real answer vf4 had prior 0.007 and got
19 visits at 6%.

The leaf score does play a part, but not one I could fix cheaply (section 2). At position 18 the greedy worst case
says the bot's route cannot be lengthened at all, because no single fence adds a step. He then added 12 steps to
it with four fences.

### 2. Should the leaf score value a threat as "what's left after the best answer"?

**Not in the leaf. Put the answer into the move priors and let the search do the valuing.** Three reasons:
- The honest version asks, for every fence the defender could place, what the attacker's best block is afterwards.
  That is hundreds of route searches a leaf. The 3-fence territory term was already about 3 times slower and
  lost at equal time (the overnight report).
- I tried a cheap stand-in in the leaf and it failed. It counted open ground on a route as exposure, using the
  engine's own open-band count where the shipped term uses "steps one fence adds now". At py97 position 18 the
  read stayed 94% at 3,000 searches and got worse at 30,000 (49 to 77%, against a true 40%). The open-band count
  drops when he places a setup fence, so the term paid him not to play ve11. A second stand-in, counting side
  exits along the route, I dropped before any search. It did not see the cylf lock at all (his count stayed 8
  across hc4 and ha4). `t-open.js` has both. I would not pursue them.
- The search already values the position right when the answer is in front of it. It reads 40% at ply 18.

**The S1 prior is not enough for his parry.** At py97 position 17, vf4 ranks 12th to 21st of 137 fences by S1
(`t-rank.js`). S1 adds up every threat on both sides, and his counter-attacks (hf11, ve11) score higher than his
parry. A prior aimed at the one biggest threat does find it. The rule: y is the best single block against the
side to move. If y nets 4 steps or more, each fence x of the mover is credited with y's gain now minus y's gain
once x is down. The gain is 0 when x takes y's slot or makes y illegal. At py97 position 17 that puts vf4 at the
top with four other parries, at a prior of 0.16 each.

**The same prior covers the mirror case, the one-move lock.** At cylf position 18 the shipped bot plays hc4 at
54% and gives his lock ha4 almost no visits (0 of 1,868 in the overnight report). With the parry prior, ha4 under hc4 gets 174 visits at 68% for him, and
the bot drops hc4.

One thing to fix on the way: the engine's quick threat number (`pathAttack`, `biggest`) under-reports. At cylf
position 17 it says 2 where the full scan finds hf5 at 4. The `territory` branch's full-scan `blockThreat` is the
one to use.

### 3. Priority: the parry prior first, then a fence history

**Fence history** is the second piece. For each side, remember per fence how much better than its node's average
that fence scored wherever the search tried it. Add that to the fence's value in every other node, weighted like
4 extra visits. A chess engine's killer and history tables do the same job. It fits this game because a fence
stays where it is, so a fence that beat one move usually beats its sibling moves too. That is exactly ve11.

Both are built as a test copy of the bot that patches the source in memory (`t-hist.js`, options `parry` and
`histK`). Nothing in `src/` changed. 30,000 searches unless marked:

| Position | Shipped 0.17.46 | Parry prior 1 | Parry prior 1 and history 4 |
|---|---|---|---|
| py97 16, bot to move | ve4 at 84%. vf4 gets 19 visits | ve4 at 75%. vf4 gets 19,009 visits, 29% for him | **ve4 at 53%.** vf4 gets 15,025 visits, 54% for him |
| py97 18 at 3,000 searches | 93% | | 70% (history alone) |
| py97 18 at 10,000 searches | 72% | | 53% (history alone) |
| cylf 18, bot to move | hc4 at 54% | ve11 at 58%. hc4 dropped | ve11 at 59%. hc4 dropped |
| cylf 16, bot to move | ve4 at 76% | ve4 at 76% | ve4 at 76% |
| 8ol8 4, 4cid 6, 4cid 8, 8ol8 5 (my earlier tests) | pass | | pass (63%, hb6, 83%, hf5) |

With both on, the main line at py97 16 is the game itself: `ve4 vf4 vb5 ve11 vb3 hf10 hc2 hh10`.

What this does not do:
- **It does not make the bot avoid ve4 at py97 16. It makes it stop believing in ve4.** With both on, every bot
  move there reads 52 to 53%, so it still plays ve4. I cannot show ve4 is worse than the others. The position may
  already be about level whatever the bot plays. The read is still above the 40% of ply 18.
- cylf 16 does not move. There the parry vf4 gets prior 0.075 and 235 visits, reads 16% for him, and loses out
  to his counter he10 at 25%. Its subtree is the same slow-to-settle kind as py97 18.
- j0l8 position 4 still reads 84%.
- Nothing here is tested with unlimited fences or on 7x7 and 9x9.
- Strength is not shown. I stopped my match after four games at 3,000 searches a move (`t-duel2.js`, both
  options on against the shipped bot). The test copy won 3 of 4: both seats from py97 position 12 (by 4 and 2)
  and one of two from cylf position 8 (won by 5, lost by 6). Four games show no disaster and nothing more. I did
  not get a clean time per move on a busy machine, so the cost is unmeasured.

What to tell the `territory` agent:
- Keep `terrPrior`. Add the parry prior in the same place (when a node reaches its visit count, not by depth as
  in my test copy), using `blockThreat`. Add the fence history to the selection rule. Gate both to boards over 81
  cells like `terrPrior`, so `same.js` still shows 7x7 and 9x9 unchanged.
- Stop putting the worst-case term in the leaf. Besides its cost, it points the wrong way here. It scores the
  bot's open route as sealed, and at py97 16 it raised ve4 to 88%.

Tests to run:
- `UNDER=ve4 REPLY=vf4 HIST=1 OPTS='{"parry":1,"histK":4}' node harness/advisor/t-lines.js py97 16 30000 2 8`
  must read under 60% with vf4 as his main reply. Mine: 53%.
- `UNDER=hc4 REPLY=ha4 HIST=1 OPTS='{"parry":1}' node harness/advisor/t-lines.js cylf 18 30000 2 8` must not
  pick hc4, and ha4 must be his main reply under it.
- `HIST=1 OPTS='{"histK":4}' node harness/advisor/t-lines.js py97 18 3000 1 6` must read under 75%. Mine: 70%.
- Then the real test, a match at equal time against the `terrPrior` build on 11x11 with 20 fences and with
  unlimited fences. `A='{"parry":1,"histK":4}' B='{}' node harness/advisor/t-duel2.js 3000 cylf:8 py97:12 ...`
  plays the test copy against the shipped bot.

### 4. For Jason, in plain words

You are right that it plays as if you will not answer. Here is the exact way that happens. When the bot thinks
about your reply, it mostly looks at moves that change a route right now, like a step forward. Your answers (vf4
to parry, ve11 to start boxing it in, ha4 to lock) change no route on the move they are played, so it gives each
of them less than 1% of its attention. Given enough time on one position it does find them. That is why it read
84% before your vf4 and 40% two moves later. Two changes make it look where you look. First, when one side has a
big blocking fence available, the fences that take that block away go to the front of the line. Second, when a
fence refutes one of its ideas, it tries the same fence against its other ideas straight away, the way a chess
engine remembers a killer move. With both, it reads its ve4 at 53% and expects your vf4, then your ve11. It is
not yet shown to win more games, and it still does not see far enough to know its home corner is the weak spot.

### Scripts added (`harness/advisor/`, none touch `src/`)

- `t-lines.js <id> <ply> <searches> [lines] [depth]`: Expert's main lines. `UNDER=<move>` lists the replies under
  a root move with visits, value and prior. `HIST=1` uses the test copy, `OPEN=1` the open-ground copy.
- `t-hist.js`: the test copy of the bot. Options `histK` (fence history), `parry`, `parryDepth`, `parryMin`.
- `t-duel2.js`: two option sets of the test copy against each other.
- `t-open.js`, `t-att.js`: the two leaf stand-ins that failed, and the engine's route numbers at a position.

— Fable 5.2, 2026-12-05

## 19x19 sealing: fix the leaf first, then box with a min-cut (games qm9c, o6fm)

For Opus 5.5 (builder), brief `log/fable-19/brief.md`. Every number below was measured on the two games with read-only
scripts, saved in the shared notes folder under `fable-19-scripts/` (see its README). I did not run the bot's search.
The reads I predict come from the leaf formula by hand and are marked "estimate".

**Short answer.** The leaf is the real problem, not the prior. Three of its numbers are wrong on a split 19x19 board,
and a seal-cost prior would be built on the worst one. After that, give the bot a box plan from one min-cut at the
root. At o6fm move 90 that plan is 8 fences, and it turns a loss by 8 steps into a clear win.

### 1. Fix the read (three small leaf changes, build first)

- **Seal cost is noise once the board is split.** In o6fm the bot's seal cost reads 1 at moves 45-52 and 91-94. Its
  region is 171-181 the whole time, and its best two own fences only cut it to 172 (`cut.js`). The corridor S_k has
  grown into the whole half, which his wall and the board edge already close. From move 40 to 141 it jumps between 1
  and 9 while the region barely moves. At `sealK` 1 that is up to 8 steps of noise in every leaf. **Change:** count
  seal cost only for a side whose region is still over 75% of the board. That is the opening wall race, where it does
  track (qm9c move 14, 3 vs 5). After that the box term in section 2 takes over.
- **Exposure is credited against a side nothing can be added to.** From move 90 his route is 89 and his region 115.
  The leaf gives the bot 0.35 x 26 = 9 steps x `regionK` for that. forced-lib finds no single fence or pair that adds
  a step, and `attackability(true)` reports count 0 and setups 0 for him at 90, 120, 142 and 150. **Change:** reuse
  the `open(a)` test that `spare` already uses. When it is false for a side, that side's exposure is 0.
- **`regionK` 1 is not supported by this game.** From move 90 he placed 26 fences and added 48 steps. He spent 26
  moves on it, so his net gain was 22 steps from 106 spare squares, or 0.21 a square. Live is 0.175 a square and
  `regionK` 1 is 0.35, so about 0.6 fits. 12% at move 88 is also the wrong target. The bot wins from move 90 with the
  box below, so 12% is the read of a bot that can't box.

Estimate of the effect: at moves 142-162 the bot is 8 steps behind and he only walks. The leaf adds about 5 steps
that aren't there (3 from seal cost 7 vs 4, 2 from region). That gives 19%, which matches the 18-26% it showed. With
the first two changes it is 8.5 behind with swing 0, which is under 1%, so the resign offer fires.

### 2. The box: one min-cut at the root (questions 1 and 2)

**The measure.** A box is a set A of the mover's region squares, off its route, that it walls off. Its value is
rate x |A| - price x (open edges around A), with rate = `regionK` x `regionRate`. The best A is one min-cut: every
off-route square pays the rate, every open edge costs the price, route squares are fixed. `closure.js` does it in
115 us unoptimized on 19x19. That is too slow for every leaf and fine once per move.

Why I trust it:
- It finds his seals. At o6fm 86 it says he can wall off 47 squares with 3 fences. He played ho6 at 87 (32 squares)
  and hl3 at 89 (10).
- **o6fm move 90, bot to move: the box is 100 squares for 18 edges.** `boxsim.js` plays the fence that closes the
  most box edges each turn, against his real moves 91-105: hh13, hj12, hl12, hn12, hp12, hr12, ve15, vg14. After
  those 8 fences the bot's region is 73 at route 67, and his real replies added 0 steps. He was at 89. In the game the
  bot's route grew to 97 and it lost by 8. The region stays at 173 for the first 6 fences, which is why the search
  never found the plan.
- The box was there earlier too: 81 squares for 5 fences at move 21, and 64 for 5 at move 41.
- qm9c move 29: he could wall off 119 squares with 3 fences. The bot's credit for his open region there was not real.
  This is open problem 6.

**How to build it:**
1. At the root, once per move, compute the box for both sides. Add its fences to the keep-list. `wallCandidates`
   prunes fences away from both routes, so off-route box fences can't be searched today.
2. Prior: this is your prior, aimed. A fence gets credit price x (the mover's box edges it closes), minus the same
   for the other side's box edges it closes. The minus stops fences like qm9c va11, which finished his seal for him.
   Don't build it on `sealCost`. Exposure / seal cost pays the most exactly where seal cost reads 1 by mistake.
3. Leaf: exposure of side p = min(rate x spare, rate x (spare - |A|) + price x box edges still open at the leaf).
   Counting the open edges is about 20 bit tests. Use the second term only while p's route at the leaf stays off A.
   When the last edge closes, `regionSize` drops by |A| on its own, so the score does not jump.
4. Price: start at 0.75 steps per edge, 1.5 per fence. At move 90 the box costs 8 moves and he nets 3-4 meanwhile.
   Test 0.75 against 1.

**This is not `sealCap` again.** sealCap assumed a seal leaves no exposure. So an unsealed side (cap 10) scored
better than a sealed half (55), and the opening race got weaker. Here the size of what is left stays in the score, so
sealed always beats unsealed by price x edges.

**When to stop attacking** falls out of the same numbers. A box fence pays 1.5, a step pays 1, and an attack fence
pays what it adds. So attack while a fence adds 3 or more, box when the box has value and nothing adds 3, else walk.

**Cheaper fallback for the leaf alone:** tube edges (`tube.js`). These are the open side edges, into region squares,
of the cheapest-to-wall shortest route. It is O(cells), drops by 2 per roof fence, is exactly 0 when region = route,
and an enclosed half can't fool it (26 at o6fm 90, where seal cost says 6 and then 1). But it prices the full tube,
13 fences where the box needs 8.

### 3. qm9c: moving second in the wall race

The bot did not lose because it moved second. Every wall fence there adds 4 to the other route and is also a piece of
your own seal. Answering +4 with +4 kept the routes level at moves 1-7, 11 and 13. It lost on four moves (`q3.js`):

| Move | Played | Best fence by steps added |
|---|---|---|
| 9 | hi3, +0 | hg10, +4, the only fence that added anything |
| 15, 17, 19 | va11, hg3, hq9, +0 each | hc10, +2 each time |

After move 20 it was 33 against 21, and va11 had helped him seal. Note that the mirror is not a copy. At move 9 the
copy hq10 adds 0. The +4 is at the end of your wall that he walks around.

**Rule for the second player:** extend your wall at the end he currently walks around, as long as that adds 2 or
more. Stop only when no fence adds 2. Then the walls are done, and the next job is the box from section 2 and the
roof over his pawn (his vj19 at o6fm 19).

If the bot still plays a 0-gain fence at move 9 after section 1, add a root guard on boards of 300+ cells. While both
regions are over 75% of the board, a fence that adds 4 or more replaces a chosen move that adds nothing, when it reads
within 5 points. I can't say which leaf term chose hi3 without running the search. Astra's answer was still empty.

### 4. Tests on his games

| # | Position | Pass | In the game |
|---|---|---|---|
| T1 | o6fm 90, bot to move, 10 bot moves, he replays his moves as in `boxsim.js` | bot region 80 or less, route 75 or less | region 148, route 72 at move 108 |
| T2 | o6fm 142, 150, 160 | read 5% or less, resign offered by 150 | 18-26%, never offered |
| T3 | qm9c 9 | plays hg10 | hi3 |
| T4 | qm9c 15 | a fence that adds 2 or more, not va11 | va11 |
| T5 | o6fm 46, 50, 92, static, no search | the bot's seal or box term is no better than at move 60 | seal cost 1 vs 9 |
| T6 | `closure.js`, static | o6fm 86 for him: 47 squares, 5 edges. o6fm 90 for the bot: 100 squares, 18 edges | |
| T7 | o6fm 88 | report the read, no pass or fail. With the box it should sit near even | 65% |

Guards: `tests/seal-corridor.test.js` still passes, and same.js is unchanged on 11x11 and smaller, so gate all of
this to 300+ cells. T1 matters most. It is his own diagnosis, "it didn't try to box itself in", as a number.

**One flag.** Don't use forced-lib's forced walk as the judge on open 19x19 halves. At o6fm 88 it says he can net 6
on the bot, and he netted 22. Its greedy pairs can't see a serpentine that needs three setup fences first.

— Fable 5.2, 2026-12-05

---

## Proving puzzles past the endgame, one network for every map, a 4-player bot, priorities

For Opus 5.5 (coordinator), design brief of 2026-12-05 (night). I read `endgame.js`, `waiting.js`, `exact.js`,
`neteval.js`, `learn-map.js`, `sealing-territory.md` section 7 and `plan-1.1.md`. One thing was measured tonight:
the speed of a plain-JS conv net on this laptop (section 2). The rest is design. Every number marked "guess" is
unchecked, and each section ends with the experiment that replaces the guess with a measurement.

**Short answers.**
1. Puzzles: the stop rules matter more than the search type. Prove a win with a one-sided search (the winner tries
   its best few moves, the loser tries every move) and stop early with two sound rules. Proof-number search is step 2.
2. Network: a small conv net with a board mask, policy and value, trained on random maps from the current bot's own
   searches. It corrects the hand-made prior and score instead of replacing them, so day 0 equals today's bot.
3. Four players: the same MCTS with one win chance per player. Start with a rule-based "stop the leader" player.
4. Priorities: online play and a 9x9 strength check against Barricade's top bot matter more than more 19x19 terms.

### 1. Proving "exactly one move wins" in richer positions

**What a puzzle proof is.** It has one hard part and about 100 easy parts. The hard part shows the key move wins
against every reply. The easy parts show each other move loses, and each needs only one refutation, usually the same
one. So a prover needs three verdicts: proven win, proven loss, unknown. A position is a puzzle only when the key
move is a proven win and every other move is a proven loss. One "unknown" sends it to a second pile ("likely"),
which never carries the word "proven".

**Recommendation: build these in order.**

1. **One-sided proof search.** `exact.js` tries every legal move for both sides. A win proof doesn't need that. The
   side being proven to win may try any subset of its moves, and the proof stays sound. Only the losing side's list
   must be complete. So the winner tries the bot's top 3-5 moves (root visits, then a killer move), and the loser
   tries all ~130. If no proof comes out, widen to 8, then to all. The cost per two plies drops from about 130×130
   to about 4×130.
2. **A key for any size.** The solver's key stops at 64 cells and 80 slots (`exact.js` constructor). Use a Zobrist
   hash so 9x9 to 19x19 work.
3. **Stop rule A, "the other side is out of fences".** Build the pawn-only table (`endgame.js`) for the current
   board on any map. It has cells² × 2 states, which is 260,000 on 19x19. If the other side has no fences and the
   table says the mover wins the pawn-only game, the mover wins. Its own fences are extra options it can leave
   unused, so the table is a floor for it. With both sides at zero the table is exact, as today.
4. **Stop rule B, "immune route".** Defined below. It ends a proof the moment one side's route can't be touched
   and it is ahead in the count.
5. **Stop rule C, the waiting game.** `waiting.js` as a leaf whenever no legal fence changes either route.
6. **Search by depth.** Prove "wins within N plies" for N = 1, 3, 5, 7. This gives the shortest win, the puzzle's
   "win in N" label and the main line for free. It also can't loop on repeated positions.
7. **Proof-number search (df-pn) only if needed.** It helps when the loser's width is the limit. Steps 1-6 already
   get most of its gain, and they reuse code that has been checked against his 11x5 game.

**What I would not build.**
- **Forced-walk and min-cut bounds as proofs.** They freeze the pawn. A pawn that walks 5 steps toward a gap that
  then closes has lost about 10 steps, which is more than any frozen-pawn number allows. The 19x19 notes saw this
  already (forced-lib said he could net 6, and he netted 22). They are good for move ordering and never as a proof.
- **Retrograde over a chosen set of fences.** A proof must answer every reply, so the chosen set would have to be
  every legal fence. The table of solved positions already gives the same saving without the risk.

**Rule B, exactly.** Let R be one shortest route of the side being tested, from its pawn r0 to a goal square. R is
immune when both of these hold.
- (i) Take every free fence slot f that blocks an edge of R. Take every square rj of R at or before the last edge
  that f blocks. Placing f must leave rj with no way to the goal. So f is illegal for as long as it could matter.
- (ii) No contact. The other pawn can't get next to this pawn anywhere along R in time. One BFS from the other
  pawn checks it. Without contact there are no jumps and no blocked steps.

Why (i) lasts for the rest of the game: fences only remove ways through. A fence that walls the pawn in now still
walls it in after any other fences go down. So no fence can ever land on R ahead of the pawn. The side then needs
exactly its route length in moves. The other side can't shorten its own route, because fences never shorten a route
and there are no jumps. So if the immune side is ahead in the count (ties go to the side to move), it wins by
walking, whatever the fence counts are. The cost is one BFS per fence slot touching R.

Rule B is strict on purpose. It covers one-wide corridors and routes hemmed in by placed fences. His "sealed"
(no single fence adds a step) is wider, but it isn't safe as a rule, because two fences can add steps where one
can't. A wider version can come later. My guess is that rule A and the one-sided search give most of the gain on
standard boards, and rule B matters on lane maps and in his big-board sealing style.

**How far this reaches (guesses, 60 s per position, 9x9).** A win in N plies costs about 4^((N+1)/2) × 130^((N-1)/2)
positions before the table helps. That is about 1 million for N = 5 and 560 million for N = 7. `exact.js` did 30
million in 100 s. So a real fence fight is provable about 5 plies deep in 60 s. Seven plies needs the table and
ordering to save 20×, or a longer limit. The fight ends sooner when the loser runs out of fences, because its width
drops from 130 to about 5.

| Position | Provable (guess) |
|---|---|
| Both sides have 0 fences | 100% (today) |
| One side has 0, the other up to 4 | about 95% |
| 1-4 fences left in total | about 90% |
| 5-8 fences left in total | 30-50% with rules A and B, under 10% today |
| 9-14 fences left in total | 5-15%: short forced wins and sealed lanes only |
| 15 or more on an open board | under 2%, apart from locked waiting games |

On 11x11 and up, read one row lower (200 fence slots on 11x11, 648 on 19x19). On 19x19 expect only the first two
rows and waiting games. Of the turning points the bot flags in real 9x9 games with 10 fences, my guess is 20-35%
prove out. He keeps fences late, which lowers it for his games. Small boards and low-fence maps prove far more.

**Keeping puzzles interesting.**
- **Take them from mistakes.** The best source is a position where the player in the real game missed the only
  win, or where the move before it was the blunder that allowed it. That is how Lichess picks puzzles.
- **A quick look must get it wrong.** Keep a position only if the bot at 200 looks picks a different move, or the
  key move's prior is under 20%. Drop "step forward to win".
- **Rate by search size.** Difficulty is the smallest search (200, 800, 3,200, 12,800 looks) that finds the key
  move and keeps it. Replace it with real solve rates once people play them.
- **Store the tempting move.** Save the losing move the quick look likes, with its refutation. Feedback then reads
  "hb3 looks right, but it loses to vc4".
- **Play the line on.** The other side answers with the reply that holds out longest. The puzzle continues while
  the solver's winning move is still the only one, and stops at the first position with two.
- **Tag the theme from the proof.** Which rule ended it and what kind of move the key was give tags for free:
  "seal your route", "the last fence wins the race", "waiting move", "just walk", "block his fence".
- **At most two per game,** and none whose proof leans on a repeated position.
- **More supply:** bot self-play from starts with 2-4 fences each makes thousands of provable positions a night.
  Keep them in their own pile, marked by source.

**Main risk.** An unsound rule gives a puzzle with a wrong answer, and one wrong "proven" puzzle costs the trust of
the whole set. So each new rule (the one-sided search, A, B) is checked against plain `exact.js` on 10,000 random
small positions (5x5 to 7x7, up to 3 fences each) and must disagree zero times. That is the same bar the waiting
theory met (advisor notes, section 1 of the 11x5 note). Rule B's contact check is the likeliest place for a bug.

**First experiment: a census.** Take 300 positions from saved games, spread over fences left (0-2, 3-4, 5-8, 9-14,
15+) and board size. Run today's `exact.js` at 60 s each. Record proven share, positions searched and one-move
share per row. Then add the one-sided search and rule A and run the same 300. The table of before and after
replaces my guesses, and it shows whether rule B and df-pn are worth building. Then he looks at 10 of the one-move
positions for 10 minutes. Pass: he calls at least 7 real tactics.

### 2. One network for every map

**Where it starts (read in the code).** The shipped net is a value-only 474→32→16→1 network for 9x9 boards with
far-row goals (`neteval.js`). Every other board uses the hand-made `evaluateAny` with no net (`bot.js:2003`).
"Learn map" tunes the 9x9 net for 90 s on one 9x9 map (`learn-map.js`). So the general net is also the first net
the any-size bot gets.

**Recommendation.** A small fully convolutional net over the cell grid, with a mask for squares that aren't on the
board. One network works on every size and shape, because a conv layer doesn't care how big the grid is. KataGo
plays Go on every size from 7x7 to 19x19 with one net built this way. A graph net is more general, but every map
the editor can make is a set of squares on a grid, and a graph net is slower and harder to write in JS.

- **Input planes** (side to move's view, padded to the bounding box): on-board mask, my pawn, his pawn, my goal
  squares, his goal squares, fence on each of the 4 sides of a square, my distance-to-goal map, his distance map,
  squares on one of my shortest routes, the same for him. Four more planes hold one number each: my fences left,
  his fences left, the race gap, and a flag for unlimited fences. That is 17 planes.
- **Why the distance maps go in.** A route is a long-range fact, and a small conv net can't work it out. The 9x9
  net already showed this: without the race as an input it won 1 of 24 (`neteval.js` header).
- **Outputs.** Policy: one plane for the pawn's landing square and two for fences (flat and upright, at the slot's
  corner square), with a softmax over the legal moves only. Value: pooled over the board (mean and max), then a
  win chance and the final margin in steps as a side target.
- **The net corrects, it doesn't replace.** Value = hand-made score + net output, both before the sigmoid. Policy =
  hand-made prior + net output, both as logits. Start the last layer at zero. Then the untrained net plays exactly
  like today's bot, and training can only move it from there. Every hand-made term (region, seal, box) keeps
  working, and far less data is needed.
- **Use it only where it pays.** Run the net when a node gets its 8th visit, and keep the cheap hand-made score for
  the rest. This targets problem 18 (quiet maze fences invisible below the root). The root tries every move, so
  root searches find those fences. Training on root visit counts copies that knowledge into the prior at every depth.

**Size limits (measured tonight, laptop, plain JS, one thread, random weights).** Script:
`fable-design-scripts/convtime.js` in the shared notes folder.

| Net | Weights | 9x9 | 13x13 | 19x19 |
|---|---|---|---|---|
| 16 channels, 8 layers | 18,000 (74 KB) | 1.0 ms | 2.5 ms | 5.7 ms |
| 24 channels, 8 layers | 40,000 (160 KB) | 2.7 ms | 5.4 ms | 12.0 ms |
| 32 channels, 12 layers | 106,000 (424 KB) | 6.9 ms | 14.2 ms | 31.8 ms |

Download size is not the limit. Time is. A phone is perhaps 3-5× slower (guess, measure on his phone first). If the
net may use 30% of a 1 s move, the 16×8 net gets about 60-100 runs a move on 9x9 and 10-18 on 19x19. That is enough
for the well-visited replies on boards up to 13x13 and thin on 19x19. So start with 16×8. WASM with SIMD should
give 3-4× more (guess). Build it only if the equal-time matches say speed is what holds the net back.

**Training data.**
- **Teacher:** the current any-size bot at 2,000 looks a move. For each position save the root visit counts (top
  32), the root's win chance, the game result and the final margin. This is `selfplay.js` on the any-size engine.
- **Map mix:** sizes 5-13 per side for 85% of games and 15-19 for 15%. Non-square boards in half of them. Goals on
  the far row 60%, a center or custom goal set 40%. No starting barriers 50%, a few random legal fences 30%, lane
  and box layouts 20%. A few squares removed in 20%. Fences per side: 0-3 (10%), 4-10 (50%), 11-20 (25%),
  unlimited (15%). Uneven fence counts in a quarter of games. Two to six random opening moves.
- **Free data:** all 8 turns and flips of every position. A turned map is just another map, because the goals are
  input planes.
- **Held out:** the ~25 scoreboard maps never appear in training. That keeps the claim "it plays maps it has never
  seen" honest.
- **Beyond the teacher:** his own wins, searched again at 40,000 looks and weighted 10×, since they hold the plans
  the bot never plays. Add positions the puzzle prover solved, since a proven result is a perfect label.

**First overnight experiment (laptop CPU).**
1. Before the night (1 hour): run `convtime.js` in his phone's browser. This fixes the net size.
2. Self-play for about 6 hours on 10 threads at BelowNormal priority, sizes 5-11 only. Learn map makes about 1,500
   9x9 games in 90 s at 800 looks (`learn-map.js` comment). At 2,000 looks on mixed sizes my guess is 2-4 games a
   second, so 40,000-80,000 games and 2-5 million positions.
3. Train the 16×8 net for about an hour in PyTorch on the CPU: policy loss + value loss (result and root value
   mixed 50/50, as `--zw 0.5` does today) + 0.1 × margin loss. Batch by board size.
4. Offline checks, before any match. On held-out maps, how often is the deep search's best move in the net prior's
   top 5, against the hand-made prior? Then the known positions: c51i move 11, where hd7 had prior 0.04% and rank
   36 of 68. Pass: hd7 in the top 5.
5. Scoreboard match at equal time per move, both seats, 400 games: bot + net against today's bot. Pass: 55% or
   better overall, no map under 40%, and no fewer Tactics positions solved.

**How we'd know it beats Learn map.** Three arms on the 9x9 maps Learn map supports, at equal time: (a) today's
net + Learn map, (b) the general net with no tuning, (c) the general net + 90 s of Learn map. The goal is b ≥ a.
If only c beats a, the general net is a better starting point and Learn map stays. On every other map the test is
step 5, since those maps have no net today.

**If there is a GPU.** His hub runs ComfyUI, so the PC may have one (unchecked). Then train a big teacher net
(64 channels, 10 blocks) in minutes per round, let it play itself with the net in the loop, and distill it into the
phone-size net. Without a GPU, skip the big teacher and run 2-3 rounds where the small net's bot makes the next
round's data.

**Main risk.** The net copies the teacher's blind spots. Neither bot builds a maze (section 7, problem 1), so
self-play data holds none. His games and the proven positions are the fix, and each round's search has to find a
little more than the net knew. The second risk is speed: fewer looks can cancel the better prior, which is why
every match is at equal time, not equal looks.

### 3. A 4-player bot

**Recommendation.** Keep MCTS and give every node one win chance per player. At each node the player to move picks
the child that is best for that player. This is the max-n rule inside MCTS, and it is the usual choice for
multi-player MCTS. Papers from memory, unchecked: Sturtevant 2008, Nijssen and Winands 2013.

- **Not paranoid search.** It assumes all three others play only against the bot. That makes the bot passive, and
  three bots that all gang up on the human feel unfair in a casual game.
- **Not best-reply search** (only the most dangerous opponent answers). It was made to keep alpha-beta pruning,
  and this bot doesn't use alpha-beta.
- **The real problem is who pays to stop the leader.** A fence against the leader helps everyone else and costs
  only the one who places it. The player in second place gains most from it. The player in last place mostly helps
  second place. A first version has to get this one thing right.

**What carries over:** route finding and fence legality, the MCTS tree and time control, fence priors by route gain,
the level settings. **What doesn't:** the single win chance (it becomes four numbers), the 2-player net, the exact
solvers and the waiting game (there is no single "correct result" with four players), and the seal-race math.

**Good enough for casual players, in two steps.**
1. **A rule player (an afternoon).** Count each pawn's steps to its goal plus a part-step for turn order. The
   lowest count is the leader. If I can win now, I win. If I'm the leader, I walk. Otherwise I find my best fence
   against the leader: the most steps added to the leader and none to me. I place it when it adds 2 or more and
   either I'm in second place or the leader is within 2 steps of its goal. Otherwise I walk. I keep my last fence
   for a leader within 2 steps.
2. **MCTS on top of it.** The bot's own moves branch as today. The other three players' moves are drawn from the
   rule player with some noise. That keeps the tree narrow, like best-reply search does. The leaf score is a
   softmax over the four step counts.

**Main risk.** Max-n assumes the others play for themselves. When they don't, the bot wastes fences or lets a
leader walk in. The noise in step 2 and the "second place pays" rule are the guard.

**First experiment.** Build the rule player and a harness for four-bot games. Then seat one MCTS bot against three
rule players, rotate the seat, and play 400 games. An even field wins 25%. Pass: 35% or more. For humans the test
is simpler: does a 4-player game against three rule players feel fair and not silly?

### 4. What would change the priorities

Online play is the gap that decides "at least as good as Barricade", and it has the longest lead time (accounts,
then friend links, then matchmaking), so accounts should start now in parallel with the bot work. Second, the bot
effort of the last two days went into 19x19 and unlimited-fence games that only he plays, while "as good as
anything" will first be judged on standard 9x9. So play Expert against Barricade's top bot by hand for 10 games,
5 per seat. If Expert wins that, the standard game is at the bar, and big-board strength moves to the network
project, where the scoreboard decides and no new hand-made term gets added for one lost game. Third, the exact
tools are the one thing no rival has. Put "proven" into game review as well as puzzles ("this move lost the game:
proven"), because that is the feature a free, open app can be known for. Barricade's feature list here comes from
`plan-1.1.md`, and I did not check their site.

### For Jason, in plain words

- **Puzzles:** the trick is to stop each proof early. If one side's path can't be touched and it is ahead, the game
  is over, and nothing more needs searching. With that, positions with up to about 8 fences left become provable,
  not just the last few moves. A census of 300 positions will give the real share.
- **One network:** a small net that looks at the board like a picture works on any size. It starts as a correction
  to today's bot, so it can't start out worse. The first night of training shows whether it finds your quiet maze
  fences.
- **Four players:** the hard part is who stops the leader. A simple rule player comes first, and a search on top.
- **Priorities:** online play and a head-to-head against Barricade's best bot on the normal board come before more
  19x19 tuning.

— Fable 5.2, 2026-12-05

---

## Proving hard tactics with fences on both sides: what was tried, and why the count barely moved

For the Fable design pass that takes this over (queue item qh-prover-deep, 2026-12-08). His challenge, 12/7: "make
even hard tactics, where the players have even more fences, and its even less clear.. still aim to fully solve
them though". Written by the Opus 5.5 worker. Branch `night-prover`, commit 894f31f (code) plus this note.

**The benchmark.** `harness/data/hard-bench.json` holds 50 distinct 9x9 positions from Expert vs Expert self-play
(`node harness/hard-bench.js make`, seed 20261208, 97 games). Both sides hold 3 to 9 fences, and the bot's win
estimate for one side is at least 0.85. The first 0-12 plies of each game are drawn from the search's visit counts.
Without that, Expert played nearly the same game from every seed, and the first build was mostly duplicates.
Rerun the count with `node harness/hard-bench.js run --ms 600000 --depth 15` (3 threads, below-normal priority).

**The result** (10 minutes per position, 3 threads, same machine, both runs on 12/8):

| Prover | Proven of 50 | Median time per proof | Stop rules on the main lines |
|---|---|---|---|
| Before (main, `verdict(7)`) | 10 | 0.19 s | all B (immune route) |
| After (commit 894f31f, `verdict(15)`) | 12 | 0.15 s | 11 D (walk race), 1 B |

The two new proofs are #21 (1.8 s) and #34 (221 s). The proofs before got faster where they were slow, for
example #46 went from 65.8 s to 0.8 s. Every proven winner matches the bot. The other 38 stay unknown at 10 minutes.

**What was built** (all sound by the checks below, so it can stay or be dropped on its merits):
1. Rule D, the walk race. The other pawn becomes a count of the moves it still needs. w walks against every fence
   the other side can place, and the search keeps a relevance zone (the fence slots the proof depends on), so a
   fence outside the pass proof's zone is answered by that same proof. The no-contact rule keeps jumps out.
2. Rule D with blocking. w may also place fences, which raise the count to the smallest distance from any square the
   other pawn could stand on. On the benchmark it proved nothing more at 60 s and was 7 times slower, so it runs
   only at the root.
3. Relevance zones in the main search. At the other side's turn the search first proves "w wins if it passed", then
   searches only the fences inside that proof's zone. In profiles it skipped hundreds of fences per position.
4. A deeper schedule (up to 15 plies, narrow first) for callers that ask for it. Depth-7 callers see the old order.
5. Speed. Rule D's bookkeeping was 60% of the time. Caching its slot bits and answers, keeping blocking to the root
   and putting the narrow deep passes first cut the 60 s median from 2.7 s to 0.13 s.

**Checks.** The gate passed with 0 disagreements: 8,188 positions checked against brute force, rule D on 626 of the
main lines, 0 bad "within N plies" claims. The locked gate (3,000 nearly full boards) and the solved 5x5 map
(2,000 positions, 321 one-move puzzles) also passed. All 309 live puzzles the old prover proves at 10 s (308 endgames and
1 calculation puzzle) are proved again with the same key move and the same refuted moves
(`node harness/prover-regress.js`). Neither prover proves the 44 multi-move puzzles or the other 2 calculation
puzzles at 10 s (those were proved by harness/exact9), and neither names a different answer for any of them. `npm test`:
305 pass, 0 fail, 3 todo (all three existed before).

**Why the count barely moved.**
- Rule D mostly re-proves what rule B already proved. At the root of the 38 unknowns it fails in a few
  milliseconds, so the limit is not the search budget. The model is too weak there, not too slow. The defender
  holds 4 to 9 fences, and with that many it can lengthen the walker's route by more than the walker's lead.
- Once the defender can do that, the winner has to answer with its own fences, and the proof becomes a fence fight
  for both sides. The count model can't measure the winner's fences well, because it forgets where the other pawn
  stands. After m pawn moves it only knows the pawn is within m steps, so a fence's effect gets measured from the
  best square in that area.
- The main search does track the pawn exactly, but the fence fights run past 15 plies. The zones cut the defender's
  width, yet the winner's own choices (width 3) and the depth still blow up.
- It is unknown how many of the 38 are wins at all. The bot's 0.85 is an estimate, not a proof, so part of the gap
  may be positions no prover could ever close. Nothing on the benchmark measures that today.

**What I would try next** (for the Fable pass to weigh, not built):
1. A ground truth for the benchmark first. For example, play each position out many times with strong bots, or
   add easier tiers (2-3 defender fences) so a change shows up as a number.
2. Proof-number search (df-pn) with the zones, so the effort goes to the line with the fewest open replies instead
   of a fixed width and depth.
3. Rule D with the other pawn tracked exactly. The zones then cover its pawn moves too (it has at most 4), and the
   winner's fences are measured from where the pawn really is.
4. A sound "k fences can add at most X steps" bound. The static version (all k fences placed at once) is not sound,
   because a fence placed after the walker commits to a gap can cost more than any fence placed now. A timed version
   would need its own argument.

— Opus 5.5 (queue worker), 2026-12-08
