"use strict";

// Second opinion on exact-solver puzzles, sharing no code with Solver.cs: the app's own move generator, legality
// check and race table, with a plain backward pass for the positions that still hold fences.
//   node harness/exact9/verify.js puzzles.json [index step]
// For every counted solver turn: exactly one legal move keeps a forced win, and it is the stored move.
// At least two counted turns need thought (a fence, or a pawn move that does not shorten the solver's road), the
// counted part ends on such a turn, and placed plus held fences never exceed the 20 in a real game.
// For the whole line: every reply follows src/js/best-line.js (never a longer own road while another move exists,
// then holds out longest, then its tie-breaks), every solver move wins fastest, and puzzle.plies is best play's
// length from the start (the shown line may be shorter, because the loser does not step back to stall).
// When the defender holds a fence: puzzle.trap is a wrong move after which every pawn reply still leaves the solver
// winning and the stored fence makes the solver lose.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const root = path.resolve(__dirname, "../..");
const Any = require(path.join(root, "src/js/engine-any.js"));
const Tactics = require(path.join(root, "src/js/tactics.js"));
const {raceTable} = require(path.join(root, "src/js/prover.js"));
const {Game} = require(path.join(root, "harness/map-start.js")).loadReferee(path.join(root, "src/js"));

const sameMove = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let memo = new Map();
const key = s => s.fences.map(f => f === 2 ? 1 : 0).join("") + s.wallsLeft[0] + "," + s.wallsLeft[1];

// val[(p0 * 81 + p1) * 2 + side]: 1 the side to move wins, -1 it loses, 0 neither can force it.
// dist: plies to the end with best play, for the positions that are won or lost.
function solve(state) {
    const k = key(state);
    let table = memo.get(k);
    if (table) return table;
    if (!state.wallsLeft[0] && !state.wallsLeft[1]) {
        const {val, dist} = raceTable(state);
        table = {val, dist};
        memo.set(k, table);
        return table;
    }
    const s = state.clone();
    s.winner = -1;
    const n = 81 * 81 * 2;
    const val = new Int8Array(n), dist = new Uint16Array(n).fill(999);
    const extWin = new Uint8Array(n), extOpen = new Uint8Array(n), extCount = new Uint16Array(n);
    const extMin = new Uint16Array(n).fill(999), extMax = new Uint16Array(n);
    // Fence moves go to layouts one fence deeper, which are solved first.
    for (const side of [0, 1]) {
        if (!s.wallsLeft[side]) continue;
        for (let id = 0; id < s.fences.length; id++) {
            if (s.fences[id]) continue;
            const c = s.clone();
            c.turn = side;
            c.play(c.H0 + id);
            const child = solve(c);
            const reach = [c.distanceMap(0), c.distanceMap(1)];
            for (let p0 = 0; p0 < 81; p0++) {
                if (reach[0][p0] >= 32767) continue;
                for (let p1 = 0; p1 < 81; p1++) {
                    if (reach[1][p1] >= 32767) continue;
                    const i = (p0 * 81 + p1) * 2 + side, j = (p0 * 81 + p1) * 2 + (side ^ 1), v = child.val[j];
                    extCount[i]++;
                    if (v === -1) {
                        extWin[i] = 1;
                        extMin[i] = Math.min(extMin[i], child.dist[j]);
                    } else if (v !== 1) extOpen[i] = 1;
                    else extMax[i] = Math.max(extMax[i], child.dist[j]);
                }
            }
        }
    }
    const kids = new Array(n), buf = new Int16Array(8), live = [];
    for (let p0 = 0; p0 < 81; p0++) for (let p1 = 0; p1 < 81; p1++) for (let t = 0; t < 2; t++) {
        const i = (p0 * 81 + p1) * 2 + t;
        if (p0 === p1 || s.isGoal(0, p0) || s.isGoal(1, p1)) continue;
        s.pos[0] = p0; s.pos[1] = p1; s.turn = t;
        const count = s.pawnMoves(buf);
        if (!count && !extCount[i]) continue;
        const list = [];
        let goal = false;
        for (let m = 0; m < count; m++) {
            if (s.isGoal(t, buf[m])) goal = true;
            else list.push(t === 0 ? (buf[m] * 81 + p1) * 2 + 1 : (p0 * 81 + buf[m]) * 2);
        }
        kids[i] = list;
        if (goal) { val[i] = 1; dist[i] = 1; live.push(i); continue; }
        if (extWin[i]) { val[i] = 1; live.push(i); continue; }
        live.push(i);
    }
    for (let changed = true; changed;) {
        changed = false;
        for (const i of live) {
            if (val[i]) continue;
            let won = false, allWin = !extOpen[i];
            for (const j of kids[i]) {
                if (val[j] === -1) { won = true; break; }
                if (val[j] !== 1) allWin = false;
            }
            if (won) { val[i] = 1; changed = true; }
            else if (allWin) { val[i] = -1; changed = true; }
        }
    }
    // Shorten the distances until none changes: the winner takes the quickest loss for the other side, the loser the
    // slowest win.
    for (let changed = true; changed;) {
        changed = false;
        for (const i of live) {
            if (!val[i] || dist[i] === 1) continue;
            let best;
            if (val[i] === 1) {
                best = extMin[i];
                for (const j of kids[i]) if (val[j] === -1) best = Math.min(best, dist[j]);
            } else {
                best = extMax[i];
                for (const j of kids[i]) best = Math.max(best, dist[j]);
            }
            if (best < 998 && best + 1 < dist[i]) { dist[i] = best + 1; changed = true; }
        }
    }
    table = {val, dist};
    memo.set(k, table);
    return table;
}

