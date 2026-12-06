# Quoridor AI

Quoridor is a board game where each player races a pawn to the far side and places fences to slow the other one down.
This is a free, open source Quoridor app that runs in a phone or desktop browser. It has a bot with five levels,
a map editor, game analysis and exact solvers for small maps.

Play it: https://champagnej.github.io/quoridor-ai/

The goal is to be as good as any Quoridor site, completely free, and fully open source.

## What is in it

* **Bot levels.** Novice, Average, Good, Strong and Expert. The bot is a Monte Carlo tree search on a fast bitboard
  engine, with a small learned evaluation. Strong and Expert also think while you do.
* **Any map.** A map editor sets the board size, permanent fences, barriers, starting squares, goal squares and how
  many fences each side has. A map travels in a link, so it opens on another device with no sign-in.
* **Analysis.** Every finished game can be replayed with the bot's win chance for each move and the moves flagged as
  inaccuracies, mistakes and blunders.
* **Exact endgames.** Once neither side has fences, the result is solved exactly. A strong bot then wins by as many
  steps as it can.
* **Game records.** Games are saved in the browser, with the lines that were undone. They are uploaded to the
  author's server unless you turn "Send my games" off in About.
* **Works offline.** The page is a PWA with a service worker.

### In testing, behind `?labs=1`

Open the page once with `?labs=1` on the end of the address to turn these on. `?labs=0` turns them off.

* Tactics puzzles, with a daily puzzle.
* Local two-player and four-player games, with bots that can fill the seats.
* A Perfect level on small maps that the app can solve completely.
* Online play with a friend link. The code is in `server/` and it is not deployed yet.

## Run it locally

The app is plain JavaScript in `src/`. There is no build step and no dependency to install.
A recent Node.js is needed for the tests. Python 3 is needed only for the small local server and for training.

```
python harness/serve.py 8795
```

Then open http://127.0.0.1:8795/. The server serves `src/` and saves your games to `games/` on your computer.
Pick any free port of your own. Any static file server pointed at `src/` also works, for example
`python -m http.server 8795 --directory src`.

Some ports are used by other tools on the author's machine (8792, 8790, 8080, 8188, 8443, 8444 and 11434).
If you run several things at once, avoid those.

## Run the tests

```
npm test
```

This runs every file in `tests/` with the Node test runner. It takes a minute or two.
It checks the rules, the engines, the bot, the analysis, the maps, the solvers and the server code.

## More

* [CONTRIBUTING.md](CONTRIBUTING.md) explains how to propose a change.
* [docs/architecture.md](docs/architecture.md) lists the files and how they fit together.
* [docs/bot-and-results.md](docs/bot-and-results.md) has the bot's design, match results and training recipe.
* [CHANGELOG.md](CHANGELOG.md) has version by version notes.
* [docs/known-limits.md](docs/known-limits.md) lists problems we know about.

## License

Everything except the original game code is under the GNU Affero General Public License v3.0 or later
([LICENSE](LICENSE)). You may use, change and share it. If you run a changed version for others, including as a
website, you must publish your source under the same license.

The project began as a fork of [gorisanson/quoridor-ai](https://github.com/gorisanson/quoridor-ai) by Kyutae Lee.
His original code is under the MIT license ([LICENSE-MIT](LICENSE-MIT)).
