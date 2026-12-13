"use strict";
/*
 * Turns Solver.cs candidates into proven puzzles.
 *
 *   node harness/small/build.js screen proven.jsonl seconds candidates.jsonl [...]
 *       Round robin over line shapes, best first. Drops copies (same position, same asked moves, or a similarity
 *       score of NEAR or more against a live or already kept puzzle), drops positions where Novice, Average and Good
 *       all find the first move, then proves the rest with the app's best-line.js (through fast-line.js).
 *       Safe to rerun: it reads what proven.jsonl already holds.
 *   node harness/small/build.js show proven.jsonl [id ...]      boards and lines, for naming ideas
 *   node harness/small/build.js write proven.jsonl ideas.json   grades and writes src/data/puzzles-small-hard.json
 *       ideas.json: {"idea name": ["id", ...]}, at most 2 ids per idea. Ids not listed are left out.
 */
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const C = require("./common.js");
const {FastLine} = require("./fast-line.js");
const root = path.resolve(__dirname, "../..");
const {Bot} = require(path.join(root, "src/js/bot.js"));
const {positionKey, solverKey} = require("../redo-hard.js");
const Similarity = require("../similarity.js");

// Similarity at or above this is a near-copy. The scorer calls 0.95 "one puzzle"; this is much stricter. The two most
// alike of the 23 both-sides-hold-fences puzzles he liked (puzzles-hard.json and puzzles-multi.json) score 0.56.
const NEAR = 0.65;
const MAX_TURNS = 14;
const LEVELS = vm.compileFunction(fs.readFileSync(path.join(root, "src/js/worker.js"), "utf8") + "\nreturn LEVELS;",
    ["importScripts", "onmessage"])(() => {});
const BOTS = {Novice: 2500, Average: 7500, Good: 20000, Strong: 60000, Expert: "expert"};

const jsonl = file => fs.existsSync(file)
    ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line)) : [];

// Everything live but this builder's own output file, which it rewrites.
function livePuzzles() {
    return Similarity.livePuzzles(undefined,
        Similarity.LIVE.filter(file => file !== "puzzles-small-hard.json" && file !== "puzzles-small-search.json"));
}

function seeded(seed) {
    let x = (seed >>> 0) || 1;
    return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
}

function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return h >>> 0;
}

// How many of 5 seeds of an app bot level play every one of the first `moves` solver moves of the line.
function botSolves(puzzle, level, moves) {
    const game0 = C.Tactics.restore(puzzle, C.Game);
    let solved = 0;
    for (let seed = 1; seed <= 5; seed++) {
        const game = C.Game.clone(game0);
        const bot = new Bot({...LEVELS[BOTS[level]], rand: seeded(20261208 ^ Math.imul(seed, 0x9e3779b1) ^ hash(level))});
        let ok = true;
        for (let k = 0; k < moves && ok; k++) {
            const code = bot.chooseMove(C.Any.State.fromOriginal(game));
            ok = code >= 0 && C.same(C.Any.toOriginalMove(code, game.size, game.width), puzzle.line[2 * k]);
            if (!ok) break;
            game.doMove(puzzle.line[2 * k], true);
            if (game.winner === null && puzzle.line[2 * k + 1]) game.doMove(puzzle.line[2 * k + 1], true);
        }
        if (ok) solved++;
    }
    return solved;
}

// The first-move gate: stops at the first level that misses (3 of 5 seeds or more).
function firstMoveMiss(puzzle) {
    for (const level of ["Good", "Average", "Novice"]) if (botSolves(puzzle, level, 1) <= 2) return level;
    return null;
}

// The tempting wrong move that only a defender fence punishes: the most tempting one, at a given position.
function findTrap(solver, state) {
    const me = state.toMove, them = me ^ 1, mine = state.dist(me), theirs = state.dist(them);
    const lure = m => {
        if (m.move < state.H0) {
            const gain = mine - m.state.dist(me);
            return gain > 0 ? 2 + gain : 0;
        }
        const net = m.state.dist(them) - theirs - (m.state.dist(me) - mine);
        return net > 0 ? 1 + net : 0;
    };
    const wrong = solver.moveValues(state).filter(m => m.result === "loss" && lure(m) > 0)
        .sort((a, b) => lure(b) - lure(a) || a.move - b.move);
    for (const m of wrong) {
        const wins = solver.moveValues(m.state).filter(r => r.result === "win");
        if (!wins.length || wins.some(r => r.move < state.H0)) continue;
        const fence = wins.sort((a, b) => a.plies - b.plies || a.move - b.move)[0];
        return {move: m.move, reply: fence.move,
            kind: m.move >= state.H0 ? "greedy fence" : "step forward"};
    }
    return null;
}

