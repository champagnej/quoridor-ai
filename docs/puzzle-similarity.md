# How alike the tactics are

Made by `node harness/similarity-report.js`. Rerun it when the puzzle files or the weights change.

Set: 357 puzzles from the four files the app loads. `puzzles-round1.json` is retired and left out.

## The score

- Score = 0.75 idea + 0.25 position, from 0 to 1. At 0.95 or more it is one puzzle.
- Idea = 0.55 key moves + 0.3 motif tags + 0.1 line shape + 0.05 tempo margin.
- Key moves are the solver moves the puzzle asks for, with the replies. Each is measured from the pawns and nearby fences.
- Position = pawns, fences and fences in hand around the key moves. The board's edge does not count.
- Uniqueness = 0.7 × (1 − mean score of the 4 nearest) + 0.3 × rarity of its 3 rarest tags.
- All weights are in `WEIGHTS` at the top of `harness/similarity.js`. They are first guesses until the pairs page is answered.

## Motifs across the set

| Tag | Puzzles |
|---|---|
| one tempo: they were one step short at the end | 273 |
| key fence: the first move is a fence | 200 |
| key pawn: the first move is a pawn move | 157 |
| own jump: an asked move jumps over them | 137 |
| pocket seal: a fence adds 3 or more steps and their way out starts by walking back | 94 |
| defender fence: they play a fence, or their fence punishes the tempting move | 63 |
| fence pair: two or more of the asked moves are fences | 46 |
| quiet fence: an asked fence adds nothing to their path yet | 28 |
| jump costs them: their jump over you gets them no closer | 15 |
| self cost fence: an asked fence lengthens your own path too | 14 |
| back step: an asked pawn move steps away from your goal | 7 |
| back step for jump: you step back, and later their jump gets them no closer | 3 |

## Ten most unique

Uniqueness is not quality, so read it next to the last two columns.

| # | Puzzle | Board | Uniqueness (alone / rare) | Why | How forced | Taps |
|---|---|---|---|---|---|---|
| 1 | `x9-n1-g1a64-vs-expert300-40:35-02` | 9x9 | 0.65 (0.64 / 0.67) | back step for jump (3 of 357) and back step (7 of 357); nearest puzzle only 0.44 | 4 asked, 89 losing first moves | - |
| 2 | `x9-r5-c01-12:27-02` | 9x9 | 0.63 (0.60 / 0.67) | back step for jump (3 of 357) and back step (7 of 357); nearest puzzle only 0.44 | 5 asked, 66 losing first moves | - |
| 3 | `x9-r3-ww25-vs-avg-6:24-20` | 9x9 | 0.61 (0.58 / 0.67) | back step for jump (3 of 357) and back step (7 of 357); nearest puzzle only 0.53 | 3 asked, 85 losing first moves | favorite |
| 4 | `mid-self-22:21` | 9x9 | 0.55 (0.67 / 0.28) | quiet fence (28 of 357) and defender fence (63 of 357); nearest puzzle only 0.51 | 2 asked, ? losing first moves, engine search, not proven | - |
| 5 | `mid-2026-12-04T01-56-53-128Z-qg9w:10` | 9x9 | 0.55 (0.66 / 0.28) | quiet fence (28 of 357) and defender fence (63 of 357); nearest puzzle only 0.51 | 2 asked, ? losing first moves, engine search, not proven | - |
| 6 | `x9-f2-g3a-vs-strong-16:35-20` | 9x9 | 0.52 (0.57 / 0.41) | back step (7 of 357) and fence pair (46 of 357); nearest puzzle only 0.53 | 3 asked, 89 losing first moves | - |
| 7 | `x9-n12-g3a-vs-race-t900-26:65-02` | 9x9 | 0.52 (0.55 / 0.44) | jump costs them (15 of 357) and quiet fence (28 of 357); nearest puzzle only 0.48 | 3 asked, 76 losing first moves | favorite |
| 8 | `x9-r5-c01-23:29-02` | 9x9 | 0.49 (0.54 / 0.37) | jump costs them (15 of 357) and fence pair (46 of 357); nearest puzzle only 0.49 | 3 asked, 62 losing first moves | 1 good |
| 9 | `x9-c1-avg-1k-12:23-02` | 9x9 | 0.49 (0.50 / 0.48) | self cost fence (14 of 357) and jump costs them (15 of 357); nearest puzzle only 0.53 | 3 asked, 98 losing first moves | 1 good |
| 10 | `calc-selfplay-9x9-3121:21` | 9x9 | 0.47 (0.53 / 0.34) | quiet fence (28 of 357) and fence pair (46 of 357); nearest puzzle only 0.53 | 2 asked, 115 losing first moves | - |

