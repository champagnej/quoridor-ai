"use strict";
/*
 * Brings the "proven" candidates of the hard-puzzle search up to the live rules (no new search).
 * Input is the 77-candidate file saved in commit 4ed56b5; output keeps the puzzles-multi.json format.
 *
 *   git show 4ed56b5:src/data/puzzles-hard.json > candidates.json
 *   node harness/redo-hard.js candidates.json report.json        proofs and new lines
 *   node harness/redo-hard.js --write candidates.json report.json   grades them and writes src/data/puzzles-hard.json
 *
 * Per puzzle: replies come from best-line.js (the live best defense). A solver turn counts while exactly one move
 * wins; the count ends at the last move that needs thought (as harness/exact9). prover.js must prove each counted turn.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const dir = path.resolve(__dirname, "../src/js");
const Any = require(path.join(dir, "engine-any.js"));
const {BestLine} = require(path.join(dir, "best-line.js"));
const {Prover, SCHEDULE} = require(path.join(dir, "prover.js"));
// prover.js stops at 7 plies and says "unknown" past that. These wins run longer, so this run (only) hands the same
// search deeper steps. It stays a proof: every reply is still answered. The app's file is not changed.
const DEPTH = 41;
for (let d = 9; d <= DEPTH; d += 2) SCHEDULE.push([d, 3], [d, 8], [d, Infinity]);
const Tactics = require(path.join(dir, "tactics.js"));
const {Game} = require("./map-start.js").loadReferee(dir);

const PROVE_MS = 120000;
const MAX_TURNS = 14;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// One key for a position and its left-right mirror, seen from the solver's side of the board.
function positionKey(puzzle) {
    const {board, position: p} = Tactics.orient(puzzle);
    const view = mirror => {
        const col = c => mirror ? board.cols - 1 - c : c;
        const cell = ([r, c]) => `${r},${col(c)}`;
        const fence = ([t, r, c]) => `${t}${r},${mirror ? board.cols - 2 - c : c}`;
        const solverIsBottom = (p.turn % 2 === 0) === !!p.humanFirst;
        return JSON.stringify([board.rows, board.cols, cell(p.bottom), cell(p.top), solverIsBottom, p.left,
            p.goals.bottom.map(cell).sort(), p.goals.top.map(cell).sort(), p.barriers.map(cell).sort(),
            [...p.fences, ...p.fixed].map(fence).sort()]);
    };
    return [view(false), view(true)].sort()[0];
}

// The solver's asked moves alone: each pawn step from its own square, each fence from the other pawn, mirrored copies
// as one. Equal keys are the same key moves shifted or mirrored, which RULES.md counts as the same puzzle.
function solverKey(puzzle) {
    const {position: p, line} = Tactics.orient(puzzle);
    const bottom = (p.turn % 2 === 0) === !!p.humanFirst;
    const views = [1, -1].map(flip => {
        const pawns = bottom ? [p.bottom, p.top] : [p.top, p.bottom], out = [];
        line.slice(0, 2 * Tactics.forcedCount(puzzle) - 1).forEach(([step, h, v], ply) => {
            const side = ply % 2, from = pawns[side], other = pawns[1 - side];
            if (!side) {
                out.push(step ? `p${step[0] - from[0]},${flip * (step[1] - from[1])}`
                    : `${h ? "h" : "v"}${(h || v)[0] + 0.5 - other[0]},${flip * ((h || v)[1] + 0.5 - other[1])}`);
            }
            if (step) pawns[side] = step;
        });
        return out.join(" ");
    });
    return views.sort()[0];
}

function rebuild(puzzle) {
    const game = Tactics.restore(puzzle, Game);
    const state = Any.State.fromOriginal(game);
    const me = state.toMove, solver = new BestLine();
    const original = code => Any.toOriginalMove(code, game.size, game.width);
    const value = solver.value(state);
    if (value.result !== "win") return {drop: "the side to move does not win"};

    const at = state.clone(), line = [], turns = [];
    let counted = 0, losingMoves = 0;
    for (let turn = 0; turn < MAX_TURNS && at.winner === -1; turn++) {
        const all = solver.moveValues(at), wins = all.filter(m => m.result === "win");
        if (wins.length !== 1) break;
        if (!turn) losingMoves = all.length - 1;
        const {move, state: next} = wins[0];
        const fence = move >= at.H0;
        turns.push({state: at.clone(), move, fence});
        if (fence || next.winner === -1 && next.dist(me) >= at.dist(me)) counted = turn + 1;
        line.push(move);
        at.play(move);
        if (at.winner !== -1) break;
        const reply = solver.best(at);
        line.push(reply);
        at.play(reply);
    }
    if (!turns.length || !same(original(turns[0].move), puzzle.move)) return {drop: "the first move is not the only winner"};
    if (counted < 2) return {drop: "one solver move"};

    const proofs = turns.slice(0, counted).map(t => {
        const started = performance.now();
        const proof = new Prover(t.state, {ms: PROVE_MS}).unique(DEPTH);
        const draws = solver.moveValues(t.state).filter(m => m.result === "draw").length;
        return {ok: !!proof && proof.move === t.move, ms: Math.round(performance.now() - started), draws};
    });

    const asked = line.slice(0, 2 * counted - 1), after = state.clone();
    for (const move of asked) after.play(move);
    const tail = after.winner === -1 ? solver.line(after) : [];
    for (const move of tail) after.play(move);
    if (after.winner !== me) return {drop: "the line does not reach the goal"};
    const full = [...asked, ...tail].map(original);
    return {
        proofs,
        line: full,
        forcedMoves: counted,
        fencesInSolution: turns.slice(0, counted).filter(t => t.fence).length,
        losingMoves,
        plies: value.plies,
        winIn: Math.ceil(value.plies / 2)
    };
}

function liveKeys() {
    const keys = new Map();
    for (const name of ["puzzles-multi", "puzzles-calc", "puzzles-middle", "puzzles"]) {
        for (const p of require(`../src/data/${name}.json`)) keys.set(positionKey(p), `${name}:${p.id}`);
    }
    return keys;
}

// Named by hand from each rebuilt line.
const IDEAS = {
    "Draw their fence, then yours": ["5x5f3-h646:11", "5x5f2-h649:4", "5x5f3-h523:11", "5x5f3-h198:9", "5x5f2-h621:4",
        "6x5f2-h1450:7"],
    "Walk first, wall later": ["5x5f3-h522:5", "5x5f3-h760:5", "5x5f3-h644:10", "6x5f2-h1014:3", "5x6f2-h344:5"],
    "Two-fence trap": ["5x5f3-h2235:4", "5x5f3-h674:6", "5x6f2-h6:3", "5x5f3-h1990:5", "5x5f3-h630:5", "5x5f3-h907:8",
        "5x5f3-h901:5"],
    "Set up the jump": ["5x5f3-h566:10", "6x5f2-h202:7", "5x5f3-h2499:7"],
    "Quiet wall first": ["5x5f3-h2251:4"]
};

// Proven, but the same puzzle as a kept one, so only the kept one is written.
const REPEATS = [
    "solved-5x6f2-h597:5",   // the second move of solved-5x6f2-h6:3
    "solved-5x5f3-h522:5",   // same solver moves as h198:9, whose defender uses a fence
    "solved-5x5f3-h760:5",   // same solver moves as h198:9
    "solved-5x5f2-h621:4",   // same solver moves as h649:4
    "solved-5x5f3-h907:8",   // same solver moves as h630:5
    "solved-5x5f3-h646:11"   // ends like h523:11: same squares, same va3, same tail (Opus check, 12/8)
];

function write(input, report) {
    const {gradeWithAppBots} = require("./puzzle-uniqueness.js");
    const candidates = new Map(JSON.parse(fs.readFileSync(input, "utf8")).map(p => [p.id, p]));
    const out = [];
    for (const row of JSON.parse(fs.readFileSync(report, "utf8"))) {
        if (row.drop || REPEATS.includes(row.id) || !row.proofs.every(x => x.ok)) continue;
        if (candidates.get(row.id).position.left.includes(0)) continue;
        const old = candidates.get(row.id);
        const idea = Object.keys(IDEAS).find(name => IDEAS[name].includes(row.id.replace("solved-", "")));
        if (!idea) throw new Error("no idea name: " + row.id);
        const {id, board, source, side, move, position} = old;
        const puzzle = {id, board, source, side, move, line: row.line, forcedMoves: row.forcedMoves,
            fencesInSolution: row.fencesInSolution, losingMoves: row.losingMoves, plies: row.plies, winIn: row.winIn,
            verification: "proven", position};
        const {tier, botLevel, difficulty, levels, expertMoveMs} = gradeWithAppBots(puzzle);
        out.push({...puzzle, tier, botLevel, difficulty, levels, ...(expertMoveMs ? {expertMoveMs} : {}), idea});
        console.log(id, tier, botLevel, row.forcedMoves, idea);
    }
    fs.writeFileSync(path.resolve(__dirname, "../src/data/puzzles-hard.json"),
        "[\n" + out.map(p => JSON.stringify(p)).join(",\n") + "\n]\n");
    console.log("wrote", out.length);
}

if (require.main === module && process.argv[2] === "--write") {
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (error) { /* ignore */ }
    write(...process.argv.slice(3));
} else if (require.main === module) {
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (error) { /* ignore */ }
    const [input, report] = process.argv.slice(2);
    const live = liveKeys(), seen = new Map(), rows = [];
    for (const puzzle of JSON.parse(fs.readFileSync(input, "utf8"))) {
        if (puzzle.verification !== "proven") continue;
        const p = puzzle.position, key = positionKey(puzzle);
        let row;
        if (!p.left[0] || !p.left[1]) row = {drop: "a side holds no fence"};   // RULES.md, Tactics
        else if (p.fences.length + p.fixed.length + p.left[0] + p.left[1] > 20) row = {drop: "more than 20 fences"};
        else if (live.has(key)) row = {drop: "same position as " + live.get(key)};
        else if (seen.has(key)) row = {drop: "mirror of " + seen.get(key)};
        else row = rebuild(puzzle);
        seen.set(key, puzzle.id);
        rows.push({id: puzzle.id, ...row});
        console.log(JSON.stringify({id: puzzle.id, drop: row.drop, forced: row.forcedMoves, was: puzzle.forcedMoves,
            proofs: row.proofs?.map(x => `${x.ok ? "y" : "N"}${x.ms}${x.draws ? "d" + x.draws : ""}`).join(" ")}));
        fs.writeFileSync(report, JSON.stringify(rows));
    }
}

module.exports = {rebuild, positionKey, solverKey};