// Replies by best-line.js, one winning move at each asked turn, then the rest of the game.
function prove(candidate) {
    const base = C.toPuzzle(candidate);
    const game = C.Tactics.restore(base, C.Game);
    const state = C.Any.State.fromOriginal(game);
    const me = state.toMove, solver = new FastLine();
    const value = solver.value(state);
    if (value.result !== "win") return {drop: "not a win"};
    const at = state.clone(), line = [], turns = [];
    let counted = 0, losingMoves = 0, draws = 0;
    for (let turn = 0; turn < MAX_TURNS && at.winner === -1; turn++) {
        const all = solver.moveValues(at), wins = all.filter(m => m.result === "win");
        if (wins.length !== 1) break;
        if (!turn) {
            losingMoves = all.filter(m => m.result === "loss").length;
            draws = all.filter(m => m.result === "draw").length;
        }
        const {move, state: next} = wins[0];
        turns.push({move});
        if (move >= at.H0 || next.winner === -1 && next.dist(me) >= at.dist(me)) counted = turn + 1;
        line.push(move);
        at.play(move);
        if (at.winner !== -1) break;
        const reply = solver.best(at);
        line.push(reply);
        at.play(reply);
    }
    if (!turns.length || turns[0].move !== candidate.line[0]) return {drop: "first move is not the only winner"};
    if (counted < 2) return {drop: "one solver move"};
    const trap = findTrap(solver, state);
    if (!trap) return {drop: "no fence trap"};

    const asked = line.slice(0, 2 * counted - 1), after = state.clone();
    for (const move of asked) after.play(move);
    const tail = after.winner === -1 ? solver.line(after) : [];
    for (const move of tail) after.play(move);
    if (after.winner !== me) return {drop: "the line does not reach the goal"};
    const original = move => C.Any.toOriginalMove(move, base.board.rows, base.board.cols);
    const full = [...asked, ...tail].map(original);
    const {id, board, source, side, position} = base;
    return {puzzle: {id, board, source, side, move: full[0], line: full, forcedMoves: counted,
        fencesInSolution: asked.filter((move, i) => i % 2 === 0 && move >= state.H0).length,
        losingMoves, ...(draws ? {drawingMoves: draws} : {}), plies: value.plies, winIn: Math.ceil(value.plies / 2),
        verification: "proven", position,
        trap: {turn: 1, move: original(trap.move), reply: original(trap.reply), kind: trap.kind}}};
}

// What a new puzzle must not repeat.
class Seen {
    constructor(kept = []) {
        this.positions = new Set();
        this.keys = new Set();
        this.items = [];
        for (const p of livePuzzles()) this.add(p);
        for (const p of kept) this.add(p);
    }

    add(p) {
        this.positions.add(positionKey(p));
        if (p.forcedMoves > 1) this.keys.add(solverKey(p));
        this.items.push(Similarity.describe(p));
    }

    // Why p is a copy, or null.
    copy(p) {
        if (this.positions.has(positionKey(p))) return "same position";
        if (this.keys.has(solverKey(p))) return "same asked moves";
        const item = Similarity.describe(p);
        const near = this.items.find(other => Similarity.compare(item, other).score >= NEAR);
        return near ? "near-copy by similarity" : null;
    }
}

// Line shapes taken in turn, each shape's best first, so one common pattern does not use up the time.
function order(candidates) {
    const groups = new Map();
    for (const c of candidates) {
        const key = c.sig;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(c);
    }
    const lists = [...groups.values()];
    for (const list of lists) list.sort((a, b) => b.score - a.score);
    lists.sort((a, b) => b[0].score - a[0].score);
    const out = [];
    for (let i = 0; lists.some(list => i < list.length); i++) {
        for (const list of lists) if (i < list.length) out.push(list[i]);
    }
    return out;
}

