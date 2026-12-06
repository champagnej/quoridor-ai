"use strict";

// node harness/find-puzzles.js [--games path] [--self-play 1500] [--out corpus.json] [--ms 14] [--depth 13]
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {parseArgs} = require("node:util");
const Any = require("../src/js/engine-any.js");
const Analysis = require("../src/js/analysis.js");
const {loadReferee} = require("./map-start.js");

const TIMEOUT = Symbol("proof timed out");

// An exact, depth-bounded AND/OR search. Zero means unproven, even after revisiting the
// same state or running out of depth. Positive and negative values prove a win and a
// loss for the mover, respectively, and their magnitude is the length of the line.
// The generic referee supplies pawn moves, fence legality, custom goals and extra turns.
class Proof {
    constructor(state, deadline) {
        this.stack = [state];
        this.buffers = [];
        this.fenceBits = Array.from(state.fences, (_, id) => 1n << BigInt(id));
        this.cache = new Map();
        this.deadline = deadline;
        this.nodes = 0;
    }

    clock() {
        if (performance.now() >= this.deadline) throw TIMEOUT;
    }

    buffer(depth) {
        return this.buffers[depth] ??= new Int16Array(8);
    }

    child(state, move, ply) {
        const child = this.stack[ply] ??= new Any.State();
        child.copyFrom(state);
        child.play(move);
        return child;
    }

    moves(state, pawns, count) {
        const moves = Array.from(pawns.subarray(0, count));
        const distances = state.distanceMap(state.toMove);
        moves.sort((a, b) => distances[a] - distances[b]);
        return moves;
    }

    *fences(state) {
        if (state.wallsLeft[state.toMove] <= 0) return;
        state.markPaths();
        const distances = [0, 0];
        for (let id = 0; id < state.fences.length; id++) {
            if (state.fences[id]) continue;
            this.clock();
            if (state.fenceDistances(id, distances)) yield state.H0 + id;
        }
    }

    evaluate(move, state, depth, ply, layout) {
        // Recursion reuses the child buffer. Read the next mover before descending.
        const child = this.child(state, move, ply + 1);
        if (child.winner !== -1) return {value: 1, move, next: null};
        const sameMover = child.toMove === state.toMove;
        const mask = move < state.H0 ? layout : layout | this.fenceBits[move - state.H0];
        const next = this.solve(child, depth - 1, ply + 1, mask);
        if (!next) return null;
        const value = sameMover ? next.value : -next.value;
        return {value: value + Math.sign(value), move, next};
    }

    solve(state, depth, ply, layout) {
        if (depth === 0) return null;
        if ((++this.nodes & 31) === 0) this.clock();
        const pawns = this.buffer(ply), count = state.pawnMoves(pawns), side = state.toMove;
        for (let i = 0; i < count; i++) {
            if (state.isGoal(side, pawns[i])) return {value: 1, move: pawns[i], next: null};
        }
        if (depth === 1) return null;

        // Layout uses actual fence bits. Counts are needed because either side may have placed a fence.
        const key = `${layout}:${state.pos}:${side}:${state.wallsLeft}:${state.extra}:${depth}`;
        if (this.cache.has(key)) return this.cache.get(key);
        let longestLoss = null, unknown = false;
        for (const moves of [this.moves(state, pawns, count), this.fences(state)]) {
            for (const move of moves) {
                const result = this.evaluate(move, state, depth, ply, layout);
                if (result?.value > 0) {
                    this.cache.set(key, result);
                    return result;
                }
                if (!result) unknown = true;
                else if (!longestLoss || result.value < longestLoss.value) longestLoss = result;
            }
        }
        // No legal moves is unresolved under the app's rules.
        const result = unknown ? null : longestLoss;
        this.cache.set(key, result);
        return result;
    }

    unique(maxDepth) {
        const state = this.stack[0], pawns = this.buffer(0);
        const pawnMoves = this.moves(state, pawns, state.pawnMoves(pawns));
        if (pawnMoves.filter(move => state.isGoal(state.toMove, move)).length > 1) return {proven: false, decided: true};
        const moves = [...pawnMoves, ...this.fences(state)];
        if (moves.length < 2) return {proven: false, decided: true};
        let pending = moves, win = null;
        for (let depth = 1; depth <= maxDepth; depth++) {
            this.clock();
            const unresolved = [];
            for (const move of pending) {
                const result = this.evaluate(move, state, depth, 0, 0n);
                if (!result) unresolved.push(move);
                else if (result.value > 0) {
                    if (win) return {proven: false, decided: true};
                    win = result;
                }
            }
            if (!unresolved.length) {
                if (!win) return {proven: false, decided: true};
                const line = [];
                for (let step = win; step; step = step.next) line.push(step.move);
                return {proven: true, decided: true, line, losingMoves: moves.length - 1,
                    interesting: interesting(state, pawnMoves, moves, win.move)};
            }
            pending = unresolved;
        }
        return {proven: false};
    }
}

