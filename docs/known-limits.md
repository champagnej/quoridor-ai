# Known limits

These are problems we know about and chose not to fix before v1.0.0. They are kept for future work (his ask,
2026-12-05: "put all the known limits in a log somewhere for future working").

How to use this file:
- Add a limit when you find one and decide not to fix it now. Give its source and where it lives in the code.
- When one gets fixed, move it to "Fixed" at the bottom with the version that fixed it. Don't delete it.
- "Plausible" means a reviewer read the code path but nobody reproduced it.

## The app

**Two open tabs can mix up one game.** A second tab resumes the same newest unfinished game (recorder.js closeStale,
index.html resume). Each tab then saves its own copy over the other's, so the last one to save wins.
- Source: the v1.0.0 code review, 12/5, finding 8. Plausible.
- Fix idea: one tab owns a game. A second tab opens it read-only, or starts its own game.

**The Games list keeps only the newest 200 games in the browser.** Older ones drop out of the list (recorder.js:214).
- With "Send my games" on, the server still keeps every game, so nothing is lost. With it off, those older games
  are gone. That fits his rule ("never gets deleted unless the player specifically opts out").
- Fix idea: store games in IndexedDB, or load older games back from the server.

**Saving can fail silently when browser storage is full.** Each save rewrites up to 200 games, each with up to 300
undo branches (recorder.js save). A player who undoes a lot could hit the storage limit. After that, a reload stops
resuming the game and results stop saving, and the catch hides the error.
- Source: the v1.0.0 code review, finding 12. Plausible.
- Fix idea: one storage key per game, and a visible note when a save fails.

**The board once showed shifted right, cut to 3 columns.** That was after About > Games, then Play, at about 411 px.
A reload fixed it, and it didn't come back.
- Source: the fresh-visitor test of 0.17.101, 12/5, finding 5. Not reproduced: a 375x812 phone retry, both from a
  game and from New game, drew the board normally (UI thread, 0.17.106).
- Fix idea: if it comes back, note the screen size and whether a game was on, then check `.app`'s grid areas.

**A tap once landed on the wrong About tab after the page resized mid-session.** One report, no steps.
- Source: the fresh-visitor test of 0.17.101, 12/5, finding 7. Not reproduced.

**An edited featured map shows twice on the Public tab.** His 7 public maps are built into the app (maps.js
FEATURED), and identical server copies are merged away. If he edits one, his edited copy is a different map, so it
shows as its own public entry next to the built-in one until the built-in copy is updated in the code.
- Source: the coordinator's brief, 2026-12-05.
- Fix idea: give featured maps fixed ids and let the server copy replace the built-in one.

**There are no accounts.** A player is a random guest id kept in one browser. Clearing site data or switching
devices makes a new player, and games don't follow. Guest profiles part 1 is open in docs/ui-asks.md.

**Editor tools toggle without warning.** For example, using the goal tool on a square that's already a goal
removes it, with no hint.
- Source: the fresh-visitor map test, 12/5.

## The game server (server/)

**Public maps have no moderation.** Any name up to 60 characters shows to every player. Names render as text, so
they can't run code, but nothing stops a rude name.
- Source: the v1.0.0 code review, finding 11.

**The browser picks its own guest id, so a script could fill the server.** The limits are 100,000 games, 5,000
public maps and 50,000 archived map versions. Past a limit, new data is refused. Old data is never deleted.
- Fix idea: a cap per guest per day, or rate limits by IP address.

**Database size.** On 12/5 the server held 228 games averaging 4,951 bytes, a 1.5 MB database (from a query
on the live database). At that size, 100,000 games is about 500 MB. That's roughly D1's free-plan database size
limit, but that limit is unchecked.

**One map upload holds all of a player's maps.** The app sends a player's whole map set in one request. The
request limit is 300 KB, with at most 300 maps. A player past either limit gets nothing saved.

## The bot (the v1.1.0 goal: it beats him on any map, when it picks its side)

**It loses on small and mid boards with unlimited fences.** He's 35-33 against Expert on unlimited-fence custom
maps since 12/4 (games/remote). He also beat it on Escape 18x18 and 8x8, and on 9x9 with unlimited fences.
- Cause: problem 18 in docs/sealing-territory.md. Below the root, the search almost never visits quiet maze
  fences, which get a prior of about 0.04%. So its reads swing badly both ways.
- The plan is in that doc's "Next steps (12/5, 6:30 PM)": a goal-set seal measure, then prior credit for the
  first fence of a cheap seal.

**Seal race mode 4 (300+ cells) loses to pure attackers.** It loses by about 24 steps a game against the old
attack-only bot at all 4 starts tested (results/playouts6.jsonl). It does beat a seal-race opponent.
- Source: docs/sealing-territory.md, problems 16-17.

## Testing limits

**The built-in browser pane is 411 px wide at its "desktop" size.** Desktop layouts tested there were judged from
DOM sizes, not seen. Check desktop layout on a real window before calling it done.

## Fixed

(None yet.)
