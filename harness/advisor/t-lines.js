// Expert's main lines at a ply of a saved game: the top root moves with the replies it expects under each.
//   OPTS='{...}' node harness/advisor/t-lines.js <game id> <ply> <searches> [lines=6] [depth=8]
//   OPEN=1 uses t-open.js (OPTS='{"openY":2}'), HIST=1 uses t-hist.js (OPTS='{"histK":4}'). Both can be set.
const L = require("./t-lib.js");
const {Bot} = process.env.OPEN ? {Bot: require("./t-open.js").OpenBot} : require(process.env.HIST ? "./t-hist.js" : "../../src/js/bot.js");
const EXPERT = Object.assign({timeMs: Infinity, reuse: 1, openingMoves: 3, scoreWeight: 0.2, scoreScale: 4, waitingPlay: 1, earlyStop: 0, openingFull: 0}, JSON.parse(process.env.OPTS || "{}"));
const [id, ply, iters, k = "6", depth = "8"] = process.argv.slice(2);
const g = L.loadId(id), s = L.B.state(g.positions[+ply]);
let seed = 12345; const rand = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
const bot = new Bot(Object.assign({}, EXPERT, {maxIters: +iters, rand}));
const m = bot.chooseMove(s.clone());
console.log(`${id} pos ${ply}, ${iters} searches: picks ${L.B.name(s, m)} at ${(bot.lastStats.winRate * 100).toFixed(0)}% for ${s.toMove === g.bot ? "the bot" : "him"}`);
for (const line of bot.topLines(+k, +depth)) {
    const t = s.clone(), names = [];
    for (const mv of line.moves) { names.push(L.B.name(t, mv)); t.play(mv); }
    console.log(`   ${String(line.visits).padStart(6)} ${(line.winRate * 100).toFixed(0).padStart(3)}%  ${names.join(" ")}   (routes after: bot ${t.dist(g.bot)}, him ${t.dist(g.human)})`);
}
// UNDER=<root move>: also list the replies searched under that root move (visits, value for the replier, prior).
if (process.env.UNDER) {
    const pool = bot.lastSearchPool, root = bot.lastSearchRootId, want = L.B.parse(s, process.env.UNDER);
    for (let i = pool.nFirst[root], end = i + pool.nLen[root]; i < end; i++) {
        if (pool.nMove[i] !== want) continue;
        const t = s.clone(); t.play(want);
        const kids = [];
        for (let c = pool.nFirst[i], e = c + pool.nLen[i]; c < e; c++) kids.push({n: L.B.name(t, pool.nMove[c]), v: pool.nN[c], w: pool.nN[c] ? pool.nW[c] / pool.nN[c] : 0, p: pool.nPrior[c]});
        kids.sort((a, b) => b.v - a.v);
        const show = k => `${k.n} ${k.v} visits ${(k.w * 100).toFixed(0)}% prior ${k.p.toFixed(3)}`;
        console.log(`   under ${process.env.UNDER} (${pool.nN[i]} visits): ` + kids.slice(0, 5).map(show).join(", ") +
            (process.env.REPLY ? " | " + kids.filter(k => process.env.REPLY.split(",").includes(k.n)).map(show).join(", ") : ""));
    }
}
