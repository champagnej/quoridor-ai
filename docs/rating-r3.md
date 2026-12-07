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

Run `node harness/player-rating-check.js harness/rating-r3-manifest.json results/r3-mystery-scores.tmp`.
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

The review estimate uses the quick pass after it scores the complete game. It works
on standard two-player records that Analysis can already replay, including online
friend games. A Barricade importer and measured review calibration are pending.
The app leaves the estimate hidden while the calibration is unavailable.
