# Bot log: what we changed, and how it did against Jason

One place for every bot change, the test numbers behind it, and his games and words against it. Add a row to each
table as new bots ship and new games come in. Game ids are the 4 letters in `games/remote/<date>-<id>--*.json`.

## Ladder status

| Rung | Setup | Status |
|---|---|---|
| 1 | 7×7 center, 10 fences | **Competitive** (bot 0.17.36). He called it passed at ~8:30 PM. Then under his pair rule it was a draw: the bot won by 2 with him second, and he won wz1h by 4 moving first. His words: "your bot isn't perfect, but it is competitive with me at the 7x7 size" |
| 2 | 9×9 center, 15 fences | **Passed** 12/4, his call: "the 9x9 one can also" (bot 0.17.36) |
| 3 | 11×11 center, 20 fences | Open: he won fykf by 24 with a two-fence shut-out (hj7 then vc6) |

**How we score a rung (his rule, 12/4):** play in pairs with colors swapped. The bot wins both games: it strictly
beats him. One each: a "draw". The ladder is like a proof by induction: 7×7 is the simplest case, and the point is
how well the method carries as the map grows. So nets train on the small map and are tested on the next rung up,
which they never train on.

**Generalization test (started 12/4, 8:40 PM):** every net from the overnight 7×7 loop also plays Expert on 11×11
center with 20 fences, from his games fykf and h2p9, each start from both seats. Results: `train-any/loop/test11.log`
on branch `any-net`. The 11×11 score never picks the teacher, so it stays an honest test.

## Bot versions

