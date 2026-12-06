# Testing

1. Run `npm test` from the repository root with Node 24. The default suite runs up to three test files at a time.
2. Run `npm run test:slow` to repeat the timed bot search from Jason's 11/28 game. The default suite checks the same position with seeded, fixed-iteration searches.
3. To investigate a single regression, run `node --test tests/seal-corridor.test.js` or substitute the file you want.

## Default suite timing

On Windows with Node 24.19.0 and npm 11.17.0, `npm test` took **86.149 s** at `49efdca` and **39.806 s** after the changes, a **54% reduction** in wall time. Both runs used below-normal priority and the same three logical CPUs. Node's automatic concurrency on those CPUs was two files for the baseline. The updated command explicitly runs up to three.

The same 179 tests passed in both runs, including both Chrome smoke tests. The 9bfy two-fence seal remains a known todo. `npm run test:slow` passed its timed strength check in 1.801 s including npm startup.

The corridor regressions use 1,024 iterations, with 2,048 for the two 15×15 openings. Those two openings still miss their original race thresholds with the old evaluation. The 19×19 runner game uses a smaller search budget, and its separate one-move regression also checks that the fence is legal and prevents the immediate win. The solved-map tests reuse the two tables while keeping the independent solver comparisons and save round-trip.

## Ten slowest files before the changes

Each file ran on its own with `node --test <file>`. The figures are elapsed wall time, including Node startup. The unchanged Chrome file was measured outside the sandbox so Chrome could start its renderer.

1. `tests/seal-corridor.test.js` — 75.043 s
2. `tests/never-lose-with-fences.test.js` — 24.628 s
3. `tests/solve-map.test.js` — 21.764 s
4. `tests/first-load.test.js` — 5.130 s
5. `tests/engine-diff.test.js` — 4.274 s
6. `tests/engine-any.test.js` — 3.727 s
7. `tests/bot.test.js` — 3.023 s
8. `tests/delay.test.js` — 2.274 s
9. `tests/waiting.test.js` — 1.976 s
10. `tests/maps.test.js` — 1.828 s
