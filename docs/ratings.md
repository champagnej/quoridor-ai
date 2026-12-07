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

The baseline stopped at the requested precision after 115 complete rounds.
All four estimated ratings are within 40 Elo of both ends of their 95%
intervals. Expert is fixed at 2100. Calibration passed. The fit on adjacent
pairs underpredicted Average against Strong by 6.0 percentage points, and
the split halves disagreed by more than 40 Elo for Novice and Good.

Novice finished below Average and won 151 of 460 head-to-head games
(32.8%) across 230 distinct openings. In the old sample it won 71 of 98.
The fitted Expert-to-Strong gap was 140 Elo at live caps and 153 Elo in
the candidate refit. Both gaps are below the 300-Elo spacing for one rung.

```text
Round robin: 3220 games on 1610 opening pairs, 0 unpaired games and 0 forfeits excluded.
95% bootstrap intervals, +/-40 Elo: PASS.
0/2000 bootstrap fits had no finite solution.
  Novice: 1577.1 [1537.6 to 1614.6]
  Average: 1704.0 [1667.6 to 1736.4]
  Good: 1931.9 [1902.7 to 1961.6]
  Strong: 1960.1 [1934.8 to 1985.4]
  Expert: 2100.0 [2100.0 to 2100.0]
  First-move bonus: 17.9 [2.5 to 33.0]
Observed pairs (score for the first named level):
  Novice / Average: 460 games, 230 distinct openings across 230 pairs, 151W/0D/309L, 32.8% [28.9% to 36.7%]
  Novice / Good: 230 games, 115 distinct openings across 115 pairs, 20W/0D/210L, 8.7% [5.7% to 12.2%]
  Novice / Strong: 230 games, 115 distinct openings across 115 pairs, 20W/0D/210L, 8.7% [5.2% to 12.6%]
  Novice / Expert: 230 games, 115 distinct openings across 115 pairs, 19W/0D/211L, 8.3% [5.2% to 11.7%]
  Average / Good: 460 games, 230 distinct openings across 230 pairs, 89W/0D/371L, 19.3% [16.1% to 22.6%]
  Average / Strong: 230 games, 115 distinct openings across 115 pairs, 50W/0D/180L, 21.7% [17.0% to 27.0%]
  Average / Expert: 230 games, 115 distinct openings across 115 pairs, 24W/1D/205L, 10.7% [6.7% to 14.8%]
  Good / Strong: 460 games, 230 distinct openings across 230 pairs, 201W/0D/259L, 43.7% [39.3% to 47.8%]
  Good / Expert: 230 games, 115 distinct openings across 115 pairs, 58W/1D/171L, 25.4% [20.4% to 30.9%]
  Strong / Expert: 460 games, 230 distinct openings across 230 pairs, 134W/4D/322L, 29.6% [25.9% to 33.5%]
Check 1, held-out pairs: FAIL.
  Novice / Good: n=230, predicted 10.5%, observed 8.7%, difference 1.8 pp, opening-based 95% [5.7% to 12.2%]: PASS
  Novice / Strong: n=230, predicted 8.3%, observed 8.7%, difference 0.4 pp, opening-based 95% [5.2% to 12.6%]: PASS
  Novice / Expert: n=230, predicted 3.7%, observed 8.3%, difference 4.6 pp, opening-based 95% [5.2% to 11.7%]: PASS
  Average / Strong: n=230, predicted 15.7%, observed 21.7%, difference 6.0 pp, opening-based 95% [17.0% to 27.0%]: FAIL
  Average / Expert: n=230, predicted 7.2%, observed 10.7%, difference 3.4 pp, opening-based 95% [6.7% to 14.8%]: PASS
  Good / Expert: n=230, predicted 24.6%, observed 25.4%, difference 0.9 pp, opening-based 95% [20.4% to 30.9%]: PASS
Check 2, calibration: PASS (5/5 buckets populated).
  50.0% to 60.0%: n=460, predicted 54.0%, observed 56.3%: PASS
  60.0% to 70.0%: n=690, predicted 67.3%, observed 67.0%: PASS
  70.0% to 80.0%: n=805, predicted 74.5%, observed 76.3%: PASS
  80.0% to 90.0%: n=805, predicted 85.7%, observed 86.3%: PASS
  90.0% to 100.0%: n=460, predicted 93.3%, observed 91.5%: PASS
Check 3, split halves: FAIL (1610 and 1610 games).
  Novice: 1547.1 / 1605.3, gap 58.2: FAIL
  Average: 1686.2 / 1720.6, gap 34.4: PASS
  Good: 1910.7 / 1952.2, gap 41.4: FAIL
  Strong: 1948.8 / 1970.8, gap 22.0: PASS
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
Expert anchor: 2100. First-move term: 17.9.
  Strong target 1800: cap 500 (point estimate).
    500 vs Expert live: 2/12 on 6 openings, 1819.8 Elo [-inf to 2100.0], gap -280.2 [-inf to -0.0], 329.2 mean searches/move
    1500 vs Expert live: 3/12 on 6 openings, 1908.7 Elo [1682.7 to 2041.4], gap -191.3 [-417.3 to -58.6], 907.8 mean searches/move
    3000 vs Expert live: 1/12 on 6 openings, 1682.7 Elo [-inf to 1908.7], gap -417.3 [-inf to -191.3], 1779.3 mean searches/move
    6000 vs Expert live: 4/12 on 6 openings, 1979.3 Elo [1819.8 to 2100.0], gap -120.7 [-280.2 to -0.0], 3211.0 mean searches/move
    12000 vs Expert live: 5/12 on 6 openings, 2041.4 Elo [1908.7 to 2100.0], gap -58.6 [-191.3 to -0.0], 5770.8 mean searches/move
    16000 vs Expert live: 5/12 on 6 openings, 2041.4 Elo [1908.7 to 2100.0], gap -58.6 [-191.3 to -0.0], 7500.8 mean searches/move
  Good target 1500: cap 120 (point estimate).
    50 vs Strong 500: 1/24 on 12 openings, 1274.3 Elo [-inf to 1481.1], gap -545.5 [-inf to -338.7], 48.8 mean searches/move
    120 vs Strong 500: 4/24 on 12 openings, 1539.6 Elo [1274.3 to 1665.3], gap -280.2 [-545.5 to -154.5], 112.8 mean searches/move
    250 vs Strong 500: 11/24 on 12 openings, 1790.7 Elo [1628.5 to 1940.5], gap -29.1 [-191.3 to 120.7], 228.5 mean searches/move
    425 vs Strong 500: 12/24 on 12 openings, 1819.8 Elo [1699.1 to 1940.5], gap -0.0 [-120.7 to 120.7], 409.9 mean searches/move
  Average target 1200: cap 24 (point estimate).
    8 vs Good 120: 7/96 on 48 openings, 1097.1 Elo [942.2 to 1200.9], gap -442.5 [-597.4 to -338.7], 7.9 mean searches/move
    12 vs Good 120: 6/96 on 48 openings, 1068.4 Elo [869.9 to 1183.7], gap -471.2 [-669.7 to -355.9], 11.9 mean searches/move
    16 vs Good 120: 7/96 on 48 openings, 1097.1 Elo [869.9 to 1200.9], gap -442.5 [-669.7 to -338.7], 15.9 mean searches/move
    24 vs Good 120: 15/96 on 48 openings, 1246.0 Elo [1122.3 to 1328.4], gap -293.6 [-417.3 to -211.2], 23.5 mean searches/move
    32 vs Good 120: 16/96 on 48 openings, 1259.4 Elo [1165.1 to 1328.4], gap -280.2 [-374.5 to -211.2], 31.0 mean searches/move
    40 vs Good 120: 17/96 on 48 openings, 1272.1 Elo [1183.7 to 1338.5], gap -267.5 [-355.9 to -201.1], 38.6 mean searches/move
    48 vs Good 120: 23/96 on 48 openings, 1338.5 Elo [1272.1 to 1402.3], gap -201.1 [-267.5 to -137.3], 47.1 mean searches/move
    56 vs Good 120: 33/96 on 48 openings, 1427.0 Elo [1376.2 to 1473.5], gap -112.6 [-163.4 to -66.1], 54.1 mean searches/move
    64 vs Good 120: 16/48 on 24 openings, 1418.9 Elo [1328.4 to 1495.8], gap -120.7 [-211.2 to -43.8], 62.2 mean searches/move
    88 vs Good 120: 19/48 on 24 openings, 1465.9 Elo [1385.1 to 1539.6], gap -73.6 [-154.5 to -0.0], 83.9 mean searches/move
  Novice target 900: no measured cap within 50, closest cap 2.
    1 vs Average 24: 19/64 on 32 openings, 1095.9 Elo [1024.4 to 1168.6], gap -150.2 [-221.7 to -77.5], 1.0 mean searches/move
    2 vs Average 24: 17/64 on 32 openings, 1068.9 Elo [972.3 to 1145.3], gap -177.1 [-273.8 to -100.7], 2.0 mean searches/move
    3 vs Average 24: 19/64 on 32 openings, 1095.9 Elo [1024.4 to 1168.6], gap -150.2 [-221.7 to -77.5], 3.0 mean searches/move
    4 vs Average 24: 17/64 on 32 openings, 1068.9 Elo [972.3 to 1145.3], gap -177.1 [-273.8 to -100.7], 4.0 mean searches/move
    5 vs Average 24: 18/64 on 32 openings, 1082.6 Elo [990.7 to 1145.3], gap -163.4 [-255.3 to -100.7], 4.9 mean searches/move
    6 vs Average 24: 21/64 on 32 openings, 1121.2 Elo [1054.7 to 1179.9], gap -124.8 [-191.3 to -66.1], 5.8 mean searches/move
    7 vs Average 24: 21/64 on 32 openings, 1121.2 Elo [1054.7 to 1179.9], gap -124.8 [-191.3 to -66.1], 6.7 mean searches/move
    8 vs Average 24: 26/64 on 32 openings, 1179.9 Elo [1133.4 to 1224.2], gap -66.1 [-112.6 to -21.8], 7.7 mean searches/move
    9 vs Average 24: 25/64 on 32 openings, 1168.6 Elo [1108.7 to 1213.3], gap -77.5 [-137.3 to -32.8], 8.7 mean searches/move
    10 vs Average 24: 26/64 on 32 openings, 1179.9 Elo [1121.2 to 1224.2], gap -66.1 [-124.8 to -21.8], 9.6 mean searches/move
    11 vs Average 24: 28/64 on 32 openings, 1202.2 Elo [1157.0 to 1235.1], gap -43.8 [-89.0 to -10.9], 10.5 mean searches/move
    12 vs Average 24: 27/64 on 32 openings, 1191.1 Elo [1145.3 to 1235.1], gap -54.9 [-100.7 to -10.9], 11.5 mean searches/move
    13 vs Average 24: 28/64 on 32 openings, 1202.2 Elo [1157.0 to 1235.1], gap -43.8 [-89.0 to -10.9], 12.5 mean searches/move
    14 vs Average 24: 29/64 on 32 openings, 1213.3 Elo [1168.6 to 1246.0], gap -32.8 [-77.5 to -0.0], 13.3 mean searches/move
    15 vs Average 24: 31/64 on 32 openings, 1235.1 Elo [1202.2 to 1267.8], gap -10.9 [-43.8 to 21.8], 14.2 mean searches/move
    16 vs Average 24: 31/64 on 32 openings, 1235.1 Elo [1191.1 to 1267.8], gap -10.9 [-54.9 to 21.8], 15.2 mean searches/move
    17 vs Average 24: 29/64 on 32 openings, 1213.3 Elo [1168.6 to 1246.0], gap -32.8 [-77.5 to -0.0], 16.1 mean searches/move
    18 vs Average 24: 30/64 on 32 openings, 1224.2 Elo [1191.1 to 1246.0], gap -21.8 [-54.9 to -0.0], 17.1 mean searches/move
    19 vs Average 24: 31/64 on 32 openings, 1235.1 Elo [1191.1 to 1278.8], gap -10.9 [-54.9 to 32.8], 17.9 mean searches/move
    20 vs Average 24: 30/64 on 32 openings, 1224.2 Elo [1191.1 to 1246.0], gap -21.8 [-54.9 to -0.0], 19.0 mean searches/move
    21 vs Average 24: 31/64 on 32 openings, 1235.1 Elo [1191.1 to 1267.8], gap -10.9 [-54.9 to 21.8], 19.9 mean searches/move
    22 vs Average 24: 31/64 on 32 openings, 1235.1 Elo [1213.3 to 1246.0], gap -10.9 [-32.8 to -0.0], 20.8 mean searches/move
    23 vs Average 24: 32/64 on 32 openings, 1246.0 Elo [1213.3 to 1278.8], gap -0.0 [-32.8 to 32.8], 21.7 mean searches/move
    24 vs Average 24: 31/64 on 32 openings, 1235.1 Elo [1213.3 to 1246.0], gap -10.9 [-32.8 to -0.0], 22.6 mean searches/move
    32 vs Average 24: 35/64 on 32 openings, 1278.8 Elo [1246.0 to 1312.1], gap 32.8 [-0.0 to 66.1], 30.1 mean searches/move
    48 vs Average 24: 43/64 on 32 openings, 1370.8 Elo [1312.1 to 1437.3], gap 124.8 [66.1 to 191.3], 44.6 mean searches/move
    60 vs Average 24: 46/64 on 32 openings, 1409.4 Elo [1346.7 to 1501.3], gap 163.4 [100.7 to 255.3], 55.3 mean searches/move
    64 vs Average 24: 47/64 on 32 openings, 1423.1 Elo [1358.6 to 1501.3], gap 177.1 [112.6 to 255.3], 59.3 mean searches/move
    65 vs Average 24: 48/64 on 32 openings, 1437.3 Elo [1370.8 to 1539.6], gap 191.3 [124.8 to 293.6], 59.8 mean searches/move
    66 vs Average 24: 46/64 on 32 openings, 1409.4 Elo [1346.7 to 1501.3], gap 163.4 [100.7 to 255.3], 60.7 mean searches/move
    67 vs Average 24: 47/64 on 32 openings, 1423.1 Elo [1358.6 to 1519.8], gap 177.1 [112.6 to 273.8], 61.7 mean searches/move
    68 vs Average live: 16/64 on 32 openings, n/a Elo [n/a], gap -191.3 [-293.6 to -112.6], 64.9 mean searches/move
    68 vs Average 24: 48/64 on 32 openings, 1437.3 Elo [1370.8 to 1539.6], gap 191.3 [124.8 to 293.6], 62.6 mean searches/move
    69 vs Average live: 15/64 on 32 openings, n/a Elo [n/a], gap -206.1 [-315.1 to -124.8], 67.5 mean searches/move
    69 vs Average 24: 45/64 on 32 openings, 1396.2 Elo [1323.5 to 1484.0], gap 150.2 [77.5 to 238.0], 63.6 mean searches/move
    70 vs Average 24: 47/64 on 32 openings, 1423.1 Elo [1358.6 to 1519.8], gap 177.1 [112.6 to 273.8], 64.4 mean searches/move
    71 vs Average 24: 48/64 on 32 openings, 1437.3 Elo [1370.8 to 1539.6], gap 191.3 [124.8 to 293.6], 65.1 mean searches/move
    72 vs Average 24: 47/64 on 32 openings, 1423.1 Elo [1358.6 to 1519.8], gap 177.1 [112.6 to 273.8], 66.6 mean searches/move
    80 vs Average 24: 47/64 on 32 openings, 1423.1 Elo [1346.7 to 1519.8], gap 177.1 [100.7 to 273.8], 74.0 mean searches/move
    88 vs Average 24: 51/64 on 32 openings, 1484.0 Elo [1409.4 to 1611.0], gap 238.0 [163.4 to 365.0], 80.1 mean searches/move
    96 vs Average 24: 48/64 on 32 openings, 1437.3 Elo [1370.8 to 1539.6], gap 191.3 [124.8 to 293.6], 88.6 mean searches/move
    100 vs Average 24: 48/64 on 32 openings, 1437.3 Elo [1370.8 to 1539.6], gap 191.3 [124.8 to 293.6], 92.3 mean searches/move
    120 vs Average 24: 50/64 on 32 openings, 1467.7 Elo [1396.2 to 1584.7], gap 221.7 [150.2 to 338.7], 109.5 mean searches/move
    140 vs Average 24: 51/64 on 32 openings, 1484.0 Elo [1409.4 to 1611.0], gap 238.0 [163.4 to 365.0], 127.0 mean searches/move
    160 vs Average 24: 52/64 on 32 openings, 1501.3 Elo [1423.1 to 1611.0], gap 255.3 [177.1 to 365.0], 146.4 mean searches/move
    200 vs Average 24: 51/64 on 32 openings, 1484.0 Elo [1396.2 to 1611.0], gap 238.0 [150.2 to 365.0], 183.0 mean searches/move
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
