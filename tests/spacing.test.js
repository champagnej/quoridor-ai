"use strict";

// Labs puzzle spacing: the serving rule in tactics.js (pickPuzzle with `spacing`) and its side file
// src/data/puzzle-spacing.json, built by harness/build-spacing.js from harness/similarity.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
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

const missed = (id, time) => ({...tried(id, time), solved: false, firstTry: false});

// Neon's review (2026-12-12): spaced among the ten closest, with every puzzle tried, the same few took turns for good.
// Once all are tried the pick is the plain one: misses first, then the longest unseen.
test("spacing: with every puzzle tried the pick is exactly the plain one", () => {
    const {set, spacing} = toy(["a", "b", "c", "d", "e"], [[0, 1], [2, 3]]);
    const progress = {results: {a: "seen", b: "seen", c: "solved", d: "solved", e: "solved"},
        attempts: [missed("a", 1), tried("c", 2), tried("d", 3), tried("e", 4), missed("b", 5)]};
    let current = "b";
    for (let t = 6; t < 36; t++) {
        const plain = T.pickPuzzle(set, progress, current, () => 0).id;
        assert.equal(T.pickPuzzle(set, progress, current, () => 0, spacing).id, plain);
        current = plain;
        progress.attempts.push(t % 3 ? tried(current, t) : missed(current, t));
    }
});

test("spacing: the side file matches the Labs puzzle files", () => {
    assert.deepEqual(data.ids, puzzles.map(p => p.id), "run: node harness/build-spacing.js");
    assert.equal(data.threshold, Spacing.THRESHOLD);
    assert.ok(data.pairs.length % 2 === 0 && data.pairs.every(n => Number.isInteger(n) && n >= 0 && n < data.ids.length));
    // Every pair is rebuilt (under a second for 109 puzzles), so an edit to any puzzle shows.
    const key = (a, b) => `${a},${b}`;
    const pairs = list => Array.from({length: list.length / 2}, (_, i) => key(list[2 * i], list[2 * i + 1]));
    assert.deepEqual(pairs(data.pairs).sort(), pairs(Spacing.build(puzzles).pairs).sort(), "run: node harness/build-spacing.js");
    // Pairs with the same named idea are always in.
    const index = new Map(puzzles.map((p, i) => [p.id, i]));
    const listed = new Set(pairs(data.pairs));
    for (const a of puzzles) for (const b of puzzles) {
        if (a.idea && a.idea === b.idea && index.get(a.id) < index.get(b.id)) assert.ok(listed.has(key(index.get(a.id), index.get(b.id))), a.id + " " + b.id);
    }
});

