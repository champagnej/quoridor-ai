# Small-board puzzle search (2026-12-12 and 12-13)

## 6x6 and 7x7, the second size group (2026-12-13)

25 new proven puzzles, 14 on 7x7 and 11 on 6x6. The file now holds 214. Opus checked them on 2026-12-13 and kept all 25 (below).

The limit of 2 per idea decided the count again. The names make 110 ideas and 88 were full, so at most 31 puzzles
could fit. 25 were found. 6 places are left, in "Sidestep, then a wall you pay for" (1), "Jump, then a wall you pay
for" (1), "Sidestep, then their jump goes nowhere" (2) and "Step back, then their jump goes nowhere" (2).

### Opus check (2026-12-13)

- Re-proved 13 of the 25 with plain `src/js/best-line.js`: a seeded random third (seed 1213) plus the 5 best. All 13
  pass. Command: `ONLY=<the 25 ids> node harness/small/reprove-plain.js 1213 k/3 <5 best ids>`, log:
  `results/small-search/opus-reprove-b.log`.
- Cut 0. The file test already rejects same positions, same asked moves (shifted or mirrored), same moves but the last,
  a reused fence layout, edited or embedded positions and similarity 0.65 or more. On top of that I checked whether a
  new puzzle's asked moves sit inside, or form the tail or all-but-first of, any served or small-search puzzle's asked
  moves. None do. The few that share 3 or 4 opening moves with another share plain walking (sidestep, then steps
  forward) on a different fence layout, which is not the same idea. Every side holds a fence, and no idea has more
  than 2.
- The cap counts check out from the extras files: a limit of 3 adds 100 (file 314), and 5 adds 284 (file 498).
- Played 3 in Labs Tactics at 393x700 on localhost. `small-sp7x7-901150-6-21-37-38-0` is the standout: you jump into
  the only hole in their goal line, so their jump over you lands on a fenced square, then you seal the hole and race.
  I found its first two moves by thinking, not from the answer. `small-sp6x6-901517-1-21-33-11-1` opens with a
  sidestep, since walking straight loses to a wall, and its last fence pockets them. `small-rn7x7-902828-0-21-22-18-1`
  opens by walking to a square with a longer road. A wrong first try shows "looks right, but it loses to", and each
  line ends on "Correct". They feel close to the 1.0.40 sets, but that is my judgment, not his.
- `npm test` on this commit's code: 402 tests, 399 pass, 0 fail, 3 todo.
- Ratings stay the builder's guesses.

### Running total

| | Puzzles | Distinct at 0.95 | Distinct at 0.65 |
|---|---|---|---|
| Served in live 1.0.50 | 417 | 354 | 139 |
| First group, 5x5, 6x5 and 5x6 (this branch) | 189 | 189 | 189 |
| This group, 6x6 and 7x7 (this branch) | 25 | 25 | 25 |
| **Running total toward ~1000** | **631** | **568** | **353** |

By board (rows x columns): 9x9 259, 5x5 196, 6x5 65, 5x6 52, 7x7 25, 6x6 22, 7x6 4, 6x7 3, 7x5 3, 5x7 2.
"Distinct" counts a puzzle only if it scores under the line against every puzzle counted before it, by
`harness/similarity.js` (`node harness/small/census.js`, run 2026-12-13). 0.95 is that file's "one puzzle" line.

### The new 25

| Board | Puzzles |
|---|---|
| 7x7 | 14 |
| 6x6 | 11 |

| Weakest bot level that plays the whole line | Puzzles |
|---|---|
| Expert+ (none does) | 7 |
| Expert | 1 |
| Strong | 2 |
| Good | 12 |
| Average or Novice | 3 |

That is 10 of 25 at Strong or above. The 23 puzzles of 1.0.40, the difficulty target, have 9 of 23.

Asked moves run from 2 to 8. Ratings run from 970 to 2170 and are guesses. 19 of the 25 are played with 2 fences
against 1. Big boards with few fences down can only be solved exactly with small hands. 23 come from tonight's
mining and 2 from the proven pool that the 12/8 hard set saved (`results/small-hard/proven-pool.jsonl`).

### The 5 best new ones

Picked from the numbers and the lines. Nobody has played them yet.

1. `small-sp6x6-901517-1-21-33-11-1` (6x6, Sidestep, then pocket them, 7 asked, rating 2170). No bot level plays
   it. You hold 1 fence against 2. You keep finding the one move while they spend both, and your one fence comes last.