## His three favorites

| Puzzle | Uniqueness (alone / rare) | Rank | Tags | How forced |
|---|---|---|---|---|
| `x9-n12-g3a-vs-race-t900-26:65-02` | 0.52 (0.55 / 0.44) | 7 of 357 | quiet fence, pocket seal, own jump, jump costs them, fence pair, key fence, one tempo | 3 asked, 76 losing first moves |
| `x9-r3-ww25-vs-avg-6:24-20` | 0.61 (0.58 / 0.67) | 3 of 357 | back step, own jump, pocket seal, jump costs them, back step for jump, fence pair, key pawn, one tempo | 3 asked, 85 losing first moves |
| `small-5x5-5847:5` | 0.40 (0.47 / 0.23) | 27 of 357 | self cost fence, key fence, one tempo | 1 asked, 24 losing first moves |

### 20 nearest to `x9-n12-g3a-vs-race-t900-26:65-02`

| # | Puzzle | Score | Idea / position | Why | Taps |
|---|---|---|---|---|---|
| 1 | `x9-n12-g3a-vs-race-t900-1:45-20` | 0.48 | 0.50 / 0.43 | first moves differ (upright fence one row further in front of them); shares quiet fence, pocket seal, own jump, fence pair | - |
| 2 | `x9-n12-g3a-vs-race-t900-1:41-20` | 0.47 | 0.49 / 0.40 | first moves differ (upright fence one row further in front of them); shares quiet fence, pocket seal, own jump, fence pair | - |
| 3 | `x9-r5-c01-23:29-02` | 0.43 | 0.40 / 0.51 | other kind of first move (flat fence just behind them); shares pocket seal, jump costs them, fence pair | 1 good |
| 4 | `x9-n4-c32-time-29:32-02` | 0.43 | 0.44 / 0.38 | first moves differ (upright fence well in front of them); shares quiet fence, pocket seal, own jump, fence pair | 1 good |
| 5 | `calc-selfplay-9x9-3121:21` | 0.43 | 0.52 / 0.15 | same first move (upright fence just in front of them); shares quiet fence, pocket seal, fence pair | - |
| 6 | `x9-r8-ww09-21:64-20` | 0.38 | 0.45 / 0.18 | first moves differ (upright fence one row further in front of them); shares quiet fence, pocket seal, fence pair | 1 good |
| 7 | `x9-c1-strong-16k-4:26-02` | 0.38 | 0.45 / 0.15 | first moves differ (upright fence one row further in front of them); shares quiet fence, pocket seal, fence pair | 1 good |
| 8 | `x9-n2-eq-0:73-02` | 0.38 | 0.45 / 0.18 | first moves differ (upright fence one row further in front of them); shares quiet fence, pocket seal, fence pair | - |
| 9 | `x9-c1-good-8k-14:51-20` | 0.38 | 0.45 / 0.18 | first moves differ (upright fence one row further in front of them); shares quiet fence, pocket seal, fence pair | - |
| 10 | `x9-c1-avg-1k-12:23-02` | 0.38 | 0.45 / 0.15 | same first move (upright fence just in front of them); shares pocket seal, jump costs them, fence pair | 1 good |
| 11 | `x9-c1-nov-120-16:58-02` | 0.38 | 0.45 / 0.17 | first moves differ (upright fence just behind them); shares quiet fence, pocket seal, fence pair | - |
| 12 | `x9-n3-b-time-5:38-20` | 0.37 | 0.45 / 0.24 | same first move (upright fence just in front of them); shares quiet fence, pocket seal, fence pair | - |
| 13 | `x9-f2-g3a-vs-strong-12:19-02` | 0.37 | 0.44 / 0.15 | same first move (upright fence just in front of them); shares quiet fence, pocket seal, fence pair | - |
| 14 | `x9-n9-g2a-vs-g1d-t900-84:24-20` | 0.36 | 0.33 / 0.47 | other kind of first move (flat fence just in front of them); shares quiet fence, pocket seal, fence pair | - |
| 15 | `calc-var-9-723` | 0.36 | 0.43 / 0.17 | first moves differ (upright fence just in front of them); shares quiet fence, pocket seal, fence pair | - |
| 16 | `x9-r5-c01-12:27-02` | 0.36 | 0.33 / 0.45 | other kind of first move (step sideways beside them); shares pocket seal, jump costs them, fence pair | - |
| 17 | `x9-n2-c01-9:62-20` | 0.36 | 0.41 / 0.20 | first moves differ (upright fence just behind them); shares quiet fence, pocket seal, fence pair | - |
| 18 | `x9-n7-mix64-t900-2:52-20` | 0.36 | 0.38 / 0.29 | other kind of first move (flat fence just behind them); shares quiet fence, pocket seal, fence pair | - |
| 19 | `x9-n4-c32-time-11:48-20` | 0.35 | 0.40 / 0.21 | first moves differ (upright fence just behind them); shares quiet fence, pocket seal, fence pair | - |
| 20 | `x9-n4-c32-time-29:44-20` | 0.35 | 0.40 / 0.20 | first moves differ (upright fence just behind them); shares quiet fence, pocket seal, fence pair | - |

