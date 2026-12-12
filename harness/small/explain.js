"use strict";
/*
 * What each asked move does, to name a puzzle's idea by hand.
 *
 *   node harness/small/explain.js proven.jsonl [...]
 *
 * Per asked solver move: how it changes both roads (S = solver, O = opponent), and the opponent's best blocking fence
 * against the solver before and after it ("block 4>1": it took the sting out of their fence).
 */
const fs = require("node:fs");
const C = require("./common.js");
const {notation} = require("./build.js");

// The most one fence of the other side can add to this side's road right now.
function worstBlock(state, side) {
    if (!state.wallsLeft[side ^ 1]) return 0;
    const s = state.clone();
    s.turn = side ^ 1;
    s.markPaths();
    const here = s.dist(side), d = [0, 0];
    let most = 0;
    for (let id = 0; id < s.fences.length; id++) {
        if (!s.fences[id] && s.fenceDistances(id, d)) most = Math.max(most, d[side] - here);
    }
    return most;
}

function explain(entry) {
    const shown = C.Tactics.orient(entry.puzzle);
    const {rows, cols} = shown.board;
    const state = C.Any.State.fromOriginal(C.Tactics.restore(shown, C.Game));
    const me = state.toMove, them = me ^ 1, notes = [];
    const asked = 2 * shown.forcedMoves - 1;
    shown.line.forEach((move, ply) => {
        const code = C.Any.fromOriginalMove(move, rows, cols);
        const mine = state.dist(me), theirs = state.dist(them), block = worstBlock(state, me);
        const from = state.pos[state.toMove];
        state.play(code);
        const name = notation(move, rows);
        const jump = move[0] && Math.abs(move[0][0] - Math.floor(from / cols)) + Math.abs(move[0][1] - from % cols) === 2;
        const dS = state.winner === -1 ? state.dist(me) - mine : -1, dO = state.winner === -1 ? state.dist(them) - theirs : 0;
        const sign = n => n > 0 ? "+" + n : String(n);
        if (ply % 2 === 0 && ply < asked) {
            notes.push(`${name}${jump ? " (jump)" : ""} S${sign(dS)} O${sign(dO)} block ${block}>${worstBlock(state, me)}`);
        } else if (ply % 2 === 1 && ply < asked) {
            notes.push(`  they ${name}${jump ? " (jump)" : ""} S${sign(dS)} O${sign(dO)}`);
        } else if (jump) notes.push(`  later ${ply % 2 ? "their" : "your"} jump ${name} S${sign(dS)} O${sign(dO)}`);
        else if (!move[0]) notes.push(`  later ${ply % 2 ? "their" : "your"} fence ${name} S${sign(dS)} O${sign(dO)}`);
    });
    const start = C.Any.State.fromOriginal(C.Tactics.restore(shown, C.Game));
    return {road: [start.dist(me), start.dist(them)], notes};
}

if (require.main === module) {
    const {execFileSync} = require("node:child_process");
    const path = require("node:path");
    for (const file of process.argv.slice(2)) {
        const entries = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map(JSON.parse);
        const shown = execFileSync(process.execPath, [path.join(__dirname, "build.js"), "show", file], {encoding: "utf8"})
            .trim().split("\n\n");
        entries.forEach((entry, i) => {
            const {road, notes} = explain(entry);
            console.log(`${shown[i]}\n  roads S${road[0]} O${road[1]}\n  ${notes.join("\n  ")}\n`);
        });
    }
}

module.exports = {explain, worstBlock};
