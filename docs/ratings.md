# Standard bot ratings

## Run and resume

Run these commands from the repository root with Node 24. Run one writer per JSONL
file. Each worker plays one game at a time and the process runs at BelowNormal
priority. If you run the round robin and cap trials together, use two threads for
one and one thread for the other.

1. Run `node harness/ratings.js report` to read the saved round robin, including the
   Elo estimates, 95% intervals and checks 1–3. Exit 1 means a check or the precision
   requirement failed.
2. Run `node harness/ratings.js play --threads 3` to resume the round robin from
   `harness/ratings-games.jsonl`. It checks precision after each 28-game round and
   stops when both interval endpoints are within 40 Elo of all five point estimates.
   A queue can supply `--rounds N` as a total round budget. Each result is appended
   as its worker finishes. Resuming skips saved game IDs and replaces a torn final
   line if there is one.
3. Run `node harness/ratings.js tune-report` to read the cap trials in
   `harness/ratings-caps.jsonl`. A point estimate is a tested cap within 50 Elo of
   the target. Confirmation requires its entire 95% interval to fit inside that band.
4. Run a trial batch with `node harness/ratings.js tune --threads 1 --games-per-cap 32 --candidate Good:3500`.
   Repeat `--candidate Level:cap` to compare caps in one batch. Raise the even
   game count to extend an existing sample. With a custom round-robin path, pass
   that path as `--baseline` to `tune-report`.

Use `--out results/NAME.jsonl` to start a separate dataset. Each log uses the
pair specs and alternating seat index as the game ID. Rows include the winner,
moves, timing, forfeits and a source hash. The runner stops on a forfeit or if
the log's source hash differs from the snapshot of the bot and referee code.

After an accepted scale is available, compare it with a fresh run using
`node harness/ratings-check.js BASELINE.jsonl CURRENT.jsonl`. The command requires
both runs to meet the 40-Elo precision requirement and fails any level that moved
more than 60 Elo. Keep the accepted baseline until a retune is approved.

## Rating method

The referee starts an empty 9×9 board with 10 fences per side. Each adjacent
pair gets four games per round and each of the six other pairs gets two.
Each pair alternates which bot moves first. The harness uses the browser
worker's level options and loaded network, including variety 1, with a
reproducible random stream for each bot and game. Matches give bots zero
background pondering time between moves. Wall-clock move limits still apply,
so measured strength depends on hardware and load.

The fit models a win as `1 / (1 + 10^(-gap / 400))`, with
`gap = rating(A) - rating(B) + firstMoveBonus` when A moves first. It subtracts
the bonus when B goes first. Draws count as half a win. Average is fixed at
1200. The 95% percentile intervals use 2,000 resamples stratified by pairing
and starting side. A resample with a separated or singular fit contributes
unbounded uncertainty at both ends. A negative fitted first-move bonus means
the model gives the first player a lower score at equal Elo.

Check 1 fits only the four adjacent pairs. It compares the predicted score
against the observed score for all six held-out pairs, averaged over each
pair's actual seat mix. The check allows a gap up to five percentage points
or a prediction inside the observed Wilson 95% score interval. Check 2
compares each populated ten-point probability bucket's observed favorite
score with the bucket boundaries. Check 3 shuffles each pair and starting
side with a fixed seed before distributing games across two halves. Their
point estimates must agree within 40 Elo at every level.

## Cap trial method

Only the search cap changes. For Strong, its minimum visits and pondering
search cap follow the trial cap, as they do in the browser settings. Its time
limits and other options stay at their existing values. Each candidate plays
the same Average anchor. The candidate Elo and Wilson score interval are
converted using the R1 first-move estimate and the trial's seat mix. The
interval is conditional on that estimate. Without a finite R1 estimate,
the cap report uses zero for the first-move term. These are exploratory
matches and each interval is for one cap. Expert has no target.

## Match specs

```json
{
  "levels": {
    "Novice": "rated:level=2500",
    "Average": "rated:level=7500",
    "Good": "rated:level=20000",
    "Strong": "rated:level=60000",
    "Expert": "rated:level=expert"
  }
}
```

## R1 round-robin results

The queue ran eight rounds with two workers and saved 224 games. The replay
log includes 32 games per adjacent pairing and 16 per held-out pairing.
Average is the only level within the 40-Elo precision requirement.
Average?Expert missed check 1, the 80?90% bucket missed check 2, and the
Strong and Expert estimates missed check 3.

The remaining round robin resumes from the saved log.

