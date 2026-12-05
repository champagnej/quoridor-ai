const L = require("./t-lib.js");
const [id, plies, kArg = "16"] = process.argv.slice(2), K = +kArg;
const g = L.loadId(id);
for (const ply of plies.split(",").map(Number)) {
    const s = L.B.state(g.positions[ply]);
    const out = [];
    for (const [who, p] of [["bot", g.bot], ["him", g.human]]) {
        const r = L.greedy(s, p, Math.min(K, s.wallsLeft[p ^ 1]));
        const t = L.two(s, p);
        out.push(`${who} d${r.U[0]} U[${r.U.slice(1).join(",")}] net3=${L.net(r, 3)} netAll=${L.net(r, 99)} two=${t.dist}${t.x != null ? "(" + L.fname(s, t.x) + (t.afterX > r.U[0] ? "" : "*") + "," + L.fname(s, t.y) + ")" : ""} first=${r.ids.slice(0, 4).map(i => L.fname(s, i)).join(",")}`);
    }
    const m = g.record.moves[ply];
    console.log(`pos ${ply} (${s.toMove === g.bot ? "bot" : "him"} to move${m ? ", played " + L.B.A.notation(m.move, g.rows) : ""}):\n   ${out.join("\n   ")}`);
}
