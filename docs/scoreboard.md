# Bot scoreboard

The scoreboard measures a candidate bot against a reference bot on a frozen set of 26 boards. It runs headlessly.

## Map set v1

[The fixture](../harness/scoreboard-maps-v1.json) contains all seven featured maps, plain 7×7, 9×9, 11×11 and 13×13 boards, six existing seeded layouts and every distinct layout from 72 saved human wins. Wins from both ordinary and Challenge the bot games are included. Repeated layouts share a board entry.

The 51 starting setups record which pawn moves first, map orientation, fence allowances and any extra opening turns. The win setups carry short game IDs for provenance. Each setup is played from the actual start and from two seeded six-ply openings. Both bots play each seat on the same position, for 306 games.

Keep v1 frozen so scores can be compared over time. To prepare a new version, point `harness/make-scoreboard-set.js` at a read-only copy of `games/remote`, give it a new output path and version, then review the generated fixture.

## Run a comparison

```sh
node harness/scoreboard.js --a expert --b expert@v0.17.74 --out log/trial.jsonl
```

- `expert` uses the working tree's Expert settings and weights. The numeric worker levels `2500`, `7500`, `20000` and `60000` also work. Add `@vX.Y.Z` to load the corresponding files and settings from a local release tag.
- Append overrides after a colon, as in `expert:netMix=0`. Use `new:timeMs=900,netMix=0` for a raw Bot configuration with overrides.
- Add `--map standard-7 --threads 1 --out log/trial-7.jsonl` for a six-game check. Full runs use up to three workers at below-normal priority.
- Rerun the same command to resume. The first JSON line fingerprints the map set, bot sources and referee. Each subsequent line is one completed game.

The default divides the worker's phone-time budgets by 50, close to the existing phone-match harness's factor of 39. Expert gets 18 ms for a normal search and 30 ms for a cold search. Its visit floor can extend a move to 100 ms, or 200 ms on its largest boards. Pondering gets up to 68 ms per opponent turn. This keeps the full battery practical while leaving the shipped search and visit settings in place. Use the same `--scale` for both runs when comparing scores.

The final report shows each map's wins, losses and draws. The overall score averages the map scores, with a draw worth half a win. The rough 95% interval bootstraps whole maps, keeping their paired games and variants together. The verdict indicates a lead when the interval excludes 50%. A game with no legal move or 400 bot plies is a draw. An illegal move or bot crash forfeits the game and gives the run a nonzero exit status.

## Stop early with SPRT

```sh
node harness/scoreboard.js --a expert --b expert@v0.17.74 --sprt --out log/trial-sprt.jsonl
```

The test compares an expected A score of 50% (H0) with 53% (H1), with nominal alpha and beta both at 5%. It uses the five seat-swapped pair scores from 0% to 100% in 25-point steps. For each hypothesis it fits the bucket probabilities subject to that expected score. It checks the log likelihood ratio after every complete pair, in fixture order. The bounds are −2.944 for H0 and +2.944 for H1. If neither bound is reached, the result is inconclusive at the suite limit. Fixed maps and repeated setups can correlate pairs, so treat the decision as evidence from this suite. [Fishtest's statistical model](https://official-stockfish.github.io/docs/fishtest-wiki/Fishtest-Mathematics.html)

SPRT uses at most two workers so it can stop before starting the next pair. Use a fresh output file to play a new match or point at a completed fixed run to replay the same games in fixture order. A resumed run keeps its finished games and checks the first crossing before scheduling new work. The report prints the count of games evaluated and how many were newly played. The SPRT score weights every game equally. The existing per-map summary weights every represented map equally and describes the games used at the stop.

## Baselines

Current Expert scored **53.3%** against itself in 24m 57s. The rough 95% interval was 49.8%–57.4%. A won 158 games, B won 145 and three were draws. Both seats used the same bot, so differences of a few points can appear in a single run. [Self-play games](../results/scoreboard-v1-expert-self.jsonl)

Current Expert scored **52.1%** by map against Expert at v0.17.74, with a rough 95% interval of 48.8%–55.4%. A won 161 games, B won 144 and one was a draw. There were no illegal moves. The resumed run preserved 295 completed games and played the remaining 11. [Tagged baseline games](../results/scoreboard-v1-expert-v0.17.74.jsonl)

Replaying this baseline with `--sprt` evaluated all **306 games**. A's pair score was **52.8%** and the final log likelihood ratio was **+1.057**, leaving the test **inconclusive**.
