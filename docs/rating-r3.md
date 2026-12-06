# R3 rating checks

R1 stopped at its usage limit before it wrote the round robin or fitted the bot scale.
The Labs preview uses Average at 1200, the fixed anchor in the plan. Once R1 finishes,
fill in the measured ratings for Novice, Good, Strong and Expert and the measured
first-move advantage in `src/data/rating-calibration.json`. Express the advantage as
the Elo bonus for playing first. Until then the preview counts Average games with
no color adjustment. Saved eligible games are replayed using the available scale.

Each completed bot game is one Glicko-2 rating period. The prior is 1200 with a rating
deviation of 350 and volatility of 0.06. The rating stays provisional above 100 RD.
The rating tooltip gives the approximate 95% interval. Historical games use the
level's current anchor. The saved-game history is limited by the existing recorder.
Online friend games have no rated opponent snapshot.

## Check 4

Run `node harness/player-rating-check.js manifest.json results/player-rating-runs.jsonl`.
The manifest's `levels` maps each named level to its match.js bot spec from R1.
Its `mysteries` array contains at least two objects with a distinct `spec` and a
`between` array naming two consecutive levels, weaker first. Choose in-between
specs once R1 has measured the ladder. Optional `fitGames` sets the even number
of calibration games per bracket opponent and defaults to 100. Optional `runs`
sets the number of 20-game trials per mystery bot and defaults to 100.

The script measures the mystery strength from fresh games against both bracket bots.
Each trial starts at Average, moves up after a win and down after a loss, and alternates
colors. Coverage passes when the Wilson 95% interval for the observed coverage includes
95%. The script runs one game at a time below normal priority. Rerun with the same
manifest, bot versions and output path to resume. Each results file is specific to
the bot code and specs used to create it.

## Check 5

Run `node harness/review-rating-check.js harness/ratings-games.jsonl manifest.json`
with the same level specs. Input uses the match.js JSONL fields `a`, `b`, `aFirst`,
`winner`, `moves` and `illegal`. Both checks accept a calibration JSON path as
their final argument. Check 5 analyzes with the same quick pass as the browser,
using one thread below normal priority. It assigns whole games to training or
holdout by a hash of the moves. It fits a monotonic mapping from move accuracy
to the bot scale and tests individual sides and disjoint groups of ten at the
same strength. It prints how many sides had too few scored moves. A passing run
prints the object to put into `review` in the calibration file.

The review estimate uses the quick pass after it scores the complete game. It works
on standard two-player records that Analysis can already replay, including online
friend games. A Barricade importer and measured review calibration are pending.
The app leaves the estimate hidden while the calibration is unavailable.
