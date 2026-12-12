"use strict";
// Every small-board hard puzzle, proven. About 9 minutes (2026-12-08), so it is not in the default suite, which proves
// the cheapest ones. Run after any change to src/data/puzzles-small-hard.json: npm run test:slow
const test = require("node:test");
const {assertProven} = require("../../harness/small/assert-proven.js");
const puzzles = require("../../src/data/puzzles-small-hard.json");

for (const p of puzzles) test(`proven: ${p.id}`, () => assertProven(p));
