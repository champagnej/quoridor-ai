# Contributing

Thank you for helping. This page says how to propose a change and what a change needs to pass.

## Propose a change

1. Open an issue first for anything big, so we can agree on the idea before you spend the time.
2. Fork the repo and make a branch.
3. Keep the change small and about one thing.
4. Run `npm test` and make sure it passes.
5. Open a pull request. Say what changed and why, and how you tried it.

By contributing you agree that your change is released under the project license, AGPL-3.0-or-later ([LICENSE](LICENSE)).

## Tests must pass

`npm test` must pass before a change is merged. A change to logic should add a test in `tests/`.
Tests use the Node test runner (`node --test`), so there is nothing to install.
One test is marked todo on purpose (the seal-corridor case). It is not a failure.

## The bot version rule

Every saved game records which bot played it, so we can tell which games apply when the bot is tuned.
The bot version is `BOT_VERSION` in `src/js/recorder.js`. It is separate from `APP_VERSION`, which changes with every release.

If you change any of these files in `src/js/`, the bot has changed:
`bot.js`, `engine.js`, `engine-any.js`, `waiting.js`, `endgame.js`, `neteval.js`, `net-weights.js`, `worker.js`.

When the bot changes:

1. Set `BOT_VERSION` in `src/js/recorder.js` to the app version of the release that ships the change.
2. Run `node harness/bot-versions.js`. It rebuilds `harness/bot-versions.json`.
3. Commit both files.

`tests/bot-version.test.js` fails if the bot files changed and these steps were skipped.
Do not change `BOT_VERSION` for a change that leaves those files alone.
A maintainer sets `APP_VERSION` and the `CACHE_NAME` in `src/sw.js` at release time, so leave them alone in a pull request.

## Line endings

The repo stores most files with LF line endings, and `src/js/bot.js` is LF. Keep each file's line endings as they are.
A few files are CRLF, such as `CHANGELOG.md`, `docs/bot-log.md` and `docs/sealing-territory.md`.
Some editors convert a whole file when you save it. That makes the diff show every line as changed.

Before you commit, look at the diff size.

```
git diff --stat
```

If a small edit shows hundreds of changed lines, the line endings were converted. Undo that and save again with the original endings.
`git ls-files --eol <file>` shows which ending a file has in the repo.

## New features

New player-facing features start behind the labs flag. A page load with `?labs=1` turns labs on and `?labs=0` turns it off.
Code checks `labsOn()` in `src/js/pages.js`. A feature leaves labs once it has been tried and is ready.

## Style

* Plain JavaScript in `src/js/`. There is no build step, so do not add one.
* Keep the UI minimal. Use the existing theme variables and components, and do not add a control that repeats one that exists.
* The most important things should fit on the first screen on a phone and on a desktop.
* Never hide the bot's win chance.
* Keep CPU-heavy scripts light. Use few threads, and stop anything you start.
