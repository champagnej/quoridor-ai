# Plan for 1.1 and after

**The goal (his words, 12/5):** "my goal is to be at least as good as anything out there, and then be completely
free and fully open source". In short, the lichess of Quoridor. The bar today is Barricade (barricade.gg): 5 bot
levels, ranked online play, 4-player, daily puzzles and game review, behind ads and a $5.99 a month Premium.

Written 2026-12-05 from his list ("Multiplayer (online), Multiplayer (local), Tactics, Improved bots on any size map")
and his answers the same night. His words are quoted. Everything else is the plan, open to change.

## Now (1.0.x): the bot stops replaying the same game

Kevin's rematch on 12/5 repeated the first 9 moves of his first game, because Expert answers the same moves the same
way. Anyone who beats it once could replay the line. The fix picks at random among moves that are nearly as good as
the best one, and it ships only if a match shows no loss of strength. His answer: "we can do that now".

## 1. Online multiplayer

His answer: "both... any online game is technically live, but we could consider adding correspondence in addition
to live".
- **Live games** with a clock for each side, so nobody can stall.
- **Correspondence games** (a move a day or so): you move when you get to it, and the other player sees it next time
  they open the app.
- **Friend links first.** You send a link and the friend joins. Matchmaking waits until there are enough players.
- **Server:** Cloudflare Durable Objects, one per live game, in the same account as the games server. Needs his OK
  before any server deploy.
- **Disconnects:** a player who drops can rejoin. Every online game is saved like any other (his never-delete rule).
- **No help during the game:** no win chance and no takebacks, like Competitive. Analysis opens after the game.
- **Needs accounts first** (below), so a player is the same person on every device.

## 2. Local multiplayer, and four players

His answer: "i really would like to try 4 player... only if it's not too difficult".
- **Two players on one device**, passing it back and forth. A switch decides whether the board flips each turn.
- **Four players**, as in the official rules: four pawns, one per side, 5 fences each. Each pawn races to the
  opposite side. It starts as a local mode, and online four-player comes later.
- **How hard is four-player?** The rules engine assumes two pawns, so the work is in the game logic, the board
  view and the map editor's start squares. That's moderate. A bot for four players is much harder, so the first
  version is humans only, and a four-player bot is its own later project.

## 3. Tactics

His answer: "basic implementation would be cool". The full idea is in the hub's `ideas/quoridor-tactics.md`.
- **Basic version:** a set of positions from real games where exactly one move wins, each proven by an exact
  solver. You see the position, play a move, and get told right or wrong, with the winning line.
- **Step 1** is a script that scans saved games and proves the positions. Step 2 is the Tactics screen.
- **The same set tests the bot.** A new bot doesn't ship if it solves fewer of them.
- Later: a daily puzzle.

## 4. A better bot on any map

His answer: "you're right..... i may need some help with this one". So this one is a research project, run mostly
on Codex, with Fable as an advisor if he approves the cost.
- **A scoreboard first.** A fixed set of maps: the 7 featured maps, random maps, and every map he has beaten it on
  (Beat the bot). Each new bot plays the current one across the set. "Better" means a higher score on it.
- **Open ends** (from `sealing-territory.md`, section 7):
  - Plans that take several fences. The bot only credits a wall once its last fence lands, so it rarely starts one.
    This is behind most of his 19×19 wins.
  - The 19×19 seal race (0.17.74) shipped untested. Its test matrix is still pending.
  - Steps can wait, fences can't. The bot walks when it should be fencing.
- **One network for every map.** Today "Learn map" trains a network for one map. The next step is a network
  trained on many random maps, so it knows general strategy before it sees a new map. This is also the last
  chapter of his YouTube idea.

## Also planned

- **Accounts:** a name and games that follow you to every device (guest profiles parts 2-3 in `ui-asks.md`).
  Online play needs this.
- **Ratings:** an Elo for each bot level and, once online play works, for players.

## Order

1. Bot randomness (now, 1.0.x).
2. Local two-player, then four-player.
3. Tactics: the scan script, then the screen.
4. The bot scoreboard, then the bot work. This runs alongside everything else.
5. Accounts, then online live and correspondence.

The release split is still open. One option is local play, Tactics and the first bot gains as 1.1, and online play
as 1.2.
