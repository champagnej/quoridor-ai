# Architecture

The app is plain JavaScript in `src/`, loaded by script tags with no build step. The bot runs in web workers.
This page lists the files and how they fit. For a rule or number, read the code, since this page is only a map.

## How it fits

* `src/index.html` loads the scripts. `controller.js` owns the game and starts a worker when the bot must move.
* `game.js` holds the rules. `view.js` draws the board and the pages, and sends the player's moves to the controller.
* The worker runs `bot.js` on `engine.js` (the standard 9x9 board) or `engine-any.js` (any map), and sends back a move and a win chance.
* `recorder.js` saves each move as it happens.
* `analysis.js` replays a saved game through the bot in `analysis-worker.js`.

## Rules and games

* `src/js/game.js`: the rules and the game state, in the model-view-controller style. It is the source of truth for legal moves.
* `src/js/game-four.js`: the four-player game (labs).
* `src/js/maps.js`: custom map format, validation and links.
* `src/js/ai.js`: the original Monte Carlo bot by Kyutae Lee. Parts of it are still loaded by the page and the analysis worker.

## The bot

* `src/js/engine.js`: fast rules engine for the 9x9 board, with bitboards. It plays by exactly the rules of `game.js`.
* `src/js/engine-any.js`: the same idea for any board size and map.
* `src/js/bot.js`: Monte Carlo tree search on the engine. It reuses its tree between moves and returns a win chance.
* `src/js/neteval.js`: turns a position into numbers and runs the small learned evaluation.
* `src/js/net-weights.js`: the trained weights, packed by `harness/export-web.js`. Do not edit by hand.
* `src/js/endgame.js`: exact solver for positions where nobody has fences left.
* `src/js/waiting.js`: exact solver for standoffs where only waiting fences are left.
* `src/js/worker.js`: the play worker. It sets the strength of each level (search cap, time cap, thinking on your turn).
* `src/js/search.js`: an alpha-beta search. The app does not load it.
* `src/js/four-bot.js`: the four-player bots (labs).
* `src/js/four-worker.js`: runs the four-player bot.

## Pages and interface

* `src/js/controller.js`: connects the game, the view and the workers. It also handles undo and redo.
* `src/js/view.js`: the board, the new game card, the pages and the settings.
* `src/js/map-editor.js`: the map editor and the sliding pickers on the new game card.
* `src/js/customize.js`: themes and board looks. It changes no game logic.
* `src/js/howto.js`: the how to play page.
* `src/js/pages.js`: the labs flag (`labsOn()`) and the tabs in About and Analysis.
* `src/style.css`: all styles and theme colors.
* `src/index.html`: the page and the script order.
* `src/bench.html` and `src/js/bench-worker.js`: a speed check for phones.

## Analysis and puzzles

* `src/js/analysis.js`: replays a game and marks inaccuracies, mistakes and blunders from the bot's win chance.
* `src/js/analysis-worker.js`: runs that work off the main thread.
* `src/js/analysis-board.js`: the analysis panel, graph and move list.
* `src/js/tactics.js`: puzzle checking and the daily puzzle choice (labs).
* `src/js/tactics-page.js`: the puzzle page (labs).
* `src/data/puzzles.json`: the puzzle set.

## Solved small maps (labs)

* `src/js/solve-map.js`: solves a small map completely, so every position has a proven result.
* `src/js/solve-worker.js`: solves in the background and saves the table in IndexedDB.
* `src/js/solve-card.js`: the "Solve this map" line on the new game card.
* `src/js/perfect-worker.js`: the Perfect level. It wraps `worker.js` and plays from the solved table.

## Recording and online

* `src/js/recorder.js`: saves games in the browser, uploads them unless the player turned it off, and holds `APP_VERSION` and `BOT_VERSION`.
* `src/js/online.js`: online play with a friend link (labs). The browser asks the server for news by polling.
* `server/`: a Cloudflare Pages Function with a D1 database. It collects games and runs online games. It is not deployed yet.
  * `server/functions/api/[[route]].js`: the API routes.
  * `server/lib/online.mjs`: online game logic and clocks.
  * `server/lib/rules.gen.mjs`: `game.js` and `maps.js` as a module, so the server checks moves with the app's own rules. Rebuild it with `node server/build-rules.js`.
  * `server/migrations/` and `server/schema.sql`: the database.
  * `server/wrangler.toml` and `server/public/`: deploy settings. `docs/online-deploy.md` explains how to deploy.

## Offline

* `src/sw.js`: the service worker. Its `CACHE_NAME` is changed at release time.
* `src/meta/`: the manifest and icons.

## Tests

* `tests/`: the Node test runner, one file per area. Run `npm test`.
* `tests/rules.test.js` and `tests/engine-diff.test.js` check the engine against the original `game.js`.

## Harness

Scripts for matches, training and tuning. They are not part of the app.

* `harness/match.js`, `bots.js`, `any-match.js`, `map-match.js`: bot against bot matches.
* `harness/selfplay.js`, `sparring.js`, `train.py`, `export-web.js`: make training data, train the network and pack it into `net-weights.js`.
* `harness/tune-levels.js`: suggests level caps from player ratings.
* `harness/bot-versions.js` and `bot-versions.json`: the bot version record.
* `harness/serve.py`: local server that saves games to `games/`.
* `harness/build-site.js`: builds the folder GitHub Pages serves, with old versions kept under `v/`.
* `harness/games.js`, `analyze-game.js`, `players.js`, `pull-games.js`: study saved games.
* `harness/find-puzzles.js`, `tactics.js`: build and check puzzles.
* `harness/advisor/`: research scripts for sealing, waiting and endgame analysis.
* `harness/map-set/`: maps used by the match scripts.
* `bench/`: speed checks and the original bot for comparison.
* `results/`: match records.

## Docs

* `docs/bot-and-results.md`: the bot's design, match results and training recipe.
* `docs/known-limits.md`: known problems.
* `docs/online-deploy.md`: how online play works and how to deploy it.
* `docs/sealing-territory.md`, `docs/advisor-notes.md`, `docs/bot-log.md`, `docs/plan-1.1.md`, `docs/ui-asks.md`: research and planning notes.
