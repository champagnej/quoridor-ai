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
