# Hard Multi-Move Quoridor Tactics Report

- **Data file:** `src/data/puzzles-hard.json`
- **Selected puzzles:** 77 (from 84 verified raw candidates, 77 deduplicated/capped)
- **Verification method:** Strict uniqueness at every forced solver turn — exact proof (`MapSolution` / `Prover.unique(7)` / exact `raceTable`) where affordable, otherwise strong bounded MCTS (`48,000` root visits at move 0, `32,000` on follow-up turns, `24,000` defender reply with `scoreWeight: 0.2` + Jason's tie-break rules, and `12,000`–`24,000` refutation of top root alternatives + all legal pawn moves + shortest-path/greedy/greedy-block; winning move >= 64%, every alternative <= 45% with >= 28 pt gap).
- **First-move filter:** 100% reject shortest-path, 1-ply greedy, and greedy "block their shortest path" rules.

## Tier Counts

| Tier | Rule | Selected | Available |
| --- | --- | ---: | ---: |
| Easy | Novice solves (>= 3/5) | 9 | 9 |
| Medium | Novice fails, Average solves | 19 | 19 |
| Hard | Average fails, Expert solves <= 2 s | 45 | 45 |
| Expert | Expert fails (<= 2/5) or needs > 2 s | 4 | 4 |

## Variety & Quality Breakdown

- **9x9 boards:** 33 / 77
- **3+ forced solver moves:** 72 / 77 (93.5%) — **3–5 moves:** 52, **6+ moves:** 20
- **Both sides hold 2+ fences:** 13 / 77 (16.9%)
- **Mixed pawn + fence solutions:** 56 / 77 (72.7%)
- **Contains a quiet move (non-shortest-path step or non-blocking fence):** 72 / 77
- **Hard + Expert using 2+ fences or quiet move:** 48 / 49
- **Sources:** {"solved":44,"corpus":33}
- **Verification:** {"proven":46,"checked":31}
- **Weakest solving bot level:** {"Good":35,"Strong":5,"Average":19,"Novice":9,"Expert+":4,"Expert":5}

### Forced Solver Moves Histogram

| Forced Moves | Count | Share |
| --- | ---: | ---: |
| 2 | 5 | 6.5% |
| 3 | 15 | 19.5% |
| 4 | 18 | 23.4% |
| 5 | 19 | 24.7% |
| 6 | 9 | 11.7% |
| 7 | 4 | 5.2% |
| 8 | 3 | 3.9% |
| 9 | 2 | 2.6% |
| 10 | 2 | 2.6% |

### Fences Used in Forced Solution Histogram

| Fences in Solution | Count | Share |
| --- | ---: | ---: |
| 0 | 16 | 20.8% |
| 1 | 43 | 55.8% |
| 2 | 16 | 20.8% |
| 3 | 2 | 2.6% |

## Top 5 Highlighted Puzzles

| Puzzle ID | Tier | Bot Level | Forced Moves | Start Fences (W,B) | Fences in Sol | Quiet? | Source |
| --- | --- | --- | ---: | --- | ---: | --- | --- |
| `solved-5x5f3-h505:4` | Expert | Expert+ | 6 | 2, 2 | 2 | yes | solved |
| `solved-5x5f3-h2499:7` | Expert | Expert+ | 5 | 2, 2 | 2 | yes | solved |
| `solved-5x5f3-h2251:4` | Hard | Strong | 6 | 2, 2 | 2 | yes | solved |
| `corpus-n7-mix64-t900-38:52` | Hard | Good | 8 | 2, 0 | 2 | yes | corpus |
| `corpus-r8-ww09-35:70` | Hard | Good | 7 | 2, 0 | 2 | yes | corpus |
