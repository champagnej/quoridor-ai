// What the engine's attackability(true) says about each side's route at given plies: cuts, steps, open bands.
//   node harness/advisor/t-att.js <game id> <plies>
const L = require("./t-lib.js"), {openCount} = require("./t-open.js");
const [id, plies] = process.argv.slice(2), g = L.loadId(id);
for (const ply of plies.split(",").map(Number)) {
    const s = L.B.state(g.positions[ply]), a = s.attackability(true), n = openCount(s), m = g.record.moves[ply - 1];
    const f = p => `route ${s.dist(p)}, cuts ${a[p].count}, steps ${a[p].steps}, biggest ${a[p].biggest}, setups ${a[p].setups.toFixed(1)}, open bands ${Math.round(a[p].openness * s.dist(p))}, side exits ${n[p]}`;
    console.log(`${id} pos ${ply}${m ? " after " + L.B.A.notation(m.move, g.rows) : ""}\n   bot: ${f(g.bot)}\n   him: ${f(g.human)}`);
}
