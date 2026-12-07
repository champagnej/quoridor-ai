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

Novice won 105 of 316 games against Average across 158 distinct openings.
Average scored higher in the new sample. Novice won 71 of 98 in the old sample.
The fitted Expert-to-Strong gap is 145 Elo at live caps and 153 Elo in the candidate refit.
The measured gaps are both smaller than the 300-Elo goal for a single rung.

```text
Round robin: 2210 games on 1105 opening pairs, 1 unpaired games and 0 forfeits excluded.
95% bootstrap intervals, +/-40 Elo: FAIL.
0/2000 bootstrap fits had no finite solution.
  Novice: 1579.3 [1529.4 to 1623.0]
  Average: 1703.6 [1658.7 to 1743.3]
  Good: 1924.3 [1889.6 to 1957.8]
  Strong: 1954.5 [1922.7 to 1985.2]
  Expert: 2100.0 [2100.0 to 2100.0]
  First-move bonus: 19.2 [0.7 to 37.5]
Observed pairs (score for the first named level):
  Novice / Average: 316 games, 158 distinct openings across 158 pairs, 105W/0D/211L, 33.2% [28.5% to 38.3%]
  Novice / Good: 158 games, 79 distinct openings across 79 pairs, 12W/0D/146L, 7.6% [3.8% to 12.0%]
  Novice / Strong: 158 games, 79 distinct openings across 79 pairs, 16W/0D/142L, 10.1% [5.7% to 15.2%]
  Novice / Expert: 158 games, 79 distinct openings across 79 pairs, 14W/0D/144L, 8.9% [5.1% to 13.3%]
  Average / Good: 316 games, 158 distinct openings across 158 pairs, 65W/0D/251L, 20.6% [16.1% to 25.0%]
  Average / Strong: 158 games, 79 distinct openings across 79 pairs, 36W/0D/122L, 22.8% [17.1% to 29.1%]
  Average / Expert: 158 games, 79 distinct openings across 79 pairs, 14W/1D/143L, 9.2% [4.7% to 13.6%]
  Good / Strong: 316 games, 158 distinct openings across 158 pairs, 138W/0D/178L, 43.7% [38.6% to 48.7%]
  Good / Expert: 158 games, 79 distinct openings across 79 pairs, 37W/0D/121L, 23.4% [17.1% to 29.7%]
  Strong / Expert: 314 games, 157 distinct openings across 157 pairs, 92W/4D/218L, 29.9% [25.3% to 34.7%]
Check 1, held-out pairs: FAIL.
  Novice / Good: n=158, predicted 11.4%, observed 7.6%, difference 3.8 pp, opening-based 95% [3.8% to 12.0%]: PASS
  Novice / Strong: n=158, predicted 9.1%, observed 10.1%, difference 1.1 pp, opening-based 95% [5.7% to 15.2%]: PASS
  Novice / Expert: n=158, predicted 4.1%, observed 8.9%, difference 4.8 pp, opening-based 95% [5.1% to 13.3%]: PASS
  Average / Strong: n=158, predicted 16.7%, observed 22.8%, difference 6.1 pp, opening-based 95% [17.1% to 29.1%]: FAIL
  Average / Expert: n=158, predicted 7.9%, observed 9.2%, difference 1.3 pp, opening-based 95% [4.7% to 13.6%]: PASS
  Good / Expert: n=158, predicted 24.9%, observed 23.4%, difference 1.5 pp, opening-based 95% [17.1% to 29.7%]: PASS
Check 2, calibration: PASS (5/5 buckets populated).
  50.0% to 60.0%: n=316, predicted 54.3%, observed 56.3%: PASS
  60.0% to 70.0%: n=473, predicted 67.2%, observed 67.0%: PASS
  70.0% to 80.0%: n=710, predicted 75.8%, observed 77.2%: PASS
  80.0% to 90.0%: n=395, predicted 87.3%, observed 87.7%: PASS
  90.0% to 100.0%: n=316, predicted 93.2%, observed 91.5%: PASS
Check 3, split halves: FAIL (1106 and 1104 games).
  Novice: 1626.3 / 1527.1, gap 99.3: FAIL
  Average: 1726.4 / 1677.8, gap 48.6: FAIL
  Good: 1946.6 / 1899.8, gap 46.8: FAIL
  Strong: 1972.9 / 1934.3, gap 38.6: PASS
  Expert: 2100.0 / 2100.0, gap 0.0: PASS
```

## R1b cap trials