### 20 nearest to `x9-r3-ww25-vs-avg-6:24-20`

| # | Puzzle | Score | Idea / position | Why | Taps |
|---|---|---|---|---|---|
| 1 | `x9-f2-g3a-vs-strong-16:35-20` | 0.53 | 0.54 / 0.59 | same first move (diagonal jump back); shares back step, own jump, pocket seal, fence pair | - |
| 2 | `x9-r5-c01-12:27-02` | 0.40 | 0.45 / 0.25 | first moves differ (step sideways beside them); shares back step, pocket seal, jump costs them, back step for jump, fence pair | - |
| 3 | `selfplay-9x9-5623:63` | 0.38 | 0.31 / 0.59 | same first move (diagonal jump back); shares own jump | - |
| 4 | `x9-r5-c01-23:29-02` | 0.36 | 0.32 / 0.48 | other kind of first move (flat fence just behind them); shares pocket seal, jump costs them, fence pair | 1 good |
| 5 | `x9-n1-g1a64-vs-expert300-40:35-02` | 0.34 | 0.39 / 0.22 | first moves differ (step forward); shares back step, pocket seal, jump costs them, back step for jump, fence pair | - |
| 6 | `selfplay-9x9-20497:50` | 0.33 | 0.29 / 0.45 | same first move (diagonal jump back); shares own jump | - |
| 7 | `x9-c1-avg-1k-12:23-02` | 0.33 | 0.37 / 0.26 | other kind of first move (upright fence just in front of them); shares pocket seal, jump costs them, fence pair | 1 good |
| 8 | `selfplay-9x9-20055:63` | 0.33 | 0.31 / 0.40 | first moves differ (jump back); shares back step, own jump | - |
| 9 | `x9-n9-g2a-vs-g1d-t900-84:24-20` | 0.33 | 0.29 / 0.43 | other kind of first move (flat fence just in front of them); shares pocket seal, fence pair | - |
| 10 | `x9-n12-g3a-vs-race-t900-26:65-02` | 0.32 | 0.33 / 0.30 | other kind of first move (upright fence just in front of them); shares own jump, pocket seal, jump costs them, fence pair | favorite |
| 11 | `x9-n12-g3a-vs-race-t900-1:45-20` | 0.31 | 0.32 / 0.28 | other kind of first move (upright fence one row further in front of them); shares own jump, pocket seal, fence pair | - |
| 12 | `x9-n12-g3a-vs-race-t900-1:41-20` | 0.31 | 0.32 / 0.31 | other kind of first move (upright fence one row further in front of them); shares own jump, pocket seal, fence pair | - |
| 13 | `selfplay-9x9-5031:49` | 0.30 | 0.25 / 0.45 | first moves differ (jump back); shares own jump | - |
| 14 | `x9-n4-c32-eq-39:56-20` | 0.29 | 0.33 / 0.19 | other kind of first move (flat fence just in front of them); shares pocket seal, fence pair | - |
| 15 | `x9-n4-d32-eq-20:42-20` | 0.29 | 0.33 / 0.19 | other kind of first move (flat fence just in front of them); shares pocket seal, fence pair | - |
| 16 | `x9-n7-mix64-t900-2:64-20` | 0.29 | 0.33 / 0.16 | other kind of first move (flat fence just in front of them); shares pocket seal, fence pair | - |
| 17 | `x9-n10-g1h-48-vs-g1d-58:45-20` | 0.28 | 0.33 / 0.15 | other kind of first move (flat fence just in front of them); shares pocket seal, fence pair | 1 good |
| 18 | `x9-n5-g1e-64-t300-36:47-02` | 0.28 | 0.33 / 0.15 | other kind of first move (flat fence just in front of them); shares pocket seal, fence pair | - |
| 19 | `x9-r2-base-vs-avg-15:64-02` | 0.28 | 0.26 / 0.34 | other kind of first move (upright fence just behind them); shares pocket seal, fence pair | - |
| 20 | `x9-n5-g1f-32-t300-67:52-20` | 0.27 | 0.19 / 0.53 | other kind of first move (flat fence one row further in front of them); shares pocket seal, fence pair | 1 good |

