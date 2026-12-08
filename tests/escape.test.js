"use strict";
// Escape (0.17.89): start squares and goals at a few sizes.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const src = path.join(__dirname, "..", "src", "js");
const ctx = vm.createContext({console, performance});
vm.runInContext(fs.readFileSync(path.join(src, "game.js"), "utf8") + "\n;globalThis.Game = Game;", ctx);
vm.runInContext(fs.readFileSync(path.join(src, "ai.js"), "utf8"), ctx);
global.Game = ctx.Game;
const M = require("../src/js/maps.js");

const edges = (w, h) => {
    const out = [];
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) if (!r || !c || r === h - 1 || c === w - 1) out.push(String([r, c]));
    return out.sort();
};

for (const [w, h, bottom, top] of [[18, 18, [8, 8], [9, 9]], [8, 8, [3, 3], [4, 4]], [8, 12, [5, 3], [6, 4]]]) {
    test(`Escape ${w}x${h}: starts and goals`, () => {
        const map = M.escapeMap(w, h);
        assert.equal(map.size, h);
        assert.equal(map.width ?? map.size, w);
        assert.deepEqual(map.bottom, bottom);
        assert.deepEqual(map.top, top);
        for (const side of ["bottom", "top"]) assert.deepEqual(map.goals[side].map(String).sort(), edges(w, h));
        assert.deepEqual(map.walls, {bottom: 100, top: 100});
        assert.equal(M.problem(map), null);
        assert.ok(M.symmetric(map));
    });
}

test("Escape 18x18 matches his bot test 3", () => {
    assert.equal(M.escapeMap(18).goals.bottom.length, 68);
});

test("four-player Escape starts on the four middle squares with every edge as a goal", () => {
    const FourPlayerGame = require("../src/js/game-four.js");
    for (const [w, h, starts] of [
        [8, 8, {bottom: [4, 4], left: [4, 3], top: [3, 3], right: [3, 4]}],
        [12, 12, {bottom: [6, 6], left: [6, 5], top: [5, 5], right: [5, 6]}],
        [18, 18, {bottom: [9, 9], left: [9, 8], top: [8, 8], right: [8, 9]}],
        [8, 12, {bottom: [6, 4], left: [6, 3], top: [5, 3], right: [5, 4]}],
    ]) {
        const map = M.escapeMap(w, h, 4);
        assert.equal(map.players, 4);
        assert.equal(map.size, h);
        assert.equal(map.width ?? map.size, w);
        for (const side of FourPlayerGame.sides) {
            assert.deepEqual(map[side], starts[side]);
            assert.deepEqual(map.goals[side].map(String).sort(), edges(w, h));
            assert.equal(map.walls[side], M.defaultWalls(h, w, 4));
        }
        assert.equal(M.problem(map), null);
        assert.deepEqual(M.decode(M.encode(map)), map);
    }
});

test("four-player Escape center starts allow straight jumps, diagonal side-steps when blocked, and path checks", () => {
    const FourPlayerGame = require("../src/js/game-four.js");
    const destinations = g => g.validNextPositions.flatMap((row, r) => row.flatMap((ok, c) => ok ? [[r, c]] : []));
    const map = M.escapeMap(8, 8, 4);
    const game = new FourPlayerGame("local-four", {map});

    // White at [4,4] is adjacent to Green [4,3] and Blue [3,4]; straight jumps land at [4,2] and [2,4].
    assert.deepEqual(destinations(game), [[2, 4], [4, 2], [4, 5], [5, 4]]);
    assert.ok(game.board.pawns.every(p => game._hasPath(p)));

    // A fence behind Blue blocks the straight jump [2,4], opening diagonal [3,5] while [3,3] stays occupied by Black.
    const blockedLanding = FourPlayerGame.clone(game);
    assert.equal(blockedLanding.doMove([null, [2, 4], null]), true);
    blockedLanding.turn = 0;
    assert.deepEqual(destinations(blockedLanding), [[3, 5], [4, 2], [4, 5], [5, 4]]);

    // A fence between White and Blue blocks stepping or jumping north completely.
    const blockedBetween = FourPlayerGame.clone(game);
    assert.equal(blockedBetween.doMove([null, [3, 4], null]), true);
    blockedBetween.turn = 0;
    assert.deepEqual(destinations(blockedBetween), [[4, 2], [4, 5], [5, 4]]);

    // Sealing all four center pawns inside a closed 2x2 box is rejected by the path check.
    const walled = new FourPlayerGame("local-four", {map});
    for (const fence of [
        [null, [2, 3], null], [null, [4, 3], null], [null, null, [3, 2]],
    ]) assert.equal(walled.doMove(fence), true);
    assert.equal(walled.testIfExistPathsToGoalLinesAfterPlaceVerticalWall(3, 4), false);
    assert.equal(walled.doMove([null, null, [3, 4]]), false);
    assert.equal(walled.doMove([null, null, [2, 4]]), true);
});