function interesting(state, pawns, moves, win) {
    if (win >= state.H0) return true;
    const side = state.toMove, from = state.pos[side], cols = state.shape.cols;
    const step = Math.abs(Math.floor(from / cols) - Math.floor(win / cols)) + Math.abs(from % cols - win % cols);
    const distance = state.distanceMap(side);
    if (step !== 1 || distance[win] >= distance[from] ||
        pawns.some(move => move !== win && distance[move] <= distance[win])) return true;
    if (state.isGoal(side, win) || state.wallsLeft[side] === 0) return false;
    // A fence that appears to gain as much as the winning step in the pawn race
    // is a plausible alternative. The proof, rather than this heuristic, rules it out.
    const other = side ^ 1, theirDistance = state.dist(other), distances = [0, 0];
    return moves.some(move => {
        if (move < state.H0) return false;
        state.fenceDistances(move - state.H0, distances);
        return distances[other] > theirDistance && distances[other] - distances[side] >= theirDistance - distance[win];
    });
}

function snapshot(game, record) {
    const pawns = game.board.pawns, [bottom, top] = [...pawns].sort((a, b) => b.isHumanSide - a.isHumanSide);
    const coords = p => [p.position.row, p.position.col];
    const goals = p => p.goals ?? Array.from({length: game.width}, (_, col) => [p.goalRow, col]);
    const fixed = game.mapFences;
    const permanent = new Set(fixed.map(f => f.join()));
    const fences = [];
    for (const [type, walls] of [["h", game.board.walls.horizontal], ["v", game.board.walls.vertical]]) {
        walls.forEach((row, r) => row.forEach((placed, c) => {
            if (placed && !permanent.has([type, r, c].join())) fences.push([type, r, c]);
        }));
    }
    return {bottom: coords(bottom), top: coords(top), goals: {bottom: goals(bottom), top: goals(top)},
        barriers: game.barriers, fixed, fences, barrierFences: record.map?.map?.barrierFences !== false,
        turn: game.turn, extra: game.extraMoves, left: pawns.map(p => p.numberOfLeftWalls),
        humanFirst: pawns[0].isHumanSide};
}

function prove(state, maxMs, depth) {
    try {
        return new Proof(state, performance.now() + maxMs).unique(depth);
    } catch (error) {
        if (error !== TIMEOUT) throw error;
        return {proven: false, timedOut: true};
    }
}

