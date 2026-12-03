"use strict";
/*
* Self-play data for the learned evaluation (src/js/neteval.js).
*
*   node harness/selfplay.js --out train/gen1.bin --threads 10 --sims 12000 [--net train/gen1.json] [--hours 8]
*   Add --map "Two lanes" [--side 2 | --both-sides] [--seconds 90] for a short run with the shipped net.
*
* The bot plays itself. The first few plies of each game are sampled in proportion to visit
* counts, so games differ. Every position is stored as one fixed-size record:
*   RAW_LEN bytes of neteval.encode (side to move's view), then
*   1 byte: the search's win estimate for the side to move (0..255),
*   1 byte: 1 if the side to move went on to win, else 0.
* Positions with no walls left on either side are skipped (the exact endgame solver covers them).
* Appends whole games, so a stopped run loses at most the games in flight. Below-normal priority.
*/
const os = require("os");
const fs = require("fs");
const path = require("path");
const { parseArgs } = require("util");
const { Worker, isMainThread, parentPort, workerData } = require("worker_threads");
const { loadMap, startingState } = require("./map-start.js");

const MAX_PLIES = 300;
const DIR = path.join(__dirname, "..", "src", "js");

if (isMainThread) {
    const { values: a } = parseArgs({options: {
        out: {type: "string", default: "train/gen1.bin"}, threads: {type: "string", default: "10"},
        sims: {type: "string", default: "12000"}, net: {type: "string"}, hours: {type: "string", default: "10"},
        seconds: {type: "string"}, map: {type: "string"}, side: {type: "string"},
        "both-sides": {type: "boolean"}, "game-sizes": {type: "string"},
    }});
    const threads = Number(a.threads), sims = Number(a.sims), side = Number(a.side ?? 1);
    const seconds = a.seconds === undefined ? Number(a.hours) * 3600 : Number(a.seconds);
    if (![threads, sims].every(n => Number.isSafeInteger(n) && n > 0) || !Number.isFinite(seconds) || seconds <= 0) {
        throw new Error("Threads, sims and the time limit must be positive");
    }
    if ((a.side || a["both-sides"]) && !a.map) throw new Error("Map sides require --map");
    if (side !== 1 && side !== 2) throw new Error("Map side must be 1 or 2");
    const map = a.map ? loadMap(DIR, a.map) : null;
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* ignore */ }
    fs.mkdirSync(path.dirname(path.resolve(a.out)), { recursive: true });
    // Game sizes describe one fresh file so the holdout can split it between games.
    if (a["game-sizes"]) fs.closeSync(fs.openSync(a.out, "wx"));
    const sizes = [];
    let games = 0, positions = 0, w0 = 0;
    const t0 = Date.now();
    const deadline = t0 + seconds * 1000;
    for (let k = 0; k < threads; k++) {
        const bothSides = a["both-sides"];
        const w = new Worker(__filename, { workerData: {
            sims, net: a.net, deadline, map, bothSides, side: bothSides && k % 2 ? 3 - side : side,
            hardStop: a.seconds !== undefined,
        }});
        w.on("message", msg => {
            fs.appendFileSync(a.out, Buffer.from(msg.buf));
            if (a["game-sizes"]) sizes.push(msg.count);
            games++; positions += msg.count; if (msg.winner === 0) w0++;
            if (games % 50 === 0) {
                const min = (Date.now() - t0) / 60e3;
                console.log(`${new Date().toISOString().slice(11, 19)}  games ${games}  positions ${positions}  ${(positions / min).toFixed(0)}/min  first player won ${(100 * w0 / games).toFixed(0)}%`);
            }
        });
        w.on("error", e => console.error("worker error", e));
        w.on("exit", code => { if (code) process.exitCode = code; });
    }
    process.once("beforeExit", code => {
        if (code) return;
        if (a["game-sizes"]) fs.writeFileSync(a["game-sizes"], JSON.stringify(sizes), {flag: "wx"});
        console.log(`Self-play: ${games} games, ${positions} records, ${((Date.now() - t0) / 1000).toFixed(2)} s`);
    });
} else {
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* ignore */ }
    const N = require("../src/js/neteval.js");
    const { Bot } = require("../src/js/bot.js");
    const { sims, deadline, map, bothSides, hardStop } = workerData;
    let { side } = workerData;
    // --net: the self-play bot scores leaves with that learned evaluation (the next generation's teacher).
    if (map && !workerData.net) {
        globalThis.self = globalThis;
        require("../src/js/net-weights.js");
    }
    const weights = workerData.net ? JSON.parse(fs.readFileSync(workerData.net, "utf8")) : globalThis.QNetWeights;
    const net = weights ? new N.Net(weights) : null;
    const starts = {[side]: startingState(DIR, map, side)};
    if (bothSides) starts[3 - side] = startingState(DIR, map, 3 - side);
    const REC = N.RAW_LEN + 2;
    const raw = new Uint8Array(N.RAW_LEN);

    const sampleByVisits = (children, temp) => {
        let tot = 0;
        const wts = children.map(c => { const x = Math.pow(c.n, 1 / temp); tot += x; return x; });
        let r = Math.random() * tot;
        for (let i = 0; i < children.length; i++) { r -= wts[i]; if (r <= 0) return children[i].move; }
        return children[children.length - 1].move;
    };

    while (Date.now() < deadline) {
        const bots = [new Bot({ maxIters: sims, timeMs: Infinity, net }), new Bot({ maxIters: sims, timeMs: Infinity, net })];
        const s = starts[side].clone();
        if (bothSides) side = 3 - side;
        const randomPlies = Math.floor(Math.random() * 13);  // 0..12 sampled plies
        const recs = [];  // {bytes, q, mover}
        let ply = 0;
        while (s.winner === -1 && ply < MAX_PLIES && (!hardStop || Date.now() < deadline)) {
            const t = s.turn & 1;
            const bot = bots[t];
            let m = bot.chooseMove(s);
            const st = bot.lastStats;
            if (!(s.wallsLeft[0] === 0 && s.wallsLeft[1] === 0) && !st.solved) {
                N.encode(s, raw);
                recs.push({ bytes: raw.slice(), q: st.winRate, mover: t });
            }
            if (ply < randomPlies && bot.prevRoot && bot.prevRoot.children.length > 1) m = sampleByVisits(bot.prevRoot.children, 1);
            s.play(m);
            ply++;
        }
        if (s.winner === -1) continue;  // unfinished: no outcome to learn from
        const buf = new Uint8Array(recs.length * REC);
        recs.forEach((r, i) => {
            buf.set(r.bytes, i * REC);
            buf[i * REC + N.RAW_LEN] = Math.max(0, Math.min(255, Math.round(r.q * 255)));
            buf[i * REC + N.RAW_LEN + 1] = r.mover === s.winner ? 1 : 0;
        });
        parentPort.postMessage({ buf: buf.buffer, count: recs.length, winner: s.winner }, [buf.buffer]);
    }
}
