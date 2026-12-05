"use strict";
// Adds region size and seal cost for both sides, before the game and after every move, to an annotated game
// (harness/advisor/annotate-game.js output). The report shows them next to each move.
//   node harness/advisor/report/add-terr.js <game id or @record.json> <annotated.json>
// The start is rebuilt the same way annotate-game.js builds it, then the moves are replayed by name.
const fs = require("fs"), path = require("path");
const L = require("../t-lib.js"), {B} = L;
const [id, file] = process.argv.slice(2);
const g = id.startsWith("@") ? B.load(path.resolve(id.slice(1))) : L.loadId(id);
const s = B.state(id.startsWith("@") ? g.positions.at(-1) : g.positions[0]);
const G = JSON.parse(fs.readFileSync(file, "utf8"));
const terr = st => ({region: [st.regionSize(0), st.regionSize(1)], seal: [st.sealCost(0), st.sealCost(1)]});
G.start.terr = terr(s);
for (const p of G.plies) {
    const m = B.parse(s, p.move);
    if (m < 0 || !s.canPlay(m)) throw new Error(`ply ${p.ply}: can't play ${p.move}`);
    s.play(m);
    const r = [s.dist(0), s.dist(1)];
    if (r[0] !== p.after.route[0] || r[1] !== p.after.route[1]) throw new Error(`ply ${p.ply}: routes ${r} vs ${p.after.route}`);
    p.terr = terr(s);
}
fs.writeFileSync(file, JSON.stringify(G, null, 1));
console.log(`${file}: ${G.plies.length} plies, last region ${G.plies.at(-1).terr.region}, seal ${G.plies.at(-1).terr.seal}`);
