# Opus check of the prover (2026-12-11)

Branch night-prover after Opus's rule D work (894f31f) and Neon's speedup (8641e61), merged with origin/main (d4c95a5).
Every run: 3 threads at below-normal priority, one at a time under night-briefs/state/test.lock. Script: run.sh.

- Gate, against brute force: seed 3 (5,000, depth 7), seed 4 (3,000, depth 15), locked seed 5 (3,000), solved 5x5
  seed 7 (2,000). 0 disagreements, 0 bad "within N plies" claims, 324 of 324 unique puzzles right.
- Live puzzles, all 6 served sets (562 puzzles), Prover.unique(7) at 10 s, old prover (d45e7cf) vs new: the 318 the
  old one proves are proved the same way (same key move, same refuted moves); the new one proves 1 more. 0 wrong.
- Hard bench, 60 s per position, depth 15: 13 of 50 proven (median 68 ms), every winner matches the bot.
- Cross-check (harness/prover-crosscheck.js) on the 13: after w's proven move, every reply (1,155) and 468
  two-move continuations: w proven again every time, the other side never proven, playOut ends in w's win 13 of 13.
- npm test: 377 pass, 4 fail, 3 todo. The 4 fails are 3 Chrome first-load tests and the 11x5 waiting test, which
  does not use the prover and fails the same way on a clean origin/main checkout (load-dependent; passes alone here).
