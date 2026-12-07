# Standard bot ratings

## Run and resume

Run from the repository root with Node 24. Each process runs at BelowNormal
priority. Use one writer per JSONL file and at most three match threads total.

1. Run `node harness/ratings.js play --threads 3` to resume the baseline round
   robin. The default log is `harness/ratings-games.jsonl`. Each round adds 28
   games and the runner checks the ±40 Elo precision requirement. `--rounds N`
   sets a total round budget, including rounds already saved.
2. Run `node harness/ratings.js report` for the current fit, pair results and
   checks 1–3. A report exits 1 if any check or the precision requirement fails.
3. Run `node harness/ratings.js tune --threads 1 --games-per-cap 32 --candidate Strong:16000`
   to try a Strong cap against Expert. Repeat `--candidate Level:CAP` to compare
   caps in one batch. For the next rung, use `--candidate Good:CAP --opponent-cap CAP`,
   substituting the measured Strong cap for the second `CAP`. Continue down the
   ladder and raise the even game count to extend an existing trial.
4. Run `node harness/ratings.js tune-report` to read `harness/ratings-caps.jsonl`.
   Use `--baseline PATH` if the baseline round robin uses a custom path.
5. Run `play` with `--cap Level:CAP` for each proposed cap and a separate
   `--out harness/ratings-refit.jsonl` to play the entire ladder on fresh
   openings. Use the same caps and output path to resume. Run `report --out
   harness/ratings-refit.jsonl` to review the refit.

Each finished game is appended immediately. The runner skips saved IDs and
repairs a torn last line on resume. The fit uses complete seat pairs. A runner
can stop via Ctrl+C or by creating the file named in `QR_RATINGS_STOP_FILE`
while the run is active. Give each run its own stop-file path. Use a fresh
output log if the bot or referee snapshot changes.

After accepting a scale, use `node harness/ratings-check.js BASELINE.jsonl CURRENT.jsonl`
for the drift gate. Both runs must meet the ±40 precision requirement. The
check fails if any level moved more than 60 Elo.

## Rating method

The original logs are preserved in `harness/legacy/`. The old opening heuristic
and few search variations made many games repeat. In the old Novice–Average
pair, Novice won 71 of 98 games across two distinct first-12-ply lines. The old
Novice cap results went from 0/64 at 68 to 64/64 at 69 on nearly identical
straight-race openings. The current fit requires rows with a paired opening ID.

Each seed produces four, six or eight legal plies on a standard 9×9 board
with ten fences per side. Each side steps and places at least one fence.
Rejection sampling limits changes from the initial shortest paths, the gap
between those paths and fence detours to two steps. Both bots play the exact
same opening with seats swapped. The random plies take the place of the bot's
scripted opening. Browser worker settings supply the rest of the options,
including variety 1. Searches use seeded random streams, with no background
pondering. The wall-clock limits still make results hardware dependent.

Adjacent pairings get four games per round. The other six pairings get two.
Expert is pinned at 2100. The fit models expected score from the Elo difference
and a fitted first-move term. Draws count as half a win. The 95% intervals come
from 2,000 bootstrap fits, resampling complete opening pairs within each
matchup. Failed bootstrap fits widen the intervals. A separated full fit
leaves the estimates unavailable. The report counts distinct move sequences
as well as the number of paired seeds.

Check 1 fits the four adjacent matchups and predicts the remaining six. A
prediction passes when it is within five percentage points of the observed
score or within its opening-based interval. Check 2 compares the score of
the model's favorite with each populated probability bucket. Check 3 shuffles
complete openings within matchups into two halves and checks whether each
level's fitted ratings agree within 40 Elo.

## Cap trial method

Targets are Strong 1800, Good 1500, Average 1200 and Novice 900. Each trial
plays the bot directly above it, starting with Strong vs Expert. With an
exactly 300-point gap, the candidate is expected to score about 15%. Once an
upper cap is selected, the next rung uses its measured Elo as a reference.
Caps tested against the same rung share seeds. The refit uses a different set
of seeds from both the baseline and the trials.

Only the candidate search cap and its corresponding minimum visits and
ponder cap, when present, change. All time limits remain in effect. Cap score
intervals resample whole opening pairs, then convert score to Elo with the
baseline's first-move term. If every opening has the same score, the report
uses a Wilson interval with one observation per opening. If the baseline
fit is unavailable, the interim report uses zero for that term. These intervals
are conditional on the opponent's estimated rating and the first-move term.
A point estimate within 50 Elo is a candidate for the full refit. Confirmation
in the cap report requires the entire conditional interval to fit that band.

