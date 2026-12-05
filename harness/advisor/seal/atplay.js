// Search at ply `at` of a playout (from a game start) with OPTS; list its pick, read, and the root reads of given moves.
// node atplay.js <game id> <ply> <playout.json> <at> <iters> [moves to look up...]
const path = require("path"), fs = require("fs"), R = p => require(path.resolve(p));
const Any = R("src/js/engine-any.js"), {Bot} = R("src/js/bot.js"), A = R("src/js/analysis.js"), {loadReferee} = R("harness/map-start.js");
globalThis.self = globalThis; const {Game} = loadReferee(path.resolve("src/js"));
const dir = "C:/Users/jasonnew/projects/quoridor-ai-ui/games/remote/";
const [, , id, plyArg, file, atA, iters, ...look] = process.argv;
const r = require(dir + fs.readdirSync(dir).filter(f => f.startsWith("2026") && f.includes(id)).pop()), pos = A.replay(r, Game);
const LET = "abcdefghijklmnopqrs";
const parse = (s, text) => { const kind = /^[hv][a-s]\d/.test(text) ? text[0] : "", rest = kind ? text.slice(1) : text;
    const at = [s.shape.rows - Number(rest.slice(1)), LET.indexOf(rest[0])];
    return Any.fromOriginalMove(kind === "h" ? [null, at, null] : kind === "v" ? [null, null, at] : [at, null, null], s.shape.rows, s.shape.cols); };
const g = JSON.parse(fs.readFileSync(file, "utf8").trim().split("\n").pop()), moves = g.moves.split(" ");
const s = Any.State.fromOriginal(pos[+plyArg]);
for (let i = 0; i < +atA - +plyArg; i++) s.play(parse(s, moves[i]));
const name = m => A.notation(Any.toOriginalMove(m, s.shape.rows, s.shape.cols), s.shape.rows);
const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const bot = new Bot(Object.assign({earlyStop: 0, marginPlay: 1, waitingPlay: 1, openingMoves: 0, scoreWeight: 0.2, scoreScale: 4, rand: rng(7), maxIters: +iters, timeMs: Infinity}, JSON.parse(process.env.OPTS || "{}")));
const m = bot.chooseMove(s.clone());
console.log(`ply ${atA}, side ${s.toMove} to move: plays ${name(m)} ${(100 * bot.lastStats.winRate).toFixed(1)}% (game: ${moves[+atA - +plyArg]})`);
const pool = bot.lastSearchPool, rid = bot.lastSearchRootId, kids = new Map();
for (let i = pool.nFirst[rid], end = i + pool.nLen[rid]; i < end; i++) kids.set(name(pool.nMove[i]), [pool.nN[i], pool.nN[i] ? pool.nW[i] / pool.nN[i] : 0]);
console.log(`${kids.size} root moves. ` + look.map(x => kids.has(x) ? `${x}: ${kids.get(x)[0]} visits ${(100 * kids.get(x)[1]).toFixed(0)}%` : `${x}: NOT in list`).join(" | "));
