"use strict";
// Shared game links carry the whole game (his ask, 2026-12-05: "if my brother sends me his game he plays, is there an
// easy way to do that so i can analyze it?").
const test = require("node:test");
const assert = require("node:assert");
const QAnalysis = require("../src/js/analysis.js");

const record = {
    id: "2026-12-05T20-00-00-000Z-ab12", started: "2026-12-05T20:00:00.000Z", level: "expert", levelName: "Expert",
    humanFirst: true, fences: {human: 8, bot: 8}, headStart: 1, result: "bot", resigned: true,
    map: {map: {name: "Circle", size: 9, width: 9, barriers: [[4, 4], [3, 4]]}, side: 1},
    moves: [
        {by: "human", move: [[7, 4], null, null]},
        {by: "bot", move: [null, [6, 3], null], stats: {win: 0.6}},
        {by: "human", move: [null, null, [2, 5]]},
        {by: "bot", move: [[1, 4], null, null]},
        {by: "human", move: [[6, 4], null, null]},
    ],
    branches: [{at: 2, moves: []}], undos: 3,
};

test("a packed game link opens to the same game", async () => {
    const packed = await QAnalysis.packGame(record, "Alex");
    assert.match(packed, /^[01][A-Za-z0-9_-]+$/, "URL-safe");
    const link = QAnalysis.parseLink("#g=" + packed + "&ply=3");
    assert.deepStrictEqual(link, {packed, ply: 3});
    const back = await QAnalysis.unpackGame(link.packed);
    assert.deepStrictEqual(back.moves, record.moves.map(({by, move}) => ({by, move})));
    for (const key of ["started", "level", "levelName", "humanFirst", "fences", "headStart", "result", "resigned", "map"]) {
        assert.deepStrictEqual(back[key], record[key], key);
    }
    assert.strictEqual(back.player, "Alex");
    assert.strictEqual(back.shared, true);
});

test("an old #game= link still parses", () => {
    assert.deepStrictEqual(QAnalysis.parseLink("#game=ab12&ply=8"), {code: "ab12", ply: 8});
});

test("a 60-move game makes a link short enough to text", async () => {
    const moves = Array.from({length: 60}, (_, i) => ({by: i % 2 ? "bot" : "human", move: [[i % 9, (i * 7) % 9], null, null]}));
    const packed = await QAnalysis.packGame({...record, moves});
    assert.ok(packed.length < 700, "length " + packed.length);
});
