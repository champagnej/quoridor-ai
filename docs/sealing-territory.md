# Sealing territory: teaching the bot Jason's unlimited-fence strategy

Started 2026-12-05. This is the design record for the ladder's rungs 4 and 5 (11×11 and then 19×19 with unlimited
fences). It says what we tried, in order, why each step followed from the last, and what the numbers showed,
failures included. Bot versions and their match results also live in `docs/bot-log.md`.

**Status (2026-12-05, 2:30 AM CT):** the measures below explain his wins clearly. Bot 0.17.51 turns on region and
seal cost together (`regionK` 0.5, `sealK` 1) on boards over 81 cells or when both sides hold over 20 fences. It
won 16 of 26 against 0.17.50. His own games are the real test. Section 6 has the latest results.

## 1. The problem

Jason beats the bot on 11×11 "control the center" once both sides have many fences. He won every 11×11 game with
unlimited fences that he played on 12/4 and 12/5 (9qmm, qsji, gv3u, 7pei), plus 9×9 and 9×11 unlimited games
(26zg, j4zt, 65vv, ffhs). He also won 11×11 at 20, 23 and 25 fences with one repeatable line (cylf, py97, zben).
The bot is deterministic, so a line that beats it once beats it every time.

The bot's own read shows what is wrong. After his decisive move in each game it still gave itself 23-46%, and a few
moves later it often read itself higher:

| Game | His key move (ply) | Bot's read of its own chances around it |
|---|---|---|
| 9qmm | ha7 (8), ve4 (10) | 48% before, then 23%, 37%, 43% |
| qsji | hi7 (10) | 41%, 38%, 30% |
| 65vv | hg7 (8) | 45%, 45%, 35% |
| j4zt | hg6 (7) | 31%, 29%, 36% |

He won all of them.

## 2. His strategy, in his words

- 12/4: "sealing your route caps your upper bound"; "especially as the maps get larger, sealing territory becomes even
  more important... that's how you generalize to larger maps... that's my bet at least."
- 12/5 (9qmm): "he7, vf6, hc7, ha7. All these moves have the same purpose: form a barrier. ha7 just finishes the
  job." vf6 was "a bit less committal", played "only cause you gave me time".
- 12/5 (9×11, 9×9): "the map was divided in 2 parts, and i was able to more effectively lengthen the bots path."
- 12/5 (cylf): vf4 and vf2 "challenge your moves... if i didn't play those moves, you could extend my path by forcing
  me right", and ha4 "locks in my path for good". "you pose a threat, and i respond, much like in chess."
- 12/5 ~1:45 AM, the idea this document is about: "a measure with something along the lines of how many squares can
  the bot be forced to travel... and the bot should want to minimize that number... like a territory metric."
- 12/5 (dkn8, 13×13): "you don't need to calculate all the way to the goal when there's only a 1 block gap... you
  just need to get to the single block cutoff point before me". At ply 17, ve13 closes the board and g11 is "the
  critical square". The race that matters is to the cutoff square, not to the goal.
- 12/5 (dkn8): "you had a big lead, and you made several blunders that kept giving it away". A lead that is never
  cashed in with fences is not a lead.
- 12/5 (zvr1): "it absolutely needed to extend my path like i did to it", "it needs to prioritize extending my path
  before i can box myself in". Once he seals, the bot's fences on his old open side are worth nothing.
- 12/5 (9bfy): "something like vd13 would've been better here... potentially followed by vd11". A seal can take two
  fences, and the first one alone looks worse.
- 12/5 (9bfy): "it could've gone vg2 like at any point pretty much before i moved", "vg2, hf3, hd3 would've been a
  good plan", "or even vg2, hf2, hd2". Box a pawn that hasn't moved: shut the side toward its gate first, then each
  roof fence makes it walk away and back (4 steps each). The board edge is the floor of the box for free.
- 12/5 (a941, esnw, 15×15): he did the same to the bot. It sat on its start square while he built a roof over it and
  closed the sides. "I think you lost it on ply 13... you should've maybe considered something like vg12".
- 12/5 (pyb0, 17×17): "27 hp8 was a mistake... that was a wasted move in a game where tempo is everything", "31 hj13
  is fine because that helps to box the bot in".
- 12/5 (qm9c, 19×19): "the goal is for you to beat me on 19x19 both sides".

## 3. What we tried, in order

### 3.1 Territory in the leaf score, 3 fences deep (12/4, off)
The first try at his "upper bound" idea. For each side: its route after the other side drops up to 3 greedy single
fences, net of their cost, added to the leaf score (`territory`, branch `territory`).
**Result:** it lost 12 of 34 at equal time and ran about 3 times slower. Across 13,461 positions of 11×11 bot games
it predicted nothing the existing fence terms didn't already predict.
**Why it failed, seen later (3.5):** 3 fences is far too short. His seal changes his worst case from about 93 squares
to 21, and that only shows up 10-40 fences deep.