2. `small-sp7x7-901150-6-21-37-38-0` (7x7, Jump, then their jump goes nowhere, 6 asked, rating 2090). His useless
   jump idea on the big board. It opens with a jump, and their jumps gain nothing. No bot level plays it.
3. `small-rn6x6-903227-0-44-32-17-0` (6x6, Wall you pay for, then their jump goes nowhere, 7 asked). Both sides
   hold 4 fences. The first fence costs your own road. Strong is the weakest bot level that plays the line.
4. `small-rn7x7-902828-0-21-22-18-1` (7x7, Step back, then a big wall, 4 asked, rating 1950). The first move walks
   away from your goal, which looks wrong. No bot level plays it.
5. `small-sp6x6-100106-18-32-28-7-1` (6x6, Wall you pay for, then shield your road, 5 asked, rating 2020). Both of
   your fences are asked moves. No bot level plays it.

### Cuts by reason

From the last selection run, counted over the limit-2, 3 and 5 passes.

| Reason | Count |
|---|---|
| Same fence layout as a kept new puzzle | 24 |
| Same asked moves, shifted or mirrored | 13 |
| Same asked moves but the last | 10 |
| Near-copy by similarity (0.65 or more) | 1 |
| A position from another board size, shifted or edited | 1 |
| Failed the second proof | 0 |

The solver had already dropped every position without a single winning first move, two asked moves and a fence trap.
Candidates for a full idea were never checked.

The last row but one is a new rule in `harness/small/tiny.js` and the test. A smaller-board position set anywhere
inside a bigger board, mirrored or not, within 2 changes, now counts as a copy. The earlier 189 pass it.

### What a higher limit would add

| Limit per idea | File size | Added to today's 214 | of those, 6x6 and 7x7 |
|---|---|---|---|
| 2 (the file) | 214 | | |
| 3 | 314 | +100 | 17 |
| 5 | 498 | +284 | 64 |

The extras are proven by the builder only, with no rating or uniqueness score. They are in
`results/small-search/cap-extras.jsonl` (first group) and `cap-extras-b.jsonl` (6x6 and 7x7).

### When mining stopped

At 1:22 AM on 2026-12-13, after two runs of 32 and 24 minutes. They solved 3,753 layouts and gave 16,892
candidates, plus 181 from the saved pool. New finds had become rare:

- Idea names among the mined candidates reached 100 at 10,000 candidates, and the next 6,892 added none.
- Going from 8,290 candidates to 16,892 added only 5 puzzles at limit 2 (20 to 25).

2,247 layout lines were left unsolved. More of them would mostly add puzzles for a higher limit.

### Checks

- All 214 pass `tests/slow/puzzles-small-search.test.js` (72 + 71 + 71, 0 fail).
- Second opinion from `src/js/prover.js` on the 25 new ones, 2 s per turn: 92 asked turns confirmed, 34 not settled in
  time, 0 disagreements.
- `npm test`: 402 tests, 398 pass, 1 fail, 3 todo. The failure was the spacing test, which served 200 puzzles and
  required every one to appear, impossible with 323 Labs puzzles. It now serves a full pass plus 91 reviews, and
  `tests/spacing.test.js` passes 12 of 12. The rest of the suite was not run again after that test-only edit.
- At the time, nobody had played them and plain `src/js/best-line.js` had not been run on them. The Opus check above
  did both.

### What else changed

- Live main (1.0.50) is merged in.
- `harness/build-spacing.js` and `harness/similarity.js` now include this file, because Labs loads it.
  `src/data/puzzle-spacing.json` is rebuilt, so the new puzzles are spaced like the rest.
- This file was already wired into Labs Tactics, so on this branch the 25 show there too.

To run it again: `SIZES=6x6,7x7 node harness/small/layouts-tiny.js ...`, then `mine.js`, then
`node harness/small/pool-cands.js pool.jsonl`, then `EXTRAS=results/small-search/cap-extras.jsonl node
harness/small/tiny.js select ...` and `write`.

### All 214 by idea

