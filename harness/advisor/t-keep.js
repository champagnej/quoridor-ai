// A smarter keep-list for big boards: the shipped list plus fences beside each side's route after its worst single block.
const L = require("./t-lib.js");
function keepSet(s) {
    const {cols, anchors, delta} = s.shape, near = new Uint8Array(s.shape.cells);
    const kept = new Set(s.wallCandidates(true));
    for (let p = 0; p < 2; p++) {
        const b = L.bestBlock(s, p);
        if (b.id < 0) continue;
        const before = s.closeFence(b.id);
        for (let q = 0; q < 2; q++) {           // both pawns' routes once that block is down
            const map = s.buildDistanceMap(q);
            let a = s.pos[q]; near[a] = 1;
            while (map[a] > 0 && map[a] !== 32767) {
                let moved = false;
                for (let d = 0; d < 4 && !moved; d++) { const n = a + delta[d]; if ((s.open[a] & (1 << d)) && map[n] === map[a] - 1) { a = n; near[a] = 1; moved = true; } }
                if (!moved) break;
            }
        }
        s.restoreFence(b.id, before);
    }
    for (let i = 0; i < s.fences.length; i++) { const a = anchors[i]; if (!s.fences[i] && (near[a] | near[a + 1] | near[a + cols] | near[a + cols + 1])) kept.add(i); }
    return kept;
}
for (const spec of process.argv.slice(2)) {
    const [id, plies, extra = ""] = spec.split(":"), g = L.loadId(id);
    for (const ply of plies.split(",").map(Number)) {
        const s = L.B.state(g.positions[ply]);
        const old = s.wallCandidates(true).length, kept = new Set([...keepSet(s)].map(i => L.fname(s, i)));
        const m = g.record.moves[ply], n = m ? L.B.A.notation(m.move, g.rows) : "";
        const names = [n, ...extra.split("+").filter(Boolean)].filter(x => /^[hv]/.test(x));
        console.log(`${id} pos ${ply}: shipped keeps ${old}, with backup routes ${kept.size}, all ${s.fences.filter(f => !f).length} | ${names.map(x => x + (kept.has(x) ? " kept" : " PRUNED")).join(", ")}`);
    }
}
