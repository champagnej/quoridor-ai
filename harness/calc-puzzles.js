"use strict";
/*
* "Calculate it out" puzzles, modelled on the first one he really liked (small-5x5-5847:5, 2026-12-07: "it forces the
* player to actually think and calculate it out to get it right"). Unlike the middlegame set these are proven.
*
* The signature, all of it required:
*   1. One move wins and every other move loses (prover.js proves both).
*   2. It looks wrong: it lengthens your own path, or it is a fence that changes neither path.
*   3. The step count after it says you lose: the opponent is no further from home than you and moves first.
*   4. The payoff comes later: at least 4 more moves of yours, and the first 2+ asked moves are each the only winner.
*   5. A search of 120 (Novice) misses it in at least 2 of 3 tries, which his favorite does too. The set is ranked by how big a search finds it.
*
*   node harness/calc-puzzles.js --jobs 3 --minutes 45     search the proven pools, then new 5x5, 7x7 and 9x9 positions
*   node harness/calc-puzzles.js --build                   write src/data/puzzles-calc.json
*/
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const {fork, execFileSync} = require("child_process");
const {parseArgs} = require("util");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "src/js");
const OUT = path.join(ROOT, "results/calc");
const FILE = path.join(ROOT, "src/data/puzzles-calc.json");
const A = require("../src/js/analysis.js");
const Any = require("../src/js/engine-any.js");
const Fast = require("../src/js/engine.js");
const {Bot} = require("../src/js/bot.js");
const {Net} = require("../src/js/neteval.js");
const {Prover} = require("../src/js/prover.js");
const Tactics = require("../src/js/tactics.js");
const {loadReferee} = require("./map-start.js");
const {snapshot} = require("./find-puzzles.js");

const {values: args} = parseArgs({options: {
    jobs: {type: "string", default: "3"}, minutes: {type: "string", default: "45"}, build: {type: "boolean"},
    worker: {type: "string"}, keep: {type: "string", default: "60"}
}});
const DEPTH = 25, PROVE_MS = 400, CHECK_MS = 3000, MAX_ASKED = 5;

const Game = loadReferee(SRC).Game;
const self = {};
vm.runInNewContext(fs.readFileSync(path.join(SRC, "net-weights.js"), "utf8"), {self});
let net;

function seeded(seed) {
    let s = (Math.imul(seed, 0x9e3779b1) | 1) >>> 0;
    return () => {
        s ^= s << 13; s >>>= 0;
        s ^= s >>> 17;
        s ^= s << 5; s >>>= 0;
        return s / 4294967296;
    };
}

function child(state, move) {
    const next = new Any.State();
    next.copyFrom(state);
    next.play(move);
    return next;
}

function legal(state) {
    const pawns = new Int16Array(8), count = state.pawnMoves(pawns), out = Array.from(pawns.subarray(0, count));
    if (state.wallsLeft[state.toMove] > 0) {
        for (let id = 0; id < state.fences.length; id++) if (state.canPlay(state.H0 + id)) out.push(state.H0 + id);
    }
    return out;
}

// Proven result of playing `move`, from the mover's side: {win, plies} or null when not proven.
function proven(state, move, ms) {
    const next = child(state, move);
    if (next.winner !== -1) return {win: next.winner === state.toMove, plies: 1};
    let v;
    try { v = new Prover(next, {ms}).verdict(DEPTH); } catch { return null; }
    return v ? {win: v.winner === state.toMove, plies: v.plies + 1} : null;
}

// The one winning move, or null when there are none, several, or something stays unproven.
function onlyWin(state, moves = legal(state), ms = CHECK_MS) {
    let win = null;
    for (const move of moves) {
        const result = proven(state, move, ms);
        if (!result) return null;
        if (result.win) {
            if (win) return null;
            win = {move, plies: result.plies};
        }
    }
    return win;
}

