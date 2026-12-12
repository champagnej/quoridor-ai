"use strict";
// Shared by the small-board puzzle scripts: a solver candidate as a puzzle, and the app's modules.
const path = require("node:path");
const os = require("node:os");
const dir = path.resolve(__dirname, "../../src/js");
const Any = require(path.join(dir, "engine-any.js"));
const Tactics = require(path.join(dir, "tactics.js"));
const {BestLine} = require(path.join(dir, "best-line.js"));
const {Game} = require("../map-start.js").loadReferee(dir);

function lowPriority() {
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (error) { /* ignore */ }
}

// engine-any fence id -> ["h" | "v", row, col]
function fenceOf(id, rows, cols) {
    const slots = (rows - 1) * (cols - 1), s = id % slots;
    return [id < slots ? "h" : "v", Math.floor(s / (cols - 1)), s % (cols - 1)];
}

// A solver candidate (harness/small/Solver.cs output) as the app's puzzle position.
function toPuzzle(c) {
    const {rows, cols} = c;
    const cell = n => [Math.floor(n / cols), n % cols];
    const goals = row => Array.from({length: cols}, (_, col) => [row, col]);
    // A plausible move number: both pawns' ground covered plus the fences down, with the solver's parity.
    const base = c.fences.length + (rows - 1 - Math.floor(c.p0 / cols)) + Math.floor(c.p1 / cols);
    const turn = base % 2 === c.t ? base : base + 1;
    const moves = c.line.map(code => Any.toOriginalMove(code, rows, cols));
    return {
        id: `small-${c.frame}-${c.left.join("")}-${c.p0}-${c.p1}-${c.t}`,
        board: {rows, cols, map: `${rows} × ${cols}`},
        source: {game: c.frame, kind: "self-play board", pawnsAndFencesSet: true},
        side: c.t === 0 ? "White" : "Black",
        move: moves[0],
        line: moves,
        position: {bottom: cell(c.p0), top: cell(c.p1), goals: {bottom: goals(0), top: goals(rows - 1)}, barriers: [],
            fixed: [], fences: c.fences.map(id => fenceOf(id, rows, cols)), barrierFences: true, turn, extra: [0, 0],
            left: c.left, humanFirst: true}
    };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

module.exports = {Any, Tactics, BestLine, Game, lowPriority, fenceOf, toPuzzle, same};