### 20 nearest to `small-5x5-5847:5`

| # | Puzzle | Score | Idea / position | Why | Taps |
|---|---|---|---|---|---|
| 1 | `small-5x5-325:7` | 0.55 | 0.61 / 0.36 | same first move (flat fence just in front of them); no motif in common beyond the basics | - |
| 2 | `small-5x5-178:5` | 0.54 | 0.53 / 0.56 | first moves differ (flat fence well in front of them); no motif in common beyond the basics | - |
| 3 | `small-5x5-6718:13` | 0.52 | 0.65 / 0.15 | same first move (flat fence just in front of them); no motif in common beyond the basics | - |
| 4 | `small-5x5-6775:11` | 0.52 | 0.65 / 0.15 | same first move (flat fence just in front of them); no motif in common beyond the basics | - |
| 5 | `small-5x5-301:7` | 0.51 | 0.57 / 0.36 | same first move (flat fence just in front of them); no motif in common beyond the basics | - |
| 6 | `small-5x5-5828:11` | 0.51 | 0.53 / 0.46 | same first move (flat fence just in front of them); shares self cost fence | - |
| 7 | `small-5x5-158:15` | 0.51 | 0.63 / 0.15 | same first move (flat fence just in front of them); no motif in common beyond the basics | - |
| 8 | `small-5x5-6360:12` | 0.51 | 0.63 / 0.15 | same first move (flat fence just in front of them); no motif in common beyond the basics | - |
| 9 | `selfplay-9x9-6870:28` | 0.50 | 0.58 / 0.28 | same first move (flat fence just in front of them); no motif in common beyond the basics | - |
| 10 | `small-5x5-6203:10` | 0.50 | 0.62 / 0.15 | same first move (flat fence just in front of them); no motif in common beyond the basics | - |
| 11 | `small-5x5-5217:5` | 0.50 | 0.57 / 0.30 | same first move (flat fence just in front of them); no motif in common beyond the basics | - |
| 12 | `small-5x5-6655:9` | 0.50 | 0.62 / 0.20 | same first move (flat fence just in front of them); no motif in common beyond the basics | - |
| 13 | `small-5x5-352:9` | 0.50 | 0.56 / 0.30 | same first move (flat fence just in front of them); shares self cost fence | - |
| 14 | `selfplay-9x9-16:18` | 0.49 | 0.61 / 0.15 | same first move (flat fence just in front of them); no motif in common beyond the basics | - |
| 15 | `small-5x5-6001:7` | 0.49 | 0.54 / 0.36 | same first move (flat fence just in front of them); no motif in common beyond the basics | - |
| 16 | `selfplay-9x9-1004:19` | 0.49 | 0.60 / 0.15 | same first move (flat fence just in front of them); no motif in common beyond the basics | - |
| 17 | `small-5x5-5040:7` | 0.49 | 0.53 / 0.36 | same first move (flat fence just in front of them); no motif in common beyond the basics | - |
| 18 | `small-5x5-6289:7` | 0.49 | 0.57 / 0.43 | same first move (flat fence just in front of them); no motif in common beyond the basics | - |
| 19 | `selfplay-9x9-20206:17` | 0.49 | 0.60 / 0.15 | same first move (flat fence just in front of them); no motif in common beyond the basics | - |
| 20 | `small-5x5-6857:10` | 0.49 | 0.60 / 0.15 | same first move (flat fence just in front of them); no motif in common beyond the basics | - |

