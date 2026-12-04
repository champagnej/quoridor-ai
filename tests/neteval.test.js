"use strict";
// The JS network gives the same value as PyTorch on held-out positions (train.py stores them in "check"),
// and the encoder looks the same from both sides of a mirrored start.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const Q = require("../src/js/engine.js");
const N = require("../src/js/neteval.js");

test("start position encodes the same for either side to move", () => {
    const s = Q.State.initial();
    const a = N.encode(s);
    s.turn = 1;
    assert.deepEqual([...N.encode(s)], [...a]);
});

// The shipped weights (src/js/net-weights.js, base64) when present, else a local training output.
const shipped = path.join(__dirname, "..", "src", "js", "net-weights.js");
const local = path.join(__dirname, "..", "train", "smoke.json");
let loadWeights = null;
if (fs.existsSync(shipped)) { global.self = global; require(shipped); loadWeights = () => global.QNetWeights; }
else if (fs.existsSync(local)) loadWeights = () => JSON.parse(fs.readFileSync(local, "utf8"));
const weights = !!loadWeights;
test("JS inference matches PyTorch", { skip: !weights }, () => {
    const w = loadWeights();
    const net = new N.Net(w);
    for (const c of w.check) assert.ok(Math.abs(net.valueRaw(Uint8Array.from(c.raw)) - c.p) < 1e-4, `${net.valueRaw(Uint8Array.from(c.raw))} vs ${c.p}`);
});

test("cached fast path equals the plain path on self-play positions", { skip: !weights }, () => {
    const { Bot } = require("../src/js/bot.js");
    const w = loadWeights();
    const net = new N.Net(w), plain = new N.Net(w);
    const bot = new Bot({ maxIters: 300, timeMs: Infinity });
    for (let g = 0; g < 3; g++) {
        const s = Q.State.initial();
        for (let ply = 0; ply < 80 && s.winner === -1; ply++) {
            const a = net.value(s), b = plain.valueRaw(N.encode(s));
            assert.ok(Math.abs(a - b) < 1e-5, `ply ${ply}: ${a} vs ${b}`);
            s.play(bot.chooseMove(s));
        }
    }
});

test("custom net inputs keep the starting side, unreachable cells and separate caches", { skip: !weights }, () => {
    const {loadReferee} = require("../harness/map-start.js");
    const {Game} = loadReferee(path.join(__dirname, "..", "src", "js"));
    const base = {bottom: [8, 2], top: [0, 6], barriers: [[2, 6]],
        goals: {bottom: [[3, 3], [8, 8]], top: [[0, 0], [1, 6]]}};
    const a = Q.State.fromOriginal(new Game(false, false, null, base));
    const b = Q.State.fromOriginal(new Game(false, false, null, {...base, barriers: [[2, 7]]}));
    const c = Q.State.fromOriginal(new Game(true, false, null, base));
    const raw = N.encode(a);
    assert.equal(raw[0], 78); // The top pawn is flipped even when a goal is at row 0.
    assert.equal(raw[132 + 60], 99);
    assert.equal(raw[213 + 60], 99);
    const w = loadWeights();
    const net = new N.Net(w);
    // Raw training rows don't carry the map for reconstructing fence potential.
    const rawNet = new N.Net({...w, feat: null});
    for (const state of [a, b, c, a]) {
        assert.equal(net.value(state), new N.Net(w).value(state));
        assert.ok(Math.abs(rawNet.value(state) - rawNet.valueRaw(N.encode(state))) < 1e-5);
    }
});
