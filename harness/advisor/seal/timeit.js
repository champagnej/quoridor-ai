// Search time and pick at a game ply with OPTS vs without. node timeit.js <id> <ply> <iters>
const path = require("path"), fs = require("fs"), R = p => require(path.resolve(p));
const Any = R("src/js/engine-any.js"), {Bot} = R("src/js/bot.js"), A = R("src/js/analysis.js"), {loadReferee} = R("harness/map-start.js");
globalThis.self = globalThis; const {Game} = loadReferee(path.resolve("src/js"));
const dir = "C:/Users/jasonnew/projects/quoridor-ai-ui/games/remote/";
const [, , id, plyArg, iters] = process.argv;
const r = require(dir + fs.readdirSync(dir).filter(f => f.startsWith("2026") && f.includes(id)).pop()), pos = A.replay(r, Game);
const name = (s, m) => A.notation(Any.toOriginalMove(m, s.shape.rows, s.shape.cols), s.shape.rows);
const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const EXPERT = {earlyStop: 0, marginPlay: 1, waitingPlay: 1, openingMoves: 0, scoreWeight: 0.2, scoreScale: 4};
for (const extra of [{}, JSON.parse(process.env.OPTS || '{"sealRace":2}')]) {
  const s = Any.State.fromOriginal(pos[+plyArg]);
  const bot = new Bot(Object.assign({}, EXPERT, {rand: rng(11), maxIters: +iters, timeMs: Infinity}, extra));
  const t0 = Date.now(), m = bot.chooseMove(s.clone());
  console.log(JSON.stringify(extra), name(s, m), (100 * bot.lastStats.winRate).toFixed(1) + "%", (Date.now() - t0) + " ms");
}