## Copies

- 27 groups start from the very same board, pawns and fences in hand, seen from the solver's side or mirrored. That is 37 spare puzzles, 36 of them inside the public set of 308.
- 37 groups score 0.95 or more. Keeping one of each would drop 65 of 357 puzzles.
- 87 pairs are above 0.9 on position. A pair can sit in the same spot and still ask for something else.

### Same starting board

- `small-5x5-5194:5`, `small-5x5-5456:5`, `small-5x5-6804:5`, `small-5x5-5157:5`
- `small-5x5-363:9`, `small-5x5-6165:9`, `small-5x5-5717:9`, `small-5x5-6477:9`
- `small-5x5-5656:5`, `small-5x5-5281:5`, `small-5x5-6090:5`
- `selfplay-9x9-6740:26`, `selfplay-9x9-6038:26`, `selfplay-9x9-20484:26`
- `selfplay-9x9-5624:16`, `selfplay-9x9-6836:16`, `selfplay-9x9-5728:16`
- `selfplay-9x9-70:24`, `selfplay-9x9-65:24`, `selfplay-9x9-6336:24`
- `small-5x5-5619:11`, `small-5x5-69:11`, `small-5x5-6629:11`
- `selfplay-9x9-20500:19`, `selfplay-9x9-5516:19`, `selfplay-9x9-6140:19`
- `small-5x5-6819:5`, `small-5x5-5184:5`
- `small-5x5-5661:5`, `small-5x5-6072:5`
- `small-5x5-5321:5`, `small-5x5-1038:5`
- `small-5x5-5245:7`, `calc-small-5x5-5245:7`
- `selfplay-9x9-6240:19`, `selfplay-9x9-20414:19`
- `selfplay-9x9-5294:34`, `selfplay-9x9-5184:34`
- `small-5x5-6624:9`, `small-5x5-1092:13`
- `small-5x5-5000:9`, `small-5x5-5846:9`
- `selfplay-9x9-20502:22`, `selfplay-9x9-5068:22`
- `small-5x5-6836:7`, `small-5x5-5990:7`
- `selfplay-9x9-20292:34`, `selfplay-9x9-1006:34`
- `selfplay-9x9-5442:20`, `selfplay-9x9-63:20`
- `selfplay-9x9-20212:15`, `selfplay-9x9-20166:15`
- `small-5x5-5477:9`, `small-5x5-5830:9`
- `selfplay-9x9-5688:34`, `selfplay-9x9-20446:34`
- `selfplay-9x9-5018:22`, `selfplay-9x9-20538:22`
- `selfplay-9x9-20180:14`, `selfplay-9x9-20116:14`
- `small-5x5-6852:6`, `small-5x5-6820:6`
- `selfplay-9x9-5586:16`, `selfplay-9x9-5196:16`

### Groups scoring 0.95 or more

