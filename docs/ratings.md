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
