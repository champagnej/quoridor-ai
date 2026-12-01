"use strict";
// Speed check for phones (src/bench.html): times each part of the bot in a worker, like the game does.
importScripts('engine.js', 'endgame.js', 'bot.js', 'neteval.js', 'net-weights.js');

const LINES = [[67, 13], [67, 13, 58, 22, 49, 31], [67, 13, 58, 22, 150, 118, 121, 160, 49, 31]];
const positions = () => LINES.map(line => { const s = QEngine.State.initial(); for (const m of line) s.play(m); return s; });
const say = (name, value, unit, note) => postMessage({name, value, unit, note: note || ""});
const time = f => { const t0 = performance.now(); const r = f(); return [performance.now() - t0, r]; };

function plainLoops() {
    // Plain integer work, no bot code: shows how fast this device is in general.
    const a = new Int32Array(4096);
    let x = 1;
    const [ms] = time(() => { for (let i = 0; i < 30e6; i++) { x = (Math.imul(x, 1103515245) + 12345) | 0; a[i & 4095] ^= x; } return a[7]; });
    say("plain integer loop", Math.round(30e6 / ms / 1000), "M ops/s");
    const objs = [];
    for (let i = 0; i < 1000; i++) objs.push({a: i, b: i * 2, c: [i, i + 1]});
    let sum = 0;
    const [ms2] = time(() => { for (let r = 0; r < 5000; r++) for (let i = 0; i < 1000; i++) { const o = objs[i]; sum += o.a + o.b + o.c[1]; } return sum; });
    say("plain object loop", Math.round(5e6 / ms2), "k ops/s");
}

function search(useNet, iters, runs) {
    const rates = [];
    for (let r = 0; r < runs; r++) {
        let total = 0, ms = 0;
        for (const s of positions()) {
            const o = {maxIters: iters, timeMs: 1e9, reuse: 0};
            if (useNet) o.net = new QNet.Net(self.QNetWeights);
            const bot = new QBot.Bot(o);
            const [t] = time(() => bot.chooseMove(s));
            ms += t; total += bot.lastStats.iters;
        }
        rates.push(Math.round(total / ms * 1000));
    }
    say(useNet ? "search with net" : "search, hand-made eval", rates[rates.length - 1], "per s", "runs: " + rates.join(", "));
}

function parts() {
    const ps = positions();
    const [msD] = time(() => { let z = 0; for (let i = 0; i < 300000; i++) z += ps[i % 3].dist(i & 1); return z; });
    say("shortest path (dist)", Math.round(300000 / msD), "k per s");
    const net = new QNet.Net(self.QNetWeights);
    const [msN] = time(() => { let z = 0; for (let i = 0; i < 300000; i++) z += net.value(ps[i % 3]); return z; });
    say("net value", Math.round(300000 / msN), "k per s");
    const c = ps[2].clone();
    const [msC] = time(() => { for (let i = 0; i < 300000; i++) c.copyFrom(ps[i % 3]); return 0; });
    say("copy position", Math.round(300000 / msC), "k per s");
}

// Quick check for the game page: searches a second with the net, best of two short runs (about 1 s on a slow
// phone). The page uses it to warn that Strong and Expert play weaker on a slow device.
function quickRate() {
    let best = 0;
    for (let r = 0; r < 2; r++) {
        let total = 0, ms = 0;
        for (const s of positions()) {
            const bot = new QBot.Bot({maxIters: 1000, timeMs: 1e9, reuse: 0, net: new QNet.Net(self.QNetWeights)});
            const [t] = time(() => bot.chooseMove(s));
            ms += t; total += bot.lastStats.iters;
        }
        best = Math.max(best, Math.round(total / ms * 1000));
    }
    return best;
}

onmessage = e => {
    if (e.data && e.data.quick) {
        try { postMessage({rate: quickRate()}); } catch (err) { postMessage({error: String(err)}); }
        return;
    }
    try {
        plainLoops();
        search(true, 3000, 4);
        search(false, 3000, 4);
        parts();
        search(true, 3000, 2);
        postMessage({done: true});
    } catch (e) {
        postMessage({error: String(e && e.stack || e)});
    }
};
