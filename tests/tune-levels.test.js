"use strict";
// Tests for harness/tune-levels.js: reading caps from worker.js and the per-level advice.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { currentCaps, summarize, advise } = require("../harness/tune-levels.js");

test("caps are read from worker.js", () => {
    const caps = currentCaps(fs.readFileSync(path.join(__dirname, "..", "src", "js", "worker.js"), "utf8"));
    assert.deepStrictEqual(Object.keys(caps).sort(), ["10000", "12000", "15000", "20000", "2500", "60000", "7500", "expert"]);
    assert.strictEqual(caps.expert, null);
    assert.ok(caps["2500"] > 0 && caps["2500"] < caps["7500"]);
});

test("advice needs enough ratings and moves the cap the right way", () => {
    assert.match(advise("20000", 1.5, 2, 7000), /need 1 more rating/);
    assert.match(advise("20000", 3, 4, 7000), /about right/);
    assert.match(advise("20000", 1.7, 3, 7000), /7000 -> 10500/);
    assert.match(advise("20000", 4.5, 3, 7000), /7000 -> 4667/);
    assert.match(advise("expert", 1.5, 3, null), /no cap/);
});

test("summary groups by version and level and skips empty games", () => {
    const g = (id, level, app, result, rating, human = true) => ({
        id, level, app, result, undos: 1, seq: 1,
        moves: human ? [{by: "human"}] : [], rating: rating ? {value: rating} : null,
    });
    const rows = summarize([
        g("a", "20000", "0.10.0", "human", 1), g("b", "20000", "0.10.0", "human", 2),
        g("c", "20000", "0.10.0", "bot", 2), g("d", "20000", "0.10.0", null, null, false),
        g("e", "2500", "0.9.1", "human", 1),
    ], {"20000": 7000, "2500": 120}, "0.10.0");
    const good = rows.find(r => r.level === "Good");
    assert.strictEqual(good.played, 3);
    assert.strictEqual(good.wins, 2);
    assert.match(good.advice, /too easy: try cap 7000 -> 10500/);
    assert.match(rows.find(r => r.level === "Novice").advice, /older version/);
});

test("his rules: any Expert win, or a Strong win without undos, means too easy", () => {
    const { ruleBroken } = require("../harness/tune-levels.js");
    assert.match(advise("expert", 3, 0, null, 1, 0), /beat Expert 1 time/);
    assert.match(advise("60000", 3, 0, 16000, 2, 1), /without undos 1 time.*16000 -> 24000/);
    assert.strictEqual(ruleBroken("60000", 2, 0), null);  // wins with undos are allowed at Strong
    assert.match(advise("60000", 1.5, 3, 16000, 0, 0, 2000), /ran out of time first/);
    assert.doesNotMatch(advise("60000", 1.5, 3, 16000, 0, 0, 16000), /ran out of time/);
});
