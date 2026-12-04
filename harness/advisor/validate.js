"use strict";
// Check the waiting-game values move by move against the exhaustive solver (advisor scratch, Fable 5.2, 2026-12-04).
// For every legal fence at a ply: Kayles says the mover wins with it iff the value after it is 0.
//   node harness/advisor/validate.js <game.json> <ply> [maxNodes] [bits]
const path = require("path");
const A = require("../../src/js/analysis.js");
const Any = require("../../src/js/engine-any.js");
const {Game} = require("../map-start.js").loadReferee(path.join(__dirname, "../../src/js"));
const {Solver, WIN, LOSS} = require("./exact.js");
const {waiting} = require("./kayles.js");
const [file, ply, maxNodes = 3e7, bits = 25] = process.argv.slice(2);
const record = require(path.resolve(file)), positions = A.replay(record, Game);
const rows = positions[0].size, cols = positions[0].width;
const s = Any.State.fromOriginal(positions[+ply]);
const w = waiting(s);
let agree = 0, total = 0;
const moves = w.moves.map(m => ({code: s.H0 + m.id, predicted: m.value === 0}));
const pawns = new Int16Array(8), count = s.pawnMoves(pawns);
for (let i = 0; i < count; i++) moves.push({code: pawns[i], predicted: false});      // a pawn step from the standoff should lose
for (const m of moves) {
    const child = s.clone(); child.play(m.code);
    const solver = new Solver(child, +bits); solver.maxNodes = +maxNodes; solver.order = true;
    const t0 = Date.now();
    let v; try { v = solver.solve(0); } catch (e) { v = -1; }
    const moverWins = v === LOSS, ok = v > 0 && moverWins === m.predicted;
    total++; if (ok) agree++;
    console.log(`${A.notation(Any.toOriginalMove(m.code, rows, cols), rows).padEnd(5)} exact: mover ${v === LOSS ? "wins " : v === WIN ? "loses" : "??   "}  waiting game: ${m.predicted ? "wins " : "loses"}  ${ok ? "agree" : "DIFFER"}  ${solver.nodes} nodes ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
console.log(`ply ${ply}: ${agree}/${total} moves agree`);