### 3.2 The bot can't see his answers (12/4-12/5, shipped)
Fable and Astra both traced his wins at 20-25 fences to visit counts. His answers (vf4, ve11, ha4) change no route
when played, so they got a prior near 0.007 and almost no search. Three fixes shipped: a keep-list so pruning stops
dropping his fences (0.17.43), Astra's parry prior (0.17.47), and Fable's block-parry prior plus fence history
(0.17.49, 18 of 26 against 0.17.47). These made the bot read his answers better. On the surprise test (23 positions
where his move dropped the bot's read by 15+ points), the bot's average miss fell from 9.0 to 7.2 points. They did
not teach it to seal.

### 3.3 Bot-vs-bot games found a filter that threw away barrier moves (12/5, shipped 0.17.50)
He asked for annotated bot-vs-bot games. Reading them showed the bot often played a move with far fewer looks than
its top choice. The cause was a filter applied after the search, `noPassFences`, which replaced any fence that
changed no route and no threat. It came from his 7×7 game on 12/4, where a winning bot placed a useless fence. But
the first piece of a barrier also changes nothing yet. At ply 3 of one game the search gave hh6 27,042 of 32,000
looks at 84%, and the filter played ve7 at 70%. Two moves later the bot played hh6 anyway and read 89%. In the
unlimited game it swapped vb9 at 55% for a pawn step at 41%, and that side lost by one step. That happened 13 times
in two games. **Fix:** the filter only breaks near-ties now (`passTol` 0.05). Against the old rule it won 16 of 26
from his 7×7/9×9 starts and 12 of 26 on the bigger boards.

### 3.4 His forced-walk idea, first test: single fences only (inconclusive)
`harness/advisor/forced.js`. Forced walk = a pawn's route after the other side keeps dropping its best single fence
until no single fence adds a step. In the 10 surprise positions where the bot expected a different move from his,
his move scored better on (bot's forced walk - his) 3 times, worse 3 times, and tied 4 times. The greedy stops too
early: a zigzag needs pairs of fences, and the first fence of a pair adds nothing alone.

### 3.5 Pairs and tempo (his idea holds up)
`forced-lib.js`, `forced2.js`, `forced-rank.js`, `forced-trace.js`. Each step takes the better of the best single
fence or the best pair. It runs until nothing adds a step or the fences run out. **Race with tempo** = each side's
route plus the most net steps the other side's fences can still add (steps added minus fences spent), compared
between the two sides.
- In the same 10 positions, his move beat the bot's expected move on the race 8 times and lost 2.
- Ranking every legal move (100-180 per position) by the race put his real move **#1 in 11 of his 23 decisive
  positions**. His median rank was the top 5%. That includes ha7, ha8, ha4, vc2, hf5 and vf4 twice. The misses
  are mostly the early pieces of a barrier: hc7 ranks 160th (see 3.7).
- Traced through his games, each win has one move of his that collapses his own forced walk. In 9qmm, ha7 took it
  from 93 to 21 (race -1 to +32) without changing his route of 13. Others: qsji hi7 (89 to 27), gv3u ha8 (85 to 20),
  65vv/ffhs hg7 (75 to 25), j4zt hg6 (66 to 18), 7pei hj6 (73 to 25).

This is too slow for the search (about 40 ms per side per position).

### 3.6 Region: a fast, exact version of "how far can you be forced to walk"
His framing pointed at the fast version: "in an open region that number can approach the region's size, in a sealed
corridor it's just the corridor's length." A pawn can only be forced through squares that lie on some simple path
(no square twice) from it to its goal. The other side can never force it into a dead-end pocket, because a shortest
route never enters one.

Graph theory gives those squares directly. Join every goal square to an extra node T, and add one more edge from
the pawn to T. The squares on a simple pawn-to-goal path are then exactly the squares in the biconnected block
(Tarjan) that holds the extra edge. A square on such a path closes a cycle through that edge, and the converse holds too. `State.regionSize(p)` in
`engine-any.js` does this in O(cells), about 8 µs per side on 11×11. Its count is an upper bound on the forced
walk, and it matched the test version on all 844 positions checked.

**When did each side's region first drop under half the board?**

| Game | Board, fences | Winner | His region by ply | Bot's region by ply |
|---|---|---|---|---|
| 9qmm | 11×11 ∞ | him | 10 | 59 |
| qsji | 11×11 ∞ | him | 10 | 81 |
| gv3u | 11×11 ∞ | him | 12 | 31 |
| 7pei | 11×11 ∞ | him | 20 | never |
| 65vv | 9×11 ∞ | him | 8 | never |
| ffhs | 9×11 ∞ | him | 8 | 17 |
| j4zt | 9×9 ∞ | him | 7 | 18 |
| 26zg | 9×9 ∞ | him | 16 | 23 |
| py97 | 11×11, 23 | him | 18 | never |
| zben | 11×11, 25 | him | 18 | 33 |
| cylf | 11×11, 20 | him | 18 | 21 |
| 6a73 | 11×11, 20 | bot | 32 | 27 |
| xo7z | 11×11, 25 | bot | 24 | 31 |

He sealed first in all 11 of his wins. In 6a73 the bot sealed first and won. xo7z is the one game where he sealed
first and lost. In 9qmm his region went 121 → 34 at ply 10 (ve4 closed the last gap after ha7), and the bot's
stayed at 91. In the 20-25 fence games his "parry" and "lock" are region cuts: vf4 took it from 65 to 40, and ha4
or hc5 from 40 to 20-27.

**Region as a leaf term** (`regionK`, exposure = regionRate × (region - route), capped by the other side's fences).
It reads his positions right. One move after his seal in 9qmm, the bot reads itself at 0-2% instead of 32-37%. On
the surprise test the average miss went from 7.2 to 6.1 points, and 19 of 23 of his moves were seen coming instead
of 18. **But it did not win games:** 12 of 26 against 0.17.50 at both weight 0.5 and weight 1.

Two reasons, from a replayed loss:
1. **A seal only counts once its last piece lands.** The first pieces of a barrier score nothing, so the search can't
   find the plan. This is his half-built wall, the gap the overnight work also named.
2. **The old bot never builds a maze in an open region.** So being open costs nothing in bot-vs-bot games, and
   sealing early just spends moves. Only a player who mazes the open side, which is him, tests this.

The replay also showed the region bot's own fence (hb4) cutting the other side's region from 53 to 28. Fences
dropped in the other side's territory often seal it for them, as he noted on 12/4.

### 3.7 Seal cost: a measure that moves with each piece
`State.sealCost(p)`: take the corridor of squares within k extra steps of a shortest route (distance from the pawn
plus distance to the goal ≤ route + k). Count the open edges leaving it. The fences needed to close it are about
half that. Seal cost is the cheapest result over k = 0, 2, 4, 6. Cost is about 2.5 µs per side.

It tracks his barrier piece by piece:
- 9qmm: his seal cost was 7, then 7 after he7, 5 after vf6, 4 after hc7, and 2 after ha7. The bot's stayed at 7-9.
- 65vv: 6, 5 after he7, 4 after vd6, 2 after vd4, 1 after hg7. The bot's stayed at 5-9.

His "less committal" vf6 is real progress on this measure (7 to 5). Seal cost is a leaf option, `sealK`: steps per
fence of difference between the two sides' seal costs, capped by the other side's fences.

## 4. Definitions in one place

| Measure | Meaning | Code | Cost |
|---|---|---|---|
| Route | Shortest path to the goal | `dist(p)` | 1.5 µs |
| Best block | Steps the other side's best single fence adds now | `t-lib.js bestBlock` | slow |
| Forced walk | Route after the other side keeps fencing (single fences or pairs) until nothing adds a step | `forced-lib.js` | ~40 ms |
| Race with tempo | Route + most net steps the other side's fences can still add, compared between sides | `forced-lib.js` | ~80 ms |
| Region | Squares on some simple path to the goal, an upper bound on the forced walk | `regionSize(p)` | ~8 µs |
| Seal cost | Fences still needed to close a tight corridor around the route | `sealCost(p)` | ~2.5 µs |

Both fast measures are O(cells), so they carry to 19×19 (361 cells) at roughly 3 times the cost.

## 5. Is this new?

**Unchecked.** Sealing and territory are known strategic ideas in Quoridor. We have not yet looked for a published
bot that measures them this way (simple-path region via biconnected blocks, plus seal cost) or plays the strategy
well. Before claiming novelty, search the Quoridor AI literature and open-source bots.

## 6. Results log (newest last)

| Date | Change | Test | Result |
|---|---|---|---|
| 12/4 | territory leaf, 3 fences | equal time vs 0.17.43 | 12/34, about 3× slower |
| 12/5 | 0.17.49 block-parry + history | vs 0.17.47, 26 starts | 18/26 |
| 12/5 | Astra's `answer` prior | vs 0.17.49 | stacked 14/26, alone 11/26 (not shipped) |
| 12/5 | `terrPrior` 0.5 | vs 0.17.49 | 5/12 (stopped) |
| 12/5 | 0.17.50 pass-fence fix | vs old rule | 16/26 on 7×7/9×9, 12/26 big boards |
| 12/5 | region leaf 0.5 / 1 | vs 0.17.50, 26 starts | 12/26, 12/26 |
| 12/5 | seal cost alone, `sealK` 1 / 2 | vs 0.17.50, 26 starts | 13/26 at weight 1, weight 2 lower |
| 12/5 | **seal cost + region** (`sealK` 1, `regionK` 0.5), shipped as 0.17.51 | vs 0.17.50, 26 starts | **16/26**: 8/12 on 11×11 20-23 (3 pairs won, 1 lost), 4/8 on 11×11 ∞ (every game went to the seat), 4/6 on 9×9 ∞ |
| 12/5 | 0.17.51 on bigger boards | vs 0.17.50, 13×13, 15×15, 19×19 ∞, 4 starts × 2 seats each, 1 s a move | 13×13 5/8, 15×15 3/8, 19×19 4/8: no clear gain yet. Margins were 3 to 92 steps, and 5 of the 19×19 games hit the 300-move cap |
| 12/5 | `sealK` 2 alone, `regionK` 1 alone | vs 0.17.51, same big-board starts | 2/8 and 1/8 on 13×13, 1/8 and 4/8 on 15×15. Stopped before 19×19 |
| 12/5 | both doubled, `sealK` 2 and `regionK` 1 | vs 0.17.51, big boards and the 26 starts | 6/8 on 13×13, 2/8 on 15×15, 4/8 on 19×19, 9/26 on the 26 starts. Not shipped |
| 12/5 | flatter win-chance curve, `evalScale` 0.3 (was 0.55) | vs 0.17.51, 15×15 and 19×19 | 4/8 and 4/8. On 19×19 every start went to the same color both times |
| 12/5 | much flatter curve, `evalScale` 0.1 | vs 0.17.51, 19×19 | **5/8**, losses by 2 to 5 steps, wins by 41 to 83. Won both colors from one start, a first on 19×19 tonight |
| 12/5 | **swing-scaled curve**: slope `evalScale × 40 / (40 + swing)`, swing = both sides' region exposure, shipped as 0.17.52 (3:15 AM) | vs 0.17.51, 19×19 and the 26 starts | **5/8** on 19×19, won both colors from one start. 13/26 on the 26 starts, every pair split by color. same.js 48/48 on 7×7 and 9×9 at 20 fences or fewer |
| 12/5 | 0.17.52 on 13×13 and 15×15 | vs 0.17.51 | 13×13 **2/8**: it sealed later, and 0.17.51 got under half the board first in 5 of its 6 losses. 15×15 5/8 |
| 12/5 | 50/50 mix of the steep and flat curves | vs 0.17.51, 13×13 and 19×19 | 2/8 and 3/8. Not kept |
| 12/5 | **0.17.53**: the swing curve only on boards of 225+ cells (3:35 AM) | 11×11 and 13×13 identical to 0.17.51 (same.js 32/32) | 15×15 and 19×19 keep the 5/8 results. A full-strength 0.17.51 self-play game on 19×19 showed the give-up pattern too: Orange read 0% from about move 30 and ended with 72 fences unused |
| 12/5 | parry prior off (`blockParry` 0), after it slowed the search at g15 ply 37 | vs 0.17.53, 15×15 and 19×19 | 2/8 and 1/8: the parry prior helps a lot on big boards, so it stays. At ply 37 a 200,000-look search picked ha15 or ha14 at 64% over the played hf10 at 50% |
| 12/5 | **0.17.54**: robust final pick from 15×15 up. A root move with half the top visits or more that reads 5+ points higher replaces the most-visited one (4:13 AM) | vs 0.17.53, 15×15 and 19×19 | **5/8 and 5/8**, both colors won from one start on each size, no pair lost. 11×11 identical (same.js 15/15) |
| 12/5 | **0.17.55**: the same pick rule from 11×11 up (4:28 AM) | vs 0.17.54, 13×13 and the 26 starts | **6/8** on 13×13, both colors won from two starts, no pair lost. 10/20 on his 11×11 starts, every pair split by color |
| 12/5 | held-out check: 0.17.55 vs 0.17.51 on 4 fresh starts per size (seed 9), never used for tuning | 13×13, 15×15, 19×19 | 3/8, **2/8**, 5/8. **In all 24 games the side that sealed first won.** On 15×15, 0.17.51 sealed first in 6 of 8. So the flat curve slows sealing on 13×13 and 15×15 |
| 12/5 | **0.17.56**: swing curve only from 300 cells, 18×18 and 19×19 (4:57 AM) | | 19×19 keeps three 5/8 results. 15×15 is 0.17.51 plus the pick rule |
| 12/5 | **0.17.57**: two pick-rule fixes from Astra's review (5:55 AM) | | The early stop now keeps searching while a clearly better move could still reach half the leader's visits. Challengers are all measured against the leader, so child order no longer matters. Unit tests in `tests/robust-pick.test.js`. vs 0.17.56 on the held-out starts at 1 s: 13×13 4/8, 15×15 4/8, 19×19 3/8, every pair split by color but one, so no measurable change |
| 12/5 | `sealCap` 2 (not kept): each side's region credit capped at 2 steps per fence it still needs to seal | | Fixes the 13×13 game where Blue read 100% for 40 moves and never fenced (s13-0-0): from move 22, live Blue lost 2 of 2 placing 2 fences, capped Blue won 2 of 2 placing 20-25. But vs 0.17.57 at 1 s it won 11 of 30 (13×13 3/8 and 3/8, 15×15 3/8, 19×19 2/6, stopped early). It weakens the opening seal race |
| 12/5 | **0.17.58 / 0.17.59** `balanceProgress`: near-sure moves on region-gate boards ranked by the balance after the move (his route + the bot's best next fence - own route - own exposure + seal-cost difference), not steps gained | his flagged positions: dkn8 ply 17 and 19 (ve13), zvr1 moves 25 and 37-51 | All pass (tests/seal-corridor.test.js). Bot-vs-bot vs 0.17.57 (`balanceProgress` 0): 13×13 3/8 and 2/8, 15×15 3/8, 19×19 3 of the first 6. Kept: against him it fixed every spot he flagged, and bot-vs-bot can't play his strategy |
| 12/5 | **0.17.60** swing curve from 13×13 (`swingMinCells` 169, was 300) | his 15×15 wins a941 and esnw, where the bot read 99.9% on its start square while he boxed it | esnw ply 13: ve12, forced-walk race +15 (vk7 in the game: 0, his vg12: +15). a941 ply 11: vc12 -1 (hb11 in the game: -15). The race measure itself was unstable here: at caps 16 and 24 vk7 still led, only cap 40 showed the box. Match vs 0.17.59 queued (it went the other way bot-vs-bot at 0.17.53/0.17.56) |
| 12/5 | one-step dodge check (not kept): re-score the best 8 near-sure moves with the bot's next fence counted after his best one-step answer | 9bfy moves 20-28, his vg2 box | It played hk13, not vg2. At move 20 another fence already adds 4 without vg2, so one move ahead can't see why vg2 first is better. What vg2 buys is the whole three-fence box |
| 12/5 | match: **0.17.60** (swing from 169 cells) vs 0.17.59 (from 300), bot vs bot, 1 s a move, fresh 100-fence starts | 13×13 and 15×15, 4 starts each, both seats | 0.17.60 won 6 of 16 (3 of 8 on each size). Kept anyway: his games are the test, and the 0.17.53 and 0.17.56 matches had gone the other way (`log/tune/sw-*.txt` in quoridor-walk) |
| 12/5 | **0.17.63** on 300+ cells (18×18, 19×19): `bigRegionK` 1 (was 0.5) and `sealMinCut` 0.1 | his 19×19 win o6fm, where the bot read 20-65% for itself while losing | Move 89 read 65% → 8% (8000 looks). At moves 45-52 the bot's own seal cost read 1, because the corridor S_6 was its whole half (a "seal" that cuts off nothing). With minCut 0.1 it reads 7-11. Its moves at 44-52 still don't box itself in (hq4, vp9, va18, ho8 are attack fences) |
| 12/5 | seal-cost prior (`sealPrior`, built, shipped off): each of the mover's fences gets prior credit for lowering its own seal cost, minus lowering his | o6fm moves 44-60 | At 0.5 it changed 1 move of 9 and cost ~15% more time a move. The prior steers looks, but the leaf still credits a half-built wall only 1 step per fence (`sealK`), so the extra looks don't change the pick. Next: credit partial seals in the leaf (Fable asked, 12/5) |
| 12/5 | Fable 5.2's box (`State.boxCut`, one min-cut: the area off a side's route it can wall off, `rate` per square against `price` per open edge), in the leaf and as a prior | o6fm | The min-cut reproduces Fable's numbers (86: he walls off 47 squares behind 5 edges, 90: the bot 100 behind 18). It made the bot pick ve19 at move 27 (59.5% vs vd19 49.3%, his pick). But it read 78% at move 90, where he was winning. Fable's "the box wins at 90" came from a sim where his real fences closed part of the box: with the bot's own 8 fences the region stays 167, and boxing lost by 10-17 to an attacker who answers (`boxrace.js`). He caught it: "i don't think it's taking into account my counterplay". Built, off (`boxPrice` 0) |
| 12/5 | **0.17.64** on 300+ cells: no exposure for a side that no fence or setup can lengthen, seal cost only while a side's region is over 75% of the board; give-up offer and the quick-think rule at 3% (were 1%) | o6fm moves 89-239 | Read at 142 and 160: 18-26% (0.17.60) → 2.7%. Move 89: 7.4%. Every move to the end took 5 s in his game (32,000 looks are never reached on 19×19), now ~0.45 s once lost |
| 12/5 | **0.17.65** on 300+ cells: a race no single fence or setup can change (both sides) scores on `raceScale` 2.5, as with no fences left, not the soft `evalScale` 0.55 curve. Give-up offer back to 1% | o6fm moves 87-151 | Moves 141-151: 0.7-2.8% → 0.0%. Moves 87-137 unchanged. The soft curve put 8 steps behind at 1.6% a leaf. His fences had kept the read at 0.1-0.3% from move 91, so finishing them made the read go up. His ask: "if it's not 0%, you have to defend to me why it's not 0%" |
| 12/5 | **0.17.74** seal race (`sealRace` 4) on 300+ cells with over 10 fences each: exposure is the lesser of the raw room and its seal cost (fences still needed: min of `State.tubeCost` and `State.boxCut` 35/75, plus 2 steps per turn the other side seals first). Search keeps fences on each side's tube, and on its tube after the other side's 3 biggest route attacks, at the root and one move deep | his center wins 4sz9 and mfme (19×19, unlimited fences) | Leaf: vm9 50 -> 22%, hp8 64 -> 7.5%. Picks: vi19 not vm9 (move 17), hl12 not hp8 (21). Earlier modes: 2 and 3 (race through a sigmoid) read 99% for 50 moves of a bot-vs-bot game they lost by 58. Mode 3 vs a race-mode opponent won 3 of 5, no better than 0.17.73. Mode 4's 15-game matrix was still running at ship time (`harness/advisor/seal/results/`) |
| 12/5 | Mode 4 matrix, 15 games (`results/playouts6.jsonl`), M4 at 1,600 looks vs the old bot at 4,000 | 4sz9 plies 12, 14, 16, 18 and mfme 20 | **Against a seal-race opponent (M4, the stand-in for his play), M4 in the bot's seat beat the old bot's result at all 5 starts:** -15 vs -35, +10 vs -21, +22 vs +15, +19 vs +12, +30 vs +3 (bot seat's margin; 4 wins of 5 vs 3). **Against the old bot as the opponent it did worse at all 4 starts tested:** -12 vs +30, -44 vs -22, -5 vs +13, +3 vs +15. Kept (his play is seal-first), but it over-invests against an attacker that never seals. One M4 vs M4 game took 52 min (343 plies) |

The 26 starts are cylf and py97 at plies 8, 12, 16 (11×11, 20-23 fences), 9qmm and qsji at plies 4 and 8 (11×11 ∞),
and 26zg at plies 4, 8, 12 (9×9 ∞), each played from both seats at 1 s a move (`harness/advisor/duel-opts.js`).

**What the 24 big-board games show** (0.17.51 vs 0.17.50, 13×13 to 19×19, `harness/advisor/report/from-duel.js`):

- The side whose region first dropped under half the board won 20 of 24. The 4 exceptions were all within 5 steps.
  This is his idea holding on boards he hasn't played yet.
- 0.17.51 sealed first in 16 games and won 12 of them. When 0.17.50 sealed first, 0.17.51 won 0 of 8. In 6 of the 12
  start pairs the same color won both games, so the start often decides who can seal first.
- At 1 s a move, the first read of 90% or more came by move 14 in every game, often with routes 1 to 4 steps apart,
  and it was right in only 15 of 24. At full strength (32,000 looks a move) the 15×15 self-play game had no 90% read
  until move 114 of 120. So the overconfidence comes from thin search on a big board, which is also what his phone
  gets on 19×19. A flatter win-chance curve (`evalScale` 0.3 instead of 0.55) is the next test.

## 7. Open problems and next steps

1. **The sparring partner.** Bot-vs-bot can't test this, because neither bot mazes an open region. Candidates: the
   `tg` player in `duel-opts.js` (one-ply territory greedy), or a scripted opponent that seals first and then mazes.
   His games stay the real test ("i'm the real test").
2. **The half-built wall in the search.** Seal cost gives the leaf a gradient. The search may still need a prior that
   credits fences lowering the mover's seal cost, like `regionPrior` does for region.
3. **Tempo.** Sealing costs moves. The value of sealing depends on how many fences the other side holds and how
   open its own region is. Region and seal cost should probably be combined into one race estimate, not two terms.
4. **19×19.** Re-run the region and seal-cost traces on 19×19 games once he plays some. Watch the cost per search step.
5. **Stale swing (Astra, 12/5).** `leafSwing` is the region exposure before `evaluateAny`'s pawn rollout, but the
   slope is applied to the race after it. When the rollout moves the pawns a lot, the slope belongs to a position the
   leaf no longer scores. It only matters on 18×18 and 19×19, where the swing curve is on. A fix would recompute the
   exposure after the rollout, at the cost of a second region pass per leaf.
6. **A sure-looking lead that is only region credit (his catch, 12/5).** In s13-0-0 Blue read 100% from move 10 to 62
   while a step behind on route. Orange's open region (127 squares) counted as steps Blue could force, but Orange could
   close it with 4 fences, and at 100% every move scored alike, so `preferProgress` walked. Orange sealed at move 63
   and won. 0.17.57 does the same in that position. Capping the credit fixed the game but lost the opening seal race
   (11 of 30). A fix has to keep the early incentive to seal, for example by capping only once the side has sealed,
   or by not letting `preferProgress` walk when the lead is mostly region credit.

7. **Box the pawn that hasn't moved (his vg2 plan, 9bfy).** The value is a plan of three or more fences, each roof
   fence worth 4 while he stays inside, and it ends the moment he steps out. Neither a one-move look nor the static
   forced walk (pawns frozen) ranks vg2 above hf3 or hk13. It needs a look that moves his pawn between fences.
8. **The two-fence self-seal (9bfy ply 25, todo test).** vd13 then vd11 seals the bot's corridor (race +30), but vd13
   alone scores +15, below hb10's +24.
9. **19×19 when he moves first (qm9c, 0.17.60 lost).** A wall race on rows 10 and 11 that the bot mirrored, then broke
   at moves 9 and 15. At 14 his seal cost was 3 to its 5, its va11 cut his to 2, and his vb12 at 20 sealed him and
   added 8 to its route. It sealed only at 29.
   Astra (12/5, `log/astra-19/answer.md`): the first seal was already lost by move 13. After `he10 hc11` only va11
   delays his ha11, and after `va11 ha12` none of 597 answers stops both vb11 and vb12. Break the mirror with vg11 at 7,
   or at 9 instead of hi3. Its proposed `straightSealPick` (credit a straight barrier while its open slots can still
   cover the row) won the seal race from both seats in its test. It is built for a straight row on this one map, so it
   is not adopted. The general version of the same idea is leaf credit for a half-built wall (problem 10).
10. **Box yourself in on an open half (o6fm, his catch).** "it didn't try to box itself in too much", and "51-59 are
   all mistakes... they do nothing real to seal off the bots side". No single fence cut the bot's region by more than
   4-8 squares at moves 60-90, so sealing needed a plan of several fences, and the leaf pays for a plan only when its
   last piece lands. He then cut his own region with single fences at the narrow spots the bot's fences had made
   (ho6 at 87, then hl3), so the bot's later fences could add nothing to his route.
11. **Resigning on 19×19.** "your bot isn't resigning.. it's very annoying". Late in o6fm the reads bounce (move 120
   about 1%, 140 about 10%, 160 about 20%), so the 1%-for-3-moves rule never fires. His region (106 squares vs a route
   of 80) still counts as exposure, while the forced walk says the bot can add 0 to it.
   Fixed in 0.17.64 (results log).
12. **Steps can wait, fences can't (o6fm moves 112-143, his lesson).** He placed 16 fences and added 32 steps to the
   bot's route. The bot took 11 pawn steps and one useful fence. The steps were real (standing still on d19 would have
   left it at 107, not 96), but a step is worth 1 whenever it is taken, while each of his fences was worth 2 and had to
   come first. He didn't move his pawn until move 144: nothing could touch his route, so his walk could wait. All 32
   steps came from one place, the empty room at the far end of the bot's route (columns n-s, rows 12-19). At move 113
   the min-cut picks exactly that room as the bot's box: 48 squares behind 14 edges, about 7 fences. Sealing it first
   is the likely answer, not proven: the greedy attacker in `defend.js` sees only 1-2 fences ahead and never builds a
   serpentine, so against it every defense looks like wasted tempo (walk lost by 18, box by 27, tube by 34). The leaf
   gives a fence that only prevents his future fences 0, and a step +1, which is why it walked. What's missing is a
   measure of how many steps he can still add through each open room along the bot's route.
13. **Coin flips where the value is a later wall (o6fm 27 and 33, his catches).** vd19 vs ve19 read 66.4% vs 66.1%,
   vd5 vs hc4 78.7% vs 78.6% (0.17.63). Neither move changes a route or a region now, so the search can't tell them
   apart. ve19 closes one more edge of the bot's own box (26 left vs 27). Same root cause as 12.
14. **A seal's door can be one square wide (his trick, o6fm side line from move 91).** "When trying to seal, sometimes
   you can leave a 1 block gap like this... it's 'fully sealed' because i can't put a fence anywhere that would extend
   your route." His line: vg15 hh14 vi13 hj12 hl12 hn12 hp12 hr12. The wall j-s on row 12 cuts the room above it off
   from the bot's route, and the route enters the row-11 corridor through one square at i12. That door can never be
   closed. hh12 would wall the bot in, so it's illegal, and hi12 overlaps hj12. A seal doesn't have to be airtight: it
   only has to leave the open room no way onto the route except a door the route already uses. The bot's region went
   173 → 77 squares with its route unchanged at 67. Only one fence anywhere can still add to it (vg13, +2). He never saw
   the bot build one. In min-cut terms (State.boxCut) the door sits on the fixed route, so it costs nothing to leave open,
   and the wall can stop one square short of a fence instead of needing one more fence to close the gap.
15. **Its opening read flips with search size on 19×19.** Plain 19×19, 10 fences each, first move: 2,000 looks give
   the side moving first 62%, and 20,000 looks give it 41%. On the center-goal 19×19 with unlimited fences both say
   moving first is better (52% and 55%). Moving first should be worth about half a step, so the deep read is probably
   the wrong one. Not looked into yet. It matters for Beat the bot, which now takes the quick read on symmetric maps.
16. **The seal race (his center wins mfme and 4sz9, 12/5).** He sealed first, then mazed the bot's open half. His words:
   "literally every move 17-33 were mistakes", "17. vm9 lost the game", "hp8 [move 21] was a mistake". Two causes,
   both fixed in 0.17.74 for big boards. (a) The search never saw his answer: hr11 sits off both routes, so the pruned
   move list dropped it and vm9 read 91%. hr11 walls the tube the bot's biggest attack (hn9, +8) would push his route
   into. (b) The tube measure (wall every opening along a route) said he needed 6.5 fences when one fence (vq3, move
   34) cut his region from 181 to 48. The min-cut box tracks it: his cost went 11.5 -> 7 with the bot's hp8, then
   5, 4, 3, 2, 1, while the bot's stayed 10-11.5 because it never sealed.
17. **A seal lead read as a finished seal.** Modes 2-3 put the fence lead through a sigmoid. Past a 5-fence lead the
   curve is flat: the bot saw no reason to finish its last 1.5 fences, attacked instead (its fences became the other
   side's walls), walled itself into a 50-step route, read 99% for 50 moves and lost by 58 (`results/loss58.json`).
   Mode 4 is linear: fences still needed plus 2 steps per turn behind, so every fence of the lead counts.
18. **Quiet maze fences are invisible below the root (his unlimited wins c51i 5×11, duch 11×11, iuwj 13×5, 12/5).**
   Below the root, the search picks which replies to study by a quick score (the prior) that only rewards fences that
   lengthen a route right away. A maze is built from fences that add nothing until it closes. In c51i his best answer
   to the bot's vc6 (move 11) was hd7: prior 0.04%, rank 36 of 68, zero visits. 97% of the visits went to fences that
   fix his own route. So the bot read 88% where a search from his side gives it 26%. The root itself tries every move
   (`rootUct`), which is why a 1,000-look search from his side finds hd7 at once. The blind spot points both ways. In
   iuwj the analysis gave him 98% at ply 15 and the bot read 7% at move 17, but a 400k-look bot defending from ply 15
   wins by 2 (at 40k he wins by 1). His side line 17.hb4 18.hl4 19.vj4 20.hk3 21.vl2 is the bot's own maze. In duch
   the bot read 92% at move 21 and played vb3. His vd11 made it about 25%, and hc11 would have kept 93%.
   Tried at 40k looks: (a) `priorMix` 0.25 and 0.5 put c51i move 11 at 82% and 74%, not enough. (b) Plain UCT one or
   two levels down finds hd7 (101 of 504 visits), but the next quiet fences hide one level deeper, so the read stays
   near 85%. (c) The big-board tools (seal race, box, region) for any game with more than 20 fences each
   (`harness/advisor/seal/big-unlimited.patch`, option `bigUnlimited`) read c51i at 45-57% (true value about 46-54%)
   and duch at 29-74% instead of 87-97%. But iuwj move 11 rose to 73% (true value about 36%), each look costs 3-5×,
   and the 15×15 tests esnw and a941 fail. Not shipped. (d) `regionPrior` 1 finds vk2 at 28% at iuwj move 17 and
   leaves c51i unchanged.
   His idea (12/5): "it should use a different strategy when there is one single goal vs multiple... if there are
   multiple, it needs to take into account that we both only need to reach one of the many potential goals". The tube
   and box were built for the single center square. With a goal row, a seal has to cut every route to every goal
   square, while each side only needs to reach one.

**Next steps (12/5, 6:30 PM): problem 18 first.** His unlimited small-board wins come from it. Build a seal
measure for goal rows (min cut from the pawn to its whole goal row, like `State.boxCut` with one sink for all goal
squares). Use it in the leaf and give the first fence of a cheap seal prior credit, so the maze's first brick gets
visited. Re-test on c51i (plies 9-13), duch (17-23), iuwj (11-17) and the 15×15 tests. Scripts in
`harness/advisor/seal/`: `deep.js` (read at a ply, OPTS and GAME env), `cand.js` (each candidate searched from the
other side), `tree.js` (visits and prior of one reply inside the bot's tree).

**Next steps (12/5, 3 PM, where to pick up):**
- Done 12/5 ~4 PM: mode 4 kept (see the results row). Next: find why it loses to the old bot's attack-only style (-24 a game
  on average). Suspects: the 2.5x slower looks (1,600 vs 4,000), and `sealRaceRate` 2 being too high, so it seals when
  it should race.
- His games on 0.17.74 (Control the center 19×19, unlimited fences) are the real test. Check `record.bot` is 0.17.74.
- Speed: mode 4 costs about 2.5× per look on 19×19 (box min-cut ~0.2 ms per leaf, more fences in the move list).
  Cache the box better or compute it less often if his phone gets too few looks.
- The 2-steps-per-turn rate (`sealRaceRate`) is a guess from o6fm (32 steps from 16 fences). Tune it on the matrix.
- Box edges that no legal fence can close (his one-square door, problem 14) still count as closeable.
- Then the bigger goal: his test set of maps across 7×7-19×19 (asked him to name 5-8 maps and a pass bar).
18. **Escape 8×8: the pocket (his g1l0 win by 6, 12/7, bot 1.0.8, record in `results/escape-g1l0.json`).** His ha7 at
   move 20 left his pawn a 4-step walk out that no fence anywhere could touch, with the bot 5 steps out and to move.
   That is exact (a small search over every fence and walk). The pocket was one fence (ha7 or ha6) away from move 11,
   and he waited while fencing the bot's exits. The bot read 55% at move 9, but from there the same bot at 16,000
   searches won for his side 17 of 17 (9 after vb6, 8 after va6). Move 7 looks like the turn: after hb5 the bot's side
   won 5 of 24, after vb6 10 of 24, and 256k and 1M searches pick vb6. va7, the one fence at moves 13-19 that denied
   the pocket, did not save it (0 of 10 at move 13). The move list is complete on 8×8, so no fence was missing. The leaf
   gives the pocket threat only `sealK` x the fence difference (1-3 steps). Raising `sealK` to 3 or turning
   `sealRace` on for 64 cells still read about 50% at move 9. Idea, untested: detect "one fence from a route nobody
   can touch" in the leaf and score the position as runner against fencer.
19. **The pocket race (Neon's fix on night-pocket, checked 12/8 on night-escapebot).** His fourth blowout, smb3 (Escape
   8×8, unlimited fences, won by 10 on his PC, 12/7, record in `results/mistakes/smb3.json`), had the same shape:
   today's bot read 57% at move 9 and 65% at 32,000 searches, and the pocket-race leaf reads 33% there. The fix has
   three parts. `regionSize` now joins all goal squares into one node, so a sealed pocket no longer "leaks" out through
   an edge goal and back in. With more than 15 fences in the smaller stock (ramping to full weight at 25), the leaf
   scores the seal race on each side's tube (`pocketRace`). The move priors favor fences that close one's own tube
   sides or cut the other's (`pocketPrior`). Results at 16,000 searches against today's bot (fresh seeds, 12/8):
   Escape 8×8 39/40, Escape 10×10 36/40, Race to the edge 35/40, so 110/120 (95% 85-95%), SPRT LLR 3.50, a pass. A
   pocket-aware attacker (the new bot at 32,000) beat today's bot 36/36 but the new bot only 18/36, at half the
   attacker's searches. A scripted pocket plan (`harness/pocket-spar.js`) lost 27/30 to today's bot and 30/30 to the
   new one. The old mistake labels (`results/bot-mistakes.json`) came from the old score at high search, and the new
   bot picks other moves there, so that score fell from 0.20 to 0.00 of 4. Treat those labels as unchecked.
   **Not shippable yet: it is weaker on unlimited-fence maps whose goal is a far row.** Same match, 20 games a map
   (12/8): Standard 11 with 100 fences 4/20, Standard 7 with 100 fences 8/20, Control the center 9 with 100 fences
   8/20, Circle with 100 fences 19/20. On 11x11 with 100 fences, turning off one part at a time gave 4/20
   (`pocketMargin` 0), 8/20 (`pocketRace` 0) and 7/20 (`pocketPrior` 0); all three off gave 12/20. So the pocket
   parts together cost it there, and the next step is a gate that follows from the position (for example how cheap
   a sealed route is next to the race), measured on both kinds of map. Standard 11 with its usual 13 fences, where
   the pocket parts are off, was 8/20, within noise. Speed at equal searches against today's bot (12/8, after the
   leaf cache): Escape 8x8 and 10x10 no slower, 19x19 +2%, 13x13 -3%, 15x15 seeded-1 (18 fences) -29%.

20. **The fade (Opus check, 12/8, `pocketTubeMax` 7).** All three pocket parts now fade out as the cheaper side's
   seal (`State.tubeCost` fences) grows from 5 to 7. The seal race models a race a few fences long. Escape 8×8 and
   10×10 and Race to the edge start at 3.5-4.5, so they keep full weight. 11×11 with 100 fences starts at 7.5, so it
   keeps the region and seal terms that were tuned there until a seal comes within reach. Results at 16,000 searches
   against today's bot, fresh seeds (bases 41 and 43, 12/8): Escape 8×8 38/40, Escape 10×10 38/40, Race to the edge
   37/40, so 113/120 (95% 88-97%), SPRT LLR 3.50, a pass. 11×11 with 100 fences, on the same seeds as the bot
   without the fade: 23/40 (42-71%) against 13/40 (20-48%) without it. 7×7 with 100 fences 10/20 (8/20 without),
   Circle with 100 fences 16/20. Control the center 9 has one goal square, so the pocket parts never run there
   (14/20 on fresh seeds). Speed to Expert's 32,000-search floor on his smb3 positions and the Escape 10×10 start:
   from 21% faster to 12% slower than today's bot, no trend. The 9×9 standard game uses `engine.js` and its net, so
   none of this runs there; 48 of 48 test moves matched today's bot.
   **Against a person:** one game by Opus with the pocket plan (Escape 8×8, unlimited fences, the bot moving first as
   in smb3) lost by 4 (`results/escape-opus-pocket-1208.json`). The bot left his smb3 line at move 3, sealed its own 5-step corridor along rank 2 by move 6
   (he3, hc3, ha3), then walled the a-file while Opus walked to it. Bot-vs-bot can't say how Jason does against it.

## 8. Files

- Seal race (0.17.74): `State.tubeCost` in `src/js/engine-any.js`; in `src/js/bot.js` `_sealCost`, `_markTubesAfterAttacks`,
  `sealKeep`, options `sealRace`, `sealRaceMinFences`, `sealRaceRate`, `sealRaceBox`, `sealRaceAttacks`, `sealRaceLambda`.
  Scripts in `harness/advisor/seal/` (run from the repo root): `playout.js` + `runner.js` (bot-vs-bot from a game ply,
  set W to a frozen copy of the code), `chain.js` / `chainplay.js` (leaf along a line), `boxseal.js` (tube and box per
  ply), `tuberank.js`, `aftertube.js`, `pv.js`, `reply.js`, `atplay.js`, `greads.js`, `timeit.js`, `tubedraw.js`.
- `src/js/engine-any.js`: `regionSize`, `sealCost`.
- `src/js/bot.js`: `regionBalance` (leaf), `regionPriors`, options `regionK`, `regionRate`, `sealK`, `regionPrior`,
  `passTol`.
- `harness/advisor/`: `forced.js` (3.4), `forced-lib.js`, `forced2.js`, `forced-rank.js`, `forced-trace.js` (3.5),
  `region.js` (3.6, test version), `sealcost.js` (3.7, test version), `annotate-game.js` (bot-vs-bot games with the
  numbers for every move), `surprise.js`, `same.js`, `duel-opts.js`.
