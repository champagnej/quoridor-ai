# Ratings for Quoridor: what "done" means, and how we check the numbers are sane

Written 2026-12-06 from his ask (via Duet): a rating scale, a player's rating from their games, a rating for each bot
with bots tuned to set ratings, and rated puzzles. Then the longer vision carried over from his chess project.

## What the chess project taught us (Chess_Tracker, CATCH_UP.md, 2026-09)

- **The most useful output was the simplest.** Splitting his mistakes into "should have caught it" (a quick search
  already saw it, 66%) and "genuinely hard to see" (only a deep search found it, 34%) beat every model.
- **The personal model mostly learned his openings.** Its gain was +34 points in the opening and slightly negative in
  the middlegame and endgame, where training matters.
- **Small data sank it.** 529 test positions gave a 95% interval of -0.7 to +13.3 points. Pretraining on 1.5 million
  Lichess positions didn't help.

Quoridor has far less human data than chess: 197 saved games on this PC (12/6), most of them his. So the plan
builds what works with little data first (ratings, the mistake split, rated puzzles), and starts the data collection
that the human-move model needs later.

## The scale

- Elo-style: a 400-point gap means the stronger side scores about 91%.
- **One pool to start:** standard 9x9 with 10 fences each. Map games, odds and head starts stay unrated for now, as
  they already are for level tuning. Each map family can get its own pool later, as lichess does per variant.
- **The anchor:** Expert is pinned at 2100 (his call 12/6: "Everything based off Expert"). Every other number is
  measured against it, so the scale can't drift.
- **Targets (his calls 12/6: "aim to have the bot strengths ~300 elo apart", then "Everything based off Expert"):** Expert is the anchor, pinned at 2100. Strong 1800, Good 1500, Average 1200, Novice 900, so each level is 300 below the one above it (the stronger side scores about 85%). Tune top down: Strong against Expert, then Good against the tuned Strong, and so on. The full round robin then checks the whole ladder at once.
- The model includes a first-move advantage, measured from the games, so a win as White counts a little less.

## Done means

### 1. Bot ratings (the ruler everything else is measured with)
- Every level has a rating with a 95% interval no wider than ±40, from a round robin with variety on.
- Each tuned level sits within ±50 of its target.
- A ship gate (`harness/ratings-check.js`) fails if a bot change moves a level by more than 60 without a retune. It
  works like the tactics gate.

### 2. A player's rating
- Glicko-2: a rating plus an uncertainty. A new player starts at 1200 with high uncertainty. The number shows as
  provisional ("1340?") until the uncertainty is small.
- Games against bots count as games against their known ratings. Online games against people count once online play
  is live.
- **Rated games:** finished standard games, including resigns (a loss). Aborted games, undos, odds and map games
  don't count.
- Past games count: a player who already has saved games gets a rating right away.
- **Shown simply:** next to the player's name, plus "+14" after a game. Behind ?labs=1 first.

### 3. A rating from a single game (game review)
- Analysis turns a game's move quality into a rating estimate ("you played like about 1400 in this game"). This works
  on bot games, online games and imported Barricade games.
- It's calibrated on bot games, where the true rating is known.

### 4. Puzzle ratings
- Each puzzle has a rating. Solving is a game between the solver and the puzzle, as on lichess, and both ratings
  move.
- **Starting ratings come from bots:** bots at known ratings try every puzzle, and the puzzle's rating is set where
  a solver of that rating succeeds half the time.
- Players get a separate puzzle rating, and the Tactics screen serves puzzles near it.

## How we check the numbers are sane

Every check prints numbers and a pass or fail.

1. **Ratings predict results.** Fit the ratings on adjacent level pairs only (Novice vs Average, Average vs Good, and
   so on). Then predict the pairs that were left out (Novice vs Good, Average vs Strong). Pass: every predicted
   score is within 5 points of the real one, or inside its 95% interval.
2. **Calibration.** Over all bot games, bucket the predicted win chances (50-60%, 60-70% and so on). Pass: each
   bucket's real win rate falls inside the bucket.
3. **Stability.** Fit twice on two random halves of the games. Pass: every level agrees within ±40.
4. **The player estimate finds a hidden rating.** Make "mystery players": bots at in-between strengths, whose true
   rating we measure separately. Let them play the levels the way a person would, moving up after wins. Pass: after
   20 games the estimate is within ±100 in 90% of runs, and the shown interval covers the truth about 95% of the
   time.
5. **The single-game estimate.** On held-out bot games, pass: the median error is under 150 for one game and under 75
   averaged over 10 games.
6. **Puzzle ratings.** Bots of known rating that didn't set the starting ratings try the puzzles. Pass: their solve
   rates follow the predicted curve, within 5 points per bucket.
7. **Real people, once there's data.** Ratings must predict his held-out games against the levels better than
   "every level wins its usual share". Online games then become the real test, since people play people.

Cost: Expert takes about 1 s a move, so its pairs dominate. About 400 games per pair, at most 3 threads. It runs from the queue.

## The vision, in Quoridor (from his chess notes), in order

1. **His mistake split, now.** Run the chess project's "should have caught it / hard to see" split on his Quoridor
   games, by theme (races, fence fights, sealing, waiting games). This needs no model and gives his first weakness
   report.
2. **A trainer that serves his weak spots.** Rated puzzles, filtered to the themes where he loses the most points
   and set near his puzzle rating. Check: his solve rate on those themes rises over a few weeks.
3. **Collect human data.** Online play, uploads and imports, each game tagged with both players' ratings. The
   human-move model waits until a learning curve shows there's enough data, not before.
4. **A "human at rating R" model,** like Maia in chess: it predicts the move a player of that rating would make.
   Check: top-1 accuracy beats "play the bot's best move" on held-out human games, measured separately for the
   opening, middlegame and endgame, since chess showed that gains hide in the opening.
5. **Personalized to one player,** validated by a bot that plays like him. Check: it predicts his held-out moves
   better than the rating-level model, and he plays it and judges whether it feels like him.
6. **The phone app and the video:** the app already is one (a PWA). The video idea is in the hub.

## Order of work
- R1: bot round robin plus a fit with intervals, with checks 1-3 (CPU-heavy, so it starts first).
- R2: tune the level caps to the targets, then refit. The live levels change only after he looks (Thursday).
- R3: player Glicko-2 from saved games, checks 4-5, shown behind labs.
- R4: puzzle ratings from bot solvers, check 6. This needs puzzles round 2.
- R5: his mistake split by theme (vision step 1).