test("spacing: Labs only, and the page loads and uses it", () => {
    const page = read("js/tactics-page.js");
    const labs = /async loadLabs\(\) \{[\s\S]*?\n    \}/.exec(page)[0];
    const publicSet = /async loadPublic\(\) \{[\s\S]*?\n    \}/.exec(page)[0];
    const loader = /async loadSpacing\(\) \{[\s\S]*?\n    \}/.exec(page)[0];
    assert.ok(loader.includes("puzzle-spacing.json"));
    // A Labs link opened without Labs loads the Labs puzzles (showLinked), so only open() with Labs on may set it.
    assert.ok(!/spacing/i.test(labs) && !/spacing/i.test(publicSet), "the puzzle loaders never touch the spacing");
    assert.ok(page.includes("if (!this.puzzles && view.labs) [this.puzzles, this.spacing] = await Promise.all([this.loadLabs(), this.loadSpacing()]);"));
    assert.equal(page.match(/this\.spacing\b/g).length, 2, "set once in open(), read once in pickNext()");
    assert.ok(page.includes("pickPuzzle(this.puzzles, this.progress, current, Math.random, this.spacing)"));
    assert.equal((page.match(/pickPuzzle\(/g) || []).length, 1, "one place picks the next puzzle");
    // Offline after one visit, like the other Labs data.
    assert.ok(/labsScripts = [^\n]*puzzle-spacing\.json/.test(read("sw.js")));
    // The page serves exactly the sets the side file was built from.
    const sets = /\[((?:"[\w-]+",?\s*)+)\]\.map/.exec(labs)[1];
    assert.deepEqual(JSON.parse(`[${sets}]`), Spacing.LABS_SETS);
});

// Neon's review (2026-12-12): with Labs off, a shared Labs link (or a typo) loaded the Labs sets, which set the spacing
// and changed the public order for the rest of the visit.
test("spacing: a Labs link opened with Labs off leaves the public order alone", async () => {
    const sandbox = {QTactics: T, View: {printNote() {}}, navigator: {}, fetch: async url => ({ok: true,
        json: async () => JSON.parse(read(url))})};
    vm.createContext(sandbox);
    vm.runInContext(read("js/tactics-page.js") + "\nthis.TacticsPage = TacticsPage;", sandbox);
    for (const id of [puzzles[0].id, puzzles.at(-1).id, "not-a-puzzle"]) {
        const page = Object.create(sandbox.TacticsPage.prototype);
        Object.assign(page, {view: {labs: false}, progress: T.loadProgress(null), pick() {}, pickFresh() {}, setLink() {},
            resumeSaved() {}});
        page.puzzles = await page.loadPublic();
        page.opened = {};
        page.linked = id;
        await page.showLinked(page.opened);
        assert.equal(page.spacing, undefined, id);
    }
});

test("spacing: a data file for the phone stays small", () => {
    // The ids grow with the puzzle count and the pairs with its square. At today's density, 1000 puzzles would be
    // about 300 KB, which a phone still reads and links in well under a frame or two. Past that, store idea groups.
    const ids = JSON.stringify(data.ids).length, rest = fs.statSync(Spacing.OUT).size - ids;
    const grow = 1000 / data.ids.length;
    const at1000 = ids * grow + rest * grow * grow;
    assert.ok(fs.statSync(Spacing.OUT).size < 20000);
    assert.ok(at1000 < 400000, `${Math.round(at1000 / 1000)} KB at 1000 puzzles`);
});

// His ask (2026-12-11): not too many similar puzzles at the same time. A full pass and 91 reviews at three ratings,
// how often two puzzles of the same idea land within the last N. The first number (listed) is the one the rule works on. `named`
// and `strict` are other readings of "same idea" that the rule does not look at.
// The rule acts on the first pass, while untried puzzles are left. After that, in review, the plain pick stays: misses
// come back among the ten closest, so review may not get worse. A repeat of the very same puzzle counts as the same
// idea (Neon's review, 2026-12-12). Each rating sums four seeded players, so one lucky seed cannot carry it.
test("spacing: a full pass and its reviews at three ratings land far fewer same-idea puzzles close together", () => {
    const spacing = T.spacingFrom(data);
    // Every puzzle once, then 91 reviews (the 200 serves this had at 109 puzzles), however big the set grows.
    const serves = puzzles.length + 91;
    const lines = [];
    const seeds = [1, 42, 1337, 99999];
    const add = (into, from) => {
        for (const [k, v] of Object.entries(from)) into[k] = typeof v === "object" ? add(into[k] || {}, v) : (into[k] || 0) + v;
        return into;
    };
    for (const skill of [1200, 1600, 2000]) {
        const before = {}, after = {};
        for (const seed of seeds) {
            const runs = Sim.compareRuns({puzzles, spacing, skill, serves, seed});
            add(before, runs.before);
            add(after, runs.after);
            // Spacing never thins the variety: every puzzle is still served.
            assert.equal(runs.after.distinct, puzzles.length, `seed ${seed}`);
        }
        const show = name => `${before.first[name]} -> ${after.first[name]}`;
        lines.push(`rating ${skill}, ${seeds.length} players, same idea within ${T.SPACING.recent} serves, first pass: ` +
            `listed ${show("listed")}, named ${show("named")}, strict ${show("strict")}; review: listed ` +
            `${before.review.listed} -> ${after.review.listed}; avg rating gap ${(before.gap / seeds.length).toFixed(0)} -> ` +
            `${(after.gap / seeds.length).toFixed(0)}`);
        assert.ok(after.first.listed <= before.first.listed * 0.7, lines.at(-1));
        assert.ok(after.first.strict <= before.first.strict, lines.at(-1));
        assert.ok(after.first.named <= before.first.named, lines.at(-1));
        assert.ok(after.review.listed <= before.review.listed * 1.1, lines.at(-1));
        assert.ok(after.late >= before.late * 0.9, lines.at(-1));
        // The rating match holds: the average distance from the player's rating grows by at most 10.
        assert.ok(after.gap / seeds.length <= before.gap / seeds.length + 10, lines.at(-1));
    }
    console.log(lines.join("\n"));
});

test("spacing: the serves are repeatable", () => {
    const spacing = T.spacingFrom(data);
    const a = Sim.run({puzzles, spacing, skill: 1600, serves: 60, use: true}).served;
    const b = Sim.run({puzzles, spacing, skill: 1600, serves: 60, use: true}).served;
    assert.deepEqual(a, b);
});