function legal(s) {
    const out = [], buf = new Int16Array(8), n = s.pawnMoves(buf);
    for (let i = 0; i < n; i++) out.push(buf[i]);
    if (s.wallsLeft[s.toMove]) for (let id = 0; id < s.fences.length; id++) {
        if (s.canPlay(s.H0 + id)) out.push(s.H0 + id);
    }
    return out;
}

const at = s => (s.pos[0] * 81 + s.pos[1]) * 2 + s.toMove;
const after = (state, move) => { const c = state.clone(); c.play(move); return c; };
const value = state => solve(state).val[at(state)];
const plies = state => solve(state).dist[at(state)];

function winners(state) {
    return legal(state).filter(move => move < state.H0 && state.isGoal(state.toMove, move) ||
        value(after(state, move)) === -1);
}

// A move needs thought when it is a fence, or a pawn move that does not shorten the solver's road.
const needsThought = (state, move) => move >= state.H0 || after(state, move).dist(state.toMove) >= state.dist(state.toMove);

// The stored fence trap, checked with this file's own solver.
function checkTrap(puzzle, start) {
    const trap = puzzle.trap;
    if (!trap) return "the defender holds a fence but there is no trap";
    if (!start.wallsLeft[start.toMove]) return "the solver holds no fence";
    const state = start.clone();
    const code = (s, move) => legal(s).find(m => sameMove(Any.toOriginalMove(m, 9, 9), move));
    for (const stored of puzzle.line.slice(0, 2 * (trap.turn - 1))) state.play(code(state, stored));
    const wrong = code(state, trap.move);
    if (wrong === undefined) return "trap move is illegal";
    if (winners(state).includes(wrong)) return "trap move wins";
    const tried = after(state, wrong), me = tried.toMove;
    const fence = code(tried, trap.reply);
    if (fence === undefined || fence < tried.H0) return "trap reply is not a legal fence";
    for (const m of legal(tried)) {
        if (m >= tried.H0) continue;
        if (tried.isGoal(me, m) || value(after(tried, m)) !== 1) return "a pawn reply punishes the trap move too";
    }
    if (value(after(tried, fence)) !== -1) return "the fence reply does not punish the trap move";
    return null;
}

