// The search's top lines (several moves deep) at one position. OPTS adds options. node pv.js <game id> <ply> <iters> [depth=4]
const path = require("path"), fs = require("fs"), R = p => require(path.resolve(p));
const Any = R("src/js/engine-any.js"), {Bot} = R("src/js/bot.js"), A = R("src/js/analysis.js"), {loadReferee} = R("harness/map-start.js");
globalThis.self = globalThis; const {Game} = loadReferee(path.resolve("src/js"));
const dir = "C:/Users/jasonnew/projects/quoridor-ai-ui/games/remote/";
const [, , id, plyArg, iters, depth] = process.argv;
const r = require(dir + fs.readdirSync(dir).filter(f => f.startsWith("2026") && f.includes(id)).pop()), pos = A.replay(r, Game);
const name = (s, m) => A.notation(Any.toOriginalMove(m, s.shape.rows, s.shape.cols), s.shape.rows);
const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const EXPERT = {earlyStop: 0, marginPlay: 1, waitingPlay: 1, openingMoves: 0, scoreWeight: 0.2, scoreScale: 4};
const LET = "abcdefghijklmnopqrs";
const parse = (s, text) => { const kind = /^[hv][a-s]d/.test(text) ? text[0] : "", rest = kind ? text.slice(1) : text;
    const at = [s.shape.rows - Number(rest.slice(1)), LET.indexOf(rest[0])];
    return Any.fromOriginalMove(kind === "h" ? [null, at, null] : kind === "v" ? [null, null, at] : [at, null, null], s.shape.rows, s.shape.cols); };
const s = Any.State.fromOriginal(pos[+plyArg]);
console.error("before", s.turn, s.wallsLeft); for (const m of (process.env.PRE || "").split(" ").filter(Boolean)) s.play(parse(s, m)); console.error("after", s.turn, s.wallsLeft, s.toMove);
const bot = new Bot(Object.assign({}, EXPERT, {rand: rng(11), maxIters: +iters, timeMs: Infinity}, JSON.parse(process.env.OPTS || "{}")));
const m = bot.chooseMove(s.clone());
console.log("plays", name(s, m), (100 * bot.lastStats.winRate).toFixed(1) + "%");
for (const l of bot.topLines(2000, +(depth || 4)).slice(0, 5)) {
    const c = s.clone(), names = [];
    for (const mv of l.moves) { names.push(name(c, mv)); c.play(mv); }
    const t0 = c.tubeCost(0, 3), t1 = c.tubeCost(1, 3);
    console.log(`${(100 * l.winRate).toFixed(1)}%/${l.visits}: ${names.join(" ")} | end: routes ${c.dist(0)}/${c.dist(1)}, tube fences ${t0 && t0.fences}/${t1 && t1.fences}, regions ${c.regionSize(0)}/${c.regionSize(1)}`);
}
