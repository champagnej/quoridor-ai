// At ply `at` of a playout from a game start: side p's box edges, and for each edge whether any legal fence closes it.
// node boxdoors.js <game id> <ply> <playout.json> <at> <p>
const path = require("path"), fs = require("fs"), R = p => require(path.resolve(p));
const Any = R("src/js/engine-any.js"), A = R("src/js/analysis.js"), {loadReferee} = R("harness/map-start.js");
globalThis.self = globalThis; const {Game} = loadReferee(path.resolve("src/js"));
const dir = "C:/Users/jasonnew/projects/quoridor-ai-ui/games/remote/";
const [, , id, plyArg, file, atA, pA] = process.argv, p = +pA;
const r = require(dir + fs.readdirSync(dir).filter(f => f.startsWith("2026") && f.includes(id)).pop()), pos = A.replay(r, Game);
const LET = "abcdefghijklmnopqrs";
const parse = (s, text) => { const kind = /^[hv][a-s]\d/.test(text) ? text[0] : "", rest = kind ? text.slice(1) : text;
    const at = [s.shape.rows - Number(rest.slice(1)), LET.indexOf(rest[0])];
    return Any.fromOriginalMove(kind === "h" ? [null, at, null] : kind === "v" ? [null, null, at] : [at, null, null], s.shape.rows, s.shape.cols); };
const g = JSON.parse(fs.readFileSync(file, "utf8").trim().split("\n").pop()), moves = g.moves.split(" ");
const s = Any.State.fromOriginal(pos[+plyArg]);
for (let i = 0; i < +atA - +plyArg; i++) s.play(parse(s, moves[i]));
const {cols, rows, edgeFences} = s.shape, nm = c => LET[c % cols] + (rows - Math.floor(c / cols));
const box = s.boxCut(p, 35, 75);
if (!box) { console.log("no box"); process.exit(); }
console.log(`ply ${atA}, side ${p}: route ${s.dist(p)}, region ${s.regionSize(p)}, box ${box.size} squares behind ${box.n} edges`);
const delta = {1: -cols, 2: cols, 4: -1, 8: 1}, dirIdx = {1: 0, 2: 1, 4: 2, 8: 3};
for (let i = 0; i < box.n; i++) {
    const a = box.cell[i], b = a + delta[box.bit[i]], d = dirIdx[box.bit[i]];
    const edge = Math.min(a, b) * 4 + (d & 2);
    const opts = [edgeFences[edge], edgeFences[edge + 1]].filter(f => f >= 0);
    const legal = opts.filter(f => { if (s.fences[f]) return false; const c = s.clone(); c.play(c.H0 + f); return c.buildDistanceMap(0)[c.pos[0]] < 32767 && c.buildDistanceMap(1)[c.pos[1]] < 32767; });
    console.log(`edge ${nm(a)}-${nm(b)}: fences ${opts.map(f => A.notation(Any.toOriginalMove(s.H0 + f, rows, cols), rows) + (s.fences[f] ? "(blocked)" : "")).join(" ")} -> legal: ${legal.map(f => A.notation(Any.toOriginalMove(s.H0 + f, rows, cols), rows)).join(" ") || "NONE (a door)"}`);
}