## R1b baseline results

Novice won 4 of 20 games against Average across 10 distinct openings.
Average scored higher in the new sample. Novice won 71 of 98 in the old sample.

```text
Round robin: 140 games on 70 opening pairs, 5 unpaired games and 0 forfeits excluded.
95% bootstrap intervals, +/-40 Elo: FAIL.
5/2000 bootstrap fits had no finite solution.
  Novice: 1396.5 [1006.4 to 1593.6]
  Average: 1558.8 [1272.5 to 1706.6]
  Good: 1852.1 [1654.3 to 1967.9]
  Strong: 1927.2 [1729.1 to 2049.7]
  Expert: 2100.0 [2100.0 to 2100.0]
  First-move bonus: 35.6 [-38.9 to 120.7]
Observed pairs (score for the first named level):
  Novice / Average: 20 games, 10 distinct openings across 10 pairs, 4W/0D/16L, 20.0% [5.0% to 45.0%]
  Novice / Good: 10 games, 5 distinct openings across 5 pairs, 1W/0D/9L, 10.0% [0.0% to 30.0%]
  Novice / Strong: 10 games, 5 distinct openings across 5 pairs, 1W/0D/9L, 10.0% [0.0% to 30.0%]
  Novice / Expert: 10 games, 5 distinct openings across 5 pairs, 1W/0D/9L, 10.0% [0.0% to 30.0%]
  Average / Good: 20 games, 10 distinct openings across 10 pairs, 1W/0D/19L, 5.0% [0.0% to 15.0%]
  Average / Strong: 10 games, 5 distinct openings across 5 pairs, 2W/0D/8L, 20.0% [0.0% to 40.0%]
  Average / Expert: 10 games, 5 distinct openings across 5 pairs, 0W/0D/10L, 0.0% [0.0% to 43.4%]
  Good / Strong: 20 games, 10 distinct openings across 10 pairs, 7W/0D/13L, 35.0% [20.0% to 50.0%]
  Good / Expert: 10 games, 5 distinct openings across 5 pairs, 1W/0D/9L, 10.0% [0.0% to 30.0%]
  Strong / Expert: 20 games, 10 distinct openings across 10 pairs, 6W/0D/14L, 30.0% [10.0% to 50.0%]
Check 1, held-out pairs: PASS.
  Novice / Good: n=10, predicted 1.3%, observed 10.0%, difference 8.7 pp, opening-based 95% [0.0% to 30.0%]: PASS
  Novice / Strong: n=10, predicted 0.7%, observed 10.0%, difference 9.3 pp, opening-based 95% [0.0% to 30.0%]: PASS
  Novice / Expert: n=10, predicted 0.3%, observed 10.0%, difference 9.7 pp, opening-based 95% [0.0% to 30.0%]: PASS
  Average / Strong: n=10, predicted 2.7%, observed 20.0%, difference 17.3 pp, opening-based 95% [0.0% to 40.0%]: PASS
  Average / Expert: n=10, predicted 1.2%, observed 0.0%, difference 1.2 pp, opening-based 95% [0.0% to 43.4%]: PASS
  Good / Expert: n=10, predicted 18.7%, observed 10.0%, difference 8.7 pp, opening-based 95% [0.0% to 30.0%]: PASS
Check 2, calibration: FAIL (5/5 buckets populated).
  50.0% to 60.0%: n=10, predicted 55.7%, observed 40.0%: FAIL
  60.0% to 70.0%: n=30, predicted 67.2%, observed 83.3%: FAIL
  70.0% to 80.0%: n=25, predicted 76.5%, observed 76.0%: PASS
  80.0% to 90.0%: n=30, predicted 84.6%, observed 90.0%: PASS
  90.0% to 100.0%: n=45, predicted 95.1%, observed 91.1%: PASS
Check 3, split halves: FAIL (70 and 70 games).
  Novice: 1349.3 / 1404.4, gap 55.2: FAIL
  Average: 1557.2 / 1521.8, gap 35.4: PASS
  Good: 1772.0 / 1927.6, gap 155.6: FAIL
  Strong: 1858.1 / 1991.3, gap 133.1: FAIL
  Expert: 2100.0 / 2100.0, gap 0.0: PASS
```

## R1b cap trials

