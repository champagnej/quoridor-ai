// Is the played fence in the search's candidate list (wallCandidates with pruning, as on boards over 81 cells)?
const L = require("./t-lib.js");
for (const spec of process.argv.slice(2)) {
    const [id, plies, extra = ""] = spec.split(":"), g = L.loadId(id);
    for (const ply of plies.split(",").map(Number)) {
        const s = L.B.state(g.positions[ply]);
        const kept = new Set(s.wallCandidates(true).map(i => L.fname(s, i))), all = s.fences.filter(f => !f).length;
        const m = g.record.moves[ply], n = m ? L.B.A.notation(m.move, g.rows) : "";
        const names = [n, ...extra.split("+").filter(Boolean)].filter(x => /^[hv]/.test(x));
        console.log(`${id} pos ${ply} (${s.toMove === g.bot ? "bot" : "him"}): ${kept.size} of ${all} free fences kept | ${names.map(x => x + (kept.has(x) ? " kept" : " PRUNED")).join(", ")}`);
    }
}
