// Per ply of a game: each side's route, region, tube fences, and the min-cut box at (rate, price): fences, squares
// removed, exposure left. node boxseal.js <id> <from> <to> [rate=35] [price=75]
const path = require("path"), fs = require("fs"), R = p => require(path.resolve(p));
const Any = R("src/js/engine-any.js"), A = R("src/js/analysis.js"), {loadReferee} = R("harness/map-start.js");
globalThis.self = globalThis; const {Game} = loadReferee(path.resolve("src/js"));
const dir = "C:/Users/jasonnew/projects/quoridor-ai-ui/games/remote/";
const [, , id, a, b, rateA, priceA] = process.argv, rate = +(rateA || 35), price = +(priceA || 75);
const r = require(dir + fs.readdirSync(dir).filter(f => f.startsWith("2026") && f.includes(id)).pop()), pos = A.replay(r, Game);
const bs = r.humanFirst ? 1 : 0;
for (let p = +a; p <= +b && p < pos.length; p++) {
    const s = Any.State.fromOriginal(pos[p]);
    const row = [0, 1].map(q => {
        const reg = s.regionSize(q), d = s.dist(q), t = s.tubeCost(q, 3), box = s.boxCut(q, rate, price);
        const spare = Math.max(0, reg - d), left = box ? Math.max(0, spare - box.size) : spare;
        return `${q === bs ? "bot" : "him"} route ${d} region ${reg} tube ${t && t.fences} box ${box ? box.n / 2 + "f/" + box.size + "sq" : "-"} spare ${spare}->${left}`;
    });
    console.log(`${p} (${r.moves[p] ? A.notation(r.moves[p].move, 19) : "-"}): ${row.join(" | ")}`);
}
