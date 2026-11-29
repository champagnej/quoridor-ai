"use strict";
// Two official rules (Gigamic rulebook, "Face to face" and "Game") not pinned by rules.test.js,
// checked on both the original game.js and the fast engine.
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadOriginal } = require("../harness/load-original.js");
const Q = require("../src/js/engine.js");
const { isLegal } = require("../harness/match.js");
const { Game } = loadOriginal();

const cells = grid => { const out = []; for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) if (grid[r][c]) out.push([r, c]); return out; };

test("a fence between facing pawns rules out the jump (no jump, no diagonal)", () => {
    // "When two pawns face each other on neighbouring squares which are not separated by a fence..."
    const game = new Game(true);
    Object.assign(game.board.pawns[0].position, { row: 4, col: 4 });
    Object.assign(game.board.pawns[1].position, { row: 3, col: 4 });
    assert.equal(game.doMove([null, [3, 4], null], true), true); // fence between rows 3 and 4, cols 4-5
    game.turn = 0;
    game._validNextPositionsUpdated = false;
    assert.deepEqual(cells(game.validNextPositions), [[4, 3], [4, 5], [5, 4]]);
    // The engine agrees.
    const s = Q.State.fromOriginal(game);
    const buf = new Int16Array(8), n = s.pawnMoves(buf);
    assert.deepEqual([...buf.slice(0, n)].sort((a, b) => a - b), [4 * 9 + 3, 4 * 9 + 5, 5 * 9 + 4]);
});

test("a player with no fences left must move the pawn", () => {
    // "When he has run out of fences, the player must move his pawn."
    const game = new Game(true);
    game.board.pawns[0].numberOfLeftWalls = 0;
    const s = Q.State.fromOriginal(game);
    for (let m = Q.H0; m < Q.V0 + 64; m++) assert.equal(s.canPlay(m), false, `engine allows wall ${m}`);
    assert.equal(isLegal(game, [null, [3, 3], null]), false);
    assert.equal(isLegal(game, [null, null, [3, 3]]), false);
    assert.equal(isLegal(game, [[7, 4], null, null]), true);
});
