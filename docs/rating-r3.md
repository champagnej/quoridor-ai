# R3 rating checks

The Labs preview uses the completed 3,220-game baseline in [R1](ratings.md).
The live ratings are Novice 1577.1, Average 1704.0, Good 1931.9, Strong 1960.1
and Expert 2100.0. The 17.9 Elo first-move advantage reduces the effective
opponent rating when the player moves first and raises it when the bot moves
first. Saved games with unknown colors use the unadjusted rating. The candidate
cap refit measured different bot settings from the live levels.

Each completed bot game is one Glicko-2 rating period. The prior is 1200 with a rating
deviation of 350 and volatility of 0.06. The rating stays provisional above 100 RD.
The rating tooltip gives the approximate 95% interval. Eligible saved games are
replayed on this scale. The saved-game history is limited by the existing recorder.
Online friend games have no rated opponent snapshot.

## Check 4

Run `node harness/player-rating-check.js harness/rating-r3-manifest.json harness/rating-r3-mystery-scores.jsonl`
to reproduce the report from the saved scores. Use a fresh output path under
`results/` to play the matches again.
The manifest's `levels` maps each named level to its match.js bot spec from R1.
Its `mysteries` array contains at least two objects with a distinct `spec` and a
`between` array naming two consecutive levels, weaker first. Choose in-between
specs using the measured ladder. The checked-in manifest uses 48 games per
bracket opponent and 15 trials per mystery to limit the offline run time.
The defaults for `fitGames` and `runs` are both 100.

The script fits each mystery against both bracket bots with fresh paired
openings. Each trial uses independent opening seeds, starts at Average, moves up
after a win and down after a loss, and alternates colors. Coverage passes when the
Wilson 95% interval for the observed coverage includes 95%. The fitted-strength
intervals are nominal and conditional on the measured anchors. The script runs
one game at a time below normal priority. Rerun with the same manifest and bot
versions and the same output path to resume.

- **Average capped at 180 searches** measured 1618.0 ±70.9 Elo. It scored
  24/48 against Novice and 21/48 against Average in the independent fit.
  After 20 games, 12/15 estimates were within 100 Elo and 15/15 intervals
  covered the fitted rating.
- **Good capped at 900 searches** measured 1809.9 ±73.4 Elo. It scored
  34/48 against Average and 13/48 against Good in the independent fit.
  After 20 games, 13/15 estimates were within 100 Elo and 15/15 intervals
  covered the fitted rating.
- **Accuracy failed.** 25/30 trials landed within 100 Elo after 20 games
  (83.3%, with 90% required).
- **Coverage passed.** All 30 intervals included the fitted rating. The
  Wilson 95% interval for coverage was 88.6% to 100.0%, which includes 95%.

Twenty win/loss results give a wide rating interval even when the anchors
give the true win probabilities. The mean rating deviation after 20 games was
86.9 Elo for the first mystery and 86.1 Elo for the second. In a separate
simulation of 10,000 trials per strength using the fitted Elo win probabilities
and the same adaptive ladder,
77.3% and 78.7% of trials were within 100 Elo after 20 games. At 50 games the
rates were 93.3% and 93.5%. A longer placement window is the first change to
test. If the 20-game limit is fixed, reaching 90% would require additional
evidence about the player, such as a validated prior from earlier games.

## Check 5

Run `node harness/review-rating-check.js harness/ratings-games.jsonl harness/rating-r3-manifest.json`.
The manifest selects 12 paired openings per matchup by a deterministic hash to
limit run time. A separate hash assigns both games from the same opening to
training or holdout with a 50% cutoff. Omit `reviewPairsPerMatchup` to analyze
the entire baseline with a 25% holdout cutoff. Both checks accept a calibration
JSON path as their final argument.

The check uses the browser's 2,000-search quick pass with one thread at below
normal priority. It replays the random opening and scores the moves the bots
chose. It fits a monotonic mapping from move accuracy to the bot scale and
tests individual sides and disjoint groups of ten at the same strength. A
passing run prints the object to put into `review` in the calibration file.

The check selected 240 game rows. There were 237 unique completed games, with
240 training sides and 228 held-out sides. Six sides had too few scored moves.

- **Single-game error passed.** Median absolute error was 89.9 Elo over 228
  held-out sides, below the 150 Elo limit.
- **Ten-game error failed.** Median absolute error was 75.7 Elo over 20 disjoint
  groups, 0.7 Elo above the 75 Elo cutoff.
- The per-level single-game median errors were 105.2 Elo for Novice, 132.5 for
  Average, 18.8 for Good, 23.9 for Strong and 155.2 for Expert.

The accuracy-only mapping was much closer for Good and Strong than for the
other levels. Averaging ten games still left too much error on this holdout.
The 0.7 Elo miss on 20 groups makes a larger opening holdout the next check.
If the gap persists, fit on more than mean move loss, such as the frequency of
large mistakes and their distribution by game phase, then measure both errors
on fresh openings. Keep the review estimate hidden until both thresholds pass.
Importing Barricade games is still pending.