// Does the move look wrong while the step count says it loses? This is cheap, so it runs before any proof.
function looksWrong(state, move) {
    const me = state.toMove, them = me ^ 1, next = child(state, move);
    if (next.winner !== -1 || next.toMove === me) return false;
    const mine = [state.dist(me), next.dist(me)], theirs = [state.dist(them), next.dist(them)];
    const odd = mine[1] > mine[0] || (move >= state.H0 && mine[1] === mine[0] && theirs[1] === theirs[0]);
    return odd && theirs[1] <= mine[1] && mine[1] >= 4;
}

// The line: your only winning move, then the defense that holds out longest. A reply that runs for home is preferred
// when it holds out nearly as long, because that is where the payoff (a jump, a closed door) shows.
function playLine(state, first) {
    const line = [first], solver = state.toMove;
    let at = child(state, first), asked = 1, counting = true;
    while (at.winner === -1 && line.length < 60) {
        let move;
        if (at.toMove !== solver) {
            const replies = legal(at).map(m => ({m, r: proven(at, m, PROVE_MS)})).filter(x => x.r);
            if (!replies.length) return null;
            const longest = Math.max(...replies.map(x => x.r.plies)), home = at.dist(at.toMove);
            const runs = replies.filter(x => x.m < at.H0 && child(at, x.m).dist(at.toMove) < home && x.r.plies >= longest - 2);
            move = (runs[0] || replies.find(x => x.r.plies === longest)).m;
        } else {
            const wins = [];
            for (const m of legal(at)) {
                const r = proven(at, m, PROVE_MS);
                if (r?.win) wins.push({m, plies: r.plies, sure: true});
                else if (!r) counting = false;
            }
            if (!wins.length) return null;
            wins.sort((a, b) => a.plies - b.plies);
            if (counting && wins.length === 1 && asked < MAX_ASKED) asked++;
            else counting = false;
            move = wins[0].m;
        }
        line.push(move);
        at = child(at, move);
    }
    return at.winner === solver ? {line, asked} : null;
}

function botFinds(game, key, searches, seeds) {
    const generic = Any.usesGeneric(game), Q = generic ? Any : Fast;
    if (!generic) net ??= new Net(self.QNetWeights);
    return seeds.filter(seed => {
        const bot = new Bot({net: generic ? null : net, maxIters: searches, timeMs: Infinity, openingMoves: 0, reuse: 0,
            rand: seeded(seed)});
        const code = bot.chooseMove(Q.State.fromOriginal(game));
        return code >= 0 && JSON.stringify(Q.toOriginalMove(code, game.size, game.width)) === JSON.stringify(key);
    }).length;
}

// Set when a position got as far as an odd-looking winner: worth changing slightly and trying again.
let near = false;

// One position in puzzle form {board, position}. Returns a puzzle or null.
function examine(base, id, source) {
    const game = Tactics.restore(base, Game);
    if (game.winner !== null || game.extraMoves.some(Boolean)) return null;
    const state = Any.State.fromOriginal(game);
    const moves = legal(state), odd = moves.filter(m => looksWrong(state, m));
    if (!odd.length) return null;
    // Prove the odd-looking moves first: most positions have no winner among them.
    const winner = odd.find(m => proven(state, m, PROVE_MS)?.win);
    if (winner === undefined) return null;
    near = true;
    const win = onlyWin(state, moves);
    if (!win || win.move !== winner || win.plies < 9) return null;
    const original = m => Any.toOriginalMove(m, game.size, game.width);
    const key = original(winner);
    // His favorite is found at 320 searches but not at 120, so 120 is the bar here. Bigger budgets set the rank.
    if (botFinds(game, key, 120, [1, 2, 3]) >= 2) return null;
    const played = playLine(state, winner);
    if (!played || played.asked < 2) return null;
    const started = Date.now();
    const found = [320, 2000, 7000, 20000, 80000].find(n => botFinds(game, key, n, [7, 8, 9]) >= 2) ?? 320000;
    const rating = {320: 1450, 2000: 1550, 7000: 1700, 20000: 1800, 80000: 1950, 320000: 2100}[found] + 50 * (played.asked - 2);
    // What a step counter would play, and the reply that punishes it.
    const refutes = [];
    const map = state.distanceMap(state.toMove);
    const naive = moves.filter(m => m < state.H0).sort((a, b) => map[a] - map[b])[0];
    if (naive !== undefined && naive !== winner) {
        const after = child(state, naive);
        const punish = after.winner === -1 && legal(after).find(m => proven(after, m, PROVE_MS)?.win);
        if (punish !== false && punish !== undefined) refutes.push([original(naive), original(punish)]);
    }
    return {id, board: base.board, source, side: state.toMove === 0 ? "White" : "Black", move: key,
        line: played.line.map(original), forcedMoves: played.asked, winIn: Math.ceil(played.line.length / 2),
        verification: "proven", tier: "Calculate", rating, refutes,
        checks: {foundBy: found, searchMs: Date.now() - started, plies: win.plies, losingMoves: moves.length - 1},
        position: base.position};
}

