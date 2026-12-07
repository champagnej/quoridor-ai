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

Novice won 29 of 80 games against Average across 40 distinct openings.
Average scored higher in the new sample. Novice won 71 of 98 in the old sample.

```text
Round robin: 560 games on 280 opening pairs, 0 unpaired games and 0 forfeits excluded.
95% bootstrap intervals, +/-40 Elo: FAIL.
0/2000 bootstrap fits had no finite solution.
  Novice: 1611.1 [1500.6 to 1697.6]
  Average: 1696.6 [1598.3 to 1774.7]
  Good: 1948.9 [1872.7 to 2014.3]
  Strong: 1980.2 [1910.5 to 2042.2]
  Expert: 2100.0 [2100.0 to 2100.0]
  First-move bonus: 22.6 [-11.3 to 57.0]
Observed pairs (score for the first named level):
  Novice / Average: 80 games, 40 distinct openings across 40 pairs, 29W/0D/51L, 36.3% [26.3% to 47.5%]
  Novice / Good: 40 games, 20 distinct openings across 20 pairs, 2W/0D/38L, 5.0% [0.0% to 12.5%]
  Novice / Strong: 40 games, 20 distinct openings across 20 pairs, 5W/0D/35L, 12.5% [5.0% to 22.5%]
  Novice / Expert: 40 games, 20 distinct openings across 20 pairs, 6W/0D/34L, 15.0% [5.0% to 25.0%]
  Average / Good: 80 games, 40 distinct openings across 40 pairs, 15W/0D/65L, 18.8% [10.0% to 28.7%]
  Average / Strong: 40 games, 20 distinct openings across 20 pairs, 7W/0D/33L, 17.5% [7.5% to 27.5%]
  Average / Expert: 40 games, 20 distinct openings across 20 pairs, 2W/0D/38L, 5.0% [0.0% to 15.0%]
  Good / Strong: 80 games, 40 distinct openings across 40 pairs, 36W/0D/44L, 45.0% [35.0% to 55.0%]
  Good / Expert: 40 games, 20 distinct openings across 20 pairs, 9W/0D/31L, 22.5% [12.5% to 32.5%]
  Strong / Expert: 80 games, 40 distinct openings across 40 pairs, 26W/3D/51L, 34.4% [24.4% to 45.0%]
Check 1, held-out pairs: PASS.
  Novice / Good: n=40, predicted 11.6%, observed 5.0%, difference 6.6 pp, opening-based 95% [0.0% to 12.5%]: PASS
  Novice / Strong: n=40, predicted 9.7%, observed 12.5%, difference 2.8 pp, opening-based 95% [5.0% to 22.5%]: PASS
  Novice / Expert: n=40, predicted 5.3%, observed 15.0%, difference 9.7 pp, opening-based 95% [5.0% to 25.0%]: PASS
  Average / Strong: n=40, predicted 15.9%, observed 17.5%, difference 1.6 pp, opening-based 95% [7.5% to 27.5%]: PASS
  Average / Expert: n=40, predicted 9.0%, observed 5.0%, difference 4.0 pp, opening-based 95% [0.0% to 15.0%]: PASS
  Good / Expert: n=40, predicted 30.0%, observed 22.5%, difference 7.5 pp, opening-based 95% [12.5% to 32.5%]: PASS
Check 2, calibration: FAIL (5/5 buckets populated).
  50.0% to 60.0%: n=120, predicted 56.0%, observed 59.2%: PASS
  60.0% to 70.0%: n=140, predicted 66.3%, observed 65.4%: PASS
  70.0% to 80.0%: n=60, predicted 77.0%, observed 85.0%: FAIL
  80.0% to 90.0%: n=160, predicted 85.7%, observed 85.0%: PASS
  90.0% to 100.0%: n=80, predicted 92.8%, observed 90.0%: PASS
Check 3, split halves: FAIL (280 and 280 games).
  Novice: 1608.4 / 1612.7, gap 4.4: PASS
  Average: 1681.9 / 1710.4, gap 28.5: PASS
  Good: 1924.5 / 1972.9, gap 48.4: FAIL
  Strong: 1969.8 / 1990.2, gap 20.4: PASS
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
Expert anchor: 2100. First-move term: 22.6.
  Strong target 1800: cap 500 (point estimate).
    500 vs Expert live: 2/12 on 6 openings, 1819.4 Elo [-inf to 2100.0], gap -280.6 [-inf to -0.0], 329.2 mean searches/move
    1500 vs Expert live: 3/12 on 6 openings, 1908.4 Elo [1682.2 to 2041.3], gap -191.6 [-417.8 to -58.7], 907.8 mean searches/move
    3000 vs Expert live: 1/12 on 6 openings, 1682.2 Elo [-inf to 1908.4], gap -417.8 [-inf to -191.6], 1779.3 mean searches/move
    6000 vs Expert live: 4/12 on 6 openings, 1979.1 Elo [1819.4 to 2100.0], gap -120.9 [-280.6 to -0.0], 3211.0 mean searches/move
    12000 vs Expert live: 5/12 on 6 openings, 2041.3 Elo [1908.4 to 2100.0], gap -58.7 [-191.6 to -0.0], 5770.8 mean searches/move
    16000 vs Expert live: 5/12 on 6 openings, 2041.3 Elo [1908.4 to 2100.0], gap -58.7 [-191.6 to -0.0], 7500.8 mean searches/move
  Good target 1500: cap 120 (point estimate).
    50 vs Strong 500: 1/24 on 12 openings, 1273.4 Elo [-inf to 1480.3], gap -546.0 [-inf to -339.1], 48.8 mean searches/move
    120 vs Strong 500: 4/24 on 12 openings, 1538.9 Elo [1273.4 to 1664.7], gap -280.6 [-546.0 to -154.8], 112.8 mean searches/move
    250 vs Strong 500: 11/24 on 12 openings, 1790.3 Elo [1627.8 to 1940.3], gap -29.1 [-191.6 to 120.9], 228.5 mean searches/move
    425 vs Strong 500: 12/24 on 12 openings, 1819.4 Elo [1698.5 to 1940.3], gap -0.0 [-120.9 to 120.9], 409.9 mean searches/move
  Average target 1200: cap 24 (point estimate).
    8 vs Good 120: 7/96 on 48 openings, 1095.9 Elo [940.9 to 1199.7], gap -443.0 [-597.9 to -339.1], 7.9 mean searches/move
    12 vs Good 120: 6/96 on 48 openings, 1067.1 Elo [868.6 to 1182.5], gap -471.7 [-670.2 to -356.3], 11.9 mean searches/move
    16 vs Good 120: 7/96 on 48 openings, 1095.9 Elo [868.6 to 1199.7], gap -443.0 [-670.2 to -339.1], 15.9 mean searches/move
    24 vs Good 120: 15/96 on 48 openings, 1244.9 Elo [1121.1 to 1327.3], gap -294.0 [-417.8 to -211.5], 23.5 mean searches/move
    32 vs Good 120: 16/96 on 48 openings, 1258.3 Elo [1163.9 to 1327.3], gap -280.6 [-375.0 to -211.5], 31.0 mean searches/move
    40 vs Good 120: 17/96 on 48 openings, 1271.0 Elo [1182.5 to 1337.5], gap -267.8 [-356.3 to -201.4], 38.6 mean searches/move
    48 vs Good 120: 23/96 on 48 openings, 1337.5 Elo [1271.0 to 1401.3], gap -201.4 [-267.8 to -137.5], 47.1 mean searches/move
    56 vs Good 120: 33/96 on 48 openings, 1426.1 Elo [1375.2 to 1472.7], gap -112.8 [-163.6 to -66.2], 54.1 mean searches/move
    64 vs Good 120: 16/48 on 24 openings, 1418.0 Elo [1327.3 to 1495.0], gap -120.9 [-211.5 to -43.8], 62.2 mean searches/move
    88 vs Good 120: 19/48 on 24 openings, 1465.1 Elo [1384.1 to 1538.9], gap -73.8 [-154.8 to -0.0], 83.9 mean searches/move
  Novice target 900: no measured cap within 50, closest cap 2.
    1 vs Average 24: 19/64 on 32 openings, 1094.5 Elo [1022.9 to 1167.3], gap -150.4 [-222.0 to -77.6], 1.0 mean searches/move
    2 vs Average 24: 17/64 on 32 openings, 1067.5 Elo [970.8 to 1144.1], gap -177.3 [-274.1 to -100.8], 2.0 mean searches/move
    3 vs Average 24: 19/64 on 32 openings, 1094.5 Elo [1022.9 to 1167.3], gap -150.4 [-222.0 to -77.6], 3.0 mean searches/move
    4 vs Average 24: 17/64 on 32 openings, 1067.5 Elo [970.8 to 1144.1], gap -177.3 [-274.1 to -100.8], 4.0 mean searches/move
    5 vs Average 24: 18/64 on 32 openings, 1081.3 Elo [989.3 to 1144.1], gap -163.6 [-255.6 to -100.8], 4.9 mean searches/move
    6 vs Average 24: 21/64 on 32 openings, 1119.9 Elo [1053.3 to 1178.7], gap -125.0 [-191.6 to -66.2], 5.8 mean searches/move
    7 vs Average 24: 21/64 on 32 openings, 1119.9 Elo [1053.3 to 1178.7], gap -125.0 [-191.6 to -66.2], 6.7 mean searches/move
    8 vs Average 24: 26/64 on 32 openings, 1178.7 Elo [1132.1 to 1223.1], gap -66.2 [-112.8 to -21.8], 7.7 mean searches/move
    9 vs Average 24: 25/64 on 32 openings, 1167.3 Elo [1107.4 to 1212.1], gap -77.6 [-137.5 to -32.8], 8.7 mean searches/move
    10 vs Average 24: 26/64 on 32 openings, 1178.7 Elo [1119.9 to 1223.1], gap -66.2 [-125.0 to -21.8], 9.6 mean searches/move
    11 vs Average 24: 28/64 on 32 openings, 1201.1 Elo [1155.8 to 1234.0], gap -43.8 [-89.1 to -10.9], 10.5 mean searches/move
    12 vs Average 24: 27/64 on 32 openings, 1189.9 Elo [1144.1 to 1234.0], gap -55.0 [-100.8 to -10.9], 11.5 mean searches/move
    13 vs Average 24: 28/64 on 32 openings, 1201.1 Elo [1155.8 to 1234.0], gap -43.8 [-89.1 to -10.9], 12.5 mean searches/move
    14 vs Average 24: 29/64 on 32 openings, 1212.1 Elo [1167.3 to 1244.9], gap -32.8 [-77.6 to -0.0], 13.3 mean searches/move
    15 vs Average 24: 31/64 on 32 openings, 1234.0 Elo [1201.1 to 1266.7], gap -10.9 [-43.8 to 21.8], 14.2 mean searches/move
    16 vs Average 24: 31/64 on 32 openings, 1234.0 Elo [1189.9 to 1266.7], gap -10.9 [-55.0 to 21.8], 15.2 mean searches/move
    17 vs Average 24: 29/64 on 32 openings, 1212.1 Elo [1167.3 to 1244.9], gap -32.8 [-77.6 to -0.0], 16.1 mean searches/move
    18 vs Average 24: 30/64 on 32 openings, 1223.1 Elo [1189.9 to 1244.9], gap -21.8 [-55.0 to -0.0], 17.1 mean searches/move
    19 vs Average 24: 31/64 on 32 openings, 1234.0 Elo [1189.9 to 1277.7], gap -10.9 [-55.0 to 32.8], 17.9 mean searches/move
    20 vs Average 24: 30/64 on 32 openings, 1223.1 Elo [1189.9 to 1244.9], gap -21.8 [-55.0 to -0.0], 19.0 mean searches/move
    21 vs Average 24: 31/64 on 32 openings, 1234.0 Elo [1189.9 to 1266.7], gap -10.9 [-55.0 to 21.8], 19.9 mean searches/move
    22 vs Average 24: 31/64 on 32 openings, 1234.0 Elo [1212.1 to 1244.9], gap -10.9 [-32.8 to -0.0], 20.8 mean searches/move
    23 vs Average 24: 32/64 on 32 openings, 1244.9 Elo [1212.1 to 1277.7], gap -0.0 [-32.8 to 32.8], 21.7 mean searches/move
    24 vs Average 24: 31/64 on 32 openings, 1234.0 Elo [1212.1 to 1244.9], gap -10.9 [-32.8 to -0.0], 22.6 mean searches/move
    32 vs Average 24: 35/64 on 32 openings, 1277.7 Elo [1244.9 to 1311.1], gap 32.8 [-0.0 to 66.2], 30.1 mean searches/move
    48 vs Average 24: 43/64 on 32 openings, 1369.9 Elo [1311.1 to 1436.5], gap 125.0 [66.2 to 191.6], 44.6 mean searches/move
    60 vs Average 24: 46/64 on 32 openings, 1408.5 Elo [1345.7 to 1500.5], gap 163.6 [100.8 to 255.6], 55.3 mean searches/move
    64 vs Average 24: 47/64 on 32 openings, 1422.2 Elo [1357.7 to 1500.5], gap 177.3 [112.8 to 255.6], 59.3 mean searches/move
    65 vs Average 24: 48/64 on 32 openings, 1436.5 Elo [1369.9 to 1538.9], gap 191.6 [125.0 to 294.0], 59.8 mean searches/move
    66 vs Average 24: 46/64 on 32 openings, 1408.5 Elo [1345.7 to 1500.5], gap 163.6 [100.8 to 255.6], 60.7 mean searches/move
    67 vs Average 24: 47/64 on 32 openings, 1422.2 Elo [1357.7 to 1519.0], gap 177.3 [112.8 to 274.1], 61.7 mean searches/move
    68 vs Average live: 16/64 on 32 openings, n/a Elo [n/a], gap -191.6 [-294.0 to -112.8], 64.9 mean searches/move
    68 vs Average 24: 48/64 on 32 openings, 1436.5 Elo [1369.9 to 1538.9], gap 191.6 [125.0 to 294.0], 62.6 mean searches/move
    69 vs Average live: 15/64 on 32 openings, n/a Elo [n/a], gap -206.4 [-315.5 to -125.0], 67.5 mean searches/move
    69 vs Average 24: 45/64 on 32 openings, 1395.3 Elo [1322.5 to 1483.2], gap 150.4 [77.6 to 238.3], 63.6 mean searches/move
    70 vs Average 24: 47/64 on 32 openings, 1422.2 Elo [1357.7 to 1519.0], gap 177.3 [112.8 to 274.1], 64.4 mean searches/move
    71 vs Average 24: 48/64 on 32 openings, 1436.5 Elo [1369.9 to 1538.9], gap 191.6 [125.0 to 294.0], 65.1 mean searches/move
    72 vs Average 24: 47/64 on 32 openings, 1422.2 Elo [1357.7 to 1519.0], gap 177.3 [112.8 to 274.1], 66.6 mean searches/move
    80 vs Average 24: 47/64 on 32 openings, 1422.2 Elo [1345.7 to 1519.0], gap 177.3 [100.8 to 274.1], 74.0 mean searches/move
    88 vs Average 24: 51/64 on 32 openings, 1483.2 Elo [1408.5 to 1610.4], gap 238.3 [163.6 to 365.5], 80.1 mean searches/move
    96 vs Average 24: 48/64 on 32 openings, 1436.5 Elo [1369.9 to 1538.9], gap 191.6 [125.0 to 294.0], 88.6 mean searches/move
    100 vs Average 24: 48/64 on 32 openings, 1436.5 Elo [1369.9 to 1538.9], gap 191.6 [125.0 to 294.0], 92.3 mean searches/move
    120 vs Average 24: 50/64 on 32 openings, 1466.9 Elo [1395.3 to 1584.0], gap 222.0 [150.4 to 339.1], 109.5 mean searches/move
    140 vs Average 24: 51/64 on 32 openings, 1483.2 Elo [1408.5 to 1610.4], gap 238.3 [163.6 to 365.5], 127.0 mean searches/move
    160 vs Average 24: 52/64 on 32 openings, 1500.5 Elo [1422.2 to 1610.4], gap 255.6 [177.3 to 365.5], 146.4 mean searches/move
    200 vs Average 24: 51/64 on 32 openings, 1483.2 Elo [1395.3 to 1610.4], gap 238.3 [150.4 to 365.5], 183.0 mean searches/move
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