Each rung used the selected cap on the rung above it. Strong at 500, Good at 120,
and Average at 24 met their targets by point estimate. Their intervals extend
beyond the target bands. The nearest tested Novice cap was 2, tied with 4.
No tested Novice cap reached 850 to 950 Elo in the adjacent trials.

The old 68–69 cliff disappeared with the live Average opponent held fixed.
Cap 68 scored 16/64, and cap 69 scored 15/64, with
32 paired openings per cap. Both were measured on the same opening seeds.

```text
Adjacent cap trials: 3976 paired games, 0 unpaired games and 0 forfeits excluded.
Expert anchor: 2100. First-move term: 35.6.
  Strong target 1800: cap 500 (point estimate).
    500 vs Expert live: 2/12 on 6 openings, 1818.0 Elo [-inf to 2100.0], gap -282.0 [-inf to -0.0], 329.2 mean searches/move
    1500 vs Expert live: 3/12 on 6 openings, 1907.3 Elo [1680.4 to 2040.9], gap -192.7 [-419.6 to -59.1], 907.8 mean searches/move
    3000 vs Expert live: 1/12 on 6 openings, 1680.4 Elo [-inf to 1907.3], gap -419.6 [-inf to -192.7], 1779.3 mean searches/move
    6000 vs Expert live: 4/12 on 6 openings, 1978.4 Elo [1818.0 to 2100.0], gap -121.6 [-282.0 to -0.0], 3211.0 mean searches/move
    12000 vs Expert live: 5/12 on 6 openings, 2040.9 Elo [1907.3 to 2100.0], gap -59.1 [-192.7 to -0.0], 5770.8 mean searches/move
    16000 vs Expert live: 5/12 on 6 openings, 2040.9 Elo [1907.3 to 2100.0], gap -59.1 [-192.7 to -0.0], 7500.8 mean searches/move
  Good target 1500: cap 120 (point estimate).
    50 vs Strong 500: 1/24 on 12 openings, 1270.0 Elo [-inf to 1477.2], gap -548.0 [-inf to -340.8], 48.8 mean searches/move
    120 vs Strong 500: 4/24 on 12 openings, 1536.0 Elo [1270.0 to 1662.3], gap -282.0 [-548.0 to -155.7], 112.8 mean searches/move
    250 vs Strong 500: 11/24 on 12 openings, 1788.7 Elo [1625.3 to 1939.6], gap -29.3 [-192.7 to 121.6], 228.5 mean searches/move
    425 vs Strong 500: 12/24 on 12 openings, 1818.0 Elo [1696.4 to 1939.6], gap -0.0 [-121.6 to 121.6], 409.9 mean searches/move
  Average target 1200: cap 24 (point estimate).
    8 vs Good 120: 7/96 on 48 openings, 1091.2 Elo [936.0 to 1195.2], gap -444.8 [-599.9 to -340.8], 7.9 mean searches/move
    12 vs Good 120: 6/96 on 48 openings, 1062.4 Elo [863.7 to 1178.0], gap -473.6 [-672.3 to -358.0], 11.9 mean searches/move
    16 vs Good 120: 7/96 on 48 openings, 1091.2 Elo [863.7 to 1195.2], gap -444.8 [-672.3 to -340.8], 15.9 mean searches/move
    24 vs Good 120: 15/96 on 48 openings, 1240.5 Elo [1116.4 to 1323.3], gap -295.5 [-419.6 to -212.7], 23.5 mean searches/move
    32 vs Good 120: 16/96 on 48 openings, 1254.0 Elo [1159.3 to 1323.3], gap -282.0 [-376.7 to -212.7], 31.0 mean searches/move
    40 vs Good 120: 17/96 on 48 openings, 1266.8 Elo [1178.0 to 1333.4], gap -269.2 [-358.0 to -202.5], 38.6 mean searches/move
    48 vs Good 120: 23/96 on 48 openings, 1333.4 Elo [1266.8 to 1397.6], gap -202.5 [-269.2 to -138.3], 47.1 mean searches/move
    56 vs Good 120: 33/96 on 48 openings, 1422.5 Elo [1371.4 to 1469.4], gap -113.5 [-164.6 to -66.6], 54.1 mean searches/move
    64 vs Good 120: 16/48 on 24 openings, 1414.4 Elo [1323.3 to 1491.9], gap -121.6 [-212.7 to -44.1], 62.2 mean searches/move
    88 vs Good 120: 19/48 on 24 openings, 1461.8 Elo [1380.3 to 1536.0], gap -74.2 [-155.7 to -0.0], 83.9 mean searches/move
  Novice target 900: no measured cap within 50, closest cap 2.
    1 vs Average 24: 19/64 on 32 openings, 1089.3 Elo [1017.3 to 1162.5], gap -151.3 [-223.2 to -78.0], 1.0 mean searches/move
    2 vs Average 24: 17/64 on 32 openings, 1062.2 Elo [965.0 to 1139.1], gap -178.4 [-275.5 to -101.4], 2.0 mean searches/move
    3 vs Average 24: 19/64 on 32 openings, 1089.3 Elo [1017.3 to 1162.5], gap -151.3 [-223.2 to -78.0], 3.0 mean searches/move
    4 vs Average 24: 17/64 on 32 openings, 1062.2 Elo [965.0 to 1139.1], gap -178.4 [-275.5 to -101.4], 4.0 mean searches/move
    5 vs Average 24: 18/64 on 32 openings, 1075.9 Elo [983.5 to 1139.1], gap -164.6 [-257.0 to -101.4], 4.9 mean searches/move
    6 vs Average 24: 21/64 on 32 openings, 1114.8 Elo [1047.9 to 1173.9], gap -125.8 [-192.7 to -66.6], 5.8 mean searches/move
    7 vs Average 24: 21/64 on 32 openings, 1114.8 Elo [1047.9 to 1173.9], gap -125.8 [-192.7 to -66.6], 6.7 mean searches/move
    8 vs Average 24: 26/64 on 32 openings, 1173.9 Elo [1127.1 to 1218.6], gap -66.6 [-113.5 to -22.0], 7.7 mean searches/move
    9 vs Average 24: 25/64 on 32 openings, 1162.5 Elo [1102.2 to 1207.5], gap -78.0 [-138.3 to -33.0], 8.7 mean searches/move
    10 vs Average 24: 26/64 on 32 openings, 1173.9 Elo [1114.8 to 1218.6], gap -66.6 [-125.8 to -22.0], 9.6 mean searches/move
    11 vs Average 24: 28/64 on 32 openings, 1196.4 Elo [1150.9 to 1229.5], gap -44.1 [-89.7 to -11.0], 10.5 mean searches/move
    12 vs Average 24: 27/64 on 32 openings, 1185.2 Elo [1139.1 to 1229.5], gap -55.3 [-101.4 to -11.0], 11.5 mean searches/move
    13 vs Average 24: 28/64 on 32 openings, 1196.4 Elo [1150.9 to 1229.5], gap -44.1 [-89.7 to -11.0], 12.5 mean searches/move
    14 vs Average 24: 29/64 on 32 openings, 1207.5 Elo [1162.5 to 1240.5], gap -33.0 [-78.0 to -0.0], 13.3 mean searches/move
    15 vs Average 24: 31/64 on 32 openings, 1229.5 Elo [1196.4 to 1262.5], gap -11.0 [-44.1 to 22.0], 14.2 mean searches/move
    16 vs Average 24: 31/64 on 32 openings, 1229.5 Elo [1185.2 to 1262.5], gap -11.0 [-55.3 to 22.0], 15.2 mean searches/move
    17 vs Average 24: 29/64 on 32 openings, 1207.5 Elo [1162.5 to 1240.5], gap -33.0 [-78.0 to -0.0], 16.1 mean searches/move
    18 vs Average 24: 30/64 on 32 openings, 1218.6 Elo [1185.2 to 1240.5], gap -22.0 [-55.3 to -0.0], 17.1 mean searches/move
    19 vs Average 24: 31/64 on 32 openings, 1229.5 Elo [1185.2 to 1273.5], gap -11.0 [-55.3 to 33.0], 17.9 mean searches/move
    20 vs Average 24: 30/64 on 32 openings, 1218.6 Elo [1185.2 to 1240.5], gap -22.0 [-55.3 to -0.0], 19.0 mean searches/move
    21 vs Average 24: 31/64 on 32 openings, 1229.5 Elo [1185.2 to 1262.5], gap -11.0 [-55.3 to 22.0], 19.9 mean searches/move
    22 vs Average 24: 31/64 on 32 openings, 1229.5 Elo [1207.5 to 1240.5], gap -11.0 [-33.0 to -0.0], 20.8 mean searches/move
    23 vs Average 24: 32/64 on 32 openings, 1240.5 Elo [1207.5 to 1273.5], gap -0.0 [-33.0 to 33.0], 21.7 mean searches/move
    24 vs Average 24: 31/64 on 32 openings, 1229.5 Elo [1207.5 to 1240.5], gap -11.0 [-33.0 to -0.0], 22.6 mean searches/move
    32 vs Average 24: 35/64 on 32 openings, 1273.5 Elo [1240.5 to 1307.1], gap 33.0 [-0.0 to 66.6], 30.1 mean searches/move
    48 vs Average 24: 43/64 on 32 openings, 1366.3 Elo [1307.1 to 1433.2], gap 125.8 [66.6 to 192.7], 44.6 mean searches/move
    60 vs Average 24: 46/64 on 32 openings, 1405.1 Elo [1342.0 to 1497.5], gap 164.6 [101.4 to 257.0], 55.3 mean searches/move
    64 vs Average 24: 47/64 on 32 openings, 1418.9 Elo [1354.0 to 1497.5], gap 178.4 [113.5 to 257.0], 59.3 mean searches/move
    65 vs Average 24: 48/64 on 32 openings, 1433.2 Elo [1366.3 to 1536.0], gap 192.7 [125.8 to 295.5], 59.8 mean searches/move
    66 vs Average 24: 46/64 on 32 openings, 1405.1 Elo [1342.0 to 1497.5], gap 164.6 [101.4 to 257.0], 60.7 mean searches/move
    67 vs Average 24: 47/64 on 32 openings, 1418.9 Elo [1354.0 to 1516.1], gap 178.4 [113.5 to 275.5], 61.7 mean searches/move
    68 vs Average live: 16/64 on 32 openings, n/a Elo [n/a], gap -192.7 [-295.5 to -113.5], 64.9 mean searches/move
    68 vs Average 24: 48/64 on 32 openings, 1433.2 Elo [1366.3 to 1536.0], gap 192.7 [125.8 to 295.5], 62.6 mean searches/move
    69 vs Average live: 15/64 on 32 openings, n/a Elo [n/a], gap -207.6 [-317.1 to -125.8], 67.5 mean searches/move
    69 vs Average 24: 45/64 on 32 openings, 1391.8 Elo [1318.6 to 1480.1], gap 151.3 [78.0 to 239.6], 63.6 mean searches/move
    70 vs Average 24: 47/64 on 32 openings, 1418.9 Elo [1354.0 to 1516.1], gap 178.4 [113.5 to 275.5], 64.4 mean searches/move
    71 vs Average 24: 48/64 on 32 openings, 1433.2 Elo [1366.3 to 1536.0], gap 192.7 [125.8 to 295.5], 65.1 mean searches/move
    72 vs Average 24: 47/64 on 32 openings, 1418.9 Elo [1354.0 to 1516.1], gap 178.4 [113.5 to 275.5], 66.6 mean searches/move
    80 vs Average 24: 47/64 on 32 openings, 1418.9 Elo [1342.0 to 1516.1], gap 178.4 [101.4 to 275.5], 74.0 mean searches/move
    88 vs Average 24: 51/64 on 32 openings, 1480.1 Elo [1405.1 to 1607.7], gap 239.6 [164.6 to 367.1], 80.1 mean searches/move
    96 vs Average 24: 48/64 on 32 openings, 1433.2 Elo [1366.3 to 1536.0], gap 192.7 [125.8 to 295.5], 88.6 mean searches/move
    100 vs Average 24: 48/64 on 32 openings, 1433.2 Elo [1366.3 to 1536.0], gap 192.7 [125.8 to 295.5], 92.3 mean searches/move
    120 vs Average 24: 50/64 on 32 openings, 1463.7 Elo [1391.8 to 1581.3], gap 223.2 [151.3 to 340.8], 109.5 mean searches/move
    140 vs Average 24: 51/64 on 32 openings, 1480.1 Elo [1405.1 to 1607.7], gap 239.6 [164.6 to 367.1], 127.0 mean searches/move
    160 vs Average 24: 52/64 on 32 openings, 1497.5 Elo [1418.9 to 1607.7], gap 257.0 [178.4 to 367.1], 146.4 mean searches/move
    200 vs Average 24: 51/64 on 32 openings, 1480.1 Elo [1391.8 to 1607.7], gap 239.6 [151.3 to 367.1], 183.0 mean searches/move
```

