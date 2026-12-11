"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Any = require("../src/js/engine-any.js");
const Simple = require("../src/js/simple-solvers.js");
const Tactics = require("../src/js/tactics.js");
const U = require("../harness/puzzle-uniqueness.js");
const puzzles = require("../src/data/puzzles.json");
const {Game} = require("../harness/map-start.js").loadReferee(path.resolve(__dirname, "../src/js"));

test("exact uniqueness checker rejects a position with two winning moves", () => {
    // 5x5 pawn race where White at [1,1] has only one goal step [0,1] vs two winning moves when at [2,1] ahead by 2.
    const map = {size: 5, bottom: [2, 2], top: [0, 0]};
    const game = new Game(true, false, {human: 0, bot: 0}, map);
    // White is 2 steps from row 0, Black is 4 steps from row 4 -> multiple White moves win.
    const res = U.checkUniqueExact(game);
    assert.equal(res.decided, true);
    assert.equal(res.unique, false);
    assert.ok(res.winCount >= 2);
});

test("exact uniqueness checker accepts a unique 1-winning-move position (race and reference 9x9)", () => {
    // 5x5 pawn-only race where White is tied on distance (2 vs 2) and must step straight forward to win.
    const map = {size: 5, bottom: [2, 2], top: [2, 4]};
    const game = new Game(true, false, {human: 0, bot: 0}, map);
    const res = U.checkUniqueExact(game);
    assert.equal(res.decided, true);
    assert.equal(res.unique, true);
    assert.equal(res.method, "exact");
    assert.deepEqual(res.move, [[1, 2], null, null]);

    // Reference 9x9 puzzle selfplay-9x9-6060:19 (Black has 1 fence, White 0).
    const ref = puzzles.find(p => p.id === "selfplay-9x9-6060:19");
    assert.ok(ref);
    const refGame = Tactics.restore(ref, Game);
    const refCheck = U.checkUniqueExact(refGame, {proverMs: 30000});  // a cap, not a speed test: ~7-10 s on this PC (12/11)
    assert.equal(refCheck.decided, true);
    assert.equal(refCheck.unique, true);
    assert.deepEqual(refCheck.move, ref.move);
});

test("bounded MCTS uniqueness checker rejects a multi-win position and accepts a sharp unique win", () => {
    // Open 9x9 where White is 1 move from goal? Wait: dist=2 vs dist=7 -> many moves win.
    const easyWin = new Game(true, false, {human: 3, bot: 1});
    easyWin.board.pawns[0].position.row = 2;
    easyWin.board.pawns[0].position.col = 4;
    easyWin.board.pawns[1].position.row = 1;
    easyWin.board.pawns[1].position.col = 4;
    const multi = U.checkUniqueBounded(easyWin, {
        rootIters: 2000, replyIters: 1500, refuteIters: 1000, borderlineRefuteIters: 1000, seed: 42
    });
    assert.equal(multi.unique, false);

    // Reference 9x9 puzzle checked via bounded MCTS (disabling exact shortcut) also finds the unique fence!
    const ref = puzzles.find(p => p.id === "selfplay-9x9-6060:19");
    const refGame = Tactics.restore(ref, Game);
    const bounded = U.checkUniqueBounded(refGame, {
        rootIters: 8000, replyIters: 6000, refuteIters: 4000, borderlineRefuteIters: 6000, seed: 20261207
    });
    assert.equal(bounded.unique, true);
    assert.equal(bounded.method, "bounded-mcts");
    assert.deepEqual(bounded.move, ref.move);
});

test("greedyBlock and isObviousFirstMove reject shortest-path and greedy-block fences, while allowing quiet moves", () => {
    const game = new Game(true, false, {human: 5, bot: 5});
    // Move pawns to center so horizontal fence directly in front of Black is the max single-fence block.
    game.doMove([[7, 4], null, null], true);
    game.doMove([[1, 4], null, null], true);
    game.doMove([[6, 4], null, null], true);
    game.doMove([[2, 4], null, null], true);
    const st = Any.State.fromOriginal(game);

    const sp = Simple.shortestPath(st);
    const gr = Simple.greedy(st);
    const gb = U.greedyBlock(st);
    const gbSet = U.greedyBlockSet(st);
    assert.ok(gb >= st.H0, "greedyBlock should pick a blocking fence");
    assert.ok(gbSet.has(gb));
    assert.equal(U.isObviousFirstMove(st, sp), true);
    assert.equal(U.isObviousFirstMove(st, gr), true);
    assert.equal(U.isObviousFirstMove(st, gb), true);

    // A distant fence that does not touch Black's shortest path is quiet and NOT obvious.
    const quietFence = U.origToAnyCode(st, [null, [7, 0], null]);
    assert.equal(U.isQuietMove(st, quietFence), true);
    assert.equal(U.isObviousFirstMove(st, quietFence), false);

    // A sideways pawn move does not reduce shortest path -> quiet and NOT obvious.
    const sideStep = U.origToAnyCode(st, [[6, 3], null, null]);
    assert.equal(U.isQuietMove(st, sideStep), true);
    assert.equal(U.isObviousFirstMove(st, sideStep), false);

    // A shortest-path pawn step is NOT quiet.
    assert.equal(U.isQuietMove(st, sp), false);
    // A greedy-block fence that lengthens opponent path is NOT quiet.
    assert.equal(U.isQuietMove(st, gb), false);
});

test("pickStubbornDefender prefers longest resistance and never steps away from goal when an equal move exists", () => {
    // 5x5 pawn-only endgame where Black (defender, goal row 4) is losing to White (goal row 0).
    const map = {size: 5, bottom: [1, 2], top: [2, 2]};
    const game = new Game(true, false, {human: 0, bot: 0}, map);
    game.turn = 1; // Black to move, White wins in 1 anyway unless blocked — put White at [2,0] and Black at [1,4]
    const map2 = {size: 5, bottom: [2, 0], top: [1, 4]};
    const g2 = new Game(true, false, {human: 0, bot: 0}, map2);
    g2.turn = 1; // Black to move (dist 3), White dist 2 -> Black loses in 4 plies regardless of direction.
    const stBefore = Any.State.fromOriginal(g2);
    const def = U.pickStubbornDefender(g2, 0, {bestW: 0, bestN: 0, moves: [], orig: [[0, 4], null, null]});
    assert.ok(def && def[0] !== null);
    g2.doMove(def, true);
    const stAfter = Any.State.fromOriginal(g2);
    assert.ok(stAfter.dist(1) < stBefore.dist(1), "defender must step toward its goal row 4, not away");
});

test("traceForcedLine stops strictly when a second winning move appears", () => {
    // On selfplay-9x9-6060:19, move 0 is uniquely forced, then after defender's reply Black has two equal winning steps,
    // so strict tracing must stop at 1 forced move (returning null when minForced=2).
    const ref = puzzles.find(p => p.id === "selfplay-9x9-6060:19");
    const refGame = Tactics.restore(ref, Game);
    const strict2 = U.traceForcedLine(refGame, {minForced: 2, rejectObviousFirst: false});
    assert.equal(strict2, null);
    const strict1 = U.traceForcedLine(refGame, {minForced: 1, rejectObviousFirst: false});
    assert.ok(strict1);
    assert.equal(strict1.forcedMoves, 1);
    assert.deepEqual(strict1.move, ref.move);
});
