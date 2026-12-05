"use strict";
// Tester names (his ask, 2026-12-05): ?from=alex tags every game a browser sends, and harness/players.js groups by it.
const test = require("node:test"), assert = require("node:assert/strict");
const {summarize, line} = require("../harness/players.js");

const game = (guest, extra) => Object.assign({guest, id: Math.random().toString(36).slice(2), started: "2026-12-05T20:00:00Z",
    moves: [{by: "human"}], result: null}, extra);

test("a guest's games count under its tester name, even ones sent before the link", () => {
    const records = [
        game("aaaa1111aaaa1111", {result: "human"}),
        game("aaaa1111aaaa1111", {result: "bot", player: "alex"}),
        game("aaaa1111aaaa1111", {aborted: true}),
        game("bbbb2222bbbb2222", {result: "bot"}),
        game("bbbb2222bbbb2222", {moves: []}),
    ];
    const players = summarize(records, [{guest: "aaaa1111aaaa1111", kind: "maps", maps: [{}, {}]}]);
    const alex = players.find(p => p.name === "alex");
    assert.deepEqual([alex.games, alex.won, alex.lost, alex.aborted, alex.unfinished, alex.maps], [3, 1, 1, 1, 0, 2]);
    const other = players.find(p => p.name === "guest bbbb2222");
    assert.equal(other.games, 1);
    assert.match(line(alex), /^alex: 3 games, won 1, lost 1, 1 aborted, 2 maps saved/);
});