- 7: `selfplay-9x9-5294:34`, `selfplay-9x9-5552:33`, `selfplay-9x9-5688:34`, `selfplay-9x9-20446:34`, `selfplay-9x9-5184:34`, `selfplay-9x9-5448:34`, `selfplay-9x9-20470:31`
- 5: `selfplay-9x9-6740:26`, `selfplay-9x9-5708:33`, `selfplay-9x9-6038:26`, `selfplay-9x9-20208:27`, `selfplay-9x9-20484:26`
- 4: `selfplay-9x9-20292:34`, `selfplay-9x9-20304:33`, `selfplay-9x9-6738:32`, `selfplay-9x9-1006:34`
- 4: `selfplay-9x9-5290:20`, `selfplay-9x9-5020:25`, `selfplay-9x9-20058:21`, `selfplay-9x9-72:19`
- 4: `selfplay-9x9-5682:32`, `selfplay-9x9-29:32`, `selfplay-9x9-5:32`, `selfplay-9x9-67:36`
- 4: `small-5x5-363:9`, `small-5x5-6165:9`, `small-5x5-5717:9`, `small-5x5-6477:9`
- 4: `small-5x5-5194:5`, `small-5x5-5456:5`, `small-5x5-6804:5`, `small-5x5-5157:5`
- 3: `selfplay-9x9-20500:19`, `selfplay-9x9-5516:19`, `selfplay-9x9-6140:19`
- 3: `selfplay-9x9-20502:22`, `selfplay-9x9-20014:22`, `selfplay-9x9-5068:22`
- 3: `selfplay-9x9-5624:16`, `selfplay-9x9-6836:16`, `selfplay-9x9-5728:16`
- 3: `selfplay-9x9-5848:33`, `selfplay-9x9-6078:33`, `selfplay-9x9-6058:33`
- 3: `selfplay-9x9-6240:19`, `selfplay-9x9-6848:23`, `selfplay-9x9-20414:19`
- 3: `selfplay-9x9-6244:21`, `selfplay-9x9-5586:16`, `selfplay-9x9-5196:16`
- 3: `selfplay-9x9-70:24`, `selfplay-9x9-65:24`, `selfplay-9x9-6336:24`
- 3: `small-5x5-328:5`, `small-5x5-6819:5`, `small-5x5-5184:5`
- 3: `small-5x5-5619:11`, `small-5x5-69:11`, `small-5x5-6629:11`
- 3: `small-5x5-5656:5`, `small-5x5-5281:5`, `small-5x5-6090:5`
- 2: `selfplay-9x9-20064:16`, `selfplay-9x9-6612:16`
- 2: `selfplay-9x9-20180:14`, `selfplay-9x9-20116:14`
- 2: `selfplay-9x9-20212:15`, `selfplay-9x9-20166:15`
- 2: `selfplay-9x9-38:22`, `selfplay-9x9-20068:21`
- 2: `selfplay-9x9-5018:22`, `selfplay-9x9-20538:22`
- 2: `selfplay-9x9-5442:20`, `selfplay-9x9-63:20`
- 2: `selfplay-9x9-6646:21`, `selfplay-9x9-1087:19`
- 2: `selfplay-9x9-75:29`, `selfplay-9x9-5970:34`
- 2: `small-5x5-5000:9`, `small-5x5-5846:9`
- 2: `small-5x5-5245:7`, `calc-small-5x5-5245:7`
- 2: `small-5x5-5321:5`, `small-5x5-1038:5`
- 2: `small-5x5-5477:9`, `small-5x5-5830:9`
- 2: `small-5x5-5661:5`, `small-5x5-6072:5`
- 2: `small-5x5-6295:7`, `small-5x5-6811:7`
- 2: `small-5x5-6624:9`, `small-5x5-1092:13`
- 2: `small-5x5-6752:5`, `small-5x5-6308:5`
- 2: `small-5x5-6836:7`, `small-5x5-5990:7`
- 2: `small-5x5-6852:6`, `small-5x5-6820:6`
- 2: `x9-n12-g3a-vs-race-t900-1:45-20`, `x9-n12-g3a-vs-race-t900-1:41-20`
- 2: `x9-n2-eq-0:74-20`, `x9-n2-eq-28:59-20`

### All pairs above 0.9 on position

