"use strict";
/*
* Training positions from games against the ORIGINAL bot (harness/selfplay.js only has the bot vs itself).
*
*   node harness/sparring.js --out train/spar.bin --threads 14 --sims 12000 --orig 10000 --hours 2
*
* Why: the original bot fences early and builds boxes, a style the new bot never meets in self-play.
* The learned Expert lost most games to the original Strong when moving second (3 of 12, 2026-11-29).
* One side is the new bot with the hand-made evaluation (the grounded teacher), the other the original
* AI. On every ply, both sides' turns, the teacher searches the position and its win estimate is stored
* in the same record format as selfplay.js, so train.py reads both files.
*/
const os = require("os");
const fs = require("fs");
const path = require("path");
const { Worker, isMainThread, parentPort, workerData } = require("worker_threads");

if (isMainThread) {
    const a = { out: "train/spar.bin", threads: 12, sims: 12000, orig: 10000, hours: 2 };
    for (let i = 2; i < process.argv.length; i += 2) a[process.argv[i].replace(/^--/, "")] = process.argv[i + 1];
    for (const k of ["threads", "sims", "orig", "hours"]) a[k] = Number(a[k]);
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* ignore */ }
    const deadline = Date.now() + a.hours * 3600e3;
    let games = 0, positions = 0, ours = 0;
    for (let k = 0; k < a.threads; k++) {
        const w = new Worker(__filename, { workerData: { sims: a.sims, orig: a.orig, deadline, seat: k % 2 } });
        w.on("message", msg => {
            fs.appendFileSync(a.out, Buffer.from(msg.buf));
            games++; positions += msg.count; if (msg.newWon) ours++;
            console.log(`${new Date().toISOString().slice(11, 19)}  games ${games}  positions ${positions}  new bot won ${ours}`);
        });
        w.on("error", e => console.error("worker error", e));
    }
} else {
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* ignore */ }
    const Q = require("../src/js/engine.js");
    const N = require("../src/js/neteval.js");
    const { Bot } = require("../src/js/bot.js");
    const { original } = require("./bots.js");
    const { sims, orig, deadline } = workerData;
    let seat = workerData.seat;  // pawn index of the new bot; alternates every game
    const REC = N.RAW_LEN + 2;
    const raw = new Uint8Array(N.RAW_LEN);
    while (Date.now() < deadline) {
        const teacher = new Bot({ maxIters: sims, timeMs: Infinity, reuse: 0 });
        const game = new original.Game(true);
        const recs = [];
        let plies = 0;
        while (game.winner === null && plies < 300) {
            const s = Q.State.fromOriginal(game);
            const m = teacher.chooseMove(s);
            const st = teacher.lastStats;
            if (!(s.wallsLeft[0] === 0 && s.wallsLeft[1] === 0) && !st.solved) {
                N.encode(s, raw);
                recs.push({ bytes: raw.slice(), q: st.winRate, mover: s.turn & 1 });
            }
            let move;
            if (game.pawnIndexOfTurn === seat) move = Q.toOriginalMove(m);
            else move = new original.AI(orig, 0.2, false, false).chooseNextMove(original.Game.clone(game));
            game.doMove(move, true);
            plies++;
        }
        if (game.winner !== null) {
            const w = game.winner.index;
            const buf = new Uint8Array(recs.length * REC);
            recs.forEach((r, i) => {
                buf.set(r.bytes, i * REC);
                buf[i * REC + N.RAW_LEN] = Math.max(0, Math.min(255, Math.round(r.q * 255)));
                buf[i * REC + N.RAW_LEN + 1] = r.mover === w ? 1 : 0;
            });
            parentPort.postMessage({ buf: buf.buffer, count: recs.length, newWon: w === seat }, [buf.buffer]);
        }
        seat ^= 1;
    }
}
