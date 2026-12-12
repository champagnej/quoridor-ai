# Puzzle spacing (Labs)

His ask (12/11): "not give the player too many of the similar puzzles at the same time". Labs only. With `?labs=1` off the
puzzle order is exactly as before.

## The rule

- The next puzzle skips any untried puzzle that is like one of the last 8 served (the one on screen plus the latest tries).
- It still comes from the player's rating band. If the rule leaves nothing, it forgets the oldest served puzzle, then the
  next oldest, and so on, down to the plain pick. A puzzle is always served.

Code: `pickPuzzle` in `src/js/tactics.js`. Data: `src/data/puzzle-spacing.json`, built by `node harness/build-spacing.js`
(rerun it whenever a Labs puzzle file changes; `tests/spacing.test.js` fails when it is stale). The phone only reads the
pairs. Nothing is computed there, and the Tactics page looks the same.

## Like = idea score 0.50 or more, or the same named idea

The idea score is the one in `harness/similarity.js` (key moves, motif tags, line shape, tempo margin), not the position
score. The calibration is in `docs/puzzle-similarity.md`: 0.95 is one puzzle. The nearest neighbours of his favourites
share a first move or 3-4 motifs and sit at idea 0.50-0.54. Pairs that differ in kind of first move and share two motifs sit
at 0.33 and under. 0.50 is the lowest score that still reads as the same idea. His pairs page is unanswered, so this is
a first guess like the weights. In the 109 Labs puzzles 0.50 lists 6.5% of pairs. 0.55 lists 3%, and 0.45 lists 11%.

## N = 8, band = 100

- N was swept at 0, 4, 6, 8, 10, 12 and 16 on the 109 Labs puzzles, counting same-idea pairs within 8 serves. N = 8 left the
  fewest (35, 28 and 25 at the three ratings). N = 4 and 6 left 44-61. N = 10 to 16 were no better (26-38), and a longer
  memory only forces more relaxing. The bands are small today: of the 109 puzzles, 5 are within 100 points of a 1200 rating,
  41 of 1600 and 18 of 2000.
- The band is the distance of the closest untried puzzle plus 100 rating points. The usual pick takes the closest plus 25.
  A wider band cuts more (150 left 27, 30 and 26, and 250 left 23, 21 and 19, with a similar average gap), but a single pick
  can then sit that much further from the player. 100 is the choice that keeps the rating match. It is one number to change
  (`SPACING.band` in `src/js/tactics.js`).

## Result: 200 serves at three ratings (`node harness/spacing-sim.js`)

Same-idea pairs within 8 serves, before -> after. "listed" is the rule's own measure. "named" (the puzzle's own idea name)
and "strict" (idea score 0.6 or more) are not read by the rule.

| Player rating | listed | named | strict | avg rating gap |
|---|---|---|---|---|
| 1200 | 112 -> 35 | 7 -> 4 | 56 -> 16 | 289 -> 292 |
| 1600 | 101 -> 28 | 7 -> 4 | 56 -> 12 | 123 -> 123 |
| 2000 | 74 -> 25 | 21 -> 2 | 30 -> 15 | 123 -> 124 |

All 109 puzzles are still served in every run. All of the leftovers are in the first pass through the set (none after
every puzzle has been tried). They are where the untried puzzles near the player's rating are all like something just
served. More puzzles per band is the fix, so the count should fall as the set grows (not measured).
