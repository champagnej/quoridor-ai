"use strict";

// Labs puzzle spacing: the serving rule in tactics.js (pickPuzzle with `spacing`) and its side file
// src/data/puzzle-spacing.json, built by harness/build-spacing.js from harness/similarity.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const T = require("../src/js/tactics.js");
const Spacing = require("../harness/build-spacing.js");
const Sim = require("../harness/spacing-sim.js");

const read = file => fs.readFileSync(path.join(__dirname, "../src", file), "utf8");
const data = JSON.parse(fs.readFileSync(Spacing.OUT, "utf8"));
const puzzles = Spacing.labsPuzzles();

const toy = (ids, near, rating = id => 1200) => ({
    set: ids.map(id => ({id, rating: rating(id)})),
    spacing: T.spacingFrom({ids, pairs: near.flat()})
});
const none = {results: {}, attempts: []};
const tried = (puzzle, time) => ({puzzle, solved: true, firstTry: true, wrongMoves: [], time: String(time)});

test("spacing: the side file's pairs become a two-way lookup, and bad data means no spacing", () => {
    const spacing = T.spacingFrom({ids: ["a", "b", "c"], pairs: [0, 1, 1, 2]});
    assert.deepEqual([...spacing.near.get("b")].sort(), ["a", "c"]);
    assert.deepEqual([...spacing.near.get("a")], ["b"]);
    assert.equal(spacing.recent, T.SPACING.recent);
    for (const bad of [null, undefined, {}, {ids: ["a"]}, []]) assert.equal(T.spacingFrom(bad), null);
});

test("spacing: without it the picker is exactly today's", () => {
    const {set, spacing} = toy(["a", "b", "c", "d"], [[0, 1]], id => ({a: 1200, b: 1210, c: 1230, d: 1500})[id]);
    const progress = {results: {}, attempts: [tried("a", 1)]};
    for (const r of [0, 0.4, 0.99]) {
        const plain = T.pickPuzzle(set, progress, "a", () => r).id;
        assert.equal(T.pickPuzzle(set, progress, "a", () => r, null).id, plain);
        assert.equal(T.pickPuzzle(set, progress, "a", () => r, undefined).id, plain);
        // A spacing with no pairs changes nothing either.
        assert.equal(T.pickPuzzle(set, progress, "a", () => r, {near: new Map(), recent: 8}).id, plain);
    }
});

test("spacing: skips a puzzle like one just served, and keeps to the rating band", () => {
    const rating = id => ({a: 1200, b: 1200, c: 1260, d: 1290, far: 1900})[id];
    const {set, spacing} = toy(["a", "b", "c", "d", "far"], [[0, 1]], rating);
    const progress = {results: {a: "solved"}, attempts: [tried("a", 1)]};
    // Plain: b is the closest, c and d sit outside the near-tie window. With spacing b is skipped for c.
    assert.equal(T.pickPuzzle(set, progress, "a", () => 0).id, "b");
    assert.equal(T.pickPuzzle(set, progress, "a", () => 0, spacing).id, "c");
    for (let i = 0; i < 20; i++) assert.notEqual(T.pickPuzzle(set, progress, "a", Math.random, spacing).id, "far");
});

test("spacing: when nothing in the band is left it forgets the oldest served puzzle, then the rule, never refusing", () => {
    // x ~ y and y ~ z. Served newest first: y, x. The only untried puzzle is z, and it is like y.
    const {set, spacing} = toy(["x", "y", "z"], [[0, 1], [1, 2]]);
    const progress = {results: {x: "solved", y: "solved"}, attempts: [tried("x", 1), tried("y", 2)]};
    // z is skipped at every step, so the last one gives the plain pick.
    assert.equal(T.pickPuzzle(set, progress, "y", () => 0, spacing).id, "z");
    // Twelve puzzles all alike: the rule leaves nothing, and a puzzle is still served.
    const ids = Array.from({length: 12}, (_, i) => "p" + i);
    const alike = toy(ids, ids.slice(1).map((_, i) => [0, i + 1]).concat(ids.slice(2).map((_, i) => [1, i + 2])));
    const seen = {results: {p0: "solved", p1: "solved"}, attempts: [tried("p0", 1), tried("p1", 2)]};
    assert.ok(ids.includes(T.pickPuzzle(alike.set, seen, "p1", Math.random, alike.spacing).id));
});

test("spacing: relaxes one served puzzle at a time, oldest first", () => {
    // b was served last and a before it. t is like b and u is like a, and both are untried at the same rating.
    const progress = {results: {a: "solved", b: "solved"}, attempts: [tried("a", 1), tried("b", 2)]};
    const {set, spacing} = toy(["a", "b", "t", "u"], [[0, 3], [1, 2]]);
    assert.equal(T.pickPuzzle(set, progress, "b", () => 0).id, "t");   // plain: the first of the tie
    // Both are skipped while two served puzzles count. Forgetting the oldest (a) keeps the rule for b: u is served.
    assert.equal(T.pickPuzzle(set, progress, "b", () => 0, spacing).id, "u");
    assert.equal(T.pickPuzzle(set, progress, "b", () => 0, {...spacing, recent: 1}).id, "u");
    // u is like both: with one served it is still skipped, and the last step is the plain pick.
    const both = toy(["a", "b", "u"], [[0, 2], [1, 2]]);
    assert.equal(T.pickPuzzle(both.set, progress, "b", () => 0, both.spacing).id, "u");
});