## R1b full round robin with candidate caps

The refit uses Strong 500, Good 120, Average 24 and Novice 2. Novice 2 is
an exploratory fallback because the cap trials found no candidate within
50 Elo of 900. The seeded opening series is independent of the baseline
and cap trials.

The refit point estimates miss the 50-Elo bands for Strong, Good, Average, Novice.
Strong scored 9/32 against Expert in the refit, compared
with 2/12 in the cap screening.
The refit has not reached the 40-Elo precision requirement.

```text
Round robin: 224 games on 112 opening pairs, 0 unpaired games and 0 forfeits excluded.
95% bootstrap intervals, +/-40 Elo: FAIL.
0/2000 bootstrap fits had no finite solution.
  Novice: 1479.5 [1265.2 to 1619.7]
  Average: 1535.4 [1324.7 to 1675.9]
  Good: 1810.2 [1630.4 to 1941.9]
  Strong: 1947.3 [1818.8 to 2041.9]
  Expert: 2100.0 [2100.0 to 2100.0]
  First-move bonus: -21.1 [-92.5 to 36.3]
Observed pairs (score for the first named level):
  Novice / Average: 32 games, 16 distinct openings across 16 pairs, 14W/0D/18L, 43.8% [34.4% to 50.0%]
  Novice / Good: 16 games, 8 distinct openings across 8 pairs, 2W/0D/14L, 12.5% [0.0% to 31.3%]
  Novice / Strong: 16 games, 8 distinct openings across 8 pairs, 0W/0D/16L, 0.0% [0.0% to 32.4%]
  Novice / Expert: 16 games, 8 distinct openings across 8 pairs, 1W/0D/15L, 6.3% [0.0% to 18.8%]
  Average / Good: 32 games, 16 distinct openings across 16 pairs, 7W/0D/25L, 21.9% [9.4% to 34.4%]
  Average / Strong: 16 games, 8 distinct openings across 8 pairs, 0W/0D/16L, 0.0% [0.0% to 32.4%]
  Average / Expert: 16 games, 8 distinct openings across 8 pairs, 1W/0D/15L, 6.3% [0.0% to 18.8%]
  Good / Strong: 32 games, 16 distinct openings across 16 pairs, 12W/0D/20L, 37.5% [18.8% to 56.3%]
  Good / Expert: 16 games, 8 distinct openings across 8 pairs, 2W/0D/14L, 12.5% [0.0% to 37.5%]
  Strong / Expert: 32 games, 16 distinct openings across 16 pairs, 9W/0D/23L, 28.1% [15.6% to 40.6%]
Check 1, held-out pairs: PASS.
  Novice / Good: n=16, predicted 17.9%, observed 12.5%, difference 5.4 pp, opening-based 95% [0.0% to 31.3%]: PASS
  Novice / Strong: n=16, predicted 11.5%, observed 0.0%, difference 11.5 pp, opening-based 95% [0.0% to 32.4%]: PASS
  Novice / Expert: n=16, predicted 4.8%, observed 6.3%, difference 1.5 pp, opening-based 95% [0.0% to 18.8%]: PASS
  Average / Strong: n=16, predicted 14.3%, observed 0.0%, difference 14.3 pp, opening-based 95% [0.0% to 32.4%]: PASS
  Average / Expert: n=16, predicted 6.1%, observed 6.3%, difference 0.2 pp, opening-based 95% [0.0% to 18.8%]: PASS
  Good / Expert: n=16, predicted 19.0%, observed 12.5%, difference 6.5 pp, opening-based 95% [0.0% to 37.5%]: PASS
Check 2, calibration: FAIL (5/5 buckets populated).
  50.0% to 60.0%: n=16, predicted 55.0%, observed 37.5%: FAIL
  60.0% to 70.0%: n=48, predicted 65.0%, observed 68.8%: PASS
  70.0% to 80.0%: n=32, predicted 72.2%, observed 68.8%: FAIL
  80.0% to 90.0%: n=64, predicted 84.2%, observed 82.8%: PASS
  90.0% to 100.0%: n=64, predicted 94.6%, observed 96.9%: PASS
Check 3, split halves: FAIL (112 and 112 games).
  Novice: 1209.2 / 1633.6, gap 424.4: FAIL
  Average: 1294.8 / 1670.0, gap 375.3: FAIL
  Good: 1677.1 / 1887.7, gap 210.7: FAIL
  Strong: 1844.4 / 2012.8, gap 168.4: FAIL
  Expert: 2100.0 / 2100.0, gap 0.0: PASS
```
