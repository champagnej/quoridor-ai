# 9×9 map test set

These are the three 9×9 starter maps, distinct 9×9 layouts from uploaded games (including three versions of
“Box (shared link test)”), and ten maps generated with seed 20261203. The JSON files contain only map data.

Maps where a player beats Expert get added here and stay, so every bot change is checked against them.

Run `node harness/map-match.js expert classic log/maps-classic.jsonl` for four games per map at phone speed
(K=39). Each of two seeded openings is played with the bots swapping sides. Use `hand` in place of
`classic` to compare the learned net with the hand evaluation. Each game has its own JSON line, and
the runner prints the win rate, 95% Wilson interval, and results for both sides.

To add new uploaded layouts after pulling games, run `node harness/make-map-set.js <games/remote>`.
The script keeps the existing set when it adds maps.

The `any/` folder holds standard boards and two seeded custom maps each at sizes 5, 7, 11, 13, 15 and 19.
It also holds the shared center goal map from game `2026-12-04T04-29-49-732Z-lxjx`. The custom maps vary
the goal squares, barriers and starting fences, with both settings for fences along barriers.

Run `node harness/any-match.js classic log/any-classic.jsonl` to play Expert against the classic bot, or
`node harness/any-match.js pruning log/any-pruning.jsonl` to compare the generic engine with pruning on and
off on sizes 15 and 19. Both run at K=39 and swap sides for each seeded opening. Add an opening count for
more pairs. Run `node harness/any-speed.js` for local iterations per second with 95% bootstrap intervals.
