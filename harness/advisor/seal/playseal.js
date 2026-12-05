// Replay a playout (JSON line with .moves) from its game start, printing each side's route, region and seal cost
// (min of tube and box at 35/75) every `step` plies. node playseal.js <game id> <ply> <playout.json> [step=4] [upto]
const path = require("path"), fs = require("fs"), R = p => require(path.resolve(p));
const Any = R("src/js/engine-any.js"), A = R("src/js/analysis.js"), {loadReferee} = R("harness/map-start.js");
globalThis.self = globalThis; const {Game} = loadReferee(path.resolve("src/js"));
const dir = "C:/Users/jasonnew/projects/quoridor-ai-ui/games/remote/";
const [, , id, plyArg, file, stepA, uptoA] = process.argv, step = +(stepA || 4);
const r = require(dir + fs.readdirSync(dir).filter(f => f.startsWith("2026") && f.includes(id)).pop()), pos = A.replay(r, Game);
const LET = "abcdefghijklmnopqrs";
const parse = (s, text) => { const kind = /^[hv][a-s]\d/.test(text) ? text[0] : "", rest = kind ? text.slice(1) : text;
    const at = [s.shape.rows - Number(rest.slice(1)), LET.indexOf(rest[0])];
    return Any.fromOriginalMove(kind === "h" ? [null, at, null] : kind === "v" ? [null, null, at] : [at, null, null], s.shape.rows, s.shape.cols); };
const g = JSON.parse(fs.readFileSync(file, "utf8").trim().split("\n").pop()), moves = g.moves.split(" ");
const s = Any.State.fromOriginal(pos[+plyArg]);
const seal = q => { const t = s.tubeCost(q, 3), b = s.boxCut(q, 35, 75); return t ? Math.min(t.fences, b ? b.n / 2 : 0) : "-"; };
const line = i => `${+plyArg + i}: bot route ${s.dist(0)} region ${s.regionSize(0)} seal ${seal(0)} fences ${s.wallsLeft[0]} | other route ${s.dist(1)} region ${s.regionSize(1)} seal ${seal(1)} fences ${s.wallsLeft[1]}`;
for (let i = 0; i < moves.length && i < +(uptoA || 999); i++) {
    if (i % step === 0) console.log(line(i) + `   next: ${moves.slice(i, i + step).join(" ")}`);
    s.play(parse(s, moves[i]));
}
console.log(line(Math.min(moves.length, +(uptoA || 999))), "| winner", g.winner, "by", g.margin);