// ---- Positions ----

function pools() {
    const files = ["src/data/puzzles.json", "src/data/puzzles-multi.json", "../quoridor-multi2/src/data/puzzles-multi.json",
        "../quoridor-puzzles3/src/data/puzzles-fences.json", "../quoridor-puzzles3/src/data/puzzles-hard.json",
        "../quoridor-puzzles3/src/data/puzzles-round1.json"];
    const seen = new Set(), out = [];
    for (const file of files.map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f))) {
        for (const p of JSON.parse(fs.readFileSync(file, "utf8"))) {
            const key = JSON.stringify(p.position);
            if (!p.position || seen.has(key)) continue;
            seen.add(key);
            out.push({base: {board: p.board, position: p.position}, id: "calc-" + p.id, source: {kind: "proven pool", id: p.id}});
        }
    }
    return out;
}

// Board shapes from real games (his, read only, and quick bot games), with only a few fences left in hand.
function realBoards(index, jobs) {
    const out = [], dir = path.join(ROOT, "../quoridor-walk/games/remote");
    const add = (record, positions) => {
        for (let ply = 12; ply < positions.length; ply += 3) {
            const game = positions[ply];
            if (!game || game.winner !== null || game.board.pawns.length !== 2 || game.extraMoves.some(Boolean)) continue;
            const position = snapshot(game, record);
            if (record.map?.map || position.fences.length < 8) continue;
            const left = [[1, 0], [2, 0], [2, 1]][(ply + out.length) % 3];
            position.left = game.turn % 2 ? [left[1], left[0]] : left;
            const id = `calc-game-${record.id}-${ply}`;
            out.push({base: {board: {rows: game.size, cols: game.width, map: null}, position}, id,
                source: {kind: "game board", game: record.id, family: `game-${record.id}`}});
        }
    };
    if (fs.existsSync(dir)) {
        for (const file of fs.readdirSync(dir).filter(f => f.endsWith(".json")).sort().filter((_, i) => i % jobs === index)) {
            const record = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
            if (!record.id || /HeadlessChrome/.test(record.ua ?? "") || !record.moves?.length) continue;
            if (record.type && record.type !== "bot") continue;
            try { add(record, A.replay(record, Game)); } catch { /* old record */ }
        }
    }
    let games = 0;
    for (const {record, positions} of require("./tactics-selfplay.js").selfPlay(Game, 600, performance.now() + 120000)) {
        if (games++ % jobs === index) add(record, positions);
    }
    return out;
}

const squares = (n, row) => Array.from({length: n}, (_, col) => [row, col]);

