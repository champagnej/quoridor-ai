// Reads at every bot move of a saved game, for the default bot and for OPTS, side by side with the game's own read.
// node greads.js <game id> <from> <to> [iters=4000]
const path = require("path"), fs = require("fs"), R = p => require(path.resolve(p));
const Any = R("src/js/engine-any.js"), {Bot} = R("src/js/bot.js"), A = R("src/js/analysis.js"), {loadReferee} = R("harness/map-start.js");
globalThis.self = globalThis; const {Game} = loadReferee(path.resolve("src/js"));
const dir = "C:/Users/jasonnew/projects/quoridor-ai-ui/games/remote/";
const [, , id, from, to, itersArg] = process.argv;
const r = require(dir + fs.readdirSync(dir).filter(f => f.startsWith("2026") && f.includes(id)).pop()), pos = A.replay(r, Game);
const name = (s, m) => A.notation(Any.toOriginalMove(m, s.shape.rows, s.shape.cols), s.shape.rows);
const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const EXPERT = {earlyStop: 0, marginPlay: 1, waitingPlay: 1, openingMoves: 0, scoreWeight: 0.2, scoreScale: 4};
const G = process.env.OPTS ? JSON.parse(process.env.OPTS) : {boxPrice: 1.5, boxRate: 0.6, bigAttackTerms: 0, bigMarginRoom: 1};
for (let p = +from; p <= +to && p < r.moves.length; p++) {
    if (r.moves[p].by !== "bot") continue;
    const s = Any.State.fromOriginal(pos[p]), cells = [];
    for (const o of [{}, G]) {
        const bot = new Bot(Object.assign({}, EXPERT, {rand: rng(11), maxIters: +(itersArg || 4000), timeMs: Infinity}, o));
        const m = bot.chooseMove(s.clone());
        cells.push(`${name(s, m)} ${(100 * bot.lastStats.winRate).toFixed(0)}%`);
    }
    const game = r.moves[p].stats ? Math.round(100 * r.moves[p].stats.winRate) + "%" : "-";
    console.log(`move ${p + 1}: game ${A.notation(r.moves[p].move, pos[0].size)} ${game} | default ${cells[0]} | new ${cells[1]}`);
}
