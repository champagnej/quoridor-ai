"use strict";
/*
* phone-match.js: Expert with a candidate net (NEW_NET) against Expert with the shipped net (src/js/net-weights.js),
* at his phone's speed. It runs on the laptop and divides every time limit by K (his phone runs JavaScript without a
* JIT, so K = 39). Position counts are not scaled. The side that just moved ponders for HUMAN_MS/K. Each opening
* (6 random plies) is played twice, once with each side first. One JSON line per game goes to <out.jsonl>.
*
*   EXPERT='{"timeMs":900,"coldTimeMs":1500,"ponderMs":10000,"ponderMaxIters":100000,"earlyStop":1,"minVisits":32000,"maxTimeMs":5000,"marginPlay":1}'
*   K_NEW=39 K_OLD=39 HUMAN_MS=3400 OLD="$EXPERT" NEW="$EXPERT" NEW_NET=train/both-zw0.5.json \
*     node harness/phone-match.js . 3100 8 log/net2/m0.jsonl      (repo, first opening, openings, out)
* MAP="Two lanes" (or a JSON file) and MAP_SIDE=2 change the board before the random plies.
* NEW_FENCES and OLD_FENCES override each bot's starting fences (10 on the standard board, 100 for unlimited).
*
* Run several at once with different first openings, at below-normal priority. v0.11.12's net was picked this way:
* 133 of 208 games (openings 3100-3203) and 65 of 96 (3000-3047) against v0.11.11's net.
*/
// node phone-match.js <repo> <firstOpening> <count> <out.jsonl>
const fs = require("fs"), path = require("path"), os = require("os");
const { loadMap, startingState } = require("./map-start.js");
const [repo, first, count, out] = process.argv.slice(2);
const dir = path.resolve(repo, "src", "js");
try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* ignore */ }
globalThis.self = globalThis;
const Q = require(path.join(dir, "engine.js")), B = (require(path.join(dir, "bot.js")), require(process.env.NEW_BOT || path.join(dir, "bot.js"))), BO = process.env.OLD_BOT ? require(process.env.OLD_BOT) : B, N = require(path.join(dir, "neteval.js"));
require(path.join(dir, "net-weights.js"));
const NEW_W = process.env.NEW_NET ? JSON.parse(fs.readFileSync(process.env.NEW_NET, "utf8")) : self.QNetWeights;
const K_NEW = +(process.env.K_NEW || 33), K_OLD = +(process.env.K_OLD || 39), HUMAN_MS = +(process.env.HUMAN_MS || 5000);
const OLD = process.env.OLD ? JSON.parse(process.env.OLD) : {timeMs: 900, coldTimeMs: 1500, ponderMs: 2000, earlyStop: 1, minVisits: 32000, maxTimeMs: 3000, marginPlay: 1};
const NEW = JSON.parse(process.env.NEW || "null");
function fenceCount(name) {
    if (process.env[name] === undefined) return null;
    const count = Number(process.env[name]);
    if (!/^\d+$/.test(process.env[name]) || count > 100) throw new RangeError(`${name} must be an integer from 0 to 100`);
    return count;
}
const NEW_FENCES = fenceCount("NEW_FENCES"), OLD_FENCES = fenceCount("OLD_FENCES");
const map = process.env.MAP ? loadMap(dir, process.env.MAP) : null;
const start = startingState(dir, map, Number(process.env.MAP_SIDE || 1));
const openingStart = start.clone();
for (const t of [0, 1]) {
    // The same seeded plies must fit both fence budgets when the bots swap sides.
    openingStart.wallsLeft[t] = Math.min(NEW_FENCES ?? start.wallsLeft[t], OLD_FENCES ?? start.wallsLeft[t]);
}
const scale = (o, K) => { const r = Object.assign({}, o); for (const k of ["timeMs", "coldTimeMs", "ponderMs", "maxTimeMs", "marginMaxMs"]) if (r[k]) r[k] = r[k] / K; if (!r.marginMaxMs) r.marginMaxMs = 300 / K; return r; };
function rng(seed) { return () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296); }
function randomFence(s, r) {
    if (s.wallsLeft[s.turn & 1] <= 0) return null;
    // Keep the seeded openings and fall back to a scan on maps with few or no legal slots.
    for (let n = 0; n < 128; n++) {
        const m = Q.H0 + ((r() * 128) | 0);
        if (s.canPlay(m)) return m;
    }
    const legal = [];
    for (let m = Q.H0; m < Q.H0 + 128; m++) if (s.canPlay(m)) legal.push(m);
    return legal.length ? legal[(r() * legal.length) | 0] : null;
}
function opening(i) {
    const r = rng(1000 + i), s = openingStart.clone(), buf = new Int32Array(8);
    for (let k = 0; k < 6 && s.winner === -1; k++) {
        const fence = r() < 0.6 ? null : randomFence(s, r);
        s.play(fence ?? buf[(r() * s.pawnMoves(buf)) | 0]);
    }
    return s;
}
const now = () => Number(process.hrtime.bigint()) / 1e6;
for (let i = +first; i < +first + +count; i++) {
    const opened = opening(i);
    for (const newFirst of [0, 1]) {
        const s = opened.clone();
        const cfg = [], bots = [];
        const newSide = newFirst ? (start.turn & 1) : 1 - (start.turn & 1);
        const oldSide = newSide ^ 1;
        const newFences = NEW_FENCES ?? start.wallsLeft[newSide], oldFences = OLD_FENCES ?? start.wallsLeft[oldSide];
        s.wallsLeft[newSide] += newFences - openingStart.wallsLeft[newSide];
        s.wallsLeft[oldSide] += oldFences - openingStart.wallsLeft[oldSide];
        cfg[newSide] = scale(NEW, K_NEW); cfg[1 - newSide] = scale(OLD, K_OLD); const KS = []; KS[newSide] = K_NEW; KS[1 - newSide] = K_OLD;
        for (const t of [0, 1]) bots[t] = new (t === newSide ? B : BO).Bot(Object.assign({net: new N.Net(t === newSide ? NEW_W : self.QNetWeights)}, cfg[t]));
        const ms = [[], []], fresh = [[], []];
        const trail = [], emptyWalls = [0, 0];
        const gameInfo = () => ({i, newFirst, newFences, oldFences, newEmptyWalls: emptyWalls[newSide], oldEmptyWalls: emptyWalls[oldSide]});
        while (s.winner === -1) {
            if (s.turn > 250) {
                fs.appendFileSync(out, JSON.stringify({...gameInfo(), stuck: true, newSide, pos: Array.from(s.pos), walls: Array.from(s.wallsLeft), trail: trail.slice(-30)}) + "\n");
                break;
            }
            const t = s.turn & 1, t0 = now();
            const m = bots[t].chooseMove(s);
            const st = bots[t].lastStats;
            if (st.iters > 0) { ms[t].push((now() - t0) * KS[t]); fresh[t].push(st.iters); }
            const before = m >= Q.H0 ? s.dist(t ^ 1) : 0;
            trail.push([t, m]); s.play(m);
            if (m >= Q.H0 && s.dist(t ^ 1) <= before) emptyWalls[t]++;
            const pm = Math.min(cfg[t].ponderMs || 0, HUMAN_MS / KS[t]);
            if (pm > 0 && s.winner === -1 && bots[t].ponderStart(s)) {
                const end = now() + pm;
                while (now() < end && bots[t].ponderStep(Math.min(40 / KS[t], end - now())) > 0) {}
            }
        }
        if (s.winner === -1) continue;
        const avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0;
        fs.appendFileSync(out, JSON.stringify({...gameInfo(), newWon: s.winner === newSide, margin: s.dist(1 - s.winner), plies: s.turn, newWalls: s.wallsLeft[newSide], oldWalls: s.wallsLeft[oldSide],
            newAvgMs: avg(ms[newSide]), newMaxMs: Math.round(Math.max(0, ...ms[newSide])), oldAvgMs: avg(ms[1 - newSide]),
            oldMaxMs: Math.round(Math.max(0, ...ms[1 - newSide])), newFresh: avg(fresh[newSide]), oldFresh: avg(fresh[1 - newSide]), newMs: ms[newSide].map(Math.round), oldMs: ms[1 - newSide].map(Math.round)}) + "\n");
    }
}
