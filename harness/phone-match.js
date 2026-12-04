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
* HEAD_START gives the bottom pawn extra moves (negative for the top pawn).
* CLASSIC=<level> uses the classic app bot as OLD. A config with netMix:0 uses the hand evaluation.
* OLD_ENGINE_ANY can load the previous generic engine alongside OLD_BOT.
* NEW_FENCES and OLD_FENCES override each bot's starting fences (10 on the standard board, 100 for unlimited).
*
* Run several at once with different first openings, at below-normal priority. v0.11.12's net was picked this way:
* 133 of 208 games (openings 3100-3203) and 65 of 96 (3000-3047) against v0.11.11's net.
*/
// node phone-match.js <repo> <firstOpening> <count> <out.jsonl>
const fs = require("fs"), path = require("path"), os = require("os");
const { loadMap, loadReferee, startingGame } = require("./map-start.js");
const {isLegal} = require("./match.js");
const [repo, first, count, out] = process.argv.slice(2);
const dir = path.resolve(repo, "src", "js");
try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* ignore */ }
globalThis.self = globalThis;
const Fast = require(path.join(dir, "engine.js")), B = (require(path.join(dir, "bot.js")), require(process.env.NEW_BOT || path.join(dir, "bot.js"))), BO = process.env.OLD_BOT ? require(process.env.OLD_BOT) : B, N = require(path.join(dir, "neteval.js"));
require(path.join(dir, "net-weights.js"));
const NEW_W = process.env.NEW_NET ? JSON.parse(fs.readFileSync(process.env.NEW_NET, "utf8")) : self.QNetWeights;
const K_NEW = +(process.env.K_NEW || 33), K_OLD = +(process.env.K_OLD || 39), HUMAN_MS = +(process.env.HUMAN_MS || 5000);
const OLD = process.env.OLD ? JSON.parse(process.env.OLD) : {timeMs: 900, coldTimeMs: 1500, ponderMs: 2000, earlyStop: 1, minVisits: 32000, maxTimeMs: 3000, marginPlay: 1};
const NEW = JSON.parse(process.env.NEW || "null");
const classic = process.env.CLASSIC;
// The last app settings that used random rollouts.
const CLASSIC_LEVELS = {2500: [2500, 180], 7500: [7500, 380], 20000: [20000, 720],
    60000: [60000, 1150], expert: [100000, 1600]};
