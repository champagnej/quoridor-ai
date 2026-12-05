// Do two option sets search identically? Fixed iterations and seed, at many positions of his games.
//   OPTS_A='{}' OPTS_B='{"attackCands":1}' node harness/advisor/same.js <ids> [plies] [iters]
const B = require("./big.js"), {Bot} = require("../../src/js/bot.js"), fs = require("fs"), path = require("path");
const [ids, plyArg = "0,4,8,12,16,20", itArg = "3000"] = process.argv.slice(2);
const dir = path.join(__dirname, "../../games/remote");
const rng = x => () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
const run = (opts, s) => { const bot = new Bot(Object.assign({maxIters: Number(itArg), timeMs: Infinity, reuse: 0, rand: rng(7)}, opts)); const m = bot.chooseMove(s.clone()); return `${m}:${bot.lastStats.iters}:${bot.lastStats.winRate.toFixed(6)}`; };
let same = 0, diff = 0;
for (const id of ids.split(",")) {
    const g = B.load(path.join(dir, fs.readdirSync(dir).find(f => f.includes(id))));
    for (const p of plyArg.split(",").map(Number)) {
        if (p >= g.positions.length - 1) continue;
        const s = B.state(g.positions[p]);
        if (s.winner !== -1) continue;
        const a = run(JSON.parse(process.env.OPTS_A || "{}"), s), b = run(JSON.parse(process.env.OPTS_B || "{}"), s);
        if (a === b) same++; else { diff++; console.log(`${id} ply ${p}: ${a} vs ${b}`); }
    }
}
console.log(`same ${same}, different ${diff}`);