Each rung used the candidate cap on the rung above it. Strong at 500, Good
at 120, and Average at 24 reached their target bands by point estimate in
adjacent play. Their conditional intervals extend beyond those bands, and
the full refit missed all four target bands by point estimate. Novice caps
2 and 4 tied for closest to 900. No tested Novice cap reached 850 to 950.

With live Average fixed, Novice scored 16/64 at cap 68 and 15/64 at cap 69.
Both caps used the same 32 paired openings. The old 0/64 to 64/64 jump
disappeared.

```text
Adjacent cap trials: 3976 paired games, 0 unpaired games and 0 forfeits excluded.
Expert anchor: 2100. First-move term: 19.2.
  Strong target 1800: cap 500 (point estimate).
    500 vs Expert live: 2/12 on 6 openings, 1819.7 Elo [-inf to 2100.0], gap -280.3 [-inf to -0.0], 329.2 mean searches/move
    1500 vs Expert live: 3/12 on 6 openings, 1908.6 Elo [1682.6 to 2041.4], gap -191.4 [-417.4 to -58.6], 907.8 mean searches/move
    3000 vs Expert live: 1/12 on 6 openings, 1682.6 Elo [-inf to 1908.6], gap -417.4 [-inf to -191.4], 1779.3 mean searches/move
    6000 vs Expert live: 4/12 on 6 openings, 1979.2 Elo [1819.7 to 2100.0], gap -120.8 [-280.3 to -0.0], 3211.0 mean searches/move
    12000 vs Expert live: 5/12 on 6 openings, 2041.4 Elo [1908.6 to 2100.0], gap -58.6 [-191.4 to -0.0], 5770.8 mean searches/move
    16000 vs Expert live: 5/12 on 6 openings, 2041.4 Elo [1908.6 to 2100.0], gap -58.6 [-191.4 to -0.0], 7500.8 mean searches/move
  Good target 1500: cap 120 (point estimate).
    50 vs Strong 500: 1/24 on 12 openings, 1274.0 Elo [-inf to 1480.9], gap -545.7 [-inf to -338.8], 48.8 mean searches/move
    120 vs Strong 500: 4/24 on 12 openings, 1539.4 Elo [1274.0 to 1665.1], gap -280.3 [-545.7 to -154.6], 112.8 mean searches/move
    250 vs Strong 500: 11/24 on 12 openings, 1790.6 Elo [1628.3 to 1940.5], gap -29.1 [-191.4 to 120.8], 228.5 mean searches/move
    425 vs Strong 500: 12/24 on 12 openings, 1819.7 Elo [1698.9 to 1940.5], gap -0.0 [-120.8 to 120.8], 409.9 mean searches/move
  Average target 1200: cap 24 (point estimate).
    8 vs Good 120: 7/96 on 48 openings, 1096.8 Elo [941.9 to 1200.6], gap -442.6 [-597.5 to -338.8], 7.9 mean searches/move
    12 vs Good 120: 6/96 on 48 openings, 1068.0 Elo [869.6 to 1183.4], gap -471.4 [-669.9 to -356.0], 11.9 mean searches/move
    16 vs Good 120: 7/96 on 48 openings, 1096.8 Elo [869.6 to 1200.6], gap -442.6 [-669.9 to -338.8], 15.9 mean searches/move
    24 vs Good 120: 15/96 on 48 openings, 1245.7 Elo [1122.0 to 1328.1], gap -293.7 [-417.4 to -211.3], 23.5 mean searches/move
    32 vs Good 120: 16/96 on 48 openings, 1259.1 Elo [1164.8 to 1328.1], gap -280.3 [-374.6 to -211.3], 31.0 mean searches/move
    40 vs Good 120: 17/96 on 48 openings, 1271.9 Elo [1183.4 to 1338.2], gap -267.6 [-356.0 to -201.2], 38.6 mean searches/move
    48 vs Good 120: 23/96 on 48 openings, 1338.2 Elo [1271.9 to 1402.0], gap -201.2 [-267.6 to -137.4], 47.1 mean searches/move
    56 vs Good 120: 33/96 on 48 openings, 1426.7 Elo [1376.0 to 1473.3], gap -112.7 [-163.5 to -66.1], 54.1 mean searches/move
    64 vs Good 120: 16/48 on 24 openings, 1418.6 Elo [1328.1 to 1495.6], gap -120.8 [-211.3 to -43.8], 62.2 mean searches/move
    88 vs Good 120: 19/48 on 24 openings, 1465.7 Elo [1384.8 to 1539.4], gap -73.7 [-154.6 to -0.0], 83.9 mean searches/move
  Novice target 900: no measured cap within 50, closest cap 2.
    1 vs Average 24: 19/64 on 32 openings, 1095.5 Elo [1024.0 to 1168.2], gap -150.2 [-221.7 to -77.5], 1.0 mean searches/move
    2 vs Average 24: 17/64 on 32 openings, 1068.6 Elo [971.9 to 1145.0], gap -177.2 [-273.8 to -100.7], 2.0 mean searches/move
    3 vs Average 24: 19/64 on 32 openings, 1095.5 Elo [1024.0 to 1168.2], gap -150.2 [-221.7 to -77.5], 3.0 mean searches/move
    4 vs Average 24: 17/64 on 32 openings, 1068.6 Elo [971.9 to 1145.0], gap -177.2 [-273.8 to -100.7], 4.0 mean searches/move
    5 vs Average 24: 18/64 on 32 openings, 1082.3 Elo [990.3 to 1145.0], gap -163.5 [-255.4 to -100.7], 4.9 mean searches/move
    6 vs Average 24: 21/64 on 32 openings, 1120.9 Elo [1054.3 to 1179.6], gap -124.9 [-191.4 to -66.1], 5.8 mean searches/move
    7 vs Average 24: 21/64 on 32 openings, 1120.9 Elo [1054.3 to 1179.6], gap -124.9 [-191.4 to -66.1], 6.7 mean searches/move
    8 vs Average 24: 26/64 on 32 openings, 1179.6 Elo [1133.1 to 1223.9], gap -66.1 [-112.7 to -21.8], 7.7 mean searches/move
    9 vs Average 24: 25/64 on 32 openings, 1168.2 Elo [1108.4 to 1213.0], gap -77.5 [-137.4 to -32.8], 8.7 mean searches/move
    10 vs Average 24: 26/64 on 32 openings, 1179.6 Elo [1120.9 to 1223.9], gap -66.1 [-124.9 to -21.8], 9.6 mean searches/move
    11 vs Average 24: 28/64 on 32 openings, 1201.9 Elo [1156.7 to 1234.8], gap -43.8 [-89.0 to -10.9], 10.5 mean searches/move
    12 vs Average 24: 27/64 on 32 openings, 1190.8 Elo [1145.0 to 1234.8], gap -54.9 [-100.7 to -10.9], 11.5 mean searches/move
    13 vs Average 24: 28/64 on 32 openings, 1201.9 Elo [1156.7 to 1234.8], gap -43.8 [-89.0 to -10.9], 12.5 mean searches/move
    14 vs Average 24: 29/64 on 32 openings, 1213.0 Elo [1168.2 to 1245.7], gap -32.8 [-77.5 to -0.0], 13.3 mean searches/move
    15 vs Average 24: 31/64 on 32 openings, 1234.8 Elo [1201.9 to 1267.5], gap -10.9 [-43.8 to 21.8], 14.2 mean searches/move
    16 vs Average 24: 31/64 on 32 openings, 1234.8 Elo [1190.8 to 1267.5], gap -10.9 [-54.9 to 21.8], 15.2 mean searches/move
    17 vs Average 24: 29/64 on 32 openings, 1213.0 Elo [1168.2 to 1245.7], gap -32.8 [-77.5 to -0.0], 16.1 mean searches/move
    18 vs Average 24: 30/64 on 32 openings, 1223.9 Elo [1190.8 to 1245.7], gap -21.8 [-54.9 to -0.0], 17.1 mean searches/move
    19 vs Average 24: 31/64 on 32 openings, 1234.8 Elo [1190.8 to 1278.5], gap -10.9 [-54.9 to 32.8], 17.9 mean searches/move
    20 vs Average 24: 30/64 on 32 openings, 1223.9 Elo [1190.8 to 1245.7], gap -21.8 [-54.9 to -0.0], 19.0 mean searches/move
    21 vs Average 24: 31/64 on 32 openings, 1234.8 Elo [1190.8 to 1267.5], gap -10.9 [-54.9 to 21.8], 19.9 mean searches/move
    22 vs Average 24: 31/64 on 32 openings, 1234.8 Elo [1213.0 to 1245.7], gap -10.9 [-32.8 to -0.0], 20.8 mean searches/move
    23 vs Average 24: 32/64 on 32 openings, 1245.7 Elo [1213.0 to 1278.5], gap -0.0 [-32.8 to 32.8], 21.7 mean searches/move
    24 vs Average 24: 31/64 on 32 openings, 1234.8 Elo [1213.0 to 1245.7], gap -10.9 [-32.8 to -0.0], 22.6 mean searches/move
    32 vs Average 24: 35/64 on 32 openings, 1278.5 Elo [1245.7 to 1311.8], gap 32.8 [-0.0 to 66.1], 30.1 mean searches/move
    48 vs Average 24: 43/64 on 32 openings, 1370.6 Elo [1311.8 to 1437.1], gap 124.9 [66.1 to 191.4], 44.6 mean searches/move
    60 vs Average 24: 46/64 on 32 openings, 1409.2 Elo [1346.4 to 1501.1], gap 163.5 [100.7 to 255.4], 55.3 mean searches/move
    64 vs Average 24: 47/64 on 32 openings, 1422.9 Elo [1358.4 to 1501.1], gap 177.2 [112.7 to 255.4], 59.3 mean searches/move
    65 vs Average 24: 48/64 on 32 openings, 1437.1 Elo [1370.6 to 1539.4], gap 191.4 [124.9 to 293.7], 59.8 mean searches/move
    66 vs Average 24: 46/64 on 32 openings, 1409.2 Elo [1346.4 to 1501.1], gap 163.5 [100.7 to 255.4], 60.7 mean searches/move
    67 vs Average 24: 47/64 on 32 openings, 1422.9 Elo [1358.4 to 1519.6], gap 177.2 [112.7 to 273.8], 61.7 mean searches/move
    68 vs Average live: 16/64 on 32 openings, n/a Elo [n/a], gap -191.4 [-293.7 to -112.7], 64.9 mean searches/move
    68 vs Average 24: 48/64 on 32 openings, 1437.1 Elo [1370.6 to 1539.4], gap 191.4 [124.9 to 293.7], 62.6 mean searches/move
    69 vs Average live: 15/64 on 32 openings, n/a Elo [n/a], gap -206.2 [-315.2 to -124.9], 67.5 mean searches/move
    69 vs Average 24: 45/64 on 32 openings, 1395.9 Elo [1323.2 to 1483.8], gap 150.2 [77.5 to 238.1], 63.6 mean searches/move
    70 vs Average 24: 47/64 on 32 openings, 1422.9 Elo [1358.4 to 1519.6], gap 177.2 [112.7 to 273.8], 64.4 mean searches/move
    71 vs Average 24: 48/64 on 32 openings, 1437.1 Elo [1370.6 to 1539.4], gap 191.4 [124.9 to 293.7], 65.1 mean searches/move
    72 vs Average 24: 47/64 on 32 openings, 1422.9 Elo [1358.4 to 1519.6], gap 177.2 [112.7 to 273.8], 66.6 mean searches/move
    80 vs Average 24: 47/64 on 32 openings, 1422.9 Elo [1346.4 to 1519.6], gap 177.2 [100.7 to 273.8], 74.0 mean searches/move
    88 vs Average 24: 51/64 on 32 openings, 1483.8 Elo [1409.2 to 1610.9], gap 238.1 [163.5 to 365.1], 80.1 mean searches/move
    96 vs Average 24: 48/64 on 32 openings, 1437.1 Elo [1370.6 to 1539.4], gap 191.4 [124.9 to 293.7], 88.6 mean searches/move
    100 vs Average 24: 48/64 on 32 openings, 1437.1 Elo [1370.6 to 1539.4], gap 191.4 [124.9 to 293.7], 92.3 mean searches/move
    120 vs Average 24: 50/64 on 32 openings, 1467.5 Elo [1395.9 to 1584.6], gap 221.7 [150.2 to 338.8], 109.5 mean searches/move
    140 vs Average 24: 51/64 on 32 openings, 1483.8 Elo [1409.2 to 1610.9], gap 238.1 [163.5 to 365.1], 127.0 mean searches/move
    160 vs Average 24: 52/64 on 32 openings, 1501.1 Elo [1422.9 to 1610.9], gap 255.4 [177.2 to 365.1], 146.4 mean searches/move
    200 vs Average 24: 51/64 on 32 openings, 1483.8 Elo [1395.9 to 1610.9], gap 238.1 [150.2 to 365.1], 183.0 mean searches/move
```

## R1b full round robin with candidate caps

The full refit uses Strong 500, Good 120, Average 24 and Novice 2. Novice 2
is an exploratory fallback because the cap trials found no candidate within
50 Elo of 900. The refit uses fresh opening seeds and covers all ten matchups.

The refit missed the 50-Elo target bands for all four candidate caps by point
estimate. Strong scored 9/32 against Expert in the refit and 2/12 in the cap
screening. The refit failed the 40-Elo precision requirement.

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
