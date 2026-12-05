// At a game ply, for side p's top K attacks (fences by the other side that lengthen p's route most), p's tube after
// each. Does fence F touch any of those tubes? node aftertube.js <id> <ply> <side> <K> <fence>
const path = require("path"), fs = require("fs"), R = p => require(path.resolve(p));
const Any = R("src/js/engine-any.js"), A = R("src/js/analysis.js"), {loadReferee} = R("harness/map-start.js");
globalThis.self = globalThis; const {Game} = loadReferee(path.resolve("src/js"));
const dir = "C:/Users/jasonnew/projects/quoridor-ai-ui/games/remote/";
const [, , id, plyArg, sideArg, kArg, fname] = process.argv;
const r = require(dir + fs.readdirSync(dir).filter(f => f.startsWith("2026") && f.includes(id)).pop()), pos = A.replay(r, Game);
const s = Any.State.fromOriginal(pos[+plyArg]), {cols, rows} = s.shape, LET = "abcdefghijklmnopqrs", p = +sideArg;
const nameF = x => A.notation(Any.toOriginalMove(s.H0 + x, rows, cols), rows);
const kind = fname[0], at = [rows - Number(fname.slice(2)), LET.indexOf(fname[1])];
const F = Any.fromOriginalMove(kind === "h" ? [null, at, null] : [null, null, at], rows, cols) - s.H0, a = s.shape.anchors[F];
const d0 = s.dist(p), list = [], t0 = Date.now();
for (let f = 0; f < s.fences.length; f++) {
  if (s.fences[f]) continue;
  const b = s.closeFence(f); const d = s.buildDistanceMap(p)[s.pos[p]], dq = s.buildDistanceMap(p ^ 1)[s.pos[p ^ 1]]; s.restoreFence(f, b);
  if (d < 32767 && dq < 32767 && d > d0) list.push({f, gain: d - d0});
}
list.sort((x, y) => y.gain - x.gain);
const scanMs = Date.now() - t0;
const mark = new Uint8Array(s.shape.cells);
for (const {f, gain} of list.slice(0, +kArg)) {
  const b = s.closeFence(f); const one = new Uint8Array(s.shape.cells); const t = s.tubeCost(p, 3, one); s.restoreFence(f, b);
  for (let i = 0; i < one.length; i++) mark[i] |= one[i];
  const hit = [a, a + 1, a + cols, a + cols + 1].some(c => one[c]);
  console.log(`attack ${nameF(f)} +${gain}: tube ${t && t.fences}f, ${fname} touches it: ${hit}`);
}
console.log(`${list.length} attacks, scan ${scanMs} ms`);
