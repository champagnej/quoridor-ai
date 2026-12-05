// Rank every legal fence at a ply by how it moves the seal race: change in (other side's tube fences - mover's tube fences),
// plus route changes. Shows where his real move ranks. node tuberank.js <game id> <ply> [top=15]
const path = require("path"), fs = require("fs"), R = p => require(path.resolve(p));
const Any = R("src/js/engine-any.js"), A = R("src/js/analysis.js"), {loadReferee} = R("harness/map-start.js");
globalThis.self = globalThis; const {Game} = loadReferee(path.resolve("src/js"));
const dir = "C:/Users/jasonnew/projects/quoridor-ai-ui/games/remote/";
const [, , id, plyArg, topArg] = process.argv;
const r = require(dir + fs.readdirSync(dir).filter(f => f.startsWith("2026") && f.includes(id)).pop()), pos = A.replay(r, Game);
const s = Any.State.fromOriginal(pos[+plyArg]), t = s.toMove, o = t ^ 1;
const name = m => A.notation(Any.toOriginalMove(m, s.shape.rows, s.shape.cols), s.shape.rows);
const real = r.moves[+plyArg] ? A.notation(r.moves[+plyArg].move, s.shape.rows) : "";
const tm0 = s.tubeCost(t, 3).fences, to0 = s.tubeCost(o, 3).fences, dm0 = s.dist(t), do0 = s.dist(o);
const rows = [], t0 = Date.now();
for (let f = 0; f < s.fences.length; f++) {
    if (s.fences[f]) continue;
    const b = s.closeFence(f);
    const dm = s.buildDistanceMap(t)[s.pos[t]], dO = s.buildDistanceMap(o)[s.pos[o]];
    if (dm < 32767 && dO < 32767) {
        const tm = s.tubeCost(t, 3), to = s.tubeCost(o, 3);
        rows.push({n: name(s.H0 + f), mine: tm.fences - tm0, his: to.fences - to0, dMine: dm - dm0, dHis: dO - do0, gain: (to.fences - to0) - (tm.fences - tm0)});
    }
    s.restoreFence(f, b);
}
const ms = Date.now() - t0;
rows.sort((a, b) => b.gain - a.gain || (b.dHis - b.dMine) - (a.dHis - a.dMine));
const k = rows.findIndex(x => x.n === real);
console.log(`ply ${plyArg}, side ${t} to move, ${rows.length} legal fences, ${ms} ms. tubes mover ${tm0} other ${to0}. Real move ${real}: rank ${k + 1}`, k >= 0 ? JSON.stringify(rows[k]) : "");
console.log(rows.slice(0, +(topArg || 15)).map(x => `${x.n}:${x.gain > 0 ? "+" : ""}${x.gain}(me ${x.mine},them ${x.his},routes ${x.dMine}/${x.dHis})`).join("\n"));
const byGain = {}; for (const x of rows) byGain[x.gain] = (byGain[x.gain] || 0) + 1;
console.log("count by gain:", JSON.stringify(byGain));
