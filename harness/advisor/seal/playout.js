// Bot vs bot from one of his game positions. Each seat gets its own options (JSON), on top of Expert's.
// Run from quoridor-walk: node playout.js <game.json> <ply> '<opts side 0>' '<opts side 1>' [iters=6000] [seed=1]
// Prints one JSON line: winner side, margin (the loser's steps left), plies, fences each side placed.
const path = require("path");
const R = p => require(path.resolve(p));
const Any = R("src/js/engine-any.js"), {Bot} = R("src/js/bot.js"), A = R("src/js/analysis.js"), {loadReferee} = R("harness/map-start.js");
globalThis.self = globalThis; const {Game} = loadReferee(path.resolve("src/js"));
const B = {load: f => ({positions: A.replay(require(f), Game)}), state: x => Any.State.fromOriginal(x),
    name: (s, m) => A.notation(Any.toOriginalMove(m, s.shape.rows, s.shape.cols), s.shape.rows)};
const [, , file, plyArg, o0, o1, itersArg, seedArg] = process.argv;
const g = B.load(path.resolve(file)), ply = +plyArg, iters = +(itersArg || 6000), seed = +(seedArg || 1);
const rng = s => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const EXPERT = {earlyStop: 0, marginPlay: 1, waitingPlay: 1, openingMoves: 0, scoreWeight: 0.2, scoreScale: 4};
const opts = [JSON.parse(o0 || "{}"), JSON.parse(o1 || "{}")];
const bots = opts.map((o, i) => new Bot(Object.assign({}, EXPERT, {rand: rng(seed * 7 + i), maxIters: iters, timeMs: Infinity}, o)));
const s = B.state(g.positions[ply]);
const placed = [0, 0], t0 = Date.now(), trace = [];
let n = 0;
while (s.winner === -1 && n < 700) {
    const side = s.toMove, move = bots[side].chooseMove(s.clone());
    if (move >= s.H0) placed[side]++;
    trace.push(B.name(s, move));
    s.play(move);
    n++;
}
const loser = s.winner ^ 1;
console.log(JSON.stringify({file: path.basename(file).slice(25, 29), ply, seed, opts, winner: s.winner, margin: s.winner >= 0 ? s.dist(loser) : null,
    plies: n, placed, first: trace.slice(0, 16).join(" "), moves: trace.join(" "), min: +((Date.now() - t0) / 60000).toFixed(1)}));
