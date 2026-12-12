"use strict";
/*
 * Asserts one puzzle of puzzles-small-hard.json or puzzles-small-search.json is proven, with the app's best-line.js (through fast-line.js, which
 * swaps only the table builder): one winning move at each asked turn, the app's best defense everywhere else, the
 * fence trap, and a line the app's referee accepts.
 */
const assert = require("node:assert/strict");
const C = require("./common.js");
const {FastLine} = require("./fast-line.js");

function assertProven(p, {winTie = -1} = {}) {
    const code = move => C.Any.fromOriginalMove(move, p.board.rows, p.board.cols);
    const state = C.Any.State.fromOriginal(C.Tactics.restore(p, C.Game));
    const me = state.toMove, solver = new FastLine({winTie});  // -1: the rule the small-hard lines were built with; 1: best-line.js since 1.0.42
    assert.equal(p.verification, "proven", p.id);
    assert.deepEqual(solver.value(state), {result: "win", plies: p.plies}, p.id);
    assert.deepEqual(p.line[0], p.move, p.id);

    assert.equal(p.trap.turn, 1, p.id);
    const first = solver.moveValues(state);
    assert.equal(first.filter(m => m.result === "loss").length, p.losingMoves, p.id);
    const tempting = first.find(m => m.move === code(p.trap.move));
    assert.equal(tempting?.result, "loss", `${p.id} trap`);
    const punish = solver.moveValues(tempting.state).filter(m => m.result === "win");
    assert.ok(punish.some(m => m.move === code(p.trap.reply)), `${p.id} trap reply`);
    assert.ok(punish.every(m => m.move >= state.H0), `${p.id}: only a fence punishes the tempting move`);

    const at = state.clone();
    let thought = 0;
    p.line.map(code).forEach((move, ply) => {
        assert.equal(at.winner, -1, p.id);
        if (at.toMove === me && ply < 2 * p.forcedMoves - 1) {
            const wins = solver.moveValues(at).filter(m => m.result === "win");
            assert.deepEqual(wins.map(m => m.move), [move], `${p.id} ply ${ply}`);
            if (move >= at.H0 || !at.isGoal(me, move) && wins[0].state.dist(me) >= at.dist(me)) thought = ply / 2 + 1;
        } else {
            assert.equal(solver.best(at), move, `${p.id} ply ${ply}`);
        }
        at.play(move);
    });
    assert.equal(at.winner, me, p.id);
    // The asked part ends on a move that needs thought: a fence, or a step that does not shorten the road.
    assert.equal(thought, p.forcedMoves, p.id);
}

// The app's referee accepts every move of the stored line, and the game ends. Cheap.
function assertPlayable(p) {
    const game = C.Tactics.restore(p, C.Game);
    p.line.forEach((move, ply) => {
        assert.notEqual(C.Tactics.checkMove(game, move, move), "illegal", `${p.id} ply ${ply} is legal`);
        game.doMove(move, true);
    });
    assert.ok(game.winner !== null, p.id);
}

module.exports = {assertProven, assertPlayable};