test("spacing: with every puzzle tried it still picks a miss among the ten closest, and spaces them", () => {
    const {set, spacing} = toy(["a", "b", "c"], [[0, 1]]);
    const missed = (id, time) => ({...tried(id, time), solved: false, firstTry: false});
    const progress = {results: {a: "seen", b: "seen", c: "solved"}, attempts: [missed("a", 1), missed("b", 2), tried("c", 3)]};
    // On c: the oldest miss is a, but a is like b, which was served just before c. The other miss, b, is fine.
    assert.equal(T.pickPuzzle(set, progress, "c", () => 0).id, "a");
    assert.equal(T.pickPuzzle(set, progress, "c", () => 0, spacing).id, "b");
    // On b: a is like b and is skipped for c.
    assert.equal(T.pickPuzzle(set, progress, "b", () => 0).id, "a");
    assert.equal(T.pickPuzzle(set, progress, "b", () => 0, spacing).id, "c");
});

test("spacing: the side file matches the Labs puzzle files", () => {
    assert.deepEqual(data.ids, puzzles.map(p => p.id), "run: node harness/build-spacing.js");
    assert.equal(data.threshold, Spacing.THRESHOLD);
    assert.ok(data.pairs.length % 2 === 0 && data.pairs.every(n => Number.isInteger(n) && n >= 0 && n < data.ids.length));
    // The full rebuild takes long once the set is large, so check about a dozen puzzles' pairs against it.
    const step = Math.max(1, Math.ceil(puzzles.length / 12));
    const rows = puzzles.map((_, i) => i).filter(i => i % step === 0);
    const key = (a, b) => `${a},${b}`;
    const mine = new Set(), file = new Set();
    const fresh = Spacing.build(puzzles, {rows});
    for (let i = 0; i < fresh.pairs.length; i += 2) mine.add(key(fresh.pairs[i], fresh.pairs[i + 1]));
    for (let i = 0; i < data.pairs.length; i += 2) {
        if (rows.includes(data.pairs[i]) || rows.includes(data.pairs[i + 1])) file.add(key(data.pairs[i], data.pairs[i + 1]));
    }
    assert.deepEqual([...file].sort(), [...mine].sort(), "run: node harness/build-spacing.js");
    // Pairs with the same named idea are always in.
    const index = new Map(puzzles.map((p, i) => [p.id, i]));
    const listed = new Set();
    for (let i = 0; i < data.pairs.length; i += 2) listed.add(key(data.pairs[i], data.pairs[i + 1]));
    for (const a of puzzles) for (const b of puzzles) {
        if (a.idea && a.idea === b.idea && index.get(a.id) < index.get(b.id)) assert.ok(listed.has(key(index.get(a.id), index.get(b.id))), a.id + " " + b.id);
    }
});

test("spacing: Labs only, and the page loads and uses it", () => {
    const page = read("js/tactics-page.js");
    const labs = /async loadLabs\(\) \{[\s\S]*?\n    \}/.exec(page)[0];
    const publicSet = /async loadPublic\(\) \{[\s\S]*?\n    \}/.exec(page)[0];
    assert.ok(labs.includes("puzzle-spacing.json") && labs.includes("this.spacing"));
    assert.ok(!/spacing/i.test(publicSet), "the public set never loads the spacing");
    assert.ok(page.includes("pickPuzzle(this.puzzles, this.progress, current, Math.random, this.spacing)"));
    assert.equal((page.match(/pickPuzzle\(/g) || []).length, 1, "one place picks the next puzzle");
    // Offline after one visit, like the other Labs data.
    assert.ok(/labsScripts = [^\n]*puzzle-spacing\.json/.test(read("sw.js")));
    // The page serves exactly the sets the side file was built from.
    const sets = /\[((?:"[\w-]+",?\s*)+)\]\.map/.exec(labs)[1];
    assert.deepEqual(JSON.parse(`[${sets}]`), Spacing.LABS_SETS);
});

test("spacing: a data file for the phone stays small", () => {
    // About 1000 puzzles at a similar density is under 100 KB, which a phone reads and links in a few milliseconds.
    const perPuzzle = fs.statSync(Spacing.OUT).size / data.ids.length;
    assert.ok(perPuzzle * 1000 < 150000, `${Math.round(perPuzzle * 1000 / 1000)} KB per 1000 puzzles`);
});

// His ask (2026-12-11): not too many similar puzzles at the same time. 200 serves at three ratings, how often two
// puzzles of the same idea land within the last N. The first number (listed) is the one the rule works on. `named`
// and `strict` are other readings of "same idea" that the rule does not look at.
test("spacing: 200 serves at three ratings land far fewer same-idea puzzles close together", () => {
    const spacing = T.spacingFrom(data);
    const lines = [];
    for (const skill of [1200, 1600, 2000]) {
        const {before, after} = Sim.compareRuns({puzzles, spacing, skill});
        lines.push(`rating ${skill}: same-idea within ${T.SPACING.recent} serves: listed ${before.listed} -> ${after.listed}, ` +
            `named ${before.named} -> ${after.named}, strict ${before.strict} -> ${after.strict}; ` +
            `avg rating gap ${before.gap.toFixed(0)} -> ${after.gap.toFixed(0)}`);
        assert.ok(after.listed <= before.listed * 0.5, lines.at(-1));
        assert.ok(after.strict <= before.strict * 0.6, lines.at(-1));
        assert.ok(after.named <= before.named, lines.at(-1));
        // The rating match holds: the average distance from the player's rating does not grow by more than 10.
        assert.ok(after.gap <= before.gap + 10, lines.at(-1));
        // Spacing never thins the variety: every puzzle is still served.
        assert.equal(after.distinct, puzzles.length);
    }
    console.log(lines.join("\n"));
});

test("spacing: the serves are repeatable", () => {
    const spacing = T.spacingFrom(data);
    const a = Sim.run({puzzles, spacing, skill: 1600, serves: 60, use: true}).served;
    const b = Sim.run({puzzles, spacing, skill: 1600, serves: 60, use: true}).served;
    assert.deepEqual(a, b);
});