```text
Round robin: 224 games, 0 forfeits excluded.
95% bootstrap intervals, +/-40 Elo: FAIL.
2/2000 bootstrap fits had no finite solution.
  Novice: 1222.4 [1156.4 to 1303.9]
  Average: 1200.0 [1200.0 to 1200.0]
  Good: 1608.3 [1496.8 to 1800.7]
  Strong: 1662.3 [1534.0 to 1880.9]
  Expert: 1965.3 [1797.7 to 2281.8]
  First-move bonus: -12.5 [-76.8 to 37.7]
Observed pairs (score for the first named level):
  Novice / Average: 32 games (16 first), 20W/0D/12L, 62.5% [45.3% to 77.1%]
  Novice / Good: 16 games (8 first), 0W/0D/16L, 0.0% [0.0% to 19.4%]
  Novice / Strong: 16 games (8 first), 0W/0D/16L, 0.0% [0.0% to 19.4%]
  Novice / Expert: 16 games (8 first), 0W/0D/16L, 0.0% [0.0% to 19.4%]
  Average / Good: 32 games (16 first), 3W/0D/29L, 9.4% [3.2% to 24.2%]
  Average / Strong: 16 games (8 first), 2W/0D/14L, 12.5% [3.5% to 36.0%]
  Average / Expert: 16 games (8 first), 2W/0D/14L, 12.5% [3.5% to 36.0%]
  Good / Strong: 32 games (16 first), 14W/0D/18L, 43.8% [28.2% to 60.7%]
  Good / Expert: 16 games (8 first), 0W/0D/16L, 0.0% [0.0% to 19.4%]
  Strong / Expert: 32 games (16 first), 5W/0D/27L, 15.6% [6.9% to 31.8%]
Check 1, held-out pairs: FAIL.
  Novice / Good: n=16, predicted 14.8%, observed 0.0%, difference 14.8 pp, Wilson 95% [0.0% to 19.4%]: PASS
  Novice / Strong: n=16, predicted 11.9%, observed 0.0%, difference 11.9 pp, Wilson 95% [0.0% to 19.4%]: PASS
  Novice / Expert: n=16, predicted 2.4%, observed 0.0%, difference 2.4 pp, Wilson 95% [0.0% to 19.4%]: PASS
  Average / Strong: n=16, predicted 7.4%, observed 12.5%, difference 5.1 pp, Wilson 95% [3.5% to 36.0%]: PASS
  Average / Expert: n=16, predicted 1.4%, observed 12.5%, difference 11.1 pp, Wilson 95% [3.5% to 36.0%]: FAIL
  Good / Expert: n=16, predicted 12.6%, observed 0.0%, difference 12.6 pp, Wilson 95% [0.0% to 19.4%]: PASS
Check 2, calibration: FAIL (3/5 buckets populated).
  50.0% to 60.0%: n=64, predicted 55.5%, observed 59.4%: PASS
  60.0% to 70.0%: n=0, predicted n/a, observed n/a: N/A
  70.0% to 80.0%: n=0, predicted n/a, observed n/a: N/A
  80.0% to 90.0%: n=56, predicted 86.7%, observed 91.1%: FAIL
  90.0% to 100.0%: n=104, predicted 94.1%, observed 93.3%: PASS
Check 3, split halves: FAIL (112 and 112 games).
  Novice: 1232.2 / 1213.2, gap 19.0: PASS
  Average: 1200.0 / 1200.0, gap 0.0: PASS
  Good: 1623.4 / 1601.4, gap 22.0: PASS
  Strong: 1729.1 / 1613.0, gap 116.1: FAIL
  Expert: 2128.9 / 1858.0, gap 270.9: FAIL
```

## R2 cap-trial results

The trials saved 1,144 games with one worker.

- Novice (target 800). Cap 68 scored 0/64 and cap 69 scored 64/64.
  Their 95% bounds end at 710.9 and start at 1689.1 respectively.
  No tested cap landed within 50 Elo of 800.
- Good (target 1500). Cap 2,000 scored 27/32 for 1493.3 Elo
  with a 95% interval of 1333.1 to 1653.4.
- Strong (target 1800). Cap 2,300 scored 31/32 for 1797.0 Elo
  with a 95% interval of 1491.7 to 2102.1.

The Good and Strong caps are candidates for retesting. Each interval
extends more than 50 Elo from its target. These trials cover offline
cap analysis. Average is the 1200 anchor, and Expert's rating comes
from the R1 round robin.