function screen(provenFile, seconds, files) {
    const deadline = Date.now() + seconds * 1000;
    const triedFile = provenFile + ".tried";
    const tried = new Set(fs.existsSync(triedFile) ? fs.readFileSync(triedFile, "utf8").split("\n") : []);
    const kept = jsonl(provenFile), seen = new Seen(kept.map(k => k.puzzle));
    // Shapes and layouts already used count against a candidate, so the kept set spreads out.
    const shapes = new Map(), frames = new Map();
    for (const k of kept) {
        shapes.set(k.sig, (shapes.get(k.sig) || 0) + 1);
        frames.set(k.frame, (frames.get(k.frame) || 0) + 1);
    }
    for (const c of order(files.flatMap(jsonl))) {
        if (Date.now() > deadline) break;
        const name = C.toPuzzle(c).id;
        if (tried.has(name) || (shapes.get(c.sig) || 0) >= 5 || (frames.get(c.frame) || 0) >= 2) continue;
        tried.add(name);
        fs.appendFileSync(triedFile, name + "\n");
        const drop = why => fs.appendFileSync(provenFile + ".cuts", `${why}\t${name}\n`);
        const draft = {...C.toPuzzle(c), forcedMoves: c.counted};
        let why = seen.copy(draft);
        if (why) { drop(why); continue; }
        const miss = firstMoveMiss(draft);
        if (!miss) { drop("Novice, Average and Good all find the first move"); continue; }
        const result = prove(c);
        if (result.drop) { drop(result.drop); continue; }
        why = seen.copy(result.puzzle);
        if (why) { drop(why); continue; }
        seen.add(result.puzzle);
        shapes.set(c.sig, (shapes.get(c.sig) || 0) + 1);
        frames.set(c.frame, (frames.get(c.frame) || 0) + 1);
        fs.appendFileSync(provenFile, JSON.stringify({sig: c.sig, frame: c.frame, score: c.score, miss,
            puzzle: result.puzzle}) + "\n");
    }
    console.log("kept", jsonl(provenFile).length, "tried", tried.size);
}

// "e2", "he3": the app's notation.
function notation(move, rows) {
    const [pawn, h, v] = move, file = c => "abcdefghijklmnopqrs"[c];
    if (pawn) return file(pawn[1]) + (rows - pawn[0]);
    const [r, c] = h || v;
    return (h ? "h" : "v") + file(c) + (rows - 1 - r);
}

// The board with the solver (S) heading up, and the opponent (O).
function picture(puzzle) {
    const p = C.Tactics.orient(puzzle), {rows, cols} = p.board, pos = p.position;
    const me = (pos.turn % 2 === 0) === !!pos.humanFirst;     // solver is the bottom side after orient
    const mine = me ? pos.bottom : pos.top, theirs = me ? pos.top : pos.bottom;
    const h = new Set(), v = new Set();
    for (const [type, r, c] of pos.fences) {
        if (type === "h") { h.add(`${r},${c}`); h.add(`${r},${c + 1}`); }
        else { v.add(`${r},${c}`); v.add(`${r + 1},${c}`); }
    }
    const out = [];
    for (let r = 0; r < rows; r++) {
        let row = `${rows - r} `;
        for (let c = 0; c < cols; c++) {
            row += mine[0] === r && mine[1] === c ? "S" : theirs[0] === r && theirs[1] === c ? "O" : ".";
            if (c < cols - 1) row += v.has(`${r},${c}`) ? "|" : " ";
        }
        out.push(row);
        if (r < rows - 1) {
            let under = "  ";
            for (let c = 0; c < cols; c++) under += (h.has(`${r},${c}`) ? "-" : " ") + " ";
            out.push(under);
        }
    }
    out.push("  " + "abcdefg".slice(0, cols).split("").join(" "));
    return {shown: p, text: out.join("\n")};
}

