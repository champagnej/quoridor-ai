# Hard tactics on small boards (2026-12-08)

39 new puzzles on 5x5 to 7x7 boards are in `src/data/puzzles-small-hard.json`. Labs Tactics loads them
(`?labs=1`), next to the 1.0.40 hard set. Labs off does not change.

His ask (2026-12-08): "aim to get a few more tactics of particularly the harder kinds, but it could be anything with
boards 5x5, 6x6, and 7x7. See how many you can get."

## What every puzzle has

- Each asked move is the only winning move, and the replies are the app's best defense (`src/js/best-line.js`).
- Both sides hold at least one fence.
- One tempting first move loses, and only a defender fence punishes it. It is stored as `trap`, so the app can say why.
- At least 2 asked moves. The median is 5 and the longest is 9.
- The Good bot misses the first move in 38 of 39. The one exception is missed by Average and Novice.
- Not a near-copy of a live puzzle or of another new one. The closest pair scores 0.56 in `harness/similarity.js`.
- At most 2 puzzles per idea, and at most 1 from any self-play game.

## Count by board

| Board | Puzzles |
|---|---|
| 7x7 | 11 |
| 6x6 | 11 |
| 5x5 | 3 |
| Not square (5x6, 5x7, 6x7, 7x5, 7x6) | 14 |

## Count by idea

| Idea | Count | What it means |
|---|---|---|
| Backward step for a forced jump | 2 | You step back, and later their only way on is a jump that gets them no closer. |
| Win the jumping duel | 2 | The pawns jump each other, and the exchange favors you. |
| Step back out of fence reach | 2 | The first move retreats so their best fence hurts less. |
| Retreat, then shut them in | 2 | A step back, then fences that trap them. |
| Retreat at the last moment | 2 | The last asked move is a step away from your goal. |
| Jump to draw their fences | 2 | A first-move jump makes them spend a fence. |
| Sidestep to bait their fence | 2 | A sideways first move that they answer with a fence. |
| Waiting sidestep | 2 | A sideways step that changes nothing yet. |
| Make them spend all three | 2 | They place all 3 fences and you still get through. |
| Bait their biggest fence | 2 | You walk where their fence hurts most, then turn back. |
| Shut the door last | 2 | Your last asked fence takes away their big blocking threat. |
| Armor your road, then walk | 2 | The first fence slows nobody, but it blunts their best fence. |
| Armor, then step back | 1 | The same fence, followed by a retreat. |
| Quiet fence, spring it later | 2 | The first fence does nothing yet. |
| Make their jump useless | 2 | Their jump over you gets them nowhere. |
| Fence your own road too | 2 | A fence that costs you steps because it costs them more. |
| Seal first, seal again | 2 | The first fence traps them, and a second is still needed. |
| Right fence, too early | 2 | The tempting move is a fence you must play later. |
| Two fences back to back | 2 | Two fence moves in a row. |
| Jump at the right moment | 2 | Your jump is one of the asked moves. |

## The 5 best

These are my picks. The Opus check played the first, second and fourth on a phone view (see below).

1. `small-sp6x6-100210-7-22-21-17-1`, Bait their biggest fence, 6x6, 7 asked moves. It opens with a fence beside
   your own road. Then you walk up the left edge while their best fence grows to 10 steps. They use it, you turn
   back, and one fence then costs them 10 steps and you 1.
2. `small-sp7x7-100215-21-21-37-22-0`, Right fence, too early, 7x7, 3 asked moves. Two sideways steps come
   first. The fence you want to play at once is move 3, and it loses if you play it at move 1.
3. `small-sp7x7-100076-17-21-8-27-1`, Step back out of fence reach, 7x7, 5 asked moves. You hold only 1 fence. The
   first move goes away from your goal, and the fence at move 5 adds 8 steps to their road.
4. `small-sp6x6-100209-10-31-6-20-1`, Backward step for a forced jump, 6x6, 4 asked moves. This is his favorite idea
   on a small board. It also has the highest uniqueness score of the set (0.63).