| Bot | Live (CT, 2026-12-04) | What changed | Bot-vs-bot test before shipping |
|---|---|---|---|
| 0.17.19 | before 1 PM | Baseline for the day. | n/a |
| 0.17.29 | about 6:45 PM | Two fixes to how it values fences on boards other than 9×9. Fences in hand no longer count for more than the same fence placed. Spare fences count for nothing once the other route is sealed. | Beat 0.17.19 8 of 12 on 7×7 center with 10 fences. |
| 0.17.31 | about 7:25 PM | Counts what each side's fences in hand can still add to the other's route: the gap between a route now and its worst case. Works at any board size. | Beat 0.17.29 19 of 30 from 15 positions of his 7×7 games, and never lost a position from both seats. |
| 0.17.34 | about 7:55 PM | Never plays a fence that changes no route and nothing either side's fences can still do (a pass). From his game llsh. | 33 of 72 against 0.17.31 from 36 positions of his games: about even. Kept, since it removes moves that look broken. |
| 0.17.35 | about 8:15 PM | Values fences much less on other sizes: a spare fence 0.6 of a step (was 1.8), fence potential 0.3 (was 0.6). It read 80-90% while 3 steps behind. | 10 of 10 against 0.17.34 from his blunder positions (e5ys plies 6, 8, 12; ldsh plies 8, 10). 72-game check running. |
| 0.17.36 | about 8:25 PM | 9×9 maps with their own goal squares (Control the center) use the any-size bot instead of the far-row net. | None yet. His ask: "can you make this bot play me on a 9x9?" |
| 0.17.38 | about 9:05 PM | Once lost (under 5%) on boards other than standard 9×9, it no longer places fences that leave his route the same length. From his gyf1 and wz1h, where it did this at 0-3%. | 19 of 38 against 0.17.36 at 500 ms from his 7×7 games, margins within noise. Shipped for the look, like 0.17.34. |
| 0.17.39 | about 9:20 PM | The 0.17.38 check also runs in its last-ditch "delay his finish" mode, which had skipped it (his va3j, ply 45 at 4%). | At va3j ply 47 the old bot placed empty fences at 3-4% (va7, hh9). The new one steps toward its goal. |
| 0.17.40 | about 9:55 PM | Plain UCT at the root on other boards, so a move with a tiny prior still gets searched. Fresh, full search (no tree reuse, no early stop) for the first 12 plies. From his lb7x undo test: vb6 had prior 0.001 vs hb5 0.68 and stayed at 1,172 visits through 90,000 searches. | Undo path replayed: old bot hb5 6 of 6, new bot vb6 every time. Strength even: 19 of 38 on his 7×7 starts, about even on 9×9. |
| 0.17.41 | about 10:15 PM | Prior credit (3 steps) for a fence that cuts the other side's backup route: the route it takes once its best single block is closed. Only in the first 2 plies below the search root. From his 4cid lesson (hj7). | At 4cid ply 7 it no longer plays vb7 (81%); reads 62% and picks he2. Bot-vs-bot: 2 of 6 on 11×11. The all-depth version lost (15/33, 9/20, 1/8) and was dropped. Shipped for him to test. |
| 0.17.42 | about 10:45 PM | Rolled back 0.17.41 (backup credit off). Same play as 0.17.40. | His call after beating 0.17.41 on 9×9 (xtwr): "i think the old bot was better... i couldn't beat the old bot on 9x9". |
| 0.17.43 | about 10:30 PM | Boards over 81 cells: the search also keeps fences beside each side's fallback route after its worst single block (option blockKeep, Fable's keep-list). | Fable found his territory moves (hf5 8ol8, hj7 4cid) were pruned from the search. Position tests: 8ol8 ply 4 reads 66% (was 93%), ply 5 finds hf5, 4cid ply 6 hj6 not vb7, ply 8 reads 64% (was 0%). j0l8 ve4 unchanged (eval issue). 7×7/9×9 code path untouched. 11×11 check at equal time (900 ms) vs 0.17.42 from 8ol8, j0l8, 4cid ply 2, both seats: won 5 of 6 (lost j0l8 as pawn 1 by 24). |
| 0.17.47 | about 1:45 AM | Generic PUCT: a new node borrows two-thirds of its prior from still-legal fences the same player explored two plies up (option parry, Astra). | Fable and Astra both traced his answers to visits per reply. py97 17: vf4 146 visits 6% → 26,532 at 40%; py97 16 ve4 84% → 63%. Equal time 3-3 on 11×11, 10-6 on his 7×7/9×9 starts. |
| 0.17.49 | 1:43 AM | Boards over 81 cells, or both sides over 20 fences: Fable's parry prior (blockParry: credit fences that shrink the other side's best single block against the mover) and fence history (histK 4). Inside that gate it replaces Astra's parry. | Overnight agent (branch territory 94d6aea), ported alone. Equal time vs 0.17.47: 18/26 (10/12 on 11×11 20-23, 5/8 11×11 ∞, 3/6 9×9 ∞). surprise.js A 7.2 (18/23) vs 9.0 (17). same.js: 7×7/9×9 regression set 53/53 identical. |
| 0.17.50 | 2:05 AM | Pass-fence rule (noPassFences) only breaks near-ties: passTol 0.05. Region options (regionK, regionPrior) added, off. | Found in bot-vs-bot games: the rule replaced the first piece of a barrier (hh6, 84% with 27,042 of 32,000 looks) by a 70% move, 13 times in two games. vs old rule: 16/26 on his 7×7/9×9 starts, 12/26 on 11×11 and 9×9 ∞. |
| 0.17.51 | 2:21 AM | Region + seal cost in the leaf (regionK 0.5, sealK 1), boards over 81 cells or both sides over 20 fences. His forced-walk idea: docs/sealing-territory.md. | vs 0.17.50: 16/26 on his starts (8/12 11×11 20-23, 4/8 11×11 ∞ seat-decided, 4/6 9×9 ∞). Bigger boards ∞: 13×13 5/8, 15×15 3/8, 19×19 4/8. same.js 53/53. |
| 0.17.52 | 3:15 AM | Swing-scaled win-chance curve (swingScale 40): the leaf slope is evalScale x 40 / (40 + swing), swing = both sides' region exposure. Same gate as 0.17.51. On 19x19 the side a few steps behind read 0% and stopped fighting. | vs 0.17.51 at 1 s: 19x19 5/8 (won both colors from one start), 13/26 on his 11x11 and 9x9 starts (every pair split by color). Flat evalScale 0.1 also 5/8 on 19x19, 0.3 4/8 on 15x15 and 19x19. same.js 48/48 on 7x7 and 9x9 at 20 or fewer. |
| 0.17.53 | 3:35 AM | 0.17.52's swing curve only on boards of 225+ cells (swingMinCells). 11x11 and 13x13 back to 0.17.51 exactly. | 0.17.52 vs 0.17.51: 13x13 2/8 (it sealed later: 0.17.51 sealed first in 5 of its 6 losses), 15x15 5/8. A 50/50 mix of steep and flat curves: 13x13 2/8, 19x19 3/8 (not kept). same.js 32/32 on his 11x11 games vs 0.17.51. |
| 0.17.54 | 4:13 AM | Robust final pick on boards of 225+ cells: a root move with half the top visits or more that reads 5+ points higher replaces the most-visited one. Found at g15 ply 37 (hf10 50.9%/27,105 over ha14 63.5%/24,885; a 200k search picked ha15/ha14 at 64%). | vs 0.17.53 at 1 s: 15x15 5/8, 19x19 5/8, both colors won from one start on each, no pair lost. Parry prior off for comparison: 2/8 and 1/8, so it stays. |
| 0.17.55 | 4:28 AM | Robust final pick from 121 cells (11x11) instead of 225. | vs 0.17.54 at 1 s: 13x13 6/8 (2 pairs won, none lost); his 11x11 starts 10/20, every pair split by color. |
| 0.17.56 | 4:57 AM | Swing curve only from 300 cells (18x18, 19x19). | Held-out check, 0.17.55 vs 0.17.51 on 4 fresh starts per size (seed 9): 13x13 3/8, 15x15 2/8 (0.17.51 sealed first in 6 of 8), 19x19 5/8. In all 24 the side that sealed first won. |
| 0.17.57 | 5:55 AM | Pick rule fixes from Astra's review: the early stop keeps searching while a challenger could still reach half the top visits at 5+ points better, and the challenger loop compares every move to the original leader (it was order-dependent). | Unit tests in tests/robust-pick.test.js (order, no qualifier, the g15 ply 37 case). same.js 24/24 identical on 7x7 and 9x9 at 20 or fewer. vs 0.17.56 on the held-out seed-9 starts at 1 s: 13x13 4/8, 15x15 4/8, 19x19 3/8 (11/24, every pair but one split by color). |
| 0.17.58 | 10:13 AM | preferProgress on region-gate boards ranks near-sure moves by the leaf's full balance after the move (routes + regionBalance), not steps gained (balanceProgress). From his 13x13 win dkn8: at ply 17 the bot stepped to h13 at 100%; ve13 seals its corridor (forced-walk race behind 6 -> ahead 47). | New test tests/seal-corridor.test.js (plies 17 and 19 seal, the old rule walks). same.js 53/53 identical on 7x7 and 9x9 at 20 or fewer. From his ply 17 vs 0.17.57 as Orange: won 2/2 in 121 plies (0.17.57 as Blue: 2/2 in ~194). Match vs 0.17.57 (1 s a move, both seats): 21 of 58. 13x13 3/8 and 2/8, 15x15 3/8, 19x19 3/8, his 11x11 starts 4/12 (20-23 fences) and 3/8 (unlimited), 9x9 unlimited 3/6. |
| 0.17.59 | 10:21 AM | balanceProgress ranks near-sure moves without his region credit: his route + the best next block against him (attackability biggest) - own route - regionK x own exposure + seal-cost difference. From his 13x13 game zvr1: from his 37 to 53 the bot walked; no single fence added a step on his open board, but pairs added 4 (hf3+ve2). | tests/seal-corridor.test.js: zvr1 moves 25 and 37-51 play a fence that, with the next fence, adds 2+ to his route or raises his seal cost; dkn8 17 and 19 still seal (12/12). same.js 53/53 identical on 7x7 and 9x9 at 20 or fewer. Match vs 0.17.57 running. |
| 0.17.60 | 10:55 AM | swingMinCells 300 -> 169: the swing curve (a lead counts for less while both sides' region exposure is big) now from 13x13. From his 15x15 wins a941 and esnw: the bot read 99.9% on its start square while he boxed it (esnw route 15 -> 45). Forced-walk race at cap 40: esnw ply 13 vk7 0, vg12 +15, ve12 +15; a941 ply 11 hb11 -15, vc12 -1. App: Export game button on the analysis page. | tests/seal-corridor.test.js: esnw ply 13 plays ve12 (race +15, needs 8+; the old setting played vj11, -1), a941 ply 11 plays vc12 (-1, needs -8+; old hb11 -15); dkn8 and zvr1 tests still pass. Bot-vs-bot on 13x13 and 15x15 went the other way before (0.17.53, 0.17.56), so a match vs 0.17.59 follows. |
| 0.17.62 | 11:35 AM | balanceProgress only from 169 cells (balanceMinCells), so 11x11 and 9x9 pick among near-sure moves by steps gained again, as in 0.17.57. | same.js 25/25 identical to balanceProgress 0 on cylf, py97, 9qmm, qsji, 26zg (plies 4-20, 3000 looks). seal-corridor tests 14/14 (13x13, 15x15). |
| 0.17.63 | 11:40 AM | From 300 cells (18x18, 19x19): regionK 1 (was 0.5) and sealMinCut 0.1 (a seal corridor must leave out 10% of the region). sealPrior built but off (0). | o6fm move 89 read 64.7% -> 8.3% (8000 looks, seeded). o6fm move 51 own seal cost 1 -> 7. npm test 127/127 + 1 todo. |
| 0.17.64 | 12:45 PM | From 300 cells: exposure 0 for a side with no attack or setup (Fable 5.2), seal cost only while that side's region is over 75% of the board (sealShare). Box (State.boxCut, Fable 5.2) built, off (boxPrice 0). Give-up offer and the quick-think rule at 3% (was 1%). | o6fm read at 142/160: 18-26% (0.17.60) -> 2.7%. Move 89: 7.4%. Box at 0.75: 78% at move 90, lost 10-17 to a greedy attacker from there (boxrace.js). npm test passes. |
| 0.17.65 | 2:30 PM | From 300 cells: lockedRace. When no single fence or setup can lengthen either route, the leaf uses raceScale (as with no fences left), not the soft evalScale curve. Give-up offer and the quick-think rule back to 1%. Options built, off: boxRate, bigMarginRoom, bigAttackTerms (seal its own open room, o6fm 113/119). | o6fm read 141-151: 0.7-2.8% -> 0.0%. Moves 87-137 unchanged. New test: moves 143/145/147 under 0.1%. npm test passes. |
| 0.17.74 | 2:55 PM | 300+ cells with over 10 fences each: sealRace 4. Exposure is the lesser of the raw room and its seal cost: the fences still needed (min of State.tubeCost and State.boxCut 35/75) plus sealRaceRate 2 steps per turn the other side seals first. Search keeps fences on each side's tube and on its tube after the other side's 3 biggest route attacks (his hr11), at the root and one move deep. | Leaf on 4sz9: vm9 50 -> 22%, hp8 64 -> 7.5%. Picks: vi19 not vm9 (move 17), hl12 not hp8 (21). Mode 3 (sigmoid race) read 99% for 50 moves in a game it lost by 58; mode 4 fell 96 -> 2% as it walled itself in. Mode 3 matrix vs a race-mode opponent: 3 of 5, no better than 0.17.73. Mode 4 matrix running (15 games). npm test passes. |
| 0.17.90 | 7:40 PM | Expert on 300+ cells: up to 10 s (bigMaxTimeMs 10000, was maxTimeMs 5000) while under minVisits 32000. | dnkz (Escape 18x18) move 49: at 10k looks vb15 (3% by a search from his side) and hb17 (92%) tie, 1,247 vs 1,294 visits, and the game played vb15. At 20k looks hb17 leads 3,307 to 2,055. npm test passes. |

Only two bot changes went live on 12/4. Every game before 6:52 PM was against 0.17.19.

## His games (2026-12-04)

| Time (CT) | Game | Board | Fences | Bot | Result | Undos | His words |
|---|---|---|---|---|---|---|---|
| 4:12 PM | szd2 | 19×19 his map | ∞ | 0.17.19 | he won by 18 | 17 | "quite tough... i still beat it by such a high margin" |
| 4:16 PM | a7tn | 19×19 his map | ∞ | 0.17.19 | he won by 49 | 19 | |
| 4:33 PM | zp0g | 15×15 his map | ∞ | 0.17.19 | he won by 22 | 8 | "it still lost badly lol" |
| 4:51 PM | omn2 | 13×13 center | ∞ | 0.17.19 | he won by 17 | 4 | "i like how the bot played... it didn't give up even when it thought it was dead lost... still easy" |
| 5:00 PM | g555 | 9×9 center | ∞ | 0.17.19 | he won by 9 | 12 | "a bit harder on 9x9, but still felt easy" |
| 5:08 PM | 2xbe | 9×9 center | 15 | 0.17.19 | **bot won by 5** | 9 | "played noticably better... it beat me lol" |
| 5:12 PM | h2p9 | 11×11 center | 20 | 0.17.19 | he won by 11 | 40 | "medium difficulty... i was able to figure it out after a bit" |
| 5:24 PM | pxzu | 9×9 center | 20 | 0.17.19 | he won by 4 | 5 | "pretty easy" |
| 5:33 PM | l6p8 | 9×9 center | 15 | 0.17.19 | he won by 20 | 1 | "it thought it was winning... then it played some strange moves" |
| 5:38 PM | d77t | 7×7 center | 15 | 0.17.19 | **bot won by 2** | 11 | "just barely lost... i don't think it played perfect" |
| 5:52 PM | 451a | 7×7 center | 15 | 0.17.19 | he won by 2 | 21 | "it plays well though... surprised i'm able to beat it on a 7x7 board" |
| 6:13 PM | f4jl | 7×7 center | 10 | 0.17.19 | he won by 9 | 12 | "beat 7x7 with 10 fences by 9 steps" |
| 6:42 PM | lqnh | 7×7 center | 10 | 0.17.19 | he won by 9 | 0 | "really easy" |
| 6:52 PM | vgq2 | 7×7 center | 10 | 0.17.29 | he won by 9 | 0 | "still super easy... wasn't even close at all" |
| 7:15 PM | 2s4p | 7×7 center | 10 | 0.17.29 | he won by 9 | 0 | "it didn't play the strategy we talked about" |
| 7:22 PM | 2y5l | 7×7 center | 10 | 0.17.29 | **bot won by 4** | 10 | "it actually learned to block kinda well" |
| 7:27 PM | ldsh | 7×7 center | 10 | 0.17.31 | he won by 3 | 17 | "i just beat it" |
| 7:31 PM | llsh | 7×7 center | 10 | 0.17.31 | he won by 2 | 0 | "this one was kinda easy ngl" |
| 7:53 PM | lwat | 7×7 center | 10 | 0.17.31 | he won | 5 | |
| 7:55 PM | 9k4t | 7×7 center | 10 | 0.17.34 | **bot won** | 0 | |
| 7:55 PM | e5ys | 7×7 center | 10 | 0.17.34 | he won | 17 | "still can beat it lol" |
| 8:05 PM | eay5 | 7×7 center | 10 | 0.17.35 | **bot won** | 7 | "it beat me", "this bot plays better!" |
| 8:07 PM | f3yc | 7×7 center | 10 | 0.17.35 | **bot won** (he stopped 3 steps behind) | 2 | "it beat me a second time" |
| 8:31 PM | wz1h | 7×7 center, he moved first | 10 | 0.17.36 | he won by 4 | 0 | "i wasn't even playing close to perfect". The bot slipped at plies 10, 12 and 14 (e7, f7, va3): it walked when it needed to fence. At 10× the time it picks a fence at ply 12 (vb2). His read: ha7 at ply 8 lost it. Playouts (Expert both sides, 6 each): Black won 2 of 6 from plies 2, 4 and 6, then 0 of 6 after his vc7 whatever it played at ply 8 (ha7 lost by 3-4, d6 by 3-9, vd7 by 2-3). So the turn was more likely his vc7 at ply 7, with ha7 a wasted tempo on top. On my PC the bot picks d6 there, not ha7 |
| 8:41 PM | gyf1 | 7×7 center, he moved first | 10 | 0.17.36 | he won by 3 | 6 | At 2-3% it placed two fences that left his route the same (plies 28, 30). Led to 0.17.38 |
| 8:46 PM | d88o | 9×9 center | 10 | 0.17.36 | he won by 2 | 11 | "beat it on 9x9 with 10 fences". No single blunder: the bot read 82% through ply 11, 69% at 13, 51% at 27, 2% at 49 |
| 8:55 PM | va3j | 9×9 center | 20 | 0.17.38 | he won by 3 | 4 | Ply 7: it played hb5 (cup, his route +4) instead of vb6 (no route change, sets up cutting his bottom path). His read: vb6 is "the best move". Playouts from there: vb6 won 6 of 6 by 8-9, hb5 won 1 of 6. Reruns pick vb6 14 of 14 times. In the game its search stopped early at 0.7 s, so hb5 was a rare slip |
| 9:00 PM | lb7x | 9×9 center | 20 | 0.17.38 | his undo test | 21 | "i did the undo trick, and it places here": vb6 the first time, hb5 after undo. "It shouldn't ever play the horizontal move". Led to 0.17.40 |
| 9:11 PM | 4cid | 11×11 center | 20 | 0.17.39 | he won (in progress when logged) | 29 | Ply 7 vb7 at 81%, his hj7 then 0%, his ve7 took its route 11 to 25. His lesson: hj7 is "very much not a quiet move", it cuts a path. It closed the bot's backup route, raising one fence's threat from 2 to 12 |
| 9:32 PM | 8ol8 | 11×11 center | 20 | 0.17.41 | he won by 3 | 4 | "beat it on 11x11". Closest 11×11 yet (fykf by 24, h2p9 by 11). The bot read 92% at ply 5, then his hf5 (no route change) dropped it to 51%. His vf11 at ply 10 (no route change) dropped it to 25%. The same kind of setup move as hj7 |
| 9:45 PM | xtwr | 9×9 center | 15 | 0.17.41 | he won by 2 | 13 | "i beat your new bot on 9x9... i think the old bot was better". Led to the 0.17.42 rollback |
| 11:31 PM | 6a73 | 11×11 center | 20 | 0.17.43 | bot won, he resigned (bot moved first, 73 plies, 16 undos) | | "it beat me on 11x11", "i had only 20 and ran out", "i feel like i would've played a bit better with more fences". First bot win on rung 3 |
| 11:37 PM | 9qmm | 11×11 center | ∞ | 0.17.43 | he won (bot moved first, 84 plies) | 0 | First unlimited-fence game. His hc7 (ply 5) sealed his route; ha7 (ply 7) kept it capped (+3) and left the bot's open (+14 with 6 fences). Bot read 73% → 48% → 23% over plies 4-8, then walked open ground; his wall hj8 hh8 hf8 hd8 hb8 took its route 9 → 21. Bot ended with 79 fences unused and never sealed its own route. His next rungs: 11×11 unlimited, then 19×19 unlimited |
| 11:48 PM | qsji | 11×11 center | ∞ | 0.17.43 | he won (bot first, 88 plies) | 6 | Same plan as 9qmm: sealed his own route early (9 → 15), caged the bot's. Bot read 62% → 10% by ply 14; ended with 79 fences unused |
| 12/5 ~12:05 AM | gv3u | 11×11 center | ∞ | 0.17.43 | he won (bot first, 72 plies) | 1 | Third straight unlimited-fence win for him |
| 12/5 ~12:15 AM | xo7z | 11×11 center | 25 | 0.17.43 | bot won by about 2 (bot first, 113 plies) | 19 | His words: "it beat me at 25, but it was soooo close", "that genuinely was such a good game". Both sides walled long routes (31 vs 35 by ply 27). Staircase so far: 20 bot, 25 bot, ∞ him. The scoring blends rules from 21 to 30, so 30 is the next test |
| 12/5 ~12:20 AM | zben | 11×11 center | 25 | 0.17.43 | he won, bot resigned (bot first, 71 plies) | 2 | Same first 14 plies as xo7z. Ply 16 ve4 at 84%, his vf4 → 39%. Then f10 stepped the bot off its sealed route (exposure 0 → +8, +14 after his ve11). "i think the first 25 fence one i played was a fluke" |
| 12/5 ~12:25 AM | py97 | 11×11 center | 23 | 0.17.43 | he won, bot resigned (bot first, 29 plies) | 2 | Same line: ve4 83%, vf4, f10 39%. Replaying ply 16 at 15 to ∞ fences: ve4 at 83-88% every time, and after vf4 the bot reads ~40% at every count. So the trap is not about >20 fences |
| 12/5 ~12:30 AM | cylf | 11×11 center | 20 | 0.17.43 | he won, bot resigned (bot first, 67 plies) | 0 | His box opening again. Bot read 59% → 29% after his vd11 (ply 13), 75% → 53% after vf4 (ply 17), → 8% after ha4 (ply 19). 300k searches (10×) still plays ve4 at 75-79%, and fair-look search 1-2 plies deep didn't help either, so it's the score, not compute. Rung 3 not passed after all. His words: "maybe that rung wasn't solid", "maybe its easier when you know the trick" |
| 12/5 ~12:50 AM | 4p0z | 9×9 center | ∞ | 0.17.43 | bot won, he resigned (bot first, 31 plies, bot 4 ahead) | 1 | Bot read 61% → 87% and held it |
| 12/5 ~12:55 AM | j4zt | 9×9 center | ∞ | 0.17.43 | he won (he moved first, 39 plies, by 6) | 5 | Bot read 39% from its first move, then slid to 0%. Pair = draw (each won moving first). So unlimited fences alone don't break the bot on 9×9; the 11×11 collapse is the board size plus the threat-and-answer blind spot |
| 12/5 ~1:00 AM | ffhs | 9×11 center (9 wide, 11 tall) | ∞ | 0.17.43 | he won by 2 (bot first, 54 plies) | 3 | No single blunder: the bot's read slid 62% → 35% over plies 0-24. Every one of his fences was in the search's list (blockKeep), so not the pruning bug. Biggest drops: his he10 (46 → 36), and after the bot's vf9 at 57% his pawn step f1 → 38. Size grid at ∞, bot first: 9×9 bot wins, 9×11 he wins, 11×11 he wins |
| 12/5 ~1:10 AM | 65vv | 9×11 center | ∞ | 0.17.43 | he won, bot resigned (bot first, 25 plies, routes 32 vs 21) | 2 | Same first 8 plies as ffhs (the bot never varies). He switched at ply 9 to ve11, then ve9, hd8, vc7, vc5, vc3: a cage around the bot's pawn after it stepped into open ground (e10, e9). Read 45% → 35% → 18% → 8% → 0%. "it wasn't close" |
| 12/5 ~1:20 AM | 26zg | 9×9 center | ∞ | 0.17.43 | he won by 2 (bot first, 86 plies) | 5 | Bot read 85% at ply 6, then his vd4, hd8, vc7, vc5, vf4 (parry), vc3 (lock) took it 71 → 52 → 23 → 7%. So 9×9 at ∞ falls too once he plays for the cage; the 4p0z bot win came before he had the plan. His words: "the map was divided in 2 parts, and i was able to more effectively lengthen the bots path" |
| 12/5 ~1:25 AM | 7pei | 11×11 center | ∞ | 0.17.47 | he won, bot resigned (bot first, 39 plies, routes 30 vs 22) | 4 | First game vs 0.17.47. The bot opened with a wall in front of his pawn (hf2 hd2 hb2) and took ha7 against his barrier. Ply 15 ve2 at 94%: with him to move the bot reads him at 1.5% (delay mode) and his va6 got 0 visits under ve2, but a deep search after va6 says 39%. Worst miss in the new surprise test. His last game of the night |

**Rung 1 so far (7×7 center, 10 fences):** against 0.17.19 and 0.17.29 he won by 9 four times out of five. Against
0.17.31 he won by 3 and by 2.

## What we learned (newest first)

- **His read on 0.17.42 (12/4 ~11 PM):** "the current bot on 9x9 is very good at cutting me off." Keep that: any new
  bot must still beat him on 7×7 and 9×9 (his acceptance rule), and 11×11 is where it must improve.

- **Why the original bot was strong:** on 9×9 with far-row goals it judges positions with a net trained by self-play
  on exactly that game. Any other goal or size switches to the any-size engine, which judges with a handwritten
  formula. His fix (12/4): train a net for exactly 7×7 center with 10 fences overnight, then use it to teach the
  general bot.

- **0.17.31 fixed the opening, not the middle game.** Its first move now blocks the side of the center that faces
  him. But in both games it rated itself ahead at about 85% around ply 10-12, then fell to about 20% within two
  moves. With the new term turned off it makes the same picks with the same numbers, and 5× more search doesn't help
  either. So it's a blind spot in how the bot judges positions.
- **Which side to pick is not the problem.** With the new bot playing itself from the start, the side that moves
  first won all 6 games.
- **More thinking time doesn't fix it.** At 50× the normal search (about 20 s a move) it still missed his cup until
  the cup was built.
- **His plan (7×7 center):** "narrow the path around the goal and bring it as close to me as possible". Three
  fences make a cup that opens toward him, so his route can't be lengthened. Then he walls the bot as it walks
  around, and walks in. "The distance to the goal has a low upper bound" for him and a much higher one for the bot.
- **The counter exists.** In 2y5l the bot closed the center's side facing him early, and he lost even with 10 undos.
- **The 9×9 learned net** was trained only on far-row goals. On center maps it places pointless back-row fences.
  That needs retraining on center goals (not started).

## Tests against his plan (no human needed)

| Bot | Puzzles from his games (`harness/puzzles.js`) | Jason-style bot (`harness/jason-style-match.js`, app timing) |
|---|---|---|
| 0.17.29 | 7 of 14 | plan bot won 21 of 24 |
| 0.17.36 | 8 of 14 | plan bot won 3 of 12 (3 of 6 moving first, 0 of 6 moving second) |

The tools are on branch `spar-7x7`. The plan bot builds his cup, seals its route and walls the other pawn.

## Tried and not shipped

| Idea | Result |
|---|---|
| Price only the biggest single fence cut | Won 4 of 8 against 0.17.29, no better |
| Fence potential at price 0.45 or 0.8 | 17 and 16 of 30; 0.6 was best and shipped |
| 10× and 50× more search | Same mistakes, just slower |

## In progress

- **A learned evaluation that works at any board size** (branch `any-net`). It's trained by self-play on 7×7
  center first, and tested on his positions: ldsh plies 10-14, llsh plies 10-14, vgq2 plies 2-12 and 2y5l plies 4-10.
- **Puzzle set from his games, and a sparring bot that plays his cup plan** (branch `spar-7x7`).
- **Solver fixes** (9×9 endgame solver, waiting-game fence legality): done on `win-calibration`, not yet merged.
