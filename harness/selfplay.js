"use strict";
/*
* Self-play data for the learned evaluation (src/js/neteval.js).
*
*   node harness/selfplay.js --out train/gen1.bin --threads 10 --sims 12000 [--net train/gen1.json] [--hours 8]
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
const { Worker, isMainThread, parentPort, workerData } = require("worker_threads");

const MAX_PLIES = 300;

if (isMainThread) {
    const a = { out: "train/gen1.bin", threads: 10, sims: 12000, net: null, hours: 10 };
    for (let i = 2; i < process.argv.length; i += 2) a[process.argv[i].replace(/^--/, "")] = process.argv[i + 1];
    a.threads = Number(a.threads); a.sims = Number(a.sims); a.hours = Number(a.hours);
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* ignore */ }
    fs.mkdirSync(path.dirname(path.resolve(a.out)), { recursive: true });
    const deadline = Date.now() + a.hours * 3600e3;
    let games = 0, positions = 0, w0 = 0;
    const t0 = Date.now();
    for (let k = 0; k < a.threads; k++) {
        const w = new Worker(__filename, { workerData: { sims: a.sims, net: a.net, deadline, seed: k } });
        w.on("message", msg => {
            fs.appendFileSync(a.out, Buffer.from(msg.buf));
            games++; positions += msg.count; if (msg.winner === 0) w0++;
            if (games % 50 === 0) {
                const min = (Date.now() - t0) / 60e3;
                console.log(`${new Date().toISOString().slice(11, 19)}  games ${games}  positions ${positions}  ${(positions / min).toFixed(0)}/min  first player won ${(100 * w0 / games).toFixed(0)}%`);
            }
        });
        w.on("error", e => console.error("worker error", e));
    }
} else {
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* ignore */ }
    const Q = require("../src/js/engine.js");
    const N = require("../src/js/neteval.js");
    const { Bot } = require("../src/js/bot.js");
    const { sims, deadline } = workerData;
    // --net: the self-play bot scores leaves with that learned evaluation (the next generation's teacher).
    const net = workerData.net ? new N.Net(JSON.parse(require("fs").readFileSync(workerData.net, "utf8"))) : null;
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
        const s = Q.State.initial();
        const randomPlies = Math.floor(Math.random() * 13);  // 0..12 sampled plies
        const recs = [];  // {bytes, q, mover}
        let ply = 0;
        while (s.winner === -1 && ply < MAX_PLIES) {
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
        if (s.winner === -1) continue;  // too long: no outcome to learn from
        const buf = new Uint8Array(recs.length * REC);
        recs.forEach((r, i) => {
            buf.set(r.bytes, i * REC);
            buf[i * REC + N.RAW_LEN] = Math.max(0, Math.min(255, Math.round(r.q * 255)));
            buf[i * REC + N.RAW_LEN + 1] = r.mover === s.winner ? 1 : 0;
        });
        parentPort.postMessage({ buf: buf.buffer, count: recs.length, winner: s.winner }, [buf.buffer]);
    }
}