function describe(entry) {
    const {puzzle} = entry, {shown, text} = picture(puzzle);
    const rows = shown.board.rows;
    const asked = 2 * shown.forcedMoves - 1;
    const moves = shown.line.map((m, i) => notation(m, rows) + (i % 2 ? "" : i < asked ? "!" : "")).join(" ");
    const white = (puzzle.position.turn % 2) === 0;
    const left = puzzle.position.left;
    const item = Similarity.describe(puzzle);
    return `${puzzle.id}  ${rows}x${shown.board.cols}  fences held S${left[white ? 0 : 1]} O${left[white ? 1 : 0]}  ` +
        `asked ${puzzle.forcedMoves}  win in ${puzzle.winIn}  losing ${puzzle.losingMoves}  misses ${entry.miss}  sig ${entry.sig}\n` +
        `${text}\n  line: ${moves}\n  trap: ${notation(shown.trap.move, rows)} loses to ${notation(shown.trap.reply, rows)}\n` +
        `  tags: ${[...item.tags].join(", ")}`;
}

function write(provenFile, ideasFile) {
    const entries = new Map(jsonl(provenFile).map(e => [e.puzzle.id, e]));
    const ideas = JSON.parse(fs.readFileSync(ideasFile, "utf8"));
    const out = [];
    for (const [idea, ids] of Object.entries(ideas)) {
        if (ids.length > 2) throw new Error(`more than 2 puzzles for "${idea}"`);
        for (const id of ids) {
            const entry = entries.get(id);
            if (!entry) throw new Error("not proven: " + id);
            const puzzle = entry.puzzle;
            const names = Object.keys(BOTS), levels = {}, firstMove = {};
            for (const level of ["Novice", "Average", "Good"]) firstMove[level] = botSolves(puzzle, level, 1);
            // The weakest level that plays the whole asked line, counting only levels above the strongest one that
            // missed the first move: a weaker bot's lucky hit does not make a puzzle easy.
            const missed = Math.max(...["Novice", "Average", "Good"].map((level, i) => firstMove[level] <= 2 ? i : -1));
            if (missed < 0) { console.log("dropped, Novice to Good all find the first move:", id); continue; }
            let botLevel = "Expert+";
            for (const level of names.slice(missed + 1)) {
                levels[level] = botSolves(puzzle, level, puzzle.forcedMoves);
                if (levels[level] >= 3) { botLevel = level; break; }
            }
            const difficulty = {Average: 2, Good: 3, Strong: 4, Expert: 4, "Expert+": 5}[botLevel];
            const tier = ["", "Easy", "Medium", "Hard", "Hard", "Expert"][difficulty];
            // A guess, on the scale of tactics.js puzzleRating: longer asked lines and stronger bots missing it.
            const rating = Math.round((750 + 110 * Math.min(puzzle.forcedMoves, 6) + 170 * (difficulty - 1) +
                (puzzle.move[0] ? 0 : 40) + (/^[BAQ]/.test(entry.sig) ? 80 : 0)) / 10) * 10;
            out.push({...puzzle, tier, botLevel, difficulty, levels, firstMove, rating, idea});
            console.log(id, tier, botLevel, puzzle.forcedMoves, rating, idea);
        }
    }
    // Uniqueness against everything live and the rest of this set (harness/similarity.js).
    const {byId} = Similarity.analyse([...livePuzzles(), ...out]);
    for (const p of out) {
        const row = byId.get(p.id);
        p.uniqueness = +row.uniqueness.toFixed(2);
        p.nearest = {id: row.near[0].id, score: +row.near[0].score.toFixed(2)};
    }
    out.sort((a, b) => a.rating - b.rating || a.id.localeCompare(b.id));
    fs.writeFileSync(path.join(root, "src/data/puzzles-small-hard.json"),
        "[\n" + out.map(p => JSON.stringify(p)).join(",\n") + "\n]\n");
    console.log("wrote", out.length);
}

if (require.main === module) {
    C.lowPriority();
    const [command, file, ...rest] = process.argv.slice(2);
    if (command === "screen") screen(file, +rest[0], rest.slice(1));
    else if (command === "write") write(file, rest[0]);
    else if (command === "show") {
        for (const entry of jsonl(file)) if (!rest.length || rest.includes(entry.puzzle.id)) console.log(describe(entry) + "\n");
    } else console.log("usage: build.js screen|show|write ...");
}

module.exports = {NEAR, prove, findTrap, notation, livePuzzles, botSolves, firstMoveMiss, describe};