| First move \ then | their jump goes nowhere | jump them | step back | pocket them | a wall you pay for | shield your road | two more walls | a big wall | a small wall | a quiet wall | sidestep | Total |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Step forward | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 22 |
| Sidestep | - | 2 | 2 | 2 | 1 | 2 | 2 | 2 | 2 | 2 | 2 | 19 |
| Step back | - | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 20 |
| Jump | 2 | 2 | 2 | 2 | 1 | 2 | 2 | 2 | 2 | 2 | 2 | 21 |
| Pocket them | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 22 |
| Big wall | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 22 |
| Wall you pay for | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 22 |
| Shield wall | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 22 |
| Small wall | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 22 |
| Quiet wall | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 22 |
| Total | 16 | 20 | 20 | 20 | 18 | 20 | 20 | 20 | 20 | 20 | 20 | 214 |

The sections below are about the first group (5x5, 6x5 and 5x6) as it stood on 2026-12-12.

## Opus check (2026-12-12)

- Re-proved 67 puzzles, 67 pass and 0 fail, with plain `src/js/best-line.js`, not the builder's faster table builder:
  a seeded random third (seed 1212) plus the 5 best. Script: `harness/small/reprove-plain.js`, log: `results/small-search/opus-reprove.log`.
- Cut 6 near-copies. Each shares 4 or more asked moves with another puzzle and differs only in its last one:
  - `small-sp6x5-200267-0-21-23-19-0` and `small-sp5x6-200556-5-43-27-11-0` share 6 of 7 moves. Both also share 5 of 6
    with `small-rn5x5-200669-0-43-23-3-0`, which stays as the hardest of the three (Expert).
  - `small-sp6x5-201371-4-44-19-14-0` shares 5 of 6 with `small-rn5x5-200630-0-44-24-2-0`, which stays (10 asked).
  - `small-rn6x5-200775-0-32-29-2-0` shares 4 of 5 with `small-sp5x5-200625-5-44-24-8-0`, which stays.
  - `small-rn6x5-200031-0-21-27-10-1` shares 4 of 5 with the served 7x7 `small-sp7x7-100076-17-21-8-27-1`.
  - `small-sp5x5-200098-2-44-24-3-0` shares 4 of 5 with the served 5x5 `solved-5x5f3-h2251:4`.

  The rule is now in the test and in `harness/small/tiny.js`, so the 6x6 and 7x7 item can't add such a copy.
- A cross-board check found no other copy. It cropped each 6x5 and 5x6 board to 5x5, shifted by a column and
  mirrored. No pair came within 3 changes of fences and pawns.
