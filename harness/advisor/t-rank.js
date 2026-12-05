// For a position, score every legal fence x of the mover by: route change, one-fence threat change (S1), greedy-3 change (S2).
const L = require("./t-lib.js");
const [id, ply, ...names] = process.argv.slice(2);
const g = L.loadId(id), s0 = L.B.state(g.positions[+ply]), me = s0.toMove, op = me ^ 1;
// threat against p: best single block's net (steps added to p minus steps added to the blocker)
function threat(s, p) { const b = L.bestBlock(s, p); return b.id < 0 ? 0 : (b.dist - s.dist(p)) - (b.own - s.dist(p ^ 1)); }
function g3(s, p) { return L.net(L.greedy(s, p, 3), 3); }
const base = {dm: s0.dist(me), dop: s0.dist(op), tm: threat(s0, me), top: threat(s0, op), gm: g3(s0, me), gop: g3(s0, op)};
const d = [0, 0], rows = [];
s0.markPaths();
const legal = [];
for (let x = 0; x < s0.fences.length; x++) if (!s0.fences[x] && s0.fenceDistances(x, d)) legal.push(x);
for (const x of legal) {
    const s = s0.clone(); L.place(s, me, x);
    const route = (s.dist(op) - base.dop) - (s.dist(me) - base.dm);
    const s1 = (threat(s, op) - base.top) - (threat(s, me) - base.tm);
    const s2 = (g3(s, op) - base.gop) - (g3(s, me) - base.gm);
    rows.push({n: L.fname(s0, x), route, s1, s2});
}
const played = g.record.moves[+ply] ? L.B.A.notation(g.record.moves[+ply].move, g.rows) : "";
console.log(`${id} pos ${ply}: ${me === g.bot ? "bot" : "him"} to move, played ${played}; ${legal.length} legal fences; base d me ${base.dm} opp ${base.dop}; threat on me ${base.tm}, on opp ${base.top}; g3 on me ${base.gm}, on opp ${base.gop}`);
for (const [key, f] of [["route", r => r.route], ["S1 threat", r => r.s1], ["route+S1/2", r => r.route + r.s1 / 2], ["S2 greedy3", r => r.s2], ["route+S2/2", r => r.route + r.s2 / 2]]) {
    const sorted = rows.slice().sort((a, b) => f(b) - f(a));
    const top = sorted.slice(0, 6).map(r => `${r.n}:${f(r)}`).join(" ");
    const marks = [played, ...names].filter(Boolean).map(n => { const r = rows.find(r => r.n === n); if (!r) return n + ":illegal"; const v = f(r); return `${n}=${v} rank ${1 + rows.filter(q => f(q) > v).length}-${rows.filter(q => f(q) >= v).length}`; }).join("; ");
    console.log(`  ${key.padEnd(11)} top: ${top} | ${marks}`);
}
