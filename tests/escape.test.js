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

for (const [w, h, bottom, top] of [[18, 18, [8, 8], [9, 9]], [8, 8, [3, 3], [4, 4]], [6, 10, [4, 2], [5, 3]]]) {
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