| Puzzle | Puzzle | Position | Score |
|---|---|---|---|
| `selfplay-9x9-20058:21` | `selfplay-9x9-72:19` | 1.00 | 1.00 |
| `selfplay-9x9-20064:16` | `selfplay-9x9-6612:16` | 1.00 | 1.00 |
| `selfplay-9x9-20180:14` | `selfplay-9x9-20116:14` | 1.00 | 1.00 |
| `selfplay-9x9-20208:27` | `selfplay-9x9-20484:26` | 1.00 | 1.00 |
| `selfplay-9x9-20212:15` | `selfplay-9x9-20166:15` | 1.00 | 1.00 |
| `selfplay-9x9-20292:34` | `selfplay-9x9-1006:34` | 1.00 | 1.00 |
| `selfplay-9x9-20292:34` | `selfplay-9x9-20304:33` | 1.00 | 1.00 |
| `selfplay-9x9-20304:33` | `selfplay-9x9-1006:34` | 1.00 | 1.00 |
| `selfplay-9x9-20446:34` | `selfplay-9x9-20470:31` | 1.00 | 1.00 |
| `selfplay-9x9-20446:34` | `selfplay-9x9-5184:34` | 1.00 | 1.00 |
| `selfplay-9x9-20446:34` | `selfplay-9x9-5448:34` | 1.00 | 1.00 |
| `selfplay-9x9-20500:19` | `selfplay-9x9-5516:19` | 1.00 | 1.00 |
| `selfplay-9x9-20500:19` | `selfplay-9x9-6140:19` | 1.00 | 1.00 |
| `selfplay-9x9-20502:22` | `selfplay-9x9-5068:22` | 1.00 | 1.00 |
| `selfplay-9x9-29:32` | `selfplay-9x9-5:32` | 1.00 | 1.00 |
| `selfplay-9x9-5018:22` | `selfplay-9x9-20538:22` | 1.00 | 1.00 |
| `selfplay-9x9-5184:34` | `selfplay-9x9-20470:31` | 1.00 | 1.00 |
| `selfplay-9x9-5184:34` | `selfplay-9x9-5448:34` | 1.00 | 1.00 |
| `selfplay-9x9-5294:34` | `selfplay-9x9-20446:34` | 1.00 | 1.00 |
| `selfplay-9x9-5294:34` | `selfplay-9x9-20470:31` | 1.00 | 1.00 |
| `selfplay-9x9-5294:34` | `selfplay-9x9-5184:34` | 1.00 | 1.00 |
| `selfplay-9x9-5294:34` | `selfplay-9x9-5448:34` | 1.00 | 1.00 |
| `selfplay-9x9-5294:34` | `selfplay-9x9-5552:33` | 1.00 | 1.00 |
| `selfplay-9x9-5294:34` | `selfplay-9x9-5688:34` | 1.00 | 1.00 |
| `selfplay-9x9-5442:20` | `selfplay-9x9-63:20` | 1.00 | 1.00 |
| `selfplay-9x9-5448:34` | `selfplay-9x9-20470:31` | 1.00 | 1.00 |
| `selfplay-9x9-5516:19` | `selfplay-9x9-6140:19` | 1.00 | 1.00 |
| `selfplay-9x9-5552:33` | `selfplay-9x9-20446:34` | 1.00 | 1.00 |
| `selfplay-9x9-5552:33` | `selfplay-9x9-20470:31` | 1.00 | 1.00 |
| `selfplay-9x9-5552:33` | `selfplay-9x9-5184:34` | 1.00 | 1.00 |
| `selfplay-9x9-5552:33` | `selfplay-9x9-5448:34` | 1.00 | 1.00 |
| `selfplay-9x9-5552:33` | `selfplay-9x9-5688:34` | 1.00 | 1.00 |
| `selfplay-9x9-5586:16` | `selfplay-9x9-5196:16` | 1.00 | 1.00 |
| `selfplay-9x9-5624:16` | `selfplay-9x9-5728:16` | 1.00 | 1.00 |
| `selfplay-9x9-5624:16` | `selfplay-9x9-6836:16` | 1.00 | 1.00 |
| `selfplay-9x9-5682:32` | `selfplay-9x9-29:32` | 1.00 | 1.00 |
| `selfplay-9x9-5682:32` | `selfplay-9x9-5:32` | 1.00 | 1.00 |
| `selfplay-9x9-5688:34` | `selfplay-9x9-20446:34` | 1.00 | 1.00 |
| `selfplay-9x9-5688:34` | `selfplay-9x9-20470:31` | 1.00 | 1.00 |
| `selfplay-9x9-5688:34` | `selfplay-9x9-5184:34` | 1.00 | 1.00 |
| `selfplay-9x9-5688:34` | `selfplay-9x9-5448:34` | 1.00 | 1.00 |
| `selfplay-9x9-5848:33` | `selfplay-9x9-6078:33` | 1.00 | 1.00 |
| `selfplay-9x9-6038:26` | `selfplay-9x9-20208:27` | 1.00 | 1.00 |
| `selfplay-9x9-6038:26` | `selfplay-9x9-20484:26` | 1.00 | 1.00 |
| `selfplay-9x9-6240:19` | `selfplay-9x9-20414:19` | 1.00 | 1.00 |
| `selfplay-9x9-6240:19` | `selfplay-9x9-6848:23` | 1.00 | 1.00 |
| `selfplay-9x9-6244:21` | `selfplay-9x9-5196:16` | 1.00 | 1.00 |
| `selfplay-9x9-6244:21` | `selfplay-9x9-5586:16` | 1.00 | 1.00 |
| `selfplay-9x9-65:24` | `selfplay-9x9-6336:24` | 1.00 | 1.00 |
| `selfplay-9x9-6646:21` | `selfplay-9x9-1087:19` | 1.00 | 1.00 |
| `selfplay-9x9-6740:26` | `selfplay-9x9-20208:27` | 1.00 | 1.00 |
| `selfplay-9x9-6740:26` | `selfplay-9x9-20484:26` | 1.00 | 1.00 |
| `selfplay-9x9-6740:26` | `selfplay-9x9-6038:26` | 1.00 | 1.00 |
| `selfplay-9x9-6836:16` | `selfplay-9x9-5728:16` | 1.00 | 1.00 |
| `selfplay-9x9-6848:23` | `selfplay-9x9-20414:19` | 1.00 | 1.00 |
| `selfplay-9x9-70:24` | `selfplay-9x9-6336:24` | 1.00 | 1.00 |
| `selfplay-9x9-70:24` | `selfplay-9x9-65:24` | 1.00 | 1.00 |
| `selfplay-9x9-75:29` | `selfplay-9x9-5970:34` | 1.00 | 1.00 |
| `small-5x5-363:9` | `small-5x5-5717:9` | 1.00 | 1.00 |
| `small-5x5-363:9` | `small-5x5-6165:9` | 1.00 | 1.00 |
| `small-5x5-363:9` | `small-5x5-6477:9` | 1.00 | 1.00 |
| `small-5x5-5000:9` | `small-5x5-5846:9` | 1.00 | 1.00 |
| `small-5x5-5194:5` | `small-5x5-5157:5` | 1.00 | 1.00 |
| `small-5x5-5194:5` | `small-5x5-5456:5` | 1.00 | 1.00 |
| `small-5x5-5194:5` | `small-5x5-6804:5` | 1.00 | 1.00 |
| `small-5x5-5245:7` | `calc-small-5x5-5245:7` | 1.00 | 1.00 |
| `small-5x5-5281:5` | `small-5x5-6090:5` | 1.00 | 1.00 |
| `small-5x5-5321:5` | `small-5x5-1038:5` | 1.00 | 1.00 |
| `small-5x5-5456:5` | `small-5x5-5157:5` | 1.00 | 1.00 |
| `small-5x5-5456:5` | `small-5x5-6804:5` | 1.00 | 1.00 |
| `small-5x5-5477:9` | `small-5x5-5830:9` | 1.00 | 1.00 |
| `small-5x5-5619:11` | `small-5x5-6629:11` | 1.00 | 1.00 |
| `small-5x5-5619:11` | `small-5x5-69:11` | 1.00 | 1.00 |
| `small-5x5-5656:5` | `small-5x5-5281:5` | 1.00 | 1.00 |
| `small-5x5-5656:5` | `small-5x5-6090:5` | 1.00 | 1.00 |
| `small-5x5-5661:5` | `small-5x5-6072:5` | 1.00 | 1.00 |
| `small-5x5-5717:9` | `small-5x5-6477:9` | 1.00 | 1.00 |
| `small-5x5-6165:9` | `small-5x5-5717:9` | 1.00 | 1.00 |
| `small-5x5-6165:9` | `small-5x5-6477:9` | 1.00 | 1.00 |
| `small-5x5-6624:9` | `small-5x5-1092:13` | 1.00 | 1.00 |
| `small-5x5-6804:5` | `small-5x5-5157:5` | 1.00 | 1.00 |
| `small-5x5-6819:5` | `small-5x5-5184:5` | 1.00 | 1.00 |
| `small-5x5-6836:7` | `small-5x5-5990:7` | 1.00 | 1.00 |
| `small-5x5-6852:6` | `small-5x5-6820:6` | 1.00 | 1.00 |
| `small-5x5-69:11` | `small-5x5-6629:11` | 1.00 | 1.00 |
| `x9-n2-eq-0:74-20` | `x9-n2-eq-28:59-20` | 0.92 | 0.98 |
| `selfplay-9x9-5290:20` | `selfplay-9x9-5020:25` | 0.91 | 0.98 |