// Returns null when the puzzle holds, else what is wrong with it.
// fresh: false keeps the solved tables, when build.js has just solved this same position with them.
function check(puzzle, fresh = true) {
    if (fresh) memo = new Map();
    const game = Tactics.restore(puzzle, Game);
    const start = Any.State.fromOriginal(game), side = start.toMove;
    if (value(start) !== 1) return "start position is not won";
    const length = plies(start);
    if (puzzle.plies !== length) return `plies says ${puzzle.plies}, best play takes ${length}`;
    const counted = puzzle.forcedMoves;
    if (counted < 2 || counted > 5) return `forced moves: ${counted}`;
    const p = puzzle.position;
    if (p.fences.length + p.left[0] + p.left[1] > 20) return "more than 20 fences in the game";
    let used = 0;
    const thought = [];
    for (let ply = 0; ply < puzzle.line.length; ply++) {
        const state = Any.State.fromOriginal(game), turn = ply / 2 + 1 | 0;
        const stored = puzzle.line[ply];
        const move = legal(state).find(m => sameMove(Any.toOriginalMove(m, 9, 9), stored));
        if (move === undefined) return `ply ${ply + 1}: illegal`;
        if (state.toMove === side) {
            if (ply / 2 < puzzle.forcedMoves) {
                const wins = winners(state);
                if (wins.length !== 1) return `move ${turn}: ${wins.length} winning moves`;
                if (wins[0] !== move) return `move ${turn}: stored move is not it`;
                if (move >= state.H0) used++;
                thought.push(needsThought(state, move));
            } else if (!(move < state.H0 && state.isGoal(side, move))) {
                const next = after(state, move);
                if (value(next) !== -1 || plies(next) !== plies(state) - 1) return `move ${turn}: not the quickest win`;
            }
        } else {
            const here = state.dist(state.toMove), all = legal(state);
            const onward = all.filter(m => after(state, m).dist(state.toMove) <= here);
            const replies = (onward.length ? onward : all).map(m => ({m, plies: plies(after(state, m))}));
            const most = Math.max(...replies.map(r => r.plies));
            const longest = replies.filter(r => r.plies === most);
            if (!longest.some(r => r.m === move)) return `reply ${turn}: does not hold out longest`;
            // src/js/best-line.js's tie-breaks: path count, fewest fastest answers, fewest winning answers, a step.
            const me = state.toMove;
            const rank = ({m}) => {
                const next = after(state, m), wins = winners(next);
                const fastest = wins.filter(w => w < next.H0 && next.isGoal(next.toMove, w) ?
                    most === 1 : plies(after(next, w)) + 1 === most).length;
                return [next.dist(me ^ 1) - next.dist(me), -fastest, -wins.length, Number(m < state.H0)];
            };
            const beats = (x, y) => { const i = x.findIndex((n, k) => n !== y[k]); return i >= 0 && x[i] > y[i]; };
            const chosen = rank(longest.find(r => r.m === move));
            if (longest.length > 1 && longest.some(r => beats(rank(r), chosen))) {
                return `reply ${turn}: best-line prefers an equally long reply`;
            }
        }
        if (!game.doMove(stored, true)) return `ply ${ply + 1}: referee refuses`;
    }
    if (game.winner?.index !== side) return "line does not reach the goal";
    if (used !== puzzle.fencesInSolution) return `fences in solution: ${used}`;
    const theirs = p.left[side ^ 1];
    if (!theirs && used < 1) return "no fence in the solution";
    if (theirs) {
        const error = checkTrap(puzzle, start);
        if (error) return error;
    }
    const needed = thought.filter(Boolean).length;
    if (needed < 2 || needed !== puzzle.thoughtMoves) return `moves that need thought: ${needed}`;
    if (!thought[counted - 1]) return "the counted line ends on a plain step";
    return null;
}

if (require.main === module) {
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (error) { /* ignore */ }
    const [file, index = "0", step = "1"] = process.argv.slice(2);
    const list = JSON.parse(fs.readFileSync(file, "utf8"));
    for (let i = +index; i < list.length; i += +step) {
        const started = Date.now(), error = check(list[i]);
        console.log(JSON.stringify({id: list[i].id, ok: !error, error, s: Math.round((Date.now() - started) / 1000)}));
    }
}

module.exports = {check, solve, winners, reset: () => { memo = new Map(); }};
