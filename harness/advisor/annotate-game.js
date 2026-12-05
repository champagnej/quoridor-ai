"use strict";
// Bot-vs-bot game with the numbers needed to explain every move (his ask, 2026-12-05: "go over each move and explain
// to me in words why it moved what it did"). Both sides are the shipped Expert at a fixed search count.
//   node harness/advisor/annotate-game.js <game id for the map and fence count> <out.json> [iters] [fences]
// Per ply: the move, the mover's read, its top 3 choices with the line it expects, both routes, the best single
// block against each side (how many steps the other side's best fence would add), and a flag for fences that change
// neither route nor either best block.
const fs = require("fs");
const L = require("./t-lib.js"), {B} = L, {Bot} = require("../../src/js/bot.js");
const [id, out, itArg = "32000", fenceArg] = process.argv.slice(2);
// "@path/to/record.json" loads a generated start (harness/advisor/synth-size.js) instead of a saved game.
const g = id.startsWith("@") ? B.load(require("path").resolve(id.slice(1))) : L.loadId(id);
const s = B.state(id.startsWith("@") ? g.positions.at(-1) : g.positions[0]);
if (fenceArg) s.wallsLeft.set([Number(fenceArg), Number(fenceArg)]);
const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const EXPERT = {earlyStop: 0, marginPlay: 1, waitingPlay: 1, openingMoves: 0, scoreWeight: 0.2, scoreScale: 4};
const bots = [0, 1].map(p => new Bot(Object.assign({}, EXPERT, {rand: rng(11 + p), maxIters: Number(itArg), timeMs: Infinity})));
const {rows, cols, slots} = s.shape;
const block = (st, p) => { const c = st.clone(), b = L.bestBlock(c, p); return {add: b.id < 0 ? 0 : b.dist - st.dist(p), by: b.id < 0 ? null : L.fname(st, b.id)}; };
const snap = st => ({
    pos: [0, 1].map(p => [Math.floor(st.pos[p] / cols), st.pos[p] % cols]),
    route: [st.dist(0), st.dist(1)], left: [st.wallsLeft[0], st.wallsLeft[1]],
    block: [block(st, 0), block(st, 1)],
});
const fences = [];
const plies = [];
const start = {rows, cols, goals: [0, 1].map(p => [...Array(rows * cols).keys()].filter(c => s.isGoal(p, c)).map(c => [Math.floor(c / cols), c % cols])), ...snap(s)};
while (s.winner === -1 && plies.length < 200) {
    const me = s.toMove, bot = bots[me];
    const before = snap(s);
    const move = bot.chooseMove(s.clone());
    const st = bot.lastStats;
    const top = bot.topLines(3, 4).map(l => ({moves: l.moves.map((m, i) => {
        // Name each move of the line on the board it is played on.
        return m;
    }), visits: l.visits, win: Math.round(1000 * l.winRate) / 10}));
    // Name the lines by replaying them.
    for (const l of top) {
        const t = s.clone(), names = [];
        for (const m of l.moves) { if (!t.canPlay(m) || t.winner !== -1) break; names.push(B.name(t, m)); t.play(m); }
        l.moves = names;
    }
    const name = B.name(s, move), isFence = move >= s.H0;
    if (isFence) {
        const fid = move - s.H0, a = s.shape.anchors[fid];
        fences.push({ply: plies.length, by: me, v: fid >= slots ? 1 : 0, r: Math.floor(a / cols), c: a % cols, name});
    }
    s.play(move);
    const after = snap(s);
    const flag = isFence && after.route[0] === before.route[0] && after.route[1] === before.route[1] &&
        after.block[0].add === before.block[0].add && after.block[1].add === before.block[1].add;
    plies.push({ply: plies.length, mover: me, move: name, fence: isFence, read: Math.round(1000 * st.winRate) / 10,
        iters: st.iters, ms: Math.round(st.ms), delaying: !!st.delaying, top, before, after, flag});
    const tops = top.map(l => `${l.moves.join(" ")} ${l.win}%/${l.visits}`).join(" | ");
    console.log(`${plies.length} p${me} ${name} read ${(100 * st.winRate).toFixed(1)}% routes ${after.route} blocks +${after.block[0].add}/+${after.block[1].add} left ${after.left}${flag ? " FLAG" : ""} :: ${tops}`);
}
fs.writeFileSync(out, JSON.stringify({id, iters: Number(itArg), start, plies, fences, winner: s.winner}, null, 1));
console.log(`winner p${s.winner}, ${plies.length} plies`);
