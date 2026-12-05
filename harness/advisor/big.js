"use strict";
// Shared helpers for big-board advisor scripts (Fable 5.2, 2026-12-04): load a saved game, print boards.
const path = require("path");
const A = require("../../src/js/analysis.js");
const Any = require("../../src/js/engine-any.js");
const {Game} = require("../map-start.js").loadReferee(path.join(__dirname, "../../src/js"));
const LETTERS = "abcdefghijklmnopqrs";
function load(file) {
    const record = require(path.resolve(file));
    const positions = A.replay(record, Game);
    const rows = positions[0].size, cols = positions[0].width ?? rows;
    const bot = positions[0].board.pawns.findIndex(p => !p.isHumanPlayer);
    return {record, positions, rows, cols, bot, human: 1 - bot};
}
const state = game => Any.State.fromOriginal(game);
const name = (s, move) => A.notation(Any.toOriginalMove(move, s.shape.rows, s.shape.cols), s.shape.rows);
function parse(s, text) {
    // A fence is h or v plus a square ("hh2"). A pawn move on column h ("h11") is not (12/5 fix: the old test
    // read every 3-character h move as a fence).
    const kind = /^[hv][a-s]\d/.test(text) ? text[0] : "";
    const rest = kind ? text.slice(1) : text;
    const col = LETTERS.indexOf(rest[0]), row = s.shape.rows - Number(rest.slice(1));
    const at = [row, col];
    return Any.fromOriginalMove(kind === "h" ? [null, at, null] : kind === "v" ? [null, null, at] : [at, null, null], s.shape.rows, s.shape.cols);
}
function draw(s, marks = {}) {
    const {rows, cols} = s.shape, out = [];
    for (let r = 0; r < rows; r++) {
        let line = String(rows - r).padStart(2) + " ", under = "   ";
        for (let c = 0; c < cols; c++) {
            const cell = r * cols + c;
            const ch = marks[cell] || (s.pos[0] === cell ? "0" : s.pos[1] === cell ? "1" : s.isGoal(0, cell) || s.isGoal(1, cell) ? "*" : ".");
            line += ch + (c < cols - 1 ? (s.open[cell] & 8 ? " " : "|") : "");
            under += (r < rows - 1 ? (s.open[cell] & 2 ? " " : "-") : " ") + " ";
        }
        out.push(line); if (r < rows - 1) out.push(under);
    }
    out.push("   " + LETTERS.slice(0, cols).split("").join(" "));
    return out.join("\n");
}
module.exports = {A, Any, Game, load, state, name, parse, draw, LETTERS};
