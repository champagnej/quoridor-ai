// At a game ply (+ PRE moves): is each side's route open to attack (a single block or a setup)? Which fences by the side
// to move close its own route, and are they in the pruned move list? node closers.js <id> <ply> [moves...]
const path = require("path"), fs = require("fs"), R = p => require(path.resolve(p));
const Any = R("src/js/engine-any.js"), A = R("src/js/analysis.js"), {loadReferee} = R("harness/map-start.js");
globalThis.self = globalThis; const {Game} = loadReferee(path.resolve("src/js"));
const dir = "C:/Users/jasonnew/projects/quoridor-ai-ui/games/remote/";
const [, , id, plyArg, ...pre] = process.argv;
const r = require(dir + fs.readdirSync(dir).filter(f => f.startsWith("2026") && f.includes(id)).pop()), pos = A.replay(r, Game);
const LET = "abcdefghijklmnopqrs";
const parse = (s, text) => { const kind = /^[hv][a-s]\d/.test(text) ? text[0] : "", rest = kind ? text.slice(1) : text;
    const at = [s.shape.rows - Number(rest.slice(1)), LET.indexOf(rest[0])];
    return Any.fromOriginalMove(kind === "h" ? [null, at, null] : kind === "v" ? [null, null, at] : [at, null, null], s.shape.rows, s.shape.cols); };
const s = Any.State.fromOriginal(pos[+plyArg]);
for (const m of pre) s.play(parse(s, m));
const name = m => A.notation(Any.toOriginalMove(m, s.shape.rows, s.shape.cols), s.shape.rows);
const open = a => a.count > 0 || a.setups > 0;
const att = s.attackability(true), t = s.toMove;
console.log(`side ${t} to move. open: side0 ${open(att[0])} (count ${att[0].count} setups ${att[0].setups.toFixed(2)}), side1 ${open(att[1])} (count ${att[1].count} setups ${att[1].setups.toFixed(2)}); tubes ${s.tubeCost(0,3).fences}/${s.tubeCost(1,3).fences}`);
const list = new Set(s.wallCandidates(true));
const closers = [];
for (let f = 0; f < s.fences.length; f++) {
    if (s.fences[f]) continue;
    const c = s.clone(); c.play(s.H0 + f);
    if (c.dist(0) >= 32767 || c.dist(1) >= 32767) continue;
    const a = c.attackability(true);
    if (open(att[t]) && !open(a[t])) closers.push(name(s.H0 + f) + (list.has(f) ? "" : "(pruned)"));
}
console.log(`fences that close side ${t}'s own route: ${closers.length}: ${closers.join(" ")}`);
