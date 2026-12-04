"use strict";
// Print the board of a saved game at given plies (advisor scratch, Fable 5.2, 2026-12-04).
//   node harness/advisor/show.js <game.json> [ply ...]
const path = require("path");
const A = require("../../src/js/analysis.js");
const Any = require("../../src/js/engine-any.js");
const {Game} = require("../map-start.js").loadReferee(path.join(__dirname, "../../src/js"));
const record = require(path.resolve(process.argv[2]));
const positions = A.replay(record, Game);
const rows = positions[0].size, cols = positions[0].width;
function draw(s, barriers) {
    const out = [];
    for (let r = 0; r < rows; r++) {
        let line = String(rows - r).padStart(2) + " ", under = "   ";
        for (let c = 0; c < cols; c++) {
            const cell = r * cols + c;
            const ch = barriers.has(cell) ? "#" : s.pos[0] === cell ? "0" : s.pos[1] === cell ? "1" : s.isGoal(0, cell) ? "a" : s.isGoal(1, cell) ? "b" : ".";
            line += ch + (c < cols - 1 ? (s.open[cell] & 8 ? " " : "|") : "");
            under += (r < rows - 1 ? (s.open[cell] & 2 ? " " : "-") : " ") + " ";
        }
        out.push(line); if (r < rows - 1) out.push(under);
    }
    out.push("   " + "abcdefghij".slice(0, cols).split("").join(" "));
    return out.join("\n");
}
const barriers = new Set((record.map.map.barriers || []).map(([r, c]) => r * cols + c));
const plies = process.argv.slice(3).map(Number);
console.log("moves:", record.moves.map((m, i) => i + 1 + "." + (m.by[0]) + A.notation(m.move, rows)).join(" "));
for (const ply of plies) {
    const s = Any.State.fromOriginal(positions[ply]);
    const free = []; for (let i = 0; i < s.fences.length; i++) if (!s.fences[i]) free.push(A.notation(Any.toOriginalMove(s.H0 + i, rows, cols), rows));
    console.log(`\nply ${ply}: to move ${s.toMove} (pawn0 dist ${s.dist(0)}, pawn1 dist ${s.dist(1)}), walls ${[...s.wallsLeft]}, free slots ${free.length}: ${free.join(" ")}`);
    console.log(draw(s, barriers));
}