5. `small-sp6x6-100074-9-32-28-14-1`, Make them spend all three, 6x6, 9 asked moves. It opens with a quiet sidestep,
   and they spend every fence while you keep finding the only move.

## How they were found

1. Bot self-play made fence layouts on 5x5 to 7x7 boards (`harness/small/layouts.js`).
2. An exact solver (`harness/small/Solver.cs`) solved 602 layouts with different fence counts, 1,517 solves in all.
   It scanned every pawn placement. So the fences come from bot games, but the pawn squares and fence counts do not
   (`pawnsAndFencesSet`).
3. `harness/small/build.js` dropped copies and easy ones, then proved the rest again with the app's own solver code.
   `harness/small/fast-line.js` replaces only the table builder, because `best-line.js` takes minutes per puzzle here.
4. I picked and named the ideas by hand (`harness/small/ideas.json`).

## Cuts by reason

| Step | Count |
|---|---|
| Candidates from the solver | 7,480 |
| Screened | 666 |
| Cut: Novice, Average and Good all find the first move | 193 |
| Cut: same asked moves as a live or kept puzzle | 52 |
| Cut: near-copy, similarity 0.65 or more | 43 |
| Cut: same position as a live puzzle | 1 |
| Cut: failed the second proof | 0 |
| Cut: near-copy across the screening groups | 18 |
| Proven and distinct | 359 |
| Kept | 39 |

The 0.65 line is stricter than the scorer's own 0.95. The two most alike of the 23 puzzles he liked score 0.56.

All 359 are saved in `results/small-hard/proven-pool.jsonl`. They have no idea name or grade yet.

## When mining stopped

New finds did not become rare. Mining ran twice for 14 minutes and stopped at 8:30 PM on 2026-12-08, with most
layout lines still unsolved (7,146 of 8,663). The second round was as rich as the first. I stopped because the limit
of 2 per idea decides the count, not the supply.

## Tests

- `npm test`: 334 tests, 331 pass, 0 fail, 3 todos that were there before.
- It proves the 11 cheapest puzzles and checks that every stored line is legal.
- `npm run test:slow` proves all 39. The new file passed 39 of 39 in about 9 minutes.
- The unchanged `src/js/best-line.js` (cache `keep: 400000`) also proved all 39: 0 bad of 39, about 33 minutes (run finished 12/8 10:17 PM).

## Not checked

- Jason has not played them, so fun and difficulty against his taste are unchecked.
- Ratings (1500 to 2210) are guesses.
- Bot grades are 5 seeds per level on this PC. A phone may differ.
- The idea names are my reading. Three are close to names in `puzzles-hard.json`: "Quiet wall first", "Two-fence
  trap" and "Set up the jump". The limit of 2 per idea counts the new file only.

## Opus check (2026-12-09)

- Re-proved 18 of 39 with the unchanged `src/js/best-line.js`: the 5 best plus 13 picked at random. All 18 pass,
  so none were cut. Each asked move is the only win, each reply is best-line's own defense, the trap loses to a
  fence, and the referee accepts the line.
- In 9 of them, a reply is not the longest loss. That is by design: `best-line.js` `best()` skips backward steps
  when the defender loses, so the stored reply is the one the app itself would play.
- `tests/puzzles-small-hard.test.js` covers the rest of the cut list for all 39: both sides hold a fence, no copy of
  a live puzzle, and no near-copy of a live puzzle or of each other (mirrors and shifts included).

## Wired into Labs (Opus check, 2026-12-08)

- `src/js/tactics-page.js` (`loadLabs`) loads `small-hard` after `hard`.
- `src/sw.js` lists `./data/puzzles-small-hard.json` in `labsScripts`, so Labs keeps it offline and labs off never
  fetches it.
- `tests/first-load.test.js` counts it in the Labs set and checks the first load does not fetch it.
- `harness/similarity.js` leaves `puzzles-hard.json` out of its live list, although Labs loads it. This set was
  compared with it anyway.
