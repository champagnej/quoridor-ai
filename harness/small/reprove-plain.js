"use strict";
/*
 * Opus check: re-proves a seeded random third of puzzles-small-search.json (plus named ids) with plain
 * src/js/best-line.js, not FastLine, so the miner's table builder is not trusted. Same rules as assert-proven.js.
 *
 *   node harness/small/reprove-plain.js SEED PART/PARTS [extra ids...]
 */
const os = require("node:os");
const path = require("node:path");
const C = require("./common.js");
const {BestLine} = require(path.resolve(__dirname, "../../src/js/best-line.js"));
const puzzles = require("../../src/data/puzzles-small-search.json");
try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* not allowed */ }

function seeded(seed) {
    let x = (seed >>> 0) || 1;
    return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
}

// ONLY=id,id,... samples from those puzzles alone (the 6x6/7x7 check samples the 25 new ones).
const only = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;

function sample(seed, extra) {
    const rand = seeded(seed), ids = puzzles.map(p => p.id).filter(id => !only || only.has(id));
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    const pick = new Set(ids.slice(0, Math.ceil(ids.length / 3)));
    extra.forEach(id => pick.add(id));
    return puzzles.filter(p => pick.has(p.id));
}

function check(p) {
    const fail = msg => { throw new Error(`${p.id}: ${msg}`); };
    const code = move => C.Any.fromOriginalMove(move, p.board.rows, p.board.cols);
    const state = C.Any.State.fromOriginal(C.Tactics.restore(p, C.Game));
    const me = state.toMove, solver = new BestLine({keep: 1e6, winTie: 1});
    if (Math.min(...state.wallsLeft) < 1) fail("a side holds no fence");
    const v = solver.value(state);
    if (v.result !== "win" || v.plies !== p.plies) fail(`value ${JSON.stringify(v)} vs ${p.plies}`);
    const first = solver.moveValues(state);
    if (first.filter(m => m.result === "loss").length !== p.losingMoves) fail("losingMoves");
    const tempting = first.find(m => m.move === code(p.trap.move));
    if (tempting?.result !== "loss") fail("trap does not lose");
    const punish = solver.moveValues(tempting.state).filter(m => m.result === "win");
    if (!punish.some(m => m.move === code(p.trap.reply))) fail("trap reply does not win");
    if (!punish.every(m => m.move >= state.H0)) fail("a pawn move also punishes the trap");
    const at = state.clone();
    p.line.map(code).forEach((move, ply) => {
        if (at.winner !== -1) fail(`game over at ply ${ply}`);
        if (at.toMove === me && ply < 2 * p.forcedMoves - 1) {
            const wins = solver.moveValues(at).filter(m => m.result === "win").map(m => m.move);
            if (wins.length !== 1 || wins[0] !== move) fail(`ply ${ply}: winning moves ${wins} vs ${move}`);
        } else if (at.toMove !== me && ply < 2 * p.forcedMoves - 1) {
            const b = solver.best(at);
            if (b !== move) fail(`ply ${ply}: defense ${b} vs stored ${move}`);
        }
        at.play(move);
    });
    if (at.winner !== me) fail("line does not end in a win");
}

if (require.main === module) {
    const [seed, partStr, ...extra] = process.argv.slice(2);
    const [part, parts] = partStr.split("/").map(Number);
    const list = sample(Number(seed), extra).filter((p, i) => i % parts === part - 1);
    let ok = 0;
    for (const p of list) {
        const t = Date.now();
        try { check(p); ok++; console.log(`PASS ${p.id} ${((Date.now() - t) / 1000).toFixed(1)}s`); }
        catch (e) { console.log(`FAIL ${e.message}`); }
    }
    console.log(`DONE part ${part}/${parts}: ${ok}/${list.length} pass`);
}
module.exports = {sample, check};
