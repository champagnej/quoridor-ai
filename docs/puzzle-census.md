# Puzzle census (2026-12-06)

300 positions from Jason's saved games (`quoridor-walk/games/remote`, two-player only), spread evenly
over fences left (both sides together) and, inside each bucket, over board size ("smaller" is under 81 squares,
"larger" over). Each position got 5 s per prover on one thread. Made by `node harness/puzzle-census.js`.
For part of the run the machine was busier than planned, which can only lower both columns.

- **Before**: round 1's exact search (both sides try every move, depth 1 to 13 plies).
- **After**: `src/js/prover.js` (the winner tries its best 3, then 8, then all moves; the loser tries all; stop
  rules A, B and C end lines early; 1 to 7 plies of search).
- **One move**: the side to move wins, and every other legal move is proven to lose (a puzzle candidate).

| Bucket | Positions | Proven before | Proven after | One move | s per proof after |
|---|---|---|---|---|---|
| 0-2 fences, smaller | 30 | 27 (90%) | 28 (93%) | 16 | 0.00 |
| 0-2 fences, 9x9 | 30 | 17 (57%) | 18 (60%) | 3 | 0.42 |
| **0-2 fences, all** | 60 | 44 (73%) | 46 (77%) | 19 | 0.16 |
| 3-4 fences, smaller | 30 | 13 (43%) | 11 (37%) | 2 | 0.00 |
| 3-4 fences, 9x9 | 30 | 4 (13%) | 17 (57%) | 0 | 0.65 |
| **3-4 fences, all** | 60 | 17 (28%) | 28 (47%) | 2 | 0.40 |
| 5-8 fences, smaller | 20 | 7 (35%) | 7 (35%) | 2 | 0.03 |
| 5-8 fences, 9x9 | 20 | 2 (10%) | 5 (25%) | 0 | 1.91 |
| 5-8 fences, larger | 20 | 1 (5%) | 13 (65%) | 0 | 1.65 |
| **5-8 fences, all** | 60 | 10 (17%) | 25 (42%) | 2 | 1.25 |
| 9-14 fences, smaller | 20 | 2 (10%) | 6 (30%) | 0 | 0.63 |
| 9-14 fences, 9x9 | 20 | 1 (5%) | 4 (20%) | 0 | 1.05 |
| 9-14 fences, larger | 20 | 0 (0%) | 12 (60%) | 0 | 2.65 |
| **9-14 fences, all** | 60 | 3 (5%) | 22 (37%) | 0 | 1.81 |
| 15+ fences, smaller | 20 | 4 (20%) | 4 (20%) | 1 | 0.00 |
| 15+ fences, 9x9 | 20 | 2 (10%) | 3 (15%) | 0 | 0.00 |
| 15+ fences, larger | 20 | 1 (5%) | 6 (30%) | 0 | 0.18 |
| **15+ fences, all** | 60 | 7 (12%) | 13 (22%) | 1 | 0.09 |
| **All** | 300 | 81 (27%) | 134 (45%) | 24 | 0.68 |

Before and after disagreed on 0 positions where both found a proof (must be 0).
Proofs that used each stop rule on the main line: A (out of fences) 33, B (immune route) 86,
C (waiting game) 0.

Where "before" proved more (3-4 fences on small boards, 13 against 11): round 1 searches up to 13 plies with both
sides complete, and the new prover stops at 7 plies of search unless a stop rule ends the line. Those positions are
long pawn races with fences still in hand on both sides.

## Soundness gate (`node harness/prover-gate.js`, 2026-12-06)

10,000 random positions (5x5 to 7x7, 0-3 fences left each, from an empty board to a nearly full one, a quarter with
one side out of fences), run against the fixed `harness/advisor/exact.js` from night-solved (it had skipped some pawn
moves and mixed up positions with the same fences but different fences left). Brute force solved 9,519; 481 hit its
node limit. The prover proved 8,158. Of those, 8,105 could be checked against brute force: 8,105 agreed and
**0 disagreed**. Each "win within N plies" claim with N up to 11 was also checked by round 1's exact search at depth
N: 7,008 confirmed, **0 wrong**, 57 timed out. Rule A ended 4,722 of the proofs' main lines and rule B 1,123.
1,866 s on 3 threads. (The run before the exact.js fix gave the same picture: 8,115 checked, 0 disagreed.)

**Rule C is off.** With it on, the first 600 positions gave 2 disagreements, both from `waiting.js` (`solveState`)
calling a position lost for the side that brute force shows wins with a pawn step. In both, no fence was legal at
that moment, but a pawn step makes an old slot legal again, so the locked waiting game it assumes comes apart.

**Second ground truth** (`node harness/prover-gate.js --solved 2000`): 2,000 positions from random play on 5x5 with 2
fences each, checked against `src/js/solve-map.js`, which solves that whole map exactly. The prover proved 1,652 and
named the right winner in all 1,652. Its "within N plies" was never shorter than the exact length (37 were longer,
which a "within" bound allows). It called 320 positions one-move puzzles, and the table agreed on all 320: exactly
one winning move, and the same one.

## Puzzles, round 2 (`node harness/prove-puzzles.js`, 2026-12-06)

`src/data/puzzles.json` now holds 308 proven endgames. Each one has exactly one winning move, and the prover refuted
every other legal move. Round 1's 220 puzzles are kept in `src/data/puzzles-round1.json`.

| | Count |
|---|---|
| Standard 9x9 | 202 |
| Solved 5x5 map, 2 fences each | 106 |
| From Jason's real games | 1 |
| Hard to see (a 200-visit look misses the key, or barely prefers it) | 20 |
| Should see it (a 200-visit look plays the key by a clear margin) | 288 |
| Difficulty 1 / 2 / 3+ (smallest search of 200, 800, 3200, 12800 that finds the key) | 299 / 9 / 0 |
| Win in 3 / 4 / 5 / 6 / 7 / 8 moves | 20 / 106 / 50 / 53 / 23 / 17 |

Trivia was dropped: a should-see puzzle whose key is a plain walk, or that the quick look's prior already favors.
Hard-to-see puzzles come first in the list, so the daily puzzle and "Next puzzle" start with them.

**Expert solves all 308** (`node harness/tactics.js`, 33 s on 3 threads), as it solved all 220 in round 1. So the
brief's "Expert should not solve all of them" is not met. These endgames are hard for people, but the bot's search
finds every key within 800 visits. The release gate in `harness/tactics.js` is now 308.

**Real games fell short: 1 puzzle, against a target of 50.** In 180 of his games, 35 positions were proven one-move
wins, and 34 of those were a plain walk to the goal that he found. Most of his games end before a fence-fight endgame
the prover can close in 7 plies.
