# The bot, its results and the original README

This was the project README before the open-source overhaul. The top README now covers the overview.
This is a fork of [gorisanson/quoridor-ai](https://github.com/gorisanson/quoridor-ai) by Kyutae Lee (MIT license, kept as is in [LICENSE-MIT](../LICENSE-MIT)).

**License:** everything else is free software under the GNU Affero General Public License v3.0 or later
([LICENSE](../LICENSE)), the same license lichess uses. Copyright (C) 2026 champagnej. You may use, change and share
it, but anyone who runs a changed version for others, including as a website or app, must publish their source
code under the same license.
The rules, the board and the page are his. The bot behind every level is new.

Play it in a phone or desktop browser: https://champagnej.github.io/quoridor-ai/

## What changed

Version by version notes are in [CHANGELOG.md](../CHANGELOG.md).

* **A new rules engine.** Positions live in bitboards, so the bot searches about 5x more positions per second
  than the original code. Its rules are checked move by move against the untouched original game.js, plus
  tests for the official rulebook's jump and fence cases.
* **A new search.** Monte Carlo tree search that reuses its tree between moves, steers toward moves that
  lengthen the opponent's path, and plays the endgame perfectly once both players are out of fences.
* **A learned evaluation.** Instead of judging a position only by the shortest-path race, a small neural
  network looks at both pawns, every fence, and both players' distance from every square. It was trained on
  the bot's own self-play and on games against the original bot (details below).
* **Levels tied to the original strengths.** Every level runs the new bot with a search cap set so it plays
  about as well as the original level, and replies quickly.
* **Game recording.** Games are saved in the browser so losses can be studied, including the lines
  that were undone. Nothing leaves the device on this site.
* **A cleaner page.** One card to pick the level and your pawn, a strip for each player with the walls
  left, tinted goal rows, a light and a dark theme, and a layout for phones and one for wide screens.
* **Level ratings.** After each game the page asks how the level felt for its name (1 too easy, 3 about
  right, 5 too hard) and saves the answer with the game. "Export my games" in About downloads them all.
* **Thinking on your turn.** Strong keeps searching for up to 2 s while you think, and Expert for up to 10 s, so when you
  play the move they expected, they already know a lot about the position and answer quickly. Strong thinks
  ahead at most one move's worth of searches, so it stays below Expert. An undo no longer throws the search
  away, and when your move surprises Expert, it takes up to 1.5 s instead of 0.9 s. Both stop early once no
  other move could catch up. Novice to Good don't: there, stopping early saved about 40% of the searches
  but leaned weaker in bot-vs-bot tests (88 of 180 at Good).
* **A floor for Strong and Expert.** On a slow device these levels keep searching past their usual time
  until Strong has done its full 16,000 searches and Expert 32,000. Strong never goes past 1.2 s, and Expert
  never past 5 s, so Strong is never slower than Expert. Expert also thinks through your whole turn (up to
  10 s or 100,000 positions), so on a slow phone it uses your thinking time too.
* **Winning by as much as it can.** Once you are out of walls and Strong or Expert can force the win, an
  exact search picks the line that leaves you the furthest from your goal. The result card shows the margin
  ("Strong AI wins by 6 steps", "You win by 2 steps!"), and each game record keeps it.
* **Resign.** Gives the game to the bot after a confirm. The game is saved as a loss marked `resigned`,
  and undo and redo stay off for it.

## Results

Bot vs bot, sides swapped every game, 0.9 s per move unless noted. Every game is in `results/`.

| Match | Score |
|---|---|
| Expert (learned evaluation) vs the original Strong (60,000 rollouts) | 22 of 28 (79%), 12 of 13 when moving second |
| Expert (learned evaluation) vs the hand-made Expert | 45 of 60 (75%) |
| The first learned Expert, before training on games against the original | 22 of 41 against Strong, 6 of 20 moving second |
| Hand-made Expert vs the version before it, 0.3 s per move | 38 of 40 |

Replayed on the two games a person won against earlier versions, the learned Expert sees the trap coming.
In one it rates its chances at 31% while the old bot still says 64%, and in the real game the old bot stays at 50% or above for
7 more moves. In the other it places a fence where the old bot walked into the trap.

| Level | Search cap per move | Time cap | Against the original level |
|---|---|---|---|
| Novice | 120 | 0.1 s | won 16 of 30 |
| Average | 320 | 0.1 s | 250 won 5 of 23, 400 won 16 of 23 |
| Good | 7,000 | 0.25 s | 6,000 won 4 of 9, 8,000 won 11 of 19 |
| Strong | 16,000 | 0.5 s | won 4 of 6 |
| Expert | none | 0.9 s | see above |

The search cap keeps a level equally strong on a fast or a slow device. Every reply takes at least 0.1 s.
The caps were set with the first learned network, so with the current one a level may play a little stronger than listed.

## The learned evaluation

`src/js/neteval.js` turns a position into numbers, always from the view of the player to move, and runs a
small network (474 inputs, 32 and 16 hidden units). The fence part of the first layer depends only on where
the fences are, not on where the pawns stand, so it is cached per fence layout. That keeps the search almost
as fast as before.

The recipe that worked:

1. The bot played itself with the hand-made evaluation, about 180,000 positions in all (`harness/selfplay.js`).
   It also played about 330 games against the original bot, which fences early and builds boxes, a style it never meets
   against itself (`harness/sparring.js`, 21,000 positions, counted three times in training).
2. The network learned to predict the search's own win estimate for each position (`harness/train.py`, PyTorch).
3. The weights were packed into `src/js/net-weights.js`. A test checks that the JS and PyTorch outputs match.

Two things did not work:

* The first network lost 23 of 24 games at equal search. A small network cannot work out "my distance to the goal" from the
  pawn's square and the distance map on its own, so that distance is now an input.
* Training on who won the game, or on games played by the network's own bot, made it worse. A network
  trained on the second kind won 9 of 100 against the first good one. Learning from the hand-made search's estimate was what helped.

## Running it

```
npm test                                   # rules, engine and network tests
node harness/match.js --a "new:timeMs=900" --b "orig:sims=60000" --games 100 --out results/x.jsonl
node harness/selfplay.js --out train/gen1.bin --threads 8 --sims 12000
node harness/sparring.js --out train/spar.bin --threads 8 --sims 12000
python harness/train.py --data train/spar.bin train/spar.bin train/spar.bin train/gen1.bin --out train/net.json --h1 32 --h2 16 --zw 0
node harness/export-web.js train/net.json  # writes src/js/net-weights.js
python harness/serve.py                    # play locally at http://127.0.0.1:8823, games saved to games/
node harness/tune-levels.js [export.json]  # suggested level caps from your ratings (games/ by default)
```

---

The original README follows.

# Quoridor AI based on Monte Carlo Tree Search

[Quoridor](https://en.wikipedia.org/wiki/Quoridor) is an abstract strategy game played on a board of 81 (9x9) square spaces where the objective is to get your pawn to the opposite side of the board.

This AI agent playing Quoridor is based on [Monte Carlo tree search (MCTS)](https://en.wikipedia.org/wiki/Monte_Carlo_tree_search). Pure MCTS resulted in a poor performance. The performance was significantly improved after applying some heuristics. I added heuristics to the selection, expansion and simulation phase of the tree search (and also to post processes after search). You can see some of them on the "Some Heuristics Included" section below. If you want to see all the heuristics or their implementation details, refer to the comments in the source code. (Find the word "heuristic".)

You can play against this AI on the website (or web app) https://gorisanson.github.io/quoridor-ai/.

[![Play-Quoridor-against-AI-logo](./src/meta/icons_192.png "Play Quoridor againt AI")](https://gorisanson.github.io/quoridor-ai/)

The number of rollouts per move for each AI level on the website is following.

| Level   | Rollouts per Move |
| -----   | ---- |
| Novice  | 2,500 |
| Average | 7,500 |
| Good    | 20,000 |
| Strong  | 60,000 |

## Some Heuristics Included in the latest version (v0.3)
* The branching factor of Quoridor is high due to a bunch of possible positions to place a wall. (There are 64 (8x8) possible positions if there is no wall on the board.) So I used a heuristic which only considers "probable" next walls to lower the branching factor. I used this heuristic on the selection/expansion phase and the rollout phase of MCTS. "Probable" next walls are the followings.
    
    1. Near the pawns (to disturb the opponent's pawn or support the player's pawn)
    1. Near the already placed walls
    1. Leftmost or rightmost horizontal walls

* On the rollout phase of MCTS, move the pawn to one of the shortest paths with a certain probability A. And with the rest probability 1-A, place a ("probable" next) wall randomly if there are walls left, otherwise, move the pawn backwards to give some penalty to having no left walls. (I set A = 0.7)

* On the selection/expansion phase of MCTS, if the opponent has no walls left, the player moves their pawn only to one of the shortest paths or places a wall only to interrupt the opponent's path (not to support their pawn). This heuristic lowers the branching factor on the end phase of a game.

* Some common openings are included. This heuristic is only effective less than 6 plies.  


## Previous Works

There are some previous works done by others.
(For available previous agents, I matched my agent against them to compare. You can see the results on the "Result" section below.)

* Victor Massagué Respall, Joseph Alexander Brown and Hamma Aslam. *[Monte Carlo Tree Search for Quoridor](https://www.researchgate.net/publication/327679826_Monte_Carlo_Tree_Search_for_Quoridor)*. 2018. - This paper led me to apply MCTS to my agent. Although I couldn't find the source code of the AI agent on this paper, just knowing the viability in advance was very encouraging to me.

* [Daniel Borowski's Quoridor AI](https://danielborowski.github.io/site/quoridor-ai/display.html) - It's hard for me to figure out his AI algorithm from his source code. But I could find [his comment on reddit](https://www.reddit.com/r/learnprogramming/comments/461woc/cminimax_implementation_for_quoridor/d01yo1m?utm_source=share&utm_medium=web2x) which says "I "sort of" implemented minimax with a depth of ~2 (hehe)."

* [Martijn van Steenbergen's SmartBrain 4](https://github.com/MedeaMelana/quoridorai) - This agent uses negamax of depth 4 with some heuristics (In his implementation, there are also SmartBrain 1, SmartBrain 2 and SmartBrain 3, each of which uses negamax of depth 1, 2 and 3 respectively. But, obviously, SmartBrain 4 is the strongest.)

## Results
The following tables is a comparison of my 60k agent (Strong) to other agent types. The agents from "2.5k agent (Novice)" to "180k agent" are all my AI agents with difference between them being the number of rollouts. For the 60k agent, half of the games were played as the light-colored pawn and the other half as the dark-colored pawn (assuming the light-colored pawn moves first). But against Dainel's Quoridor AI, the games were played as the light-colored pawn only, since his AI only takes the dark-colored pawn. Against Daniel's Quoridor AI and Martijin's SmartBrain 4, the matches are done manually by referring to the move from my 60k agent and playing it against them, and vice versa.

uctConst is the exploration parameter used in UCT(Upper Confidence Bound 1 applied to trees).

### Result of 60k v0.2 with uctConst = 0.5

| Opponent | Number of games played (as the light-colored / as the dark-colored for 60k) | Wins as the light-colored for 60k | Wins as the dark-colored for 60k | Percentage of Wins for 60k | Lower Confidence Bound (95%) | Upper Confidence Bound (95%)
| -------------------- | ----- | ---- | ---- | --- | --- | --- |
| 2.5k agent (Novice) v0.2  | 100 (50/50) | 46 | 38 | 84% | 75.3% | 90.6% |
| 7.5k agent (Average) v0.2 | 100 (50/50) | 39 | 36 | 75% | 65.3% | 83.1% |
| 20k agent (Good) v0.2     | 100 (50/50) | 31 | 33 | 64% | 53.8% | 73.4% |
| 120k agent v0.2          | 100 (50/50) | 26 | 25 | 51% | 40.8% | 61.1% |
| 180k agent v0.2           | 100 (50/50) | 23 | 20 | 43% | 33.1% | 53.3% |
| Daniel's Quoridor AI | 20 (20/0) | 15 | 0 | 75% | 50.9% | 91.3% | 
| Martijn's SmartBrain 4 | 10 (5/5) | 4 | 4 | 80% | 44.4% | 97.5% |

When I played against them by myself, I thought Martijn's SmartBrain 4 was stronger than Daniel's Quoridor AI. But, interestingly, the 60k agent seems to play better against Martijin's SmartBrain 4. In some matches, the play of Daniel's Quoridor AI somehow made the 60k agent exhaust walls too quickly and lose the game.

Martijn's implementation of Quoridor allows the diagonal jump even if there is not a wall or the board edge behind the pawn to be jumped. (The original Quoridor rule allows the diagonal jump "only if" there is a wall or the board edge behind the opponent's pawn to be jumped.) In a match against Martijn's SmartBrain 4, the 60k agent won the match although this out-of-the-rule diagonal jump was played twice by SmartBrain 4. This match is included on the statistics of the table above. And in another match, the out-of-the-rule diagonal jump was played by SmartBrain 4 when there were no left walls for both players and the win or lose was to be decided by whether the jump is accepted or not. So I nullified this match.

### Result of 60k v0.3 with uctConst = 0.2

| Opponent | Number of games played (as the light-colored / as the dark-colored for 60k) | Wins as the light-colored for 60k | Wins as the dark-colored for 60k | Percentage of Wins for 60k | Lower Confidence Bound (95%) | Upper Confidence Bound (95%)
| -------------------- | ----- | ---- | ---- | --- | --- | --- |
| 2.5k agent (Novice) v0.3  | 100 (50/50) | 48 | 50 | 98% | 93.0% | 99.8% |
| 7.5k agent (Average) v0.3 | 100 (50/50) | 43 | 39 | 82% | 73.1% | 89.0% |
| 20k agent (Good) v0.3     | 100 (50/50) | 32 | 26 | 58% | 47.7% | 67.8% |
| 60k agent (Strong) v0.2 with uctConst = 0.5     | 100 (50/50) | 37 | 30 | 67% | 56.9% | 76.1% |
| Daniel's Quoridor AI | 20 (20/0) | 18 | 0 | 90% | 68.3% | 98.8% | 
| Martijn's SmartBrain 4 | 4 (2/2) | 2 | 2 | 100% | 39.8% | 100% |

The 60k v0.3 agent won 67 out of 100 games against the 60k v0.2 agent. 

In a match against Martijn's SmartBrain 4, the 60k agent won the match although the out-of-the-rule diagonal jump was played once by SmartBrain 4. This match is included on the statistics of the table above.

## References

* Victor Massagué Respall, Joseph Alexander Brown and Hamma Aslam. *[Monte Carlo Tree Search for Quoridor](https://www.researchgate.net/publication/327679826_Monte_Carlo_Tree_Search_for_Quoridor)*. 2018.

* Levente Kocsis and Csaba Szepesva ́ri. *Bandit based Monte-Carlo Planning*. 2006.

* Peter Auer, Cesa-Bianchi and Fischer. *Finite-time Analysis of the Multiarmed Bandit Problem*. 2002.


