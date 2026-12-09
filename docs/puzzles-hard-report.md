# Hard puzzles (not loaded by the app)

`src/data/puzzles-hard.json` holds 14 multi-move puzzles in the `puzzles-multi.json` format. The app does not load
the file. A later job decides which of them go where players see them.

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
That leaves 14.

## The 14

| Board | Count |
| --- | ---: |
| 5x5 | 11 |
| 6x5 | 2 |
| 5x6 | 1 |

| Idea | Count |
| --- | ---: |
| Two-fence trap | 6 |
| Draw their fence, then yours | 4 |
| Walk first, wall later | 2 |
| Set up the jump | 1 |
| Quiet wall first | 1 |

- Solver moves asked: 3 (7 puzzles), 4 (3), 5 (2), 6 (2).
- Tiers from the app bots: Expert 1, Hard 10, Medium 2, Easy 1.
- The defender places a fence during the asked moves in 10 of the 14.
- In all 14, the defender's fences are what make the first move unique. With the defender's fences taken away,
  4 to 27 first moves would win instead of one.

`tests/puzzles-hard.test.js` holds all of this to the live rules, so a change to the best-defense rule shows up there.
