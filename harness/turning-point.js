"use strict";
// Where a saved game turned (analysis.js turningPoints), with timing. His reference game is
// map-set/positions/11x5-lost-early.json (his words, 2026-12-04: "Treat this game as a test for future reference, it
// should be able to find out where i lost, or get very close to it, quickly"). Proven answer (docs/advisor-notes.md):
// seven turns from move 31 to 39, lost at move 39 (va11), where hc2 or vc3 kept the win.
//   node harness/turning-point.js <game.json>
const path = require("path");
const A = require("../src/js/analysis.js");
const {Game} = require("./map-start.js").loadReferee(path.join(__dirname, "../src/js"));
const record = require(path.resolve(process.argv[2])), positions = A.replay(record, Game), size = positions[0].size;
const t0 = Date.now();
const {humanWins, swings} = A.turningPoints(positions, record.moves);
console.log("exact plies:", humanWins.filter(v => v !== undefined).length + "/" + humanWins.length);
for (const s of swings) {
    console.log(`move ${s.ply} ${A.notation(s.move, size)} (${s.by === "human" ? "you" : "bot"}) turned it; ` +
        `kept it: ${s.wins.map(m => A.notation(m, size)).join(" ") || "nothing"}`);
}
console.log(((Date.now() - t0) / 1000).toFixed(1) + " s");
