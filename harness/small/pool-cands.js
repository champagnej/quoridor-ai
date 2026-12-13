"use strict";
/*
 * The proven positions q-small-hard saved (results/small-hard/proven-pool.jsonl) on the given boards, as solver
 * candidates, so tiny.js select can judge them next to new ones. It proves each again under today's rule.
 *
 *   node harness/small/pool-cands.js out.jsonl [sizes]      sizes: 6x6,7x7
 */
const fs = require("node:fs");
const path = require("node:path");
const C = require("./common.js");

const [out, sizes = "6x6,7x7"] = process.argv.slice(2);
const pool = fs.readFileSync(path.resolve(__dirname, "../../results/small-hard/proven-pool.jsonl"), "utf8")
    .split("\n").filter(Boolean).map(line => JSON.parse(line));
const rows = [];
for (const {puzzle: p, sig, score} of pool) {
    const {rows: h, cols: w} = p.board;
    if (!sizes.split(",").includes(`${h}x${w}`)) continue;
    const {position: at} = p, cell = ([r, c]) => r * w + c;
    const slots = (h - 1) * (w - 1);
    const fences = [...at.fences, ...at.fixed].map(([t, r, c]) => (t === "v" ? slots : 0) + r * (w - 1) + c);
    const c = {frame: p.source.game, rows: h, cols: w, left: at.left, fences: fences.sort((a, b) => a - b),
        p0: cell(at.bottom), p1: cell(at.top), t: at.turn % 2,
        line: p.line.map(move => C.Any.fromOriginalMove(move, h, w)), counted: p.forcedMoves, sig, score};
    const back = C.toPuzzle(c);
    if (back.id !== p.id || !C.same(back.move, p.move)) throw new Error(`${p.id} came back as ${back.id}`);
    rows.push(JSON.stringify(c));
}
fs.writeFileSync(out, rows.join("\n") + "\n");
console.log("pool candidates", rows.length);
