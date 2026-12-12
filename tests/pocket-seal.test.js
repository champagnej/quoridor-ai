"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Any = require("../src/js/engine-any.js");
const { Bot } = require("../src/js/bot.js");
const { replay, notation } = require("../src/js/analysis.js");
const { loadReferee } = require("../harness/map-start.js");

const root = path.resolve(__dirname, "..");
const { Game } = loadReferee(path.join(root, "src", "js"));

function loadGame(rel) {
    const rec = JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));
    return replay(rec, Game).map(g => Any.State.fromOriginal(g));
}

function parseMove(str, rows, cols = rows) {
    if (str[0] === "h" || str[0] === "v") {
        const c = str.charCodeAt(1) - 97;
        const r = rows - Number(str.slice(2));
        return Any.fromOriginalMove(str[0] === "h" ? [null, [r, c], null] : [null, null, [r, c]], rows, cols);
    }
    const c = str.charCodeAt(0) - 97;
    const r = rows - Number(str.slice(1));
    return Any.fromOriginalMove([[r, c], null, null], rows, cols);
}

function seededBot(opts = {}) {
    let seed = 20261207;
    const rand = () => {
        seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
        return (seed >>> 0) / 4294967296;
    };
    return new Bot({ maxIters: 4000, timeMs: Infinity, openingMoves: 0, reuse: 0, scoreWeight: 0.2, scoreScale: 4, waitingPlay: 1, rand, ...opts });
}

const g1l0 = loadGame("results/mistakes/g1l0.json");
const kti6 = loadGame("results/mistakes/kti6.json");

test("regionSize contracts multi-goal squares so sealed pockets cannot leak through perimeter goals", () => {
    // g1l0 ply 10: human sealed upper-left pocket (6 non-goal squares + goal = 7; old code returned 64).
    assert.equal(g1l0[10].regionSize(1), 7);
    assert.equal(g1l0[10].regionSize(0), 31);
    // kti6 ply 16 and ply 22: human sealed top pocket (7 and 4; old code returned 94 and 89).
    assert.equal(kti6[16].regionSize(1), 7);
    assert.equal(kti6[22].regionSize(1), 4);
    // out buffer marks only the pocket squares and adjacent reachable goals.
    const out = new Uint8Array(kti6[22].shape.cells);
    assert.equal(kti6[22].regionSize(1, out), 4);
    const marked = out.reduce((a, b) => a + b, 0);
    assert.ok(marked >= 4 && marked <= 10, `expected only pocket + adjacent goal marked, got ${marked}`);
});

test("tubeCost marks side-sealing and path-cutting fences accurately", () => {
    // At g1l0 ply 12, ha7 is the final fence closing human's last open side edge (b7-b6).
    const s = g1l0[12];
    const side = new Uint8Array(s.fences.length);
    const pathF = new Uint8Array(s.fences.length);
    const t = s.tubeCost(1, 3, null, side, pathF);
    assert.equal(t.edges, 1);
    assert.equal(t.fences, 0.5);
    const ha7 = parseMove("ha7", 8) - s.H0;
    assert.equal(side[ha7], 1, "ha7 closes the 1 remaining side edge of human's pocket");
    const va7 = parseMove("va7", 8) - s.H0;
    assert.equal(pathF[va7], 1, "va7 cuts the final step of human's tube");
});

test("pocket evaluation penalizes helping the opponent seal and recognizes a sealed pocket", () => {
    const bot = seededBot();
    // g1l0 ply 6: hb5 helps human build a pocket; vb6 pushes human back without helping.
    const afterHb5 = g1l0[6].clone(); afterHb5.play(parseMove("hb5", 8));
    const afterVb6 = g1l0[6].clone(); afterVb6.play(parseMove("vb6", 8));
    const vHb5 = bot.evaluateAny(afterHb5.clone(), false, 0);
    const vVb6 = bot.evaluateAny(afterVb6.clone(), false, 0);
    assert.ok(vVb6 > vHb5 + 0.15, `expected vb6 (${vVb6.toFixed(3)}) well above hb5 (${vHb5.toFixed(3)})`);

    // g1l0 ply 10: human just sealed with vc8; bot should read clearly behind, not ~59%.
    const vPly10 = bot.evaluateAny(g1l0[10].clone(), false, 0);
    assert.ok(vPly10 < 0.25, `expected losing leaf read at g1l0 ply 10, got ${(vPly10 * 100).toFixed(1)}%`);

    // kti6 ply 4: ve6 builds bot's own tube; he8 lengthens bot's own path.
    const afterVe6 = kti6[4].clone(); afterVe6.play(parseMove("ve6", 10));
    const afterHe8 = kti6[4].clone(); afterHe8.play(parseMove("he8", 10));
    const vVe6 = bot.evaluateAny(afterVe6.clone(), false, 0);
    const vHe8 = bot.evaluateAny(afterHe8.clone(), false, 0);
    assert.ok(vVe6 > vHe8 + 0.1, `expected ve6 (${vVe6.toFixed(3)}) above he8 (${vHe8.toFixed(3)})`);
});

test("passFence and closesOwnPocket keep pocket-sealing fences", () => {
    const bot = seededBot();
    const ve6 = parseMove("ve6", 10);
    assert.equal(bot.passFence(kti6[4], ve6), false, "ve6 narrows bot's tube and is not a pass");

    const vb4 = parseMove("vb4", 8);
    assert.equal(bot.closesOwnPocket(g1l0[28], vb4), true, "vb4 shrinks bot's region from 31 to 4");
});

test("g1l0 ply 28: losing bot seals its own 3-step pocket (vb4/vc4) instead of walking into hb3 (b3)", () => {
    const s = g1l0[28];
    const bot = seededBot({ maxIters: 8000 });
    const mv = bot.chooseMove(s.clone());
    const name = notation(Any.toOriginalMove(mv, 8, 8), 8, 8);
    assert.ok(name === "vb4" || name === "vc4", `expected vb4 or vc4 (caps loss at 3), got ${name}`);
});

test("smb3 (his 10-step Escape 8x8 win, 12/7): after his d6 and hc6 the bot reads the pocket as losing", () => {
    // Move 9, bot to move. Today's bot (1.0.37) read 57% live and 65% here, while his pocket was already a few
    // fences from done. The pocket race reads it as lost.
    const smb3 = loadGame("results/mistakes/smb3.json");
    const bot = seededBot();
    bot.chooseMove(smb3[8].clone());
    assert.ok(bot.lastStats.winRate < 0.45, `expected a losing read at smb3 ply 8, got ${(100 * bot.lastStats.winRate).toFixed(1)}%`);
});

test("the pocket parts fade out when the nearest seal is far off (11x11 with 100 fences) and stay on for Escape", () => {
    const start = map => Any.State.fromOriginal(new Game(true, false, null, map));
    const bot = seededBot();
    assert.equal(bot.pocketNear(g1l0[0]), 1);
    assert.equal(bot.pocketNear(kti6[0]), 1);
    // 11x11 far-row goals with 100 fences each: the cheaper seal is 7.5 fences, past pocketTubeMax.
    const std11 = { ...require("../harness/map-set/any/11-standard.json"), walls: { bottom: 100, top: 100 } };
    const s = start(std11);
    assert.ok(s.tubeCost(0, 3).fences >= 7, "11x11 start seal " + s.tubeCost(0, 3).fences);
    assert.equal(bot.pocketNear(s), 0);
    assert.equal(seededBot({ pocketTubeMax: 0 }).pocketNear(s), 1);
});
