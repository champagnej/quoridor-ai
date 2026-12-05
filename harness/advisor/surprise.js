// Surprise test (2026-12-05): his moves that dropped the bot's read by 15+ points in his games. For each, the bot (with
// OPTS merged into Expert's settings) searches the position where HE is to move (after the bot's game move), and we
// compare its read for the bot with the "truth": a deep search (baseline bot) of the position AFTER his game move,
// cached in out/surprise-truth.json. A bot that foresees his answer reads that position no higher than the truth.
// Score = mean over positions of max(0, read_before - truth_after). Lower is better: the bot saw it coming.
//   node harness/advisor/surprise.js <searches> [--truth 100000] [--procs 6]     (env OPTS='{"k":v}')
const fs = require("fs"), path = require("path"), {fork} = require("child_process"), os = require("os");
const IDS = ["9qmm", "qsji", "gv3u", "xo7z", "zben", "py97", "cylf", "j4zt", "ffhs", "65vv", "26zg", "7pei"];
const truthFile = path.join(__dirname, "out", "surprise-truth.json");
const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const EXPERT = {timeMs: Infinity, reuse: 0, openingMoves: 0, scoreWeight: 0.2, scoreScale: 4, waitingPlay: 1, earlyStop: 0, openingFull: 0};

if (process.argv[2] === "--one") {
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) {}
    const [, , , id, ply, iters, opts] = process.argv;
    const L = require("./t-lib.js"), {Bot} = require("../../src/js/bot.js");
    const g = L.loadId(id), s = L.B.state(g.positions[+ply]);
    const bot = new Bot(Object.assign({}, EXPERT, {maxIters: +iters, rand: rng(777)}, JSON.parse(opts)));
    const t0 = Date.now(), m = bot.chooseMove(s.clone());
    let w = bot.lastStats.winRate;
    if (s.toMove !== g.bot) w = 1 - w;      // always the bot's chance
    process.send({w, move: L.B.name(s, m), ms: Date.now() - t0});
    process.exit(0);
}

const L = require("./t-lib.js");
const args = process.argv.slice(2), iters = +args[0];
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const truthIters = +opt("--truth", 100000), procs = +opt("--procs", 6), OPTS = process.env.OPTS || "{}";
const cases = [];
for (const id of IDS) {
    let g; try { g = L.loadId(id); } catch (e) { continue; }
    const r = g.record, mv = r.moves;
    for (let i = 1; i + 1 < mv.length; i++) {
        if (mv[i].by === "bot" || mv[i - 1].by !== "bot" || !mv[i - 1].stats || !mv[i + 1].stats) continue;
        const drop = mv[i - 1].stats.winRate - mv[i + 1].stats.winRate;
        if (drop >= 0.15) cases.push({id, his: i, before: i - 1, after: i + 1, drop, move: L.B.A.notation(mv[i].move, g.rows)});
    }
}
const truth = fs.existsSync(truthFile) ? JSON.parse(fs.readFileSync(truthFile, "utf8")) : {};
const jobs = [];
for (const c of cases) {
    const k = `${c.id}:${c.after}`;
    if (truth[k] === undefined) jobs.push({kind: "truth", c, key: k, ply: c.after, iters: truthIters, opts: "{}"});
    jobs.push({kind: "test", c, ply: c.his, iters, opts: OPTS});
    jobs.push({kind: "pre", c, ply: c.before, iters, opts: OPTS});
}
let running = 0, next = 0;
const results = [], pres = {};
function launch() {
    while (running < procs && next < jobs.length) {
        const j = jobs[next++]; running++;
        const child = fork(__filename, ["--one", j.c.id, String(j.ply), String(j.iters), j.opts]);
        child.on("message", m => { if (j.kind === "truth") truth[j.key] = m.w; else if (j.kind === "pre") pres[`${j.c.id}:${j.c.his}`] = m; else results.push({...j.c, read: m.w, pick: m.move, ms: m.ms}); });
        child.on("exit", () => { running--; if (next >= jobs.length && running === 0) done(); else launch(); });
    }
}
function done() {
    fs.mkdirSync(path.dirname(truthFile), {recursive: true});
    fs.writeFileSync(truthFile, JSON.stringify(truth, null, 1));
    results.sort((a, b) => a.id.localeCompare(b.id) || a.his - b.his);
    let sum = 0, seen = 0;
    for (const r of results) {
        const t = truth[`${r.id}:${r.after}`], miss = Math.max(0, r.read - t);
        sum += miss; if (miss < 0.15) seen++;
        console.log(`${r.id} his ply ${r.his + 1} ${r.move}: bot read with him to move ${(r.read * 100).toFixed(0)}% (expects ${r.pick}), truth after ${(t * 100).toFixed(0)}%, miss ${(miss * 100).toFixed(0)}`);
    }
    // B: the bot to move, as in the game. Only scored where it still plays its game move; a changed move is listed.
    let sumB = 0, nB = 0, changed = [], ms = 0;
    for (const r of results) {
        const p = pres[`${r.id}:${r.his}`], t = truth[`${r.id}:${r.after}`], g = L.loadId(r.id);
        const gameMove = L.B.A.notation(g.record.moves[r.before].move, g.rows);
        ms += p.ms;
        if (p.move === gameMove) { sumB += Math.max(0, p.w - t); nB++; } else changed.push(`${r.id}:${r.before + 1} ${gameMove}->${p.move}`);
    }
    console.log(`B (bot to move): ${nB} same move, mean miss ${(100 * sumB / Math.max(1, nB)).toFixed(1)}; changed ${changed.length}: ${changed.join(", ")}`);
    console.log(`OPTS ${OPTS} at ${iters}: ${results.length} positions, A mean miss ${(100 * sum / results.length).toFixed(1)} points, seen coming (miss < 15) ${seen}; mean ms (B) ${(ms / results.length).toFixed(0)}`);
}
launch();
