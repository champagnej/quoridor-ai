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