function scan() {
    const {values: args} = parseArgs({options: {
        games: {type: "string"}, out: {type: "string"},
        ms: {type: "string", default: "14"}, depth: {type: "string", default: "13"},
        seconds: {type: "string", default: "2500"}, "self-play": {type: "string", default: "1500"},
        limit: {type: "string", default: "220"}
    }});
    const ms = Number(args.ms), depth = Number(args.depth), seconds = Number(args.seconds);
    const selfPlayCount = Number(args["self-play"]), limit = Number(args.limit);
    if (!Number.isFinite(ms) || ms <= 0 || ms > 60000 || !Number.isInteger(depth) || depth < 1 || depth > 100 ||
        !Number.isFinite(seconds) || seconds <= 0 || seconds > 2600 ||
        !Number.isSafeInteger(selfPlayCount) || selfPlayCount < 0 ||
        !Number.isSafeInteger(limit) || limit < 1) throw new Error("Invalid proof budget");
    os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
    const started = performance.now(), deadline = started + seconds * 1000;
    const dir = args.games ?? ["games/remote", "../quoridor-walk/games/remote"].find(dir => fs.existsSync(dir));
    const {Game} = loadReferee(path.resolve(__dirname, "../src/js"));
    const games = [];
    let skipped = 0;
    const files = dir ? fs.readdirSync(dir).filter(file => file.endsWith(".json")).sort() : [];
    for (const file of files) {
        const record = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
        if (!record.id || /HeadlessChrome/.test(record.ua ?? "") || !record.moves?.length) continue;
        // Two-sided games only: four-player records replay as a different game type.
        if (record.type && !["bot", "local-two"].includes(record.type)) continue;
        try {
            games.push({record, positions: Analysis.replay(record, Game)});
        } catch (error) {
            skipped++;
            console.warn(`Skipping ${file}: ${error.message}`);
        }
    }
    if (selfPlayCount) {
        const generate = require("./tactics-selfplay.js").selfPlay;
        const saved = games.length;
        for (const game of generate(Game, selfPlayCount, started + (deadline - started) / 3)) games.push(game);
        console.log(`Replayed ${saved} saved games and ${games.length - saved} finished self-play games.`);
    }
    const puzzles = [], seen = new Set();
    const total = Math.max(0, ...games.map(({positions}) => positions.length));
    let scanned = 0, decided = 0, proven = 0, timedOut = 0, attempted = 0, proofMs = 0, provedMs = 0;
    // Interleave the ends of games before going deeper so the budget spreads across maps.
    for (let back = 0; back < total && performance.now() < deadline; back++) {
        for (const {record, positions} of games) {
            const ply = positions.length - 1 - back, game = positions[ply];
            if (!game || game.winner !== null || performance.now() >= deadline) continue;
            scanned++;
            const state = Any.State.fromOriginal(game);
            const key = [state.rules.key, state.pos, state.toMove, state.wallsLeft, state.extra,
                state.fences.join(""), state.open.join("")].join(":");
            if (seen.has(key)) continue;
            seen.add(key);
            const start = performance.now();
            const result = prove(state, Math.min(ms, deadline - start), depth);
            const elapsed = performance.now() - start;
            attempted++;
            proofMs += elapsed;
            if (result.timedOut) timedOut++;
            if (result.decided) decided++;
            if (!result.proven) continue;
            proven++;
            provedMs += elapsed;
            if (!result.interesting) continue;
            const line = result.line.map(move => Any.toOriginalMove(move, game.size, game.width));
            puzzles.push({id: `${record.id}:${ply}`,
                board: {rows: game.size, cols: game.width, map: record.map?.map?.name ?? null},
                source: {game: record.id, ply}, side: state.toMove === 0 ? "White" : "Black", move: line[0],
                line, losingMoves: result.losingMoves, difficulty: line.length,
                position: snapshot(game, record)});
        }
        if (back > 0 && back % 10 === 0) console.log(`Scanned ${scanned}, proven ${proven}, kept ${puzzles.length}`);
    }
    // Put saved games first and prefer multi-move lines. Avoid several near-identical
    // endings from the same game dominating the set.
    puzzles.sort((a, b) => Number(a.source.game.startsWith("tactics-selfplay-")) -
        Number(b.source.game.startsWith("tactics-selfplay-")) || Number(a.line.length === 1) - Number(b.line.length === 1));
    const perGame = new Map();
    const selected = puzzles.filter(puzzle => {
        const count = perGame.get(puzzle.source.game) ?? 0;
        perGame.set(puzzle.source.game, count + 1);
        return count < 3;
    }).slice(0, limit);
    console.log(`Scanned ${scanned}, attempted ${attempted}, decided ${decided}, proven unique ${proven}, kept ${selected.length} (${selected.filter(p => p.board.map).length} custom, ${puzzles.length} before selection).`);
    console.log(`${timedOut} timed out, ${skipped} games failed replay. ${(proofMs / Math.max(1, attempted) / 1000).toFixed(3)} s per attempt, ${(provedMs / Math.max(1, proven) / 1000).toFixed(3)} s per proof, ${((performance.now() - started) / 1000).toFixed(1)} s total.`);
    if (!args.out && selected.length < 200) {
        console.error("The shipped set needs at least 200 puzzles. Use --out to save a smaller scan.");
        process.exitCode = 1;
        return;
    }
    const out = args.out ?? path.resolve(__dirname, "../src/data/puzzles.json");
    fs.mkdirSync(path.dirname(path.resolve(out)), {recursive: true});
    fs.writeFileSync(out, "[\n" + selected.map(puzzle => "  " + JSON.stringify(puzzle)).join(",\n") + "\n]\n");
}

if (require.main === module) scan();
module.exports = {prove, snapshot, Proof};
