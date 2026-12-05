"use strict";
// Start positions on a "control the center" board of any size, for bot matches: a saved center game's record with its
// map resized (goal = the center square, pawns at the middle of the top and bottom rows), the given fence count, and
// 0..plies random opening plies (pawn steps toward the goal, or fences within 3 squares of it). The first start has
// no opening moves.  node harness/advisor/synth-size.js <base game id> <size> <fences> <count> <out dir> [plies=4] [seed=1]
const B = require("./big.js"), fs = require("fs"), path = require("path");
const [id, sizeArg, fences, count, out, pliesArg = "4", seedArg = "1"] = process.argv.slice(2);
const n = Number(sizeArg), c = n >> 1;
const dir = path.join(__dirname, "../../games/remote"), file = path.join(dir, fs.readdirSync(dir).find(f => f.includes(id)));
const base = JSON.parse(fs.readFileSync(file, "utf8"));
let x = Number(seedArg) * 7919 + 1;
const rand = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
fs.mkdirSync(out, {recursive: true});
for (let k = 0; k < Number(count); k++) {
    const rec = JSON.parse(JSON.stringify(base));
    rec.map.map = Object.assign({}, rec.map.map, {name: `Control the center ${n}×${n}`, size: n, fences: [], barriers: [],
        goals: {bottom: [[c, c]], top: [[c, c]]}, bottom: [n - 1, c], top: [0, c]});
    rec.fences = {human: Number(fences), bot: Number(fences)};
    rec.moves = []; rec.branches = undefined; rec.id = `size${n}-${fences}-${k}`;
    const f = path.join(out, rec.id + ".json");
    fs.writeFileSync(f, JSON.stringify(rec));
    const g = B.load(f), s = B.state(g.positions[0]), goal = s.rules.goals[0][0], cols = s.shape.cols;
    const plies = k === 0 ? 0 : 1 + Math.floor(rand() * Number(pliesArg));
    for (let p = 0; p < plies; p++) {
        let move;
        if (rand() < 0.35) {
            const buf = new Int16Array(8), m = s.pawnMoves(buf), map = s.distanceMap(s.toMove);
            move = buf[0]; for (let i = 1; i < m; i++) if (map[buf[i]] < map[move]) move = buf[i];
        } else {
            const near = [];
            for (let id2 = 0; id2 < s.fences.length; id2++) {
                const a = s.shape.anchors[id2];
                if (Math.abs(Math.floor(a / cols) - Math.floor(goal / cols)) <= 3 && Math.abs(a % cols - goal % cols) <= 3 && s.canPlay(s.H0 + id2)) near.push(s.H0 + id2);
            }
            move = near[Math.floor(rand() * near.length)];
        }
        rec.moves.push({by: s.toMove === g.bot ? "bot" : "human", move: B.Any.toOriginalMove(move, s.shape.rows, cols)});
        s.play(move);
    }
    fs.writeFileSync(f, JSON.stringify(rec));
    const check = B.load(f), s2 = B.state(check.positions.at(-1));
    console.log(rec.id, `${s2.shape.rows}x${s2.shape.cols}`, "opening plies", plies, "routes", s2.dist(0), s2.dist(1), "fences", s2.wallsLeft.join("/"));
}
