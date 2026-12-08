"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { keepSavedGames } = require("../harness/build-site.js");

test("archived copies lose the 200-game trim", () => {
    const old = "const ids = Object.keys(all).sort();\n  while (ids.length > 200) delete all[ids.shift()];\n";
    const out = keepSavedGames(old + old, "v0.9.1");
    assert.ok(!out.includes("delete all"));
    new Function("all", out.split("\n").slice(0, 2).join("\n"))({});
});

test("the build fails on a trim it does not know", () => {
    for (const code of ["while (ids.length > 500) delete all[ids.shift()];", "delete all[oldest];",
        "delete games[ids.pop()];", "localStorage.removeItem('quoridorGames');"]) {
        assert.throws(() => keepSavedGames(code, "x"), /can still delete saved games/);
    }
});

test("the current recorder passes unchanged", () => {
    const code = fs.readFileSync(path.join(__dirname, "..", "src", "js", "recorder.js"), "utf8");
    assert.strictEqual(keepSavedGames(code, "current"), code);
});
