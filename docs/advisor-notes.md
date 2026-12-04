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