// Random pawns and fences with only a few fences left in hand, so the prover can settle them.
function randomPosition(seed) {
    const rand = seeded(seed), int = n => Math.floor(rand() * n);
    const n = [5, 7, 7, 9, 9][seed % 5];
    const board = {rows: n, cols: n, map: null};
    const position = {bottom: [1 + int(n - 1), int(n)], top: [int(n - 1), int(n)],
        goals: {bottom: squares(n, 0), top: squares(n, n - 1)}, barriers: [], fixed: [], fences: [], barrierFences: true,
        turn: 0, extra: [0, 0], left: [20, 20], humanFirst: true};
    if (position.bottom.join() === position.top.join()) return null;
    const state = Any.State.fromOriginal(Tactics.restore({board, position}, Game));
    const want = n === 5 ? 3 + int(4) : n === 7 ? 7 + int(8) : 12 + int(11);
    for (let tries = 0; position.fences.length < want && tries < want * 8; tries++) {
        const move = state.H0 + int(state.fences.length);
        if (!state.canPlay(move)) continue;
        const [, h, v] = Any.toOriginalMove(move, n, n);
        position.fences.push([h ? "h" : "v", ...(h || v)]);
        state.play(move);
        state.wallsLeft[0] = state.wallsLeft[1] = 20;
    }
    const opp = int(3) === 0 ? 1 : 0, mine = int(4) === 0 ? 2 : 1;
    position.left = [mine, opp];
    return {base: {board, position}, id: `calc-set-${n}-${seed}`, source: {kind: "set position", seed}};
}

// A promising position with one or two small changes: a pawn a square over, a fence moved, added or taken away.
// Close relatives share a family, and the set keeps at most three of a family.
function mutate(from, seed) {
    const rand = seeded(seed), int = n => Math.floor(rand() * n);
    const board = from.base.board, n = board.rows, m = board.cols;
    const position = JSON.parse(JSON.stringify(from.base.position));
    if (board.map) return null;
    for (let edits = 1 + int(2); edits > 0; edits--) {
        const kind = int(5);
        if (kind === 0) {
            const pawn = int(2) ? position.bottom : position.top, axis = int(2);
            pawn[axis] = Math.max(0, Math.min((axis ? m : n) - 1, pawn[axis] + (int(2) ? 1 : -1)));
        } else if (kind === 4) {
            position.left = [int(3), int(2)];
        } else {
            if (kind !== 2 && position.fences.length) position.fences.splice(int(position.fences.length), 1);
            if (kind !== 3) {
                const fence = [int(2) ? "h" : "v", int(n - 1), int(m - 1)];
                const [t, r, c] = fence;
                const clash = position.fences.some(([tt, rr, cc]) => (rr === r && cc === c) ||
                    (tt === t && (t === "h" ? rr === r && Math.abs(cc - c) === 1 : cc === c && Math.abs(rr - r) === 1)));
                if (clash) return null;
                position.fences.push(fence);
            }
        }
    }
    if (position.bottom.join() === position.top.join()) return null;
    const goal = (pawn, goals) => goals.some(g => g.join() === pawn.join());
    if (goal(position.bottom, position.goals.bottom) || goal(position.top, position.goals.top)) return null;
    const base = {board, position};
    // Both pawns must still have a way home.
    const state = Any.State.fromOriginal(Tactics.restore(base, Game));
    if (!(state.dist(0) < n * m && state.dist(1) < n * m) || state.dist(0) < 0 || state.dist(1) < 0) return null;
    return {base, id: `calc-var-${n}-${seed}`, source: {kind: "variation", family: from.source.family}};
}

// ---- Run ----

function roomy() {
    if (process.platform !== "win32") return true;
    try {
        const script = "$o=Get-CimInstance Win32_OperatingSystem; [int](100*(1-$o.FreeVirtualMemory/$o.TotalVirtualMemorySize)); " +
            "[int]((Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average)";
        const [commit, cpu] = execFileSync("powershell", ["-NoProfile", "-Command", script]).toString().trim().split(/\s+/).map(Number);
        return commit < 80 && cpu < 60;
    } catch { return false; }
}

