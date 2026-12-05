"use strict";
// Print an annotated game's board after a given ply, with both routes, regions and seal costs.
//   node harness/advisor/report/board-at.js <game dir> <game name> <ply> [toPly]   e.g. log/annotate/v51 g19 10 12
// Pawn 0 = Blue = "0" on the board, pawn 1 = Orange = "1". Goal squares are "*". Row 11 is the top, column a the left.
// "-" under a square = a horizontal fence below it; "|" after a square = a vertical fence on its right.
const path = require("path"), L = require("../t-lib.js"), {B} = L;
const [gdir, game, a, b] = process.argv.slice(2);
const G = require(path.resolve(gdir, game + ".json"));
const rec = G.id.startsWith("@") ? B.load(path.resolve(G.id.slice(1))) : L.loadId(G.id);
const s = B.state(G.id.startsWith("@") ? rec.positions.at(-1) : rec.positions[0]);
const from = Number(a), to = Number(b ?? a);
for (let i = 0; i < to; i++) {
    s.play(B.parse(s, G.plies[i].move));
    if (i + 1 >= from) {
        const p = G.plies[i];
        console.log(`\nafter ply ${i + 1}: ${p.mover ? "Orange" : "Blue"} played ${p.move} (read ${p.read}%)`);
        console.log(B.draw(s));
        console.log(`Blue: route ${s.dist(0)}, region ${s.regionSize(0)}, seal cost ${s.sealCost(0)}, fences left ${s.wallsLeft[0]} | Orange: route ${s.dist(1)}, region ${s.regionSize(1)}, seal cost ${s.sealCost(1)}, fences left ${s.wallsLeft[1]}`);
    }
}
