"use strict";
// Every mined small-board puzzle, proven. Too slow for the default suite, which proves the cheapest ones. Run after any
// change to src/data/puzzles-small-search.json: npm run test:slow. SMALL_PART=1/3 proves one third (to split the run).
const test = require("node:test");
const {assertProven} = require("../../harness/small/assert-proven.js");
const puzzles = require("../../src/data/puzzles-small-search.json");

const [part, parts] = (process.env.SMALL_PART || "1/1").split("/").map(Number);
puzzles.filter((p, i) => i % parts === part - 1)
    .forEach(p => test(`proven: ${p.id}`, () => assertProven(p, {winTie: 1})));