async function work(index, jobs) {
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* run as is */ }
    const out = path.join(OUT, `found-${index}.jsonl`), deadline = Date.now() + Number(args.minutes) * 60000;
    const pool = pools().filter((_, i) => i % jobs === index).concat(realBoards(index, jobs));
    let nextCheck = 0, seed = index + 1, tried = 0, found = 0;
    const seeds = [], pick = seeded(index + 99);
    const handle = c => {
        if (!c) return;
        tried++;
        let puzzle = null;
        near = false;
        c.source.family ??= c.id;
        try { puzzle = examine(c.base, c.id, c.source); } catch (error) { return; }
        if (near && seeds.length < 400) seeds.push(c);
        if (!puzzle) return;
        found++;
        fs.appendFileSync(out, JSON.stringify(puzzle) + "\n");
        console.log(`worker ${index}: ${found} found (${puzzle.board.rows}x${puzzle.board.cols}, ${puzzle.source.kind}) of ${tried}`);
    };
    while (Date.now() < deadline) {
        if (Date.now() > nextCheck) {
            if (!roomy()) { await new Promise(r => setTimeout(r, 30000)); continue; }
            nextCheck = Date.now() + 60000;
        }
        if (pool.length) {
            handle(pool.shift());
            if (!pool.length) console.log(`worker ${index}: pools done, ${found} found of ${tried}`);
        } else {
            // Mostly variations of what came close, with fresh random positions to find new families.
            let c = null;
            try {
                c = seeds.length && seed % 4 ? mutate(seeds[Math.floor(pick() * seeds.length)], seed) : randomPosition(seed);
            } catch { /* a change that makes no legal board */ }
            handle(c);
            seed += jobs;
        }
    }
    console.log(`worker ${index}: done, ${found} found of ${tried}`);
}

function build() {
    const all = fs.readdirSync(OUT).filter(f => f.startsWith("found-")).flatMap(f =>
        fs.readFileSync(path.join(OUT, f), "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l)));
    const seen = new Set();
    const rank = (a, b) => b.checks.foundBy - a.checks.foundBy || b.forcedMoves - a.forcedMoves ||
        b.board.rows - a.board.rows || b.checks.searchMs - a.checks.searchMs;
    // A mirror image is the same puzzle, and a family of close variations gets at most three places.
    const shape = (p, mirror) => {
        const col = c => mirror ? p.board.cols - 1 - c : c, wall = c => mirror ? p.board.cols - 2 - c : c;
        const at = p.position;
        return JSON.stringify([[at.bottom[0], col(at.bottom[1])], [at.top[0], col(at.top[1])], at.left, at.turn % 2,
            at.fences.map(([t, r, c]) => t + r + "," + wall(c)).sort()]);
    };
    const family = new Map();
    const unique = all.sort(rank).filter(p => {
        // The favorite itself is the model, not a new puzzle: he has already solved it.
        if (p.id === "calc-small-5x5-5847:5") return false;
        if (seen.has(shape(p, false)) || seen.has(shape(p, true))) return false;
        const name = p.source.family || p.id;
        if ((family.get(name) || 0) >= 3) return false;
        family.set(name, (family.get(name) || 0) + 1);
        seen.add(shape(p, false));
        return true;
    });
    // Different ideas first: one from each family in turn (bigger boards first), then their close relatives.
    const families = new Map();
    for (const p of unique) {
        const name = p.source.family || p.id;
        if (!families.has(name)) families.set(name, []);
        families.get(name).push(p);
    }
    const lists = [...families.values()].sort((a, b) => b[0].board.rows - a[0].board.rows);
    const picked = [];
    for (let i = 0; i < 3; i++) {
        for (const list of lists) if (list[i] && picked.length < Number(args.keep)) picked.push(list[i]);
    }
    fs.writeFileSync(FILE, "[\n" + picked.map(p => JSON.stringify(p)).join(",\n") + "\n]\n");
    const count = key => JSON.stringify(unique.reduce((o, p) => (o[key(p)] = (o[key(p)] || 0) + 1, o), {}));
    console.log(`${unique.length} found in ${families.size} families, ${picked.length} written. size ${count(p => p.board.rows)} source ${count(p => p.source.kind)} ` +
        `found-by ${count(p => p.checks.foundBy)} asked ${count(p => p.forcedMoves)}`);
}

if (args.worker !== undefined) work(Number(args.worker), Number(args.jobs));
else if (args.build) build();
else {
    fs.mkdirSync(OUT, {recursive: true});
    const jobs = Math.min(4, Number(args.jobs));
    for (let i = 0; i < jobs; i++) fork(__filename, ["--worker", String(i), "--jobs", String(jobs), "--minutes", args.minutes]);
}
