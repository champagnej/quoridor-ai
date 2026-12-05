// Leaf for the bot along a playout's moves (every `step` plies). OPTS adds options. node chainplay.js <id> <ply> <playout.json> <step> <upto>
const path = require("path"), fs = require("fs"), R = p => require(path.resolve(p));
const Any = R("src/js/engine-any.js"), {Bot} = R("src/js/bot.js"), A = R("src/js/analysis.js"), {loadReferee} = R("harness/map-start.js");
globalThis.self = globalThis; const {Game} = loadReferee(path.resolve("src/js"));
const dir = "C:/Users/jasonnew/projects/quoridor-ai-ui/games/remote/";
const [, , id, plyArg, file, stepA, uptoA] = process.argv;
const r = require(dir + fs.readdirSync(dir).filter(f => f.startsWith("2026") && f.includes(id)).pop()), pos = A.replay(r, Game);
const LET = "abcdefghijklmnopqrs";
const parse = (s, text) => { const kind = /^[hv][a-s]\d/.test(text) ? text[0] : "", rest = kind ? text.slice(1) : text;
    const at = [s.shape.rows - Number(rest.slice(1)), LET.indexOf(rest[0])];
    return Any.fromOriginalMove(kind === "h" ? [null, at, null] : kind === "v" ? [null, null, at] : [at, null, null], s.shape.rows, s.shape.cols); };
const g = JSON.parse(fs.readFileSync(file, "utf8").trim().split("\n").pop()), moves = g.moves.split(" ");
const bot = new Bot(Object.assign({earlyStop: 0, marginPlay: 1, waitingPlay: 1, openingMoves: 0, scoreWeight: 0.2, scoreScale: 4}, JSON.parse(process.env.OPTS || "{}")));
const s = Any.State.fromOriginal(pos[+plyArg]), out = [];
for (let i = 0; i <= Math.min(moves.length, +uptoA); i++) {
    if (i % +stepA === 0) { const att = bot.reserveBalance(s); const v = bot.evaluateRace(s.clone(), false, 0, s.dist(0), s.dist(1), att); out.push(`${+plyArg + i}:${(100 * v).toFixed(0)}`); }
    if (i < moves.length) s.play(parse(s, moves[i]));
}
console.log(out.join(" "), "| result: side", g.winner, "by", g.margin);
