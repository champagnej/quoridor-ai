"use strict";
// Match on his saved 7x7 games: every start (game x ply) once with A as each pawn, games spread over processes.
//   node harness/any-duel.js <A spec> <B spec> [--games vgq2,2y5l,...] [--plies 0,2,4] [--procs 8] [--log out.jsonl]
// Specs as in harness/advisor/pot.js (expertT:ms and netT:ms:weights.json[:mix] for equal time per move).
// Games repeat exactly for the same start and seat, so each one is played once. Children run below normal priority.
const os = require("os"), fs = require("fs"), path = require("path"), {fork} = require("child_process");
const DEFAULT_GAMES = "d77t,451a,f4jl,lqnh,vgq2";
const dir = path.join(__dirname, "..", "..", "games", "remote");

if (process.argv[2] === "--one") {
    const [, , , file, specA, specB, aSeat, fromPly] = process.argv;
    const B = require("./big.js"), {Bot} = require("../../src/js/bot.js");
    const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const EXPERT = {timeMs: 900, maxIters: Infinity, earlyStop: 1, minVisits: 32000, maxTimeMs: 5000, marginPlay: 1, waitingPlay: 1, openingMoves: 3, scoreWeight: 0.2, scoreScale: 4};
    // spec = ms[:key=value,...], Expert at that time per move with those options.
    const P = {make(spec, seed) {
        const [ms, opts = ""] = spec.split(":"), extra = {};
        for (const kv of opts.split(",").filter(Boolean)) { const [k, v] = kv.split("="); extra[k] = Number(v); }
        const bot = new Bot(Object.assign({}, EXPERT, {rand: rng(seed), timeMs: Number(ms), minVisits: 0}, extra));
        return {name: spec, bot, move: s => bot.chooseMove(s.clone())};
    }};
    const g = B.load(file), s = B.state(g.positions[Number(fromPly)]), seat = Number(aSeat);
    const players = [];
    players[seat] = P.make(specA, 1000 + seat);
    players[1 - seat] = P.make(specB, 5000 + seat);
    const log = [], vals = [];
    let plies = 0;
    while (s.winner === -1 && plies < 300) {
        const p = players[s.toMove], move = p.move(s);
        if (!s.canPlay(move)) throw new Error(`${p.name} played illegal ${move}`);
        vals.push(p.bot ? Math.round(100 * p.bot.lastStats.winRate) : null);
        log.push(B.name(s, move));
        s.play(move);
        plies++;
    }
    const lead = s.dist(1 - seat) - s.dist(seat);
    process.send({won: s.winner !== -1 ? s.winner === seat : lead > 0, plies, lead, moves: log.join(" "), vals});
    return;
}

const args = process.argv.slice(2), opt = k => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : null; };
const games = (opt("--games") || DEFAULT_GAMES).split(","), plies = (opt("--plies") || "0,2,4").split(",").map(Number);
const procs = Number(opt("--procs") || 8), logFile = opt("--log");
const [specA, specB] = args;
try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* ignore */ }
const jobs = [], seen = new Set();
for (const key of games) {
    const file = path.join(dir, fs.readdirSync(dir).find(f => f.includes(key)));
    const positions = require("./big.js").load(file).positions;
    for (const ply of plies) {
        // Two games on the same map share ply 0 (and maybe more): play each start once.
        const start = JSON.stringify(require("./big.js").state(positions[ply]).key?.() ?? positions[ply].board);
        if (seen.has(start)) continue;
        seen.add(start);
        for (const seat of [0, 1]) jobs.push({key, file, ply, seat});
    }
}
let next = 0, wins = 0, done = 0, ended = false;
const t0 = Date.now(), results = [];
function launch() {
    if (next >= jobs.length) return;
    const job = jobs[next++];
    const child = fork(__filename, ["--one", job.file, specA, specB, String(job.seat), String(job.ply)], {stdio: ["ignore", "inherit", "inherit", "ipc"]});
    try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* ignore */ }
    child.on("message", r => {
        Object.assign(job, r);
        wins += r.won; done++;
        results.push(job);
        console.log(`${job.key} ply ${job.ply} A as pawn ${job.seat}: ${r.won ? "A WON" : "A lost"} by ${Math.abs(r.lead)}, ${r.plies} plies`);
        if (logFile) fs.appendFileSync(logFile, JSON.stringify({specA, specB, ...job, file: undefined}) + "\n");
    });
    child.on("exit", code => {
        if (code) console.error(`job ${job.key}/${job.ply}/${job.seat} exited ${code}`);
        if (next < jobs.length) launch();
        maybeEnd();
    });
}
function maybeEnd() {
    if (done < jobs.length || ended) return;
    ended = true;
    console.log(`${specA} won ${wins} of ${done} against ${specB} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
}
for (let k = 0; k < Math.min(procs, jobs.length); k++) launch();