```text
Cap trials vs Average 1200: 1144 games. First-move term: -12.5.
  Novice target 800: no measured cap within 50.
    8: 0/4 (2 first), -inf Elo [-inf to 1193.0], 5.0 mean searches/move
    24: 0/4 (2 first), -inf Elo [-inf to 1193.0], 14.5 mean searches/move
    60: 0/4 (2 first), -inf Elo [-inf to 1193.0], 36.0 mean searches/move
    64: 0/32 (16 first), -inf Elo [-inf to 831.4], 38.5 mean searches/move
    65: 0/32 (16 first), -inf Elo [-inf to 831.4], 39.0 mean searches/move
    66: 0/32 (16 first), -inf Elo [-inf to 831.4], 39.5 mean searches/move
    67: 0/32 (16 first), -inf Elo [-inf to 831.4], 40.0 mean searches/move
    68: 0/64 (32 first), -inf Elo [-inf to 710.9], 41.0 mean searches/move
    69: 64/64 (32 first), +inf Elo [1689.1 to +inf], 53.8 mean searches/move
    70: 32/32 (16 first), +inf Elo [1568.6 to +inf], 56.0 mean searches/move
    71: 32/32 (16 first), +inf Elo [1568.6 to +inf], 56.1 mean searches/move
    72: 32/32 (16 first), +inf Elo [1568.6 to +inf], 57.3 mean searches/move
    80: 32/32 (16 first), +inf Elo [1568.6 to +inf], 63.3 mean searches/move
    88: 29/32 (16 first), 1594.5 Elo [1398.4 to 1790.5], 68.1 mean searches/move
    96: 32/32 (16 first), +inf Elo [1568.6 to +inf], 75.3 mean searches/move
    100: 12/12 (6 first), +inf Elo [1398.1 to +inf], 76.0 mean searches/move
    120: 8/12 (6 first), 1320.6 Elo [1122.6 to 1518.4], 103.2 mean searches/move
    140: 9/12 (6 first), 1391.1 Elo [1177.5 to 1604.5], 115.5 mean searches/move
    160: 9/12 (6 first), 1391.1 Elo [1177.5 to 1604.5], 114.5 mean searches/move
    200: 9/12 (6 first), 1391.1 Elo [1177.5 to 1604.5], 156.5 mean searches/move
  Good target 1500: cap 2000 (point estimate).
    500: 3/4 (2 first), 1391.1 Elo [1053.2 to 1728.8], 376.3 mean searches/move
    950: 29/32 (16 first), 1594.5 Elo [1398.4 to 1790.5], 743.7 mean searches/move
    1200: 31/32 (16 first), 1797.0 Elo [1491.7 to 2102.1], 951.4 mean searches/move
    2000: 27/32 (16 first), 1493.3 Elo [1333.1 to 1653.4], 1494.4 mean searches/move
    3500: 28/32 (16 first), 1538.4 Elo [1363.7 to 1713.0], 2505.2 mean searches/move
    7000: 4/4 (2 first), +inf Elo [1207.0 to +inf], 4617.3 mean searches/move
  Strong target 1800: cap 2300 (point estimate).
    480: 6/12 (6 first), 1200.0 Elo [1012.4 to 1387.6], 208.8 mean searches/move
    650: 10/12 (6 first), 1479.9 Elo [1236.3 to 1723.3], 306.3 mean searches/move
    800: 7/12 (6 first), 1258.5 Elo [1068.5 to 1448.5], 423.3 mean searches/move
    900: 26/32 (16 first), 1455.0 Elo [1305.3 to 1604.6], 465.4 mean searches/move
    1000: 27/32 (16 first), 1493.3 Elo [1333.1 to 1653.4], 515.2 mean searches/move
    1200: 27/32 (16 first), 1493.3 Elo [1333.1 to 1653.4], 607.4 mean searches/move
    1400: 20/32 (16 first), 1288.9 Elo [1166.9 to 1410.8], 668.6 mean searches/move
    1600: 29/32 (16 first), 1594.5 Elo [1398.4 to 1790.5], 748.3 mean searches/move
    2000: 28/32 (16 first), 1538.4 Elo [1363.7 to 1713.0], 964.6 mean searches/move
    2100: 26/32 (16 first), 1455.0 Elo [1305.3 to 1604.6], 970.6 mean searches/move
    2200: 21/32 (16 first), 1312.5 Elo [1188.2 to 1436.7], 1036.0 mean searches/move
    2300: 31/32 (16 first), 1797.0 Elo [1491.7 to 2102.1], 1217.8 mean searches/move
    2400: 27/32 (16 first), 1493.3 Elo [1333.1 to 1653.4], 1193.6 mean searches/move
    2500: 32/32 (16 first), +inf Elo [1568.6 to +inf], 1267.5 mean searches/move
    2600: 32/32 (16 first), +inf Elo [1568.6 to +inf], 1329.0 mean searches/move
    3000: 28/32 (16 first), 1538.4 Elo [1363.7 to 1713.0], 1513.3 mean searches/move
    4000: 23/32 (16 first), 1363.2 Elo [1232.3 to 1494.1], 2049.6 mean searches/move
    16000: 4/4 (2 first), +inf Elo [1207.0 to +inf], 7803.8 mean searches/move
```
