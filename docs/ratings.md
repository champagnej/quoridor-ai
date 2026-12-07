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

Novice won 12 of 44 games against Average across 22 distinct openings.
Average scored higher in the new sample. Novice won 71 of 98 in the old sample.

```text
Round robin: 308 games on 154 opening pairs, 7 unpaired games and 0 forfeits excluded.
95% bootstrap intervals, +/-40 Elo: FAIL.
0/2000 bootstrap fits had no finite solution.
  Novice: 1596.7 [1432.7 to 1710.4]
  Average: 1727.8 [1594.3 to 1828.5]
  Good: 1948.8 [1848.1 to 2039.4]
  Strong: 1984.8 [1883.4 to 2070.1]
  Expert: 2100.0 [2100.0 to 2100.0]
  First-move bonus: 26.2 [-17.2 to 73.6]
Observed pairs (score for the first named level):
  Novice / Average: 44 games, 22 distinct openings across 22 pairs, 12W/0D/32L, 27.3% [13.6% to 40.9%]
  Novice / Good: 22 games, 11 distinct openings across 11 pairs, 1W/0D/21L, 4.5% [0.0% to 13.6%]
  Novice / Strong: 22 games, 11 distinct openings across 11 pairs, 4W/0D/18L, 18.2% [4.5% to 31.8%]
  Novice / Expert: 22 games, 11 distinct openings across 11 pairs, 3W/0D/19L, 13.6% [0.0% to 27.3%]
  Average / Good: 44 games, 22 distinct openings across 22 pairs, 8W/0D/36L, 18.2% [9.1% to 27.3%]
  Average / Strong: 22 games, 11 distinct openings across 11 pairs, 4W/0D/18L, 18.2% [4.5% to 31.8%]
  Average / Expert: 22 games, 11 distinct openings across 11 pairs, 2W/0D/20L, 9.1% [0.0% to 27.3%]
  Good / Strong: 44 games, 22 distinct openings across 22 pairs, 19W/0D/25L, 43.2% [29.5% to 56.8%]
  Good / Expert: 22 games, 11 distinct openings across 11 pairs, 4W/0D/18L, 18.2% [4.5% to 31.8%]
  Strong / Expert: 44 games, 22 distinct openings across 22 pairs, 15W/2D/27L, 36.4% [21.6% to 51.1%]
Check 1, held-out pairs: PASS.
  Novice / Good: n=22, predicted 7.7%, observed 4.5%, difference 3.1 pp, opening-based 95% [0.0% to 13.6%]: PASS
  Novice / Strong: n=22, predicted 6.0%, observed 18.2%, difference 12.2 pp, opening-based 95% [4.5% to 31.8%]: PASS
  Novice / Expert: n=22, predicted 3.5%, observed 13.6%, difference 10.1 pp, opening-based 95% [0.0% to 27.3%]: PASS
  Average / Strong: n=22, predicted 14.4%, observed 18.2%, difference 3.7 pp, opening-based 95% [4.5% to 31.8%]: PASS
  Average / Expert: n=22, predicted 8.8%, observed 9.1%, difference 0.3 pp, opening-based 95% [0.0% to 27.3%]: PASS
  Good / Expert: n=22, predicted 30.3%, observed 18.2%, difference 12.1 pp, opening-based 95% [4.5% to 31.8%]: PASS
Check 2, calibration: FAIL (5/5 buckets populated).
  50.0% to 60.0%: n=44, predicted 55.1%, observed 56.8%: PASS
  60.0% to 70.0%: n=77, predicted 65.7%, observed 68.8%: PASS
  70.0% to 80.0%: n=66, predicted 74.3%, observed 80.3%: FAIL
  80.0% to 90.0%: n=77, predicted 85.5%, observed 84.4%: PASS
  90.0% to 100.0%: n=44, predicted 93.0%, observed 88.6%: FAIL
Check 3, split halves: FAIL (154 and 154 games).
  Novice: 1542.3 / 1613.6, gap 71.3: FAIL
  Average: 1653.7 / 1770.0, gap 116.3: FAIL
  Good: 1862.4 / 2016.5, gap 154.1: FAIL
  Strong: 1861.7 / 2092.4, gap 230.7: FAIL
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
Expert anchor: 2100. First-move term: 26.2.
  Strong target 1800: cap 500 (point estimate).
    500 vs Expert live: 2/12 on 6 openings, 1819.1 Elo [-inf to 2100.0], gap -280.9 [-inf to -0.0], 329.2 mean searches/move
    1500 vs Expert live: 3/12 on 6 openings, 1908.2 Elo [1681.8 to 2041.2], gap -191.8 [-418.2 to -58.8], 907.8 mean searches/move
    3000 vs Expert live: 1/12 on 6 openings, 1681.8 Elo [-inf to 1908.2], gap -418.2 [-inf to -191.8], 1779.3 mean searches/move
    6000 vs Expert live: 4/12 on 6 openings, 1978.9 Elo [1819.1 to 2100.0], gap -121.1 [-280.9 to -0.0], 3211.0 mean searches/move
    12000 vs Expert live: 5/12 on 6 openings, 2041.2 Elo [1908.2 to 2100.0], gap -58.8 [-191.8 to -0.0], 5770.8 mean searches/move
    16000 vs Expert live: 5/12 on 6 openings, 2041.2 Elo [1908.2 to 2100.0], gap -58.8 [-191.8 to -0.0], 7500.8 mean searches/move
  Good target 1500: cap 120 (point estimate).
    50 vs Strong 500: 1/24 on 12 openings, 1272.6 Elo [-inf to 1479.6], gap -546.5 [-inf to -339.5], 48.8 mean searches/move
    120 vs Strong 500: 4/24 on 12 openings, 1538.2 Elo [1272.6 to 1664.1], gap -280.9 [-546.5 to -155.0], 112.8 mean searches/move
    250 vs Strong 500: 11/24 on 12 openings, 1789.9 Elo [1627.3 to 1940.2], gap -29.2 [-191.8 to 121.1], 228.5 mean searches/move
    425 vs Strong 500: 12/24 on 12 openings, 1819.1 Elo [1698.0 to 1940.2], gap -0.0 [-121.1 to 121.1], 409.9 mean searches/move
  Average target 1200: cap 24 (point estimate).
    8 vs Good 120: 7/96 on 48 openings, 1094.8 Elo [939.8 to 1198.7], gap -443.4 [-598.4 to -339.5], 7.9 mean searches/move
    12 vs Good 120: 6/96 on 48 openings, 1066.0 Elo [867.5 to 1181.5], gap -472.2 [-670.7 to -356.7], 11.9 mean searches/move
    16 vs Good 120: 7/96 on 48 openings, 1094.8 Elo [867.5 to 1198.7], gap -443.4 [-670.7 to -339.5], 15.9 mean searches/move
    24 vs Good 120: 15/96 on 48 openings, 1243.9 Elo [1120.0 to 1326.4], gap -294.3 [-418.2 to -211.8], 23.5 mean searches/move
    32 vs Good 120: 16/96 on 48 openings, 1257.3 Elo [1162.8 to 1326.4], gap -280.9 [-375.4 to -211.8], 31.0 mean searches/move
    40 vs Good 120: 17/96 on 48 openings, 1270.0 Elo [1181.5 to 1336.5], gap -268.1 [-356.7 to -201.7], 38.6 mean searches/move
    48 vs Good 120: 23/96 on 48 openings, 1336.5 Elo [1270.0 to 1400.5], gap -201.7 [-268.1 to -137.7], 47.1 mean searches/move
    56 vs Good 120: 33/96 on 48 openings, 1425.2 Elo [1374.3 to 1471.9], gap -112.9 [-163.9 to -66.3], 54.1 mean searches/move
    64 vs Good 120: 16/48 on 24 openings, 1417.1 Elo [1326.4 to 1494.3], gap -121.1 [-211.8 to -43.9], 62.2 mean searches/move
    88 vs Good 120: 19/48 on 24 openings, 1464.3 Elo [1383.2 to 1538.2], gap -73.9 [-155.0 to -0.0], 83.9 mean searches/move
  Novice target 900: no measured cap within 50, closest cap 2.
    1 vs Average 24: 19/64 on 32 openings, 1093.3 Elo [1021.6 to 1166.2], gap -150.6 [-222.2 to -77.7], 1.0 mean searches/move
    2 vs Average 24: 17/64 on 32 openings, 1066.3 Elo [969.4 to 1142.9], gap -177.6 [-274.4 to -101.0], 2.0 mean searches/move
    3 vs Average 24: 19/64 on 32 openings, 1093.3 Elo [1021.6 to 1166.2], gap -150.6 [-222.2 to -77.7], 3.0 mean searches/move
    4 vs Average 24: 17/64 on 32 openings, 1066.3 Elo [969.4 to 1142.9], gap -177.6 [-274.4 to -101.0], 4.0 mean searches/move
    5 vs Average 24: 18/64 on 32 openings, 1080.0 Elo [987.9 to 1142.9], gap -163.9 [-256.0 to -101.0], 4.9 mean searches/move
    6 vs Average 24: 21/64 on 32 openings, 1118.7 Elo [1052.0 to 1177.6], gap -125.2 [-191.8 to -66.3], 5.8 mean searches/move
    7 vs Average 24: 21/64 on 32 openings, 1118.7 Elo [1052.0 to 1177.6], gap -125.2 [-191.8 to -66.3], 6.7 mean searches/move
    8 vs Average 24: 26/64 on 32 openings, 1177.6 Elo [1130.9 to 1222.0], gap -66.3 [-112.9 to -21.9], 7.7 mean searches/move
    9 vs Average 24: 25/64 on 32 openings, 1166.2 Elo [1106.2 to 1211.0], gap -77.7 [-137.7 to -32.9], 8.7 mean searches/move
    10 vs Average 24: 26/64 on 32 openings, 1177.6 Elo [1118.7 to 1222.0], gap -66.3 [-125.2 to -21.9], 9.6 mean searches/move
    11 vs Average 24: 28/64 on 32 openings, 1200.0 Elo [1154.6 to 1233.0], gap -43.9 [-89.2 to -10.9], 10.5 mean searches/move
    12 vs Average 24: 27/64 on 32 openings, 1188.8 Elo [1142.9 to 1233.0], gap -55.0 [-101.0 to -10.9], 11.5 mean searches/move
    13 vs Average 24: 28/64 on 32 openings, 1200.0 Elo [1154.6 to 1233.0], gap -43.9 [-89.2 to -10.9], 12.5 mean searches/move
    14 vs Average 24: 29/64 on 32 openings, 1211.0 Elo [1166.2 to 1243.9], gap -32.9 [-77.7 to -0.0], 13.3 mean searches/move
    15 vs Average 24: 31/64 on 32 openings, 1233.0 Elo [1200.0 to 1265.7], gap -10.9 [-43.9 to 21.9], 14.2 mean searches/move
    16 vs Average 24: 31/64 on 32 openings, 1233.0 Elo [1188.8 to 1265.7], gap -10.9 [-55.0 to 21.9], 15.2 mean searches/move
    17 vs Average 24: 29/64 on 32 openings, 1211.0 Elo [1166.2 to 1243.9], gap -32.9 [-77.7 to -0.0], 16.1 mean searches/move
    18 vs Average 24: 30/64 on 32 openings, 1222.0 Elo [1188.8 to 1243.9], gap -21.9 [-55.0 to -0.0], 17.1 mean searches/move
    19 vs Average 24: 31/64 on 32 openings, 1233.0 Elo [1188.8 to 1276.7], gap -10.9 [-55.0 to 32.9], 17.9 mean searches/move
    20 vs Average 24: 30/64 on 32 openings, 1222.0 Elo [1188.8 to 1243.9], gap -21.9 [-55.0 to -0.0], 19.0 mean searches/move
    21 vs Average 24: 31/64 on 32 openings, 1233.0 Elo [1188.8 to 1265.7], gap -10.9 [-55.0 to 21.9], 19.9 mean searches/move
    22 vs Average 24: 31/64 on 32 openings, 1233.0 Elo [1211.0 to 1243.9], gap -10.9 [-32.9 to -0.0], 20.8 mean searches/move
    23 vs Average 24: 32/64 on 32 openings, 1243.9 Elo [1211.0 to 1276.7], gap -0.0 [-32.9 to 32.9], 21.7 mean searches/move
    24 vs Average 24: 31/64 on 32 openings, 1233.0 Elo [1211.0 to 1243.9], gap -10.9 [-32.9 to -0.0], 22.6 mean searches/move
    32 vs Average 24: 35/64 on 32 openings, 1276.7 Elo [1243.9 to 1310.2], gap 32.9 [-0.0 to 66.3], 30.1 mean searches/move
    48 vs Average 24: 43/64 on 32 openings, 1369.1 Elo [1310.2 to 1435.7], gap 125.2 [66.3 to 191.8], 44.6 mean searches/move
    60 vs Average 24: 46/64 on 32 openings, 1407.7 Elo [1344.9 to 1499.8], gap 163.9 [101.0 to 256.0], 55.3 mean searches/move
    64 vs Average 24: 47/64 on 32 openings, 1421.5 Elo [1356.8 to 1499.8], gap 177.6 [112.9 to 256.0], 59.3 mean searches/move
    65 vs Average 24: 48/64 on 32 openings, 1435.7 Elo [1369.1 to 1538.2], gap 191.8 [125.2 to 294.3], 59.8 mean searches/move
    66 vs Average 24: 46/64 on 32 openings, 1407.7 Elo [1344.9 to 1499.8], gap 163.9 [101.0 to 256.0], 60.7 mean searches/move
    67 vs Average 24: 47/64 on 32 openings, 1421.5 Elo [1356.8 to 1518.3], gap 177.6 [112.9 to 274.4], 61.7 mean searches/move
    68 vs Average live: 16/64 on 32 openings, n/a Elo [n/a], gap -191.8 [-294.3 to -112.9], 64.9 mean searches/move
    68 vs Average 24: 48/64 on 32 openings, 1435.7 Elo [1369.1 to 1538.2], gap 191.8 [125.2 to 294.3], 62.6 mean searches/move
    69 vs Average live: 15/64 on 32 openings, n/a Elo [n/a], gap -206.7 [-315.9 to -125.2], 67.5 mean searches/move
    69 vs Average 24: 45/64 on 32 openings, 1394.5 Elo [1321.6 to 1482.5], gap 150.6 [77.7 to 238.6], 63.6 mean searches/move
    70 vs Average 24: 47/64 on 32 openings, 1421.5 Elo [1356.8 to 1518.3], gap 177.6 [112.9 to 274.4], 64.4 mean searches/move
    71 vs Average 24: 48/64 on 32 openings, 1435.7 Elo [1369.1 to 1538.2], gap 191.8 [125.2 to 294.3], 65.1 mean searches/move
    72 vs Average 24: 47/64 on 32 openings, 1421.5 Elo [1356.8 to 1518.3], gap 177.6 [112.9 to 274.4], 66.6 mean searches/move
    80 vs Average 24: 47/64 on 32 openings, 1421.5 Elo [1344.9 to 1518.3], gap 177.6 [101.0 to 274.4], 74.0 mean searches/move
    88 vs Average 24: 51/64 on 32 openings, 1482.5 Elo [1407.7 to 1609.7], gap 238.6 [163.9 to 365.9], 80.1 mean searches/move
    96 vs Average 24: 48/64 on 32 openings, 1435.7 Elo [1369.1 to 1538.2], gap 191.8 [125.2 to 294.3], 88.6 mean searches/move
    100 vs Average 24: 48/64 on 32 openings, 1435.7 Elo [1369.1 to 1538.2], gap 191.8 [125.2 to 294.3], 92.3 mean searches/move
    120 vs Average 24: 50/64 on 32 openings, 1466.1 Elo [1394.5 to 1583.4], gap 222.2 [150.6 to 339.5], 109.5 mean searches/move
    140 vs Average 24: 51/64 on 32 openings, 1482.5 Elo [1407.7 to 1609.7], gap 238.6 [163.9 to 365.9], 127.0 mean searches/move
    160 vs Average 24: 52/64 on 32 openings, 1499.8 Elo [1421.5 to 1609.7], gap 256.0 [177.6 to 365.9], 146.4 mean searches/move
    200 vs Average 24: 51/64 on 32 openings, 1482.5 Elo [1394.5 to 1609.7], gap 238.6 [150.6 to 365.9], 183.0 mean searches/move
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
