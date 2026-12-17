# Steady, Solid and Sharp: three levels between Average and Good (1.0.54)

His ask (2026-12-16): "there is a big skill gap between average and good... average is easy for most players, and
good is a bit too good. the fix isn't to change these bot difficulties, but to add more in between". He picked the
slider where the three new levels are unnamed steps between Average and Good, with the picked one named under the row.
Tuned at laptop speed ("also focus on laptop strength here"), and with unlimited fences as well as the standard 10,
because a typical player fences almost every turn with unlimited fences (RULES.md, 12/16).

Only the search cap changes between levels. Average searches 320 times a move and Good 7,000.

| Level | Id | Searches | Time cap |
|---|---|---|---|
| Average | 7500 | 320 | 100 ms |
| Steady | 10000 | 570 | 119 ms |
| Solid | 12000 | 1,040 | 142 ms |
| Sharp | 15000 | 2,000 | 172 ms |
| Good | 20000 | 7,000 | 250 ms |

At laptop speed the search caps decide. The time caps sit at the same log position between Average's and Good's, so
the order holds on a slow device too, though the steps there are not measured.

## How the caps were picked

`node harness/ladder-check.js --pairs <neighbors> --openings 100 --scale 1 [--fences 100]`: seeded six-ply openings,
each played twice with the seats swapped. A first round at 690, 1,500 and 3,240 searches (even on a log scale)
showed strength rising fast above Average and flattening toward Good:

| Step (first round) | 10 fences | Unlimited fences |
|---|---|---|
| 690 over Average | 65.5% | 73.5% |
| 1,500 over 690 | 62.0% | 72.5% |
| 3,240 over 1,500 | 55.8% | 69.0% |
| Good over 3,240 | 53.5% | 56.5% |

With unlimited fences Good beat Average 90% of the time (200 games), so the gap is about twice the 10-fence one.
Interpolating both curves put even steps at 570, 1,040 and 2,000 searches.

## Confirmation (final settings, laptop speed)

| Step | Unlimited fences (200 games) | 10 fences (160 games) |
|---|---|---|
| Steady over Average | 68.5% (63.0-74.0) | 60.6% (53.8-67.5) |
| Solid over Steady | 64.5% (59.0-70.5) | 64.4% (58.1-70.6) |
| Sharp over Solid | 59.5% (53.5-65.5) | 53.1% (46.3-59.4) |
| Good over Sharp | 62.0% (55.5-68.5) | 52.5% (46.3-58.8) |

Every point estimate is in order. With unlimited fences every step is in order at 95%. With 10 fences the top two
steps are small, so Solid, Sharp and Good play close together there.

## Ratings

Rated games use the standard 10 fences. Steady 1780, Solid 1864 and Sharp 1900 come from both rounds' 10-fence
results, fitted on a log scale of searches and scaled to the measured Average (1704) to Good (1932) gap.
