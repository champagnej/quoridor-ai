"use strict";
// Prototype of the cheap method (advisor scratch, Fable 5.2, 2026-12-04): the pawn race table with one extra
// number, the waiting game's Grundy value g. State = (pawn 0 cell, pawn 1 cell, side to move, g).
// Moves = every pawn move (jumps included) on the fixed board, or a harmless fence, which lowers g to any h < g.
// Solved for every state at once by sweeping until nothing changes. Assumes no fence can change a route.
//   node harness/advisor/nimrace.js <game.json> <fromPly> <toPly>
const path = require("path");
const A = require("../../src/js/analysis.js");
const Any = require("../../src/js/engine-any.js");
const {Game} = require("../map-start.js").loadReferee(path.join(__dirname, "../../src/js"));
const {waiting} = require("./kayles.js");
const G = 8;

function table(s0) {
    const s = s0.clone(), cells = s.shape.cells, N = cells * cells * 2 * G;
    const val = new Int8Array(N);                    // +1 win for the side to move, -1 loss, 0 open
    const at = (p0, p1, t, g) => ((p0 * cells + p1) * 2 + t) * G + g;
    const buf = new Int16Array(8);
    for (let changed = true, sweeps = 0; changed; sweeps++) {
        changed = false;
        for (let p0 = 0; p0 < cells; p0++) for (let p1 = 0; p1 < cells; p1++) {
            if (p0 === p1 || !s.open[p0] || !s.open[p1] || s.isGoal(0, p0) || s.isGoal(1, p1)) continue;
            for (let t = 0; t < 2; t++) {
                s.pos[0] = p0; s.pos[1] = p1; s.turn = t;
                const n = s.pawnMoves(buf);
                for (let g = 0; g < G; g++) {
                    const i = at(p0, p1, t, g);
                    if (val[i]) continue;
                    let win = false, open = false;
                    for (let k = 0; k < n && !win; k++) {
                        const to = buf[k];
                        if (s.isGoal(t, to)) { win = true; break; }
                        const v = val[t === 0 ? at(to, p1, 1, g) : at(p0, to, 0, g)];
                        if (v === -1) win = true; else if (v === 0) open = true;
                    }
                    for (let h = 0; h < g && !win; h++) {
                        const v = val[at(p0, p1, t ^ 1, h)];
                        if (v === -1) win = true; else if (v === 0) open = true;
                    }
                    if (win) { val[i] = 1; changed = true; }
                    else if (!open) { val[i] = -1; changed = true; }
                }
            }
        }
    }
    return {val, at};
}
module.exports = {table};
if (require.main === module) {
    const [file, from, to = from] = process.argv.slice(2);
    const record = require(path.resolve(file)), positions = A.replay(record, Game);
    const rows = positions[0].size, cols = positions[0].width;
    const cell = c => "abcdefghij"[c % cols] + (rows - Math.floor(c / cols));
    for (let ply = +from; ply <= +to; ply++) {
        const s = Any.State.fromOriginal(positions[ply]);
        if (s.winner !== -1) break;
        const t0 = Date.now(), w = waiting(s), {val, at} = table(s), t = s.toMove, g = Math.min(w.value, G - 1);
        const v = val[at(s.pos[0], s.pos[1], t, g)];
        // Which moves win in the model.
        const wins = [], buf = new Int16Array(8), n = s.pawnMoves(buf);
        for (let k = 0; k < n; k++) {
            const to_ = buf[k];
            if (s.isGoal(t, to_) || val[t === 0 ? at(to_, s.pos[1], 1, g) : at(s.pos[0], to_, 0, g)] === -1) wins.push(cell(to_));
        }
        const fenceTargets = [];
        for (let h = 0; h < g; h++) if (val[at(s.pos[0], s.pos[1], t ^ 1, h)] === -1) fenceTargets.push(h);
        const fences = w.moves.filter(m => fenceTargets.includes(m.value)).map(m => A.notation(Any.toOriginalMove(s.H0 + m.id, rows, cols), rows));
        // Per g: who wins this pawn placement, to show how much the waiting game matters here.
        const row = Array.from({length: G}, (_, x) => "LoW"[val[at(s.pos[0], s.pos[1], t, x)] + 1]).join("");
        const mover = positions[ply].pawnOfTurn.isHumanPlayer ? "he " : "bot";
        const played = record.moves[ply] ? A.notation(record.moves[ply].move, rows) : "-";
        console.log(`ply ${ply}: ${mover} to move, pawns ${cell(s.pos[0])}/${cell(s.pos[1])} dist ${s.dist(0)}/${s.dist(1)}, g=${w.value}: ${v === 1 ? "WINS" : v === -1 ? "LOSES" : "open"} ` +
            `(by g 0..7: ${row}); played ${played}; winning: ${[...wins, ...fences].join(" ") || "none"}${w.changes.length ? " [route-changing fences exist: model not valid]" : ""} ${Date.now() - t0} ms`);
    }
}