- Played 3 at 393x700 in Labs on localhost: `small-rn6x5-200047-0-21-16-13-0` (best #1),
  `small-rn5x5-200454-0-43-18-12-1` (Good) and `small-sp6x5-201555-1-21-10-6-1` (Easy). In each, the tempting move
  gets the "looks right, but it loses to ..." message, and the answer runs to "Correct". In #1, White walks sideways,
  away from its goal, so Black's one fence has nothing to hit. Then White walls Black off from the bottom twice. #2
  opens with a fence that slows nobody yet and pays off 3 moves later. #3 is a plain pocket and walk-around, fine as
  an easier puzzle. All three feel close to the 1.0.40 sets. That is Opus's judgment, not his.
- Wired into Labs Tactics only: `loadLabs`, the Labs list in `sw.js` and the first-load test. Without Labs, Tactics
  loads the same sets as before.
- `npm test` on a busy PC: 384 tests, 372 pass, 9 fail, 3 todo. Six `first-load` fails were "Chrome did not respond"
  timeouts. Run alone, that file passed 16 of 17, including the Labs offline test this check edited. The one left, a
  four-seat worker test, then failed once and passed once. `four-theme` passed 6 of 6 alone. `waiting.test.js` fails 2
  even alone on a quiet PC, and fails the same 2 on a clean copy of live 1.0.47 (62a932c), so this branch didn't
  cause it.

## The new set: 189 puzzles on 5x5, 6x5 and 5x6

In `src/data/puzzles-small-search.json`, in the same format as `puzzles-small-hard.json`. Labs Tactics loads it after the
Opus check (see below). Without Labs nothing changes. The builder kept 195, and the Opus check cut 6 near-copies.

Every puzzle:
- Each asked move is the only winning move, by exact solve. Replies are `src/js/best-line.js`'s own.
- Both sides hold at least one fence, and one tempting first move loses only to a fence (stored as `trap`).
- At least 2 asked moves. The median is 5 and the longest is 12.
- Is no copy of a served puzzle or of another new one. The closest pair scores 0.64. No two share all their asked
  moves but the last (4 or more in common), on any board.
- Has a named idea, with at most 2 per idea.

The pawn squares and fence counts are set by the solver, not reached in a game. The fence layouts come from bot
self-play (118) or are random legal ones (77).

| Board | Puzzles |
|---|---|
| 5x5 | 77 |
| 6x5 (6 rows) | 63 |
| 5x6 (6 columns) | 49 |

| Weakest bot level that plays the whole line | Puzzles |
|---|---|
| Expert+ (none does) | 34 |
| Expert | 18 |
| Strong | 44 |
| Good | 75 |
| Average or Novice | 18 |

For scale, the 23 puzzles of 1.0.40 (hard, plus multi where both sides hold fences) have 5 at Expert or above,
4 Strong, 11 Good and 3 below. `puzzles-small-hard` is harder than both: 38 of 39 are Strong or above.
Ratings run from 1180 to 2210 and are guesses.

## Ideas

101 ideas. An idea is the first move plus the most notable thing that follows, computed by
`harness/small/ideas-tiny.js`, so the test can check it. Step forward, Sidestep and Step back go by whether your
shortest road gets shorter, stays or gets longer, so a sideways-looking step can be a "Step back". A Shield wall
takes 2 or more steps off the worst wall they could still play against you.

| First move \ then | their jump goes nowhere | jump them | step back | pocket them | a wall you pay for | shield your road | two more walls | a big wall | a small wall | a quiet wall | sidestep | Total |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Step forward | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 22 |
| Sidestep | - | 2 | 2 | 1 | 1 | 2 | 2 | 2 | 2 | 2 | 2 | 18 |
| Step back | - | 1 | 2 | 2 | - | 1 | - | 1 | 2 | 2 | 2 | 13 |
| Jump | - | 2 | - | 2 | - | 2 | 2 | 2 | 2 | 1 | 1 | 14 |
| Pocket them | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 1 | 1 | 2 | 2 | 20 |
| Big wall | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 22 |
| Wall you pay for | - | 1 | 2 | 2 | 2 | 1 | 2 | 2 | 2 | 2 | - | 16 |
| Shield wall | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 1 | 2 | 2 | 21 |
| Small wall | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 22 |
| Quiet wall | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 1 | 2 | 2 | 21 |
| Total | 12 | 18 | 18 | 19 | 15 | 18 | 18 | 18 | 17 | 19 | 17 | 189 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Step forward | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 22 |
| Sidestep | - | 2 | 2 | 2 | 1 | 2 | 2 | 2 | 2 | 2 | 2 | 19 |
| Step back | - | 1 | 2 | 2 | - | 1 | - | 1 | 2 | 2 | 2 | 13 |
| Jump | - | 2 | - | 2 | - | 2 | 2 | 2 | 2 | 1 | 1 | 14 |
| Pocket them | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 22 |
| Big wall | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 22 |
| Wall you pay for | - | 1 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | - | 17 |
| Shield wall | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 22 |
| Small wall | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 22 |
| Quiet wall | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 22 |
| Total | 12 | 18 | 18 | 20 | 15 | 19 | 18 | 19 | 20 | 19 | 17 | 195 |

His favorite pattern, a step back that leaves them only a useless jump, appears in 3:
`small-rn5x6-201344-0-43-15-16-0`, `small-sp5x6-201172-2-22-13-14-1` and `small-rn6x5-201303-0-31-29-15-1`.

## The 5 best

Picked from the numbers and the lines. Nobody has played them yet. For all five, Novice, Average and Good never find
the first move in 5 tries each.

1. `small-rn6x5-200047-0-21-16-13-0` (6x5, Step back, then jump them, 4 asked). You hold 2 fences to their 1. The
   first move makes your own road longer and is the only one of 31 that wins. Then a jump and two fences. No bot level
   plays the line.
2. `small-rn5x6-201344-0-43-15-16-0` (5x6, Small wall, then jump them, 5 asked). His favorite pattern sits inside
   it: a backward step that leaves them a useless jump. Expert plays it, nothing weaker does.
3. `small-sp5x5-200009-2-44-18-7-1` (5x5, Quiet wall, then their jump goes nowhere, 3 asked). Short and sharp. The
   first fence slows nobody, yet 15 other moves lose. No bot level plays the line.
4. `small-rn5x5-200765-0-44-22-4-0` (5x5, Shield wall, then their jump goes nowhere, 7 asked, rating 2210). Four
   fences each. A long line that no bot level plays.
5. `small-sp5x5-200601-0-41-17-5-1` (5x5, Sidestep, then step back, 5 asked). You hold 1 fence against their 4 and
   still win, 16 moves deep.

## Cuts by reason

Counted over the whole run, including the limit-3 and limit-5 passes.

| Reason | Count |
|---|---|
| Same fence layout as a kept new puzzle | 214 |
| Same asked moves, shifted or mirrored | 83 |
| Near-copy by similarity (0.65 or more) | 37 |
| An edited position (within 2 changes of a puzzle on the same board) | 3 |
| Failed the second proof | 0 |

The solver had already dropped positions without a single winning first move, two asked moves and a fence trap.
It kept at most 24 per layout: 7,930 candidates from 2,455 layouts. Most candidates were never checked because their
idea was already full. "One puzzle per fence layout" and "within 2 changes" are rules added here to meet "an edited
position counts as a copy".

## What a higher limit would add

| Limit per idea | Puzzles | Added |
|---|---|---|
| 2 (the file) | 189 | |
| 3 | 272 | +83 |
| 5 | 409 | +220 |

The builder counted 280 and 425 against its 195. The Opus check took out its 6 cuts and then ran the extras through
the "same asked moves but the last" rule, which drops 10 of the 230. The extra ones are proven by the builder (not
re-proven by the Opus check) and saved in `results/small-search/cap-extras.jsonl`. They have no rating or uniqueness
score yet.

**For the 6x6 and 7x7 item:** at a limit of 2 across the whole file, this vocabulary leaves it little room. 88 of the
101 ideas are full. The names allow 110 ideas, so at most 13 + 2 x 9 = 31 more puzzles fit. The limit and the naming
decide the count, not the supply.

## When mining stopped

At 8:19 AM on 2026-12-12, after a 4-minute test run and one 38-minute run. New ideas had become rare:

| Candidates | 1,000 | 2,000 | 3,000 | 4,000 | 5,000 | 6,000 | 7,000 | 7,930 |
|---|---|---|---|---|---|---|---|---|
| Ideas seen | 76 | 89 | 94 | 96 | 98 | 100 | 101 | 101 |

New puzzles within the same ideas did not become rare (see the limits above).

## How to run it again

1. `node harness/small/layouts-tiny.js frames.txt 5000 SEED done-files...` writes fence layouts. Change `SIZES` for
   other boards.
2. Compile `harness/small/Solver.cs`, then `node harness/small/mine.js small.exe frames.txt cand.jsonl MINUTES 2`.
3. `node harness/small/tiny.js select WORKDIR cand.jsonl`, then `node harness/small/tiny.js write WORKDIR`. A run
   keeps every puzzle already in the file and only adds.
4. `node harness/small/report-tiny.js WORKDIR` prints the numbers above.

## Tests

- All 195 the builder kept were proven by `tests/slow/puzzles-small-search.test.js`: 195 pass, 0 fail (2026-12-12,
  run in 3 parts, about 12 minutes). `npm test` proves the 25 cheapest, in about half a minute.
- `tests/puzzles-small-search.test.js` also checks both sides hold a fence, the idea names, at most 2 per idea, and
  no copies of served puzzles or of each other, including no two lines that differ only in the last asked move.
- Second opinion from the newer prover (`night-prover`, b9ec0db, `harness/small/crosscheck-tiny.js`, 2 s per turn):
  734 asked turns confirmed, 240 unsettled within the limit, 0 disagreements. 45 of the 195 are confirmed on every
  asked turn. The exact solve above is the proof for all of them.
- `npm test` on a busy PC: 384 tests, 375 pass, 6 fail, 3 todo. No failure comes from this change. Three
  `first-load` tests and one `four-theme` test passed when run alone. The 11x5 zugzwang test in `waiting.test.js`
  fails the same way on a clean copy of the starting commit (62a932c). The other `waiting.test.js` failure passed
  on the next run. A four-seat browser test failed twice in the reruns, then passed 3 of 3.
- The 4-minute test mine ran before I took `state/test.lock`. The later runs took it.

## Not checked

- Nobody has played them, so fun and difficulty against his taste are unchecked.
- Ratings are guesses. Bot grades are 5 seeds per level on this PC, and a phone may differ.
- The idea names are computed from the moves. Two puzzles with different names can still feel alike.
