"use strict";
// Ranking test for his forced-walk idea: in each of his decisive positions, rank ALL legal moves of his by
// "race with tempo" (forced2.js). Where does his actual move land?  node harness/advisor/forced-rank.js <surprise file>
const fs = require("fs"), L = require("./t-lib.js"), {B} = L;
process.argv[3] = process.argv[3] || "30";
const src = fs.readFileSync(require.resolve("./forced2.js"), "utf8");
const forced = new Function("L", "B", "cap", src.slice(src.indexOf("function bestPair"), src.indexOf("const lines")) + "return forced;")(L, B, 30);
const lines = fs.readFileSync(process.argv[2], "utf8").split("\n").filter(l => / his ply \d+ /.test(l));
const ranks = [];
for (const line of lines) {
    const [, id, ply, mine, pick] = line.match(/^(\w+) his ply (\d+) (\S+):.*expects (\S+)\)/);
    const g = L.loadId(id), s0 = B.state(g.positions[Number(ply) - 1]), me = s0.toMove, bot = me ^ 1;
    const rows = [];
    for (let m = 0; m < s0.numMoves; m++) {
        if (!s0.canPlay(m)) continue;
        const s = s0.clone(); s.play(m);
        if (s.winner !== -1) continue;
        const race = (s.dist(bot) + forced(s, bot).net) - (s.dist(me) + forced(s, me).net);
        rows.push({n: B.name(s0, m), race});
    }
    rows.sort((a, b) => b.race - a.race);
    const r = rows.find(x => x.n === mine), e = rows.find(x => x.n === pick);
    const rank = 1 + rows.filter(x => x.race > r.race).length;
    ranks.push(rank / rows.length);
    console.log(`${id} ply ${ply}: his ${mine} race ${r.race} rank ${rank} of ${rows.length}; bot expected ${pick} rank ${1 + rows.filter(x => x.race > e.race).length}; top: ${rows.slice(0, 4).map(x => x.n + ":" + x.race).join(" ")}`);
}
ranks.sort((a, b) => a - b);
console.log(`his move's rank as a fraction of legal moves: median ${ranks[ranks.length >> 1].toFixed(2)}, in the top 10% ${ranks.filter(x => x <= 0.1).length} of ${ranks.length}`);
