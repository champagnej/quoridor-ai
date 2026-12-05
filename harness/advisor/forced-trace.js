"use strict";
// Trace his forced-walk idea through his games: after every ply, how far each side could be forced to walk and the
// race with tempo (route + what the other side's fences can still add net of their cost). Then: do his moves push
// the balance his way more than the bot's moves push it the bot's way?
//   node harness/advisor/forced-trace.js <ids> [cap]
const L = require("./t-lib.js"), {B} = L, {forced} = require("./forced-lib.js");
const [ids, capArg = "40"] = process.argv.slice(2), cap = Number(capArg);
const all = {him: [], bot: []};
for (const id of ids.split(",")) {
    const g = L.loadId(id), him = g.human, bot = g.bot, moves = g.record.moves;
    const look = s => {
        const fh = forced(s, him, cap), fb = forced(s, bot, cap);
        return {fh, fb, race: (fb.route + fb.net) - (fh.route + fh.net), walk: fb.walk - fh.walk};
    };
    let prev = look(B.state(g.positions[0]));
    const rows = [];
    console.log(`\n== ${id}: ${g.rows}x${g.cols}, him pawn ${him}, ${g.positions.length - 1} plies, fences ${B.state(g.positions[0]).wallsLeft.join("/")}`);
    for (let i = 1; i < g.positions.length; i++) {
        const s = B.state(g.positions[i]);
        if (s.winner !== -1) break;
        const mover = B.state(g.positions[i - 1]).toMove, who = mover === him ? "him" : "bot";
        const move = B.name(B.state(g.positions[i - 1]), (() => {
            // Find the move by diffing states: pawn or the new fence.
            const a = B.state(g.positions[i - 1]);
            if (a.pos[mover] !== s.pos[mover]) return s.pos[mover];
            const f = s.fences.findIndex((x, k) => x === 2 && a.fences[k] !== 2);
            return a.H0 + f;
        })());
        const now = look(s);
        // Change in the balance from the mover's side (positive = good for the mover).
        const sign = who === "him" ? 1 : -1;
        const dRace = sign * (now.race - prev.race), dWalk = sign * (now.walk - prev.walk);
        all[who].push({id, ply: i, move, dRace, dWalk, fence: /^[hv]/.test(move)});
        if (!process.env.QUIET || Math.abs(dRace) >= 10) console.log(`${String(i).padStart(3)} ${who.padEnd(3)} ${move.padEnd(5)} him: route ${now.fh.route} walk ${now.fh.walk} net ${now.fh.net} | bot: route ${now.fb.route} walk ${now.fb.walk} net ${now.fb.net} | race ${now.race} (${dRace >= 0 ? "+" : ""}${dRace} for mover)`);
        prev = now;
    }
}
const avg = (a, k) => (a.reduce((x, r) => x + r[k], 0) / Math.max(1, a.length)).toFixed(2);
for (const who of ["him", "bot"]) {
    const f = all[who].filter(r => r.fence), p = all[who].filter(r => !r.fence);
    console.log(`${who}: ${all[who].length} moves; fences ${f.length}: mean race change for the mover ${avg(f, "dRace")}, walk balance ${avg(f, "dWalk")}; ` +
        `pawn steps ${p.length}: race ${avg(p, "dRace")}; fences that HURT the mover's race: ${f.filter(r => r.dRace < 0).length}`);
}
