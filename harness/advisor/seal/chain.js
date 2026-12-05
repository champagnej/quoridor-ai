// Leaf pieces after each move of a line from a game position. OPTS adds options. node chain.js <game id> <ply> <moves...>
const path = require("path"), fs = require("fs"), R = p => require(path.resolve(p));
const Any = R("src/js/engine-any.js"), {Bot} = R("src/js/bot.js"), A = R("src/js/analysis.js"), {loadReferee} = R("harness/map-start.js");
globalThis.self = globalThis; const {Game} = loadReferee(path.resolve("src/js"));
const dir = "C:/Users/jasonnew/projects/quoridor-ai-ui/games/remote/";
const [, , id, plyArg, ...moves] = process.argv;
const r = require(dir + fs.readdirSync(dir).filter(f => f.startsWith("2026") && f.includes(id)).pop()), pos = A.replay(r, Game);
const LET = "abcdefghijklmnopqrs";
const parse = (s, text) => { const kind = /^[hv][a-s]\d/.test(text) ? text[0] : "", rest = kind ? text.slice(1) : text;
    const at = [s.shape.rows - Number(rest.slice(1)), LET.indexOf(rest[0])];
    return Any.fromOriginalMove(kind === "h" ? [null, at, null] : kind === "v" ? [null, null, at] : [at, null, null], s.shape.rows, s.shape.cols); };
const bot = new Bot(Object.assign({earlyStop: 0, marginPlay: 1, waitingPlay: 1, openingMoves: 0, scoreWeight: 0.2, scoreScale: 4}, JSON.parse(process.env.OPTS || "{}")));
const s = Any.State.fromOriginal(pos[+plyArg]), bs = r.humanFirst ? 1 : 0;
const show = m => {
    const att = bot.reserveBalance(s), sw = bot.leafSwing;
    const f0 = s.tubeCost(0, 3), f1 = s.tubeCost(1, 3);
    const v = bot.evaluateRace(s.clone(), false, bs, s.dist(0), s.dist(1), att);
    console.log(`${m.padEnd(6)} routes ${s.dist(0)}/${s.dist(1)} regions ${s.regionSize(0)}/${s.regionSize(1)} tubes ${f0 && f0.fences}/${f1 && f1.fences} | attack(s0) ${att === null ? "-" : att.toFixed(1)} swing ${sw.toFixed(1)} | leaf for the bot ${(100 * v).toFixed(1)}%`);
};
show("start");
for (const m of moves) { s.play(parse(s, m)); show(m); }
