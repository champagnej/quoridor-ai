# Four-player bot team

On the local app, open `/index.html?labs=1` and choose **New game → 4 players**. Pick any two bot seats and choose **Easy** or **Hard** for both. Select **King of the Hill** for a race to the center. Start the game and move the two human pawns when their turns come up. **Bots %** is the estimated chance that either bot finishes first. The first pawn to reach its goal ends the game. Choose **None (4 humans)** for the original local game.

Easy follows the race order, using a quarter step per seat to break ties. It takes a win immediately and can spend a fence to help its partner catch the leading human. Hard searches for about 950 ms per turn in a worker. At both bot seats it selects moves that improve their combined win chance. It models the other seats with the individual rule player and some noise. The leaf evaluation uses a softmax of the four distances to goal, where each unused fence counts as half a step. A pawn with neither a legal step nor a legal fence passes automatically.

## Fence-aware leaf value (2026-12-08)

Before this change, the leaf value ignored fences in hand, so spending a fence cost nothing in the search. Now each unused fence takes half a step off a seat's distance before the softmax. On 2026-12-08 Jason found the bots "too easy" in a 2-human, 2-bot game. Both SPRTs below ran on fresh seeds at the app's 950 ms per move, against the 1.0.38 bot (d45e7cf), with elo0 0, elo1 20, and alpha = beta = 0.05.

- **Free-for-all, one new bot against three old ones, seat rotated each game:** 65/150 wins (43.3%, 95% interval 35.7�51.3%) against a 25% even-strength rate. LLR 2.98, so H1 passed. Seed 610001.
- **Teams, two new bots against two old bots, both sides using the app's team search, rotated over the six seat pairs:** 130/203 wins (64.0%, 95% interval 57.2�70.3%). LLR 2.95, so H1 passed. Seed 620001. The opposite-seat pairs did not gain: White + Black won 15/34 and Green + Blue 16/33. Adjacent pairs won 21�30 of about 34 each.
- **Move time:** the deadline is the same 950 ms. Measured over these games, the new bot averaged 933�936 ms per move, with a 95th percentile of 954 ms and a maximum of 998 ms. The old bot averaged 942 ms, with a maximum of 1006 ms.

Screens at 150 ms per move (120�150 games each) picked the half-step value. Against the old bot, half a step won 55/120 free-for-all and 73/120 team games. A full step won 55/120 and 66/120. Eight-ply rule rollouts won 29/120 and 56/120. Against the half-step bot, these were about even or worse: 0.75 steps, a temperature that grows with fences left, 2-ply rule rollouts, and more opponent noise in team play. In the free-for-all SPRT the ELO model is Plackett-Luce, p = s / (s + 3) with s = 10^(elo/400). Unfinished games count as losses, and none happened.

