# Hard puzzles (Labs only)

`src/data/puzzles-hard.json` holds 12 multi-move puzzles in the `puzzles-multi.json` format. Since night-labsall
(2026-12-08) Labs Tactics loads them next to the multi-move set. Without Labs the app does not load the file.

## Where they came from

An earlier search saved 77 candidates (commit 4ed56b5). 46 of them were marked proven. `harness/redo-hard.js` took
only those 46, ran no new search, and brought each one up to the live rules:

- Every asked solver move is the only winning move. `src/js/best-line.js` (an exact solver) checks this, and
  `src/js/prover.js` proves it again with its depth raised to 41 plies inside the harness only.
- The replies are the live best defense from `best-line.js`. The losing side holds out longest and never steps away
  from its goal.
- Both sides hold at least one fence, and the board plus both hands hold at most 20 fences.

## What was cut from the 46

Per the build run (not rechecked here): 9 mirrors of another candidate, 8 with only one solver move, 6 where one side held no fence, 3 already live, and
6 near-copies (5 found by the build, plus h646:11 found by the Opus check because it ends like h523:11).
That left 14. night-labsall then dropped two whose asked moves repeat one of the 9x9 multi-move puzzles merged
beside them (tests/puzzles-hard.test.js, solverKey): h649:4 (x9-n5-g1e-64-t300-23:66-11: two steps left, one up,
the same fence) and h198:9 (x9-n2-mix-16:55-11: one step left, one up, the same fence). RULES.md counts the same
key moves on another board as the same puzzle, so the 9x9 ones, which have the trap message, stay. That leaves 12.

## The 12

| Board | Count |
| --- | ---: |
| 5x5 | 9 |
| 6x5 | 2 |
| 5x6 | 1 |

| Idea | Count |
| --- | ---: |
| Two-fence trap | 6 |
| Draw their fence, then yours | 2 |
| Walk first, wall later | 2 |
| Set up the jump | 1 |
| Quiet wall first | 1 |

- Solver moves asked: 3 (6 puzzles), 4 (2), 5 (2), 6 (2).
- Tiers from the app bots: Expert 1, Hard 8, Medium 2, Easy 1.
- The defender places a fence during the asked moves in 8 of the 12.
- In all 12, the defender's fences are what make the first move unique. With the defender's fences taken away,
  4 to 27 first moves would win instead of one (measured by the Opus check on the 14).

`tests/puzzles-hard.test.js` holds all of this to the live rules, so a change to the best-defense rule shows up there.
