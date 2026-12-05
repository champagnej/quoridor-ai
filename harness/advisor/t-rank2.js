// Same as rank.js but with the exact two-fence worst case (U2) instead of one fence.
const L = require("./t-lib.js");
const [id, ply, ...names] = process.argv.slice(2);
const g = L.loadId(id), s0 = L.B.state(g.positions[+ply]), me = s0.toMove, op = me ^ 1;
const u2 = (s, p) => L.two(s, p).dist - s.dist(p);
const base = {m: u2(s0, me), o: u2(s0, op)};
const d = [0, 0], rows = [];
s0.markPaths();
const legal = [];
for (let x = 0; x < s0.fences.length; x++) if (!s0.fences[x] && s0.fenceDistances(x, d)) legal.push(x);
const t0 = Date.now();
for (const x of legal) {
    const s = s0.clone(); L.place(s, me, x);
    rows.push({n: L.fname(s0, x), v: (u2(s, op) - base.o) - (u2(s, me) - base.m), o: u2(s, op), m: u2(s, me)});
}
const played = g.record.moves[+ply] ? L.B.A.notation(g.record.moves[+ply].move, g.rows) : "";
rows.sort((a, b) => b.v - a.v);
console.log(`${id} pos ${ply} played ${played}: U2 gain on me ${base.m}, on opp ${base.o} (${Date.now() - t0} ms). top: ${rows.slice(0, 8).map(r => r.n + ":" + r.v).join(" ")}`);
for (const n of [played, ...names]) { const r = rows.find(r => r.n === n); if (r) console.log(`   ${n}: ${r.v} (after: on me ${r.m}, on opp ${r.o}) rank ${1 + rows.filter(q => q.v > r.v).length}-${rows.filter(q => q.v >= r.v).length} of ${rows.length}`); }
