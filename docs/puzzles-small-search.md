# Small-board puzzle search (2026-12-12)

## Library total

| | Puzzles | Distinct at 0.95 | Distinct at 0.65 |
|---|---|---|---|
| Served today (2026-12-12, this branch's `tactics-page.js`) | 417 | 354 | 139 |
| This search so far, not wired into the app | 195 | 195 | 195 |
| **Running total toward ~1000** | **612** | **549** | **334** |

"Distinct" counts a puzzle only if it scores under the line against every puzzle counted before it, by
`harness/similarity.js`. 0.95 is that file's "one puzzle" line. 0.65 is the stricter near-copy line used here.
Later items: rerun `node harness/small/census.js src/data/puzzles-small-search.json` and update this table.
Once the new file is in `loadLabs`, run it without the argument.

Served today, by set and board (rows x columns):

| Set | Count | Boards |
|---|---|---|
| puzzles (one move) | 308 | 9x9 202, 5x5 106 |
| puzzles-multi | 55 | 9x9 55 |
| puzzles-small-hard | 39 | 7x7 11, 6x6 11, 7x6 4, 5x5 3, 6x7 3, 7x5 3, 5x6 2, 5x7 2 |
| puzzles-hard | 12 | 5x5 9, 6x5 2, 5x6 1 |
| puzzles-calc | 3 | 9x9 2, 5x5 1 |
| **All** | **417** | 9x9 259, 5x5 119, 7x7 11, 6x6 11, 7x6 4, 5x6 3, 6x7 3, 7x5 3, 6x5 2, 5x7 2 |

With the new set, the library has 9x9 259, 5x5 197, 6x5 69, 5x6 53, and 34 on the other six sizes.

## The new set: 195 puzzles on 5x5, 6x5 and 5x6

In `src/data/puzzles-small-search.json`, in the same format as `puzzles-small-hard.json`. The app does not load it yet.

Every puzzle:
- Each asked move is the only winning move, by exact solve. Replies are `src/js/best-line.js`'s own.
- Both sides hold at least one fence, and one tempting first move loses only to a fence (stored as `trap`).
- At least 2 asked moves. The median is 5 and the longest is 12.
- Is no copy of a served puzzle or of another new one. The closest pair scores 0.64.
- Has a named idea, with at most 2 per idea.

The pawn squares and fence counts are set by the solver, not reached in a game. The fence layouts come from bot
self-play (118) or are random legal ones (77).

| Board | Puzzles |
|---|---|
| 5x5 | 78 |
| 6x5 (6 rows) | 67 |
| 5x6 (6 columns) | 50 |

| Weakest bot level that plays the whole line | Puzzles |
|---|---|
| Expert+ (none does) | 34 |
| Expert | 18 |
| Strong | 44 |
| Good | 80 |
| Average or Novice | 19 |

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
| 2 (the file) | 195 | |
| 3 | 280 | +85 |
| 5 | 425 | +230 |

The 230 extra ones are proven and saved in `results/small-search/cap-extras.jsonl`. They have no rating or
uniqueness score yet.

**For the 6x6 and 7x7 item:** at a limit of 2 across the whole file, this vocabulary leaves it little room. 94 of the
101 ideas are full. The names allow 110 ideas, so at most 7 + 2 x 9 = 25 more puzzles fit. The limit and the naming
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

- All 195 are proven by `tests/slow/puzzles-small-search.test.js`: 195 pass, 0 fail (2026-12-12, run in 3 parts,
  about 12 minutes). `npm test` proves the 25 cheapest, in about half a minute.
- `tests/puzzles-small-search.test.js` also checks both sides hold a fence, the idea names, at most 2 per idea, and
  no copies of served puzzles or of each other.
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