Three clear mistakes by the old bot, found by `harness/four-mistakes.js` at about 1300 searches per move (the old bot's in-app count). Each verdict comes from 30 replays after each move, with the old bot in every seat. In all three, the old bot spends a fence for little gain, while the new bot steps along its route and keeps the fence.

- **Team, Blue (Black + Blue) to move:** `d1 a6 f9 h5 d2 va5 hd3 h4 hf3 b6 f8 vb6 c2 vg4 hc5 ha7 hh3 hg5 hb3 vd5 va3 vd7 he4 i4 vd9 b5 f7`. The old bot plays vf6, and its side won 0/30. The new bot plays i5, and its side won 14/30.
- **Team, White (White + Green) to move:** `e2 a4 f9 i6 he2 vf6 hd3 ve3 hg2 vd7 vc2 va5 vf8 a5 ve5 ha6`. The old bot plays va9, which won 0/30. The new bot plays d2, which won 9/30.
- **Free-for-all, White to move:** `f1 a4 f9 h5 f2 b4 f8 g5 ve6 hf5 vg4 hd9 ve8 hg6 vf6 h5`. The old bot plays vg2, which won 2/30. The new bot plays e2, which won 10/30. At 512 searches or fewer, the new bot also plays vg2.

```sh
node harness/four-vs.js --mode ffa --ms 950 --seed 610001 --threads 3
node harness/four-vs.js --mode team --ms 950 --seed 620001 --threads 3
node harness/four-mistakes.js --mode team --games 9 --seed 90001 --threads 3
```

### Opus check reruns (2026-12-08 to 12-09)

The Opus check reran all three SPRTs at 950 ms on new seeds, using the bot at b6ce33e against the 1.0.38 bot (d45e7cf), with the same elo0 0, elo1 20 and alpha = beta = 0.05.

- **Teams on Standard, rotated over the six seat pairs:** 155/251 wins (61.8%, 95% interval 55.6 to 67.5%). LLR 2.98, so H1 passed. Seed 920001.
- **Teams on the 2v2 team map (`--map teams`), where teammates share a start side and a goal side:** 168/269 wins (62.5%, 95% interval 56.5 to 68.0%). LLR 3.41, so H1 passed. White + Black won 87/135 and Green + Blue 81/134. Three games hit the 400-ply cap and count as losses. Seeds 930001 (59 games), then 931001 + 1000k in 30-game chunks.
- **Free-for-all:** 57/120 wins (47.5%, 95% interval 38.8 to 56.4%) against a 25% even-strength rate. LLR 2.96, so H1 passed. Seeds 911001 + 1000k in 30-game chunks.
- **Move time:** in these games the new bot's longest move was 1646 ms on Standard teams, 1320 ms on the team map and 1291 ms in free-for-all. The 95th percentile was 966 ms, and the old bot's longest move was 2991 ms.

## Held-out matches (the 1.0.38 bot, before the fence-aware value)

Standard 9×9 board, five fences per seat, seed 49601, and 128 searches per MCTS move for both sides. The team was seated in each of the six possible pairs 67 times. The solo entries rotated 100 games per seat. Intervals are 95% Wilson intervals over games, with a win counted only when the tested side finishes first. There were no draws.

- **Hard team vs. two rule players** — 400/402 wins (99.5%, 95% interval 98.2–99.9%). At least 65 wins in every seat pair.
- **Hard team vs. two individual MCTS players** — 302/402 wins (75.1%, 95% interval 70.7–79.1%). Wins by bot seats were White + Green 49, White + Black 54, White + Blue 38, Green + Black 58, Green + Blue 53, and Black + Blue 50, out of 67 each.
- **One individual MCTS bot vs. three rule players** — 329/400 wins (82.3%, 95% interval 78.2–85.7%). The target was 35%.
- **One rule player vs. three random-legal players** — 400/400 wins (100%, 95% interval 99.0–100%).

These are fixed-search-budget games. Hard in the app uses a time budget. The human playtest is pending.

A separate 512-search check against two individual MCTS players yielded 49/60 wins (81.7%, 95% interval 70.1–89.4%), with 10 games per seat pair and seed 61001. The King of the Hill self-play batch below yielded 54/60 team wins.

```sh
node harness/four-match.js --mode team --baseline rule --games 402 --iterations 128 --seed 49601 --threads 2
node harness/four-match.js --mode team --baseline mcts --games 402 --iterations 128 --seed 49601 --threads 2
node harness/four-match.js --mode mcts --baseline rule --games 400 --iterations 128 --seed 49601 --threads 2
node harness/four-match.js --mode rule --baseline random --games 400 --seed 49601 --threads 2
```

## Self-play tuning and game records

The Easy variants played 120 games each against two individual rule players, with seed 4171 and four randomized legal opening pawn moves. A one-step minimum delay for team fences won 114 games. The original two-step minimum won 54. The individual rule player still requires a two-step delay.

Three Hard settings each played 60 tuning games against individual MCTS at 64 searches per move on seed 4171. The original settings won 47. Dropping the softmax temperature to 1.25 while also changing the fence and exploration settings won 37. The selected settings kept the 2.2 temperature, used a one-step minimum delay for the team rule, and used 0.42 for exploration, 0.60 for fence delay, and 0.85 for fence cost. They won 47 games with a mean length of 81.6 plies versus 85.7 for the original. The 402-game checks used a fresh seed.

`harness/four-games.jsonl` holds 240 seeded self-play games with four randomized legal opening pawn moves. It includes 120 standard games against individual MCTS, 60 standard games against the rule baseline, and 60 King of the Hill games against individual MCTS. Each line has the seat assignments, winner, app-format move list, and the MCTS win estimates at searched turns. The records are generated locally from seeds 59001, 59121, and 59181 respectively, using 128 searches per move. The harness appends records when given `--output`.