const classicLevel = CLASSIC_LEVELS[classic];
if (classic && !classicLevel) throw new Error("Unknown classic level: " + classic);
function fenceCount(name) {
    if (process.env[name] === undefined) return null;
    const count = Number(process.env[name]);
    if (!/^\d+$/.test(process.env[name]) || count > 100) throw new RangeError(`${name} must be an integer from 0 to 100`);
    return count;
}
const NEW_FENCES = fenceCount("NEW_FENCES"), OLD_FENCES = fenceCount("OLD_FENCES");
const map = process.env.MAP ? loadMap(dir, process.env.MAP) : null;
const mapSide = Number(process.env.MAP_SIDE || 1);
const headStart = Number(process.env.HEAD_START || 0);
if (!Number.isInteger(headStart) || Math.abs(headStart) > 4) throw new RangeError("HEAD_START must be an integer from -4 to 4");
const {Game, AI} = loadReferee(dir);
const base = startingGame(dir, map, mapSide, Game, headStart);
const generic = base.size !== 9 || (base.width ?? base.size) !== 9;
const Q = generic ? require(path.join(dir, "engine-any.js")) : Fast;
const oldEngine = generic && process.env.OLD_ENGINE_ANY ? require(process.env.OLD_ENGINE_ANY) : Q;
const start = Q.State.fromOriginal(base);
const H0 = start.H0 ?? Q.H0, wallCount = (start.numMoves ?? Q.NUM_MOVE_CODES) - H0;
const toMove = m => Q.toOriginalMove(m, base.size, base.width);
const fromMove = m => Q.fromOriginalMove(m, base.size, base.width);
if (classic && (generic || start.rules.custom)) base.engineCompatible = false; // the classic app's map heuristics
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
    for (let n = 0; n < wallCount; n++) {
        const m = H0 + ((r() * wallCount) | 0);
        if (s.canPlay(m)) return m;
    }
    const legal = [];
    for (let m = H0; m < H0 + wallCount; m++) if (s.canPlay(m)) legal.push(m);
    return legal.length ? legal[(r() * legal.length) | 0] : null;
}
function opening(i) {
    const r = rng(1000 + i), s = openingStart.clone(), buf = new Int32Array(8);
    const moves = [];
    for (let k = 0; k < 6; k++) {
        let m = r() < 0.6 ? null : randomFence(s, r);
        if (m === null) {
            const n = s.pawnMoves(buf);
            let choices = 0;
            for (let j = 0; j < n; j++) if (!s.isGoal(s.toMove, buf[j])) buf[choices++] = buf[j];
            if (choices === 0) break;
            m = buf[(r() * choices) | 0];
        }
        moves.push(m); s.play(m);
    }
    return {state: s, moves};
}
const noMove = new Int16Array(8);
const now = () => Number(process.hrtime.bigint()) / 1e6;
for (let i = +first; i < +first + +count; i++) {
    const opened = opening(i);
    for (const newFirst of [0, 1]) {
        const s = opened.state.clone(), game = Game.clone(base);
        for (const t of [0, 1]) game.board.pawns[t].numberOfLeftWalls = openingStart.wallsLeft[t];
        for (const m of opened.moves) {
            if (!game.doMove(toMove(m), true)) throw new Error("Illegal opening move " + m);
        }
        const cfg = [], bots = [];
        const newSide = newFirst ? (start.turn & 1) : 1 - (start.turn & 1);
        const oldSide = newSide ^ 1;
        const newFences = NEW_FENCES ?? start.wallsLeft[newSide], oldFences = OLD_FENCES ?? start.wallsLeft[oldSide];
        const turnLimit = Math.max(250, 2 * (newFences + oldFences) + H0);
        s.wallsLeft[newSide] += newFences - openingStart.wallsLeft[newSide];
        s.wallsLeft[oldSide] += oldFences - openingStart.wallsLeft[oldSide];
        cfg[newSide] = scale(NEW, K_NEW); cfg[oldSide] = scale(OLD, K_OLD);
        const KS = []; KS[newSide] = K_NEW; KS[oldSide] = K_OLD;
        for (const t of [0, 1]) {
            game.board.pawns[t].numberOfLeftWalls = s.wallsLeft[t];
            if (classic && t === oldSide) continue;
            const net = generic || cfg[t].netMix === 0 ? null : new N.Net(t === newSide ? NEW_W : self.QNetWeights);
            bots[t] = new (t === newSide ? B : BO).Bot(Object.assign({net}, cfg[t]));
        }
        if (classic) bots[oldSide] = new AI(classicLevel[0], 0.2);
        const oldState = oldEngine === Q ? s : oldEngine.State.fromOriginal(game);
        const ms = [[], []], fresh = [[], []];
        const trail = [], emptyWalls = [0, 0];
        const gameInfo = () => ({i, newFirst, map: map?.name, mapFile: map ? path.basename(process.env.MAP) : undefined, newFences, oldFences, newEmptyWalls: emptyWalls[newSide], oldEmptyWalls: emptyWalls[oldSide]});
        while (s.winner === -1) {
            if (s.turn > turnLimit) {
                fs.appendFileSync(out, JSON.stringify({...gameInfo(), stuck: true, newSide, pos: Array.from(s.pos), walls: Array.from(s.wallsLeft), trail: trail.slice(-30)}) + "\n");
                break;
            }
            const t = s.turn & 1;
            const botState = t === oldSide ? oldState : s;
            const t0 = now();
            const useClassic = classic && t === oldSide;
            const ai = bots[t];
            if (useClassic) ai.lastStats = null;
            const reply = useClassic ? ai.chooseNextMove(game, classicLevel[1] / K_OLD) : null;
            const m = useClassic ? (reply ? fromMove(reply) : -1) : ai.chooseMove(botState);
            const elapsed = (now() - t0) * KS[t], st = ai.lastStats;
            if (st?.iters > 0) { ms[t].push(elapsed); fresh[t].push(st.iters); }
            if (m < 0 && !s.pawnMoves(noMove) && !Array.from({length: wallCount}, (_, i) => H0 + i).some(w => s.canPlay(w))) {
                fs.appendFileSync(out, JSON.stringify({...gameInfo(), stuck: true, newSide, plies: s.turn}) + "\n");
                break;
            }
            if (m < 0 || !s.canPlay(m) || !(generic ? game.doMove(toMove(m), true) : isLegal(game, toMove(m)))) {
                fs.appendFileSync(out, JSON.stringify({...gameInfo(), newWon: t !== newSide, illegal: {side: t, move: m, trail}, plies: s.turn}) + "\n");
                break;
            }
            const before = m >= H0 ? s.dist(t ^ 1) : 0;
            trail.push([t, m]); s.play(m); if (!generic) game.doMove(toMove(m));
            if (oldState !== s) oldState.play(m);
            if (s.winner !== (game.winner?.index ?? -1)) throw new Error("Engine and referee disagree on the winner");
            if (m >= H0 && s.dist(t ^ 1) <= before) emptyWalls[t]++;
            const pm = Math.min(cfg[t].ponderMs || 0, HUMAN_MS / KS[t]);
            if (!useClassic && pm > 0 && s.winner === -1 && bots[t].ponderStart(botState)) {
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
