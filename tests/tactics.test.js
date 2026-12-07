"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const {loadReferee} = require("../harness/map-start.js");
const {prove} = require("../harness/find-puzzles.js");
const Any = require("../src/js/engine-any.js");
const Exact = require("../src/js/exact.js");
const {Prover, playOut, raceTable} = require("../src/js/prover.js");
const Simple = require("../src/js/simple-solvers.js");
const Tactics = require("../src/js/tactics.js");
const puzzles = require("../src/data/puzzles.json");
const fencePuzzles = require("../src/data/puzzles-fences.json");
const {Game} = loadReferee(path.resolve(__dirname, "../src/js"));

function legalMoves(game) {
    const rows = game.size, cols = game.width;
    const count = rows * cols + 2 * (rows - 1) * (cols - 1);
    return Array.from({length: count}, (_, i) => Any.toOriginalMove(i, rows, cols))
        .filter(move => Tactics.checkMove(game, move, move) === "correct");
}

test("tactics distinguishes the answer, a legal losing move, and an illegal move", () => {
    const puzzle = puzzles.find(p => p.move[1] || p.move[2]);
    const game = Tactics.restore(puzzle, Game);
    const other = legalMoves(game).find(move => JSON.stringify(move) !== JSON.stringify(puzzle.move));
    assert.equal(Tactics.checkMove(game, structuredClone(puzzle.move), puzzle.move), "correct");
    assert.equal(Tactics.checkMove(game, other, puzzle.move), "wrong");
    const {row, col} = game.pawnOfTurn.position;
    assert.equal(Tactics.checkMove(game, [[row, col], null, null], puzzle.move), "illegal");
});

test("daily tactics stays the same across time zones and changes at UTC midnight", () => {
    const day = Tactics.dailyPuzzle(puzzles, new Date("2026-12-05T00:00:00Z"));
    assert.equal(day, Tactics.dailyPuzzle(puzzles, new Date("2026-12-04T18:00:00-06:00")));
    assert.equal(day, Tactics.dailyPuzzle(puzzles, new Date("2026-12-06T08:59:59+09:00")));
    assert.notEqual(day, Tactics.dailyPuzzle(puzzles, new Date("2026-12-06T00:00:00Z")));
});

test("every shipped puzzle has the advertised legal alternatives and a legal line to the mover's goal", () => {
    assert.ok(puzzles.length >= 200);
    assert.equal(new Set(puzzles.map(p => p.id)).size, puzzles.length);
    for (const puzzle of puzzles) {
        const game = Tactics.restore(puzzle, Game);
        const mover = game.pawnIndexOfTurn;
        assert.equal(puzzle.side, mover === 0 ? "White" : "Black", puzzle.id);
        assert.equal(legalMoves(game).length, puzzle.losingMoves + 1, puzzle.id);
        assert.deepEqual(puzzle.move, puzzle.line[0], puzzle.id);
        for (const move of puzzle.line) {
            assert.equal(game.winner, null, puzzle.id);
            assert.equal(game.doMove(move, true), true, puzzle.id);
        }
        assert.equal(game.winner?.index, mover, puzzle.id);
    }
});

test("proof rejects two winning moves, and the shipped puzzles prove again", () => {
    const map = {size: 5, bottom: [1, 1], top: [0, 1]};
    const game = new Game(true, false, {human: 0, bot: 0}, map);
    assert.equal(prove(Any.State.fromOriginal(game), 500, 3).proven, false);

    // The shipped puzzles prove again with the round 2 prover: the same key move and the same refuted moves.
    let confirmed = 0;
    for (const puzzle of puzzles.slice(0, 6)) {
        const state = Any.State.fromOriginal(Tactics.restore(puzzle, Game));
        const result = new Prover(state, {ms: 3000}).unique(7);
        if (!result) continue;
        confirmed++;
        assert.deepEqual(Any.toOriginalMove(result.move, puzzle.board.rows, puzzle.board.cols), puzzle.move, puzzle.id);
        assert.equal(result.losses.length, puzzle.losingMoves, puzzle.id);
    }
    assert.ok(confirmed >= 3, `only ${confirmed} of 6 puzzles proved again`);
});

test("tactics labs filter serves only puzzles with fences in hand and supports multi-move stepping", () => {
    const zeroFence = puzzles.find(p => !Tactics.hasFencesInHand(p));
    const withFence = fencePuzzles[0];
    assert.ok(zeroFence, "legacy set still keeps 0-fence puzzles");
    assert.equal(Tactics.hasFencesInHand(zeroFence), false);
    assert.equal(Tactics.hasFencesInHand(withFence), true);
    assert.deepEqual(Tactics.servedPuzzles([zeroFence, withFence], true), [withFence]);
    assert.deepEqual(Tactics.servedPuzzles([zeroFence, withFence], false), [zeroFence, withFence]);

    const multi = fencePuzzles.find(p => p.forcedMoves >= 3);
    assert.ok(multi);
    assert.equal(Tactics.forcedCount(multi), multi.forcedMoves);
    assert.equal(Tactics.isSolvedAt(multi, 1), false);
    assert.equal(Tactics.isSolvedAt(multi, 2 * multi.forcedMoves - 2), false);
    assert.equal(Tactics.isSolvedAt(multi, 2 * multi.forcedMoves - 1), true);
    const g = Tactics.restore(multi, Game);
    assert.equal(Tactics.checkMove(g, multi.line[0], Tactics.expectedMove(multi, 0)), "correct");
    g.doMove(multi.line[0], true);
    g.doMove(multi.line[1], true);
    assert.equal(Tactics.checkMove(g, multi.line[2], Tactics.expectedMove(multi, 2)), "correct");
});

test("prover defender tie-break marches toward its goal on the 12/6 reference puzzle", () => {
    const ref = puzzles.find(p => p.id === "selfplay-9x9-6060:19");
    assert.ok(ref);
    const state = Any.State.fromOriginal(Tactics.restore(ref, Game));
    const res = new Prover(state, {ms: 3000}).unique(7);
    assert.ok(res);
    const line = playOut(state, state.toMove, res);
    assert.ok(line);
    const cur = state.clone();
    const mover = cur.toMove;
    for (let ply = 0; ply < line.length; ply++) {
        const beforeDist = cur.dist(cur.toMove);
        const turnSide = cur.toMove;
        cur.play(line[ply]);
        if (turnSide !== mover) {
            assert.ok(cur.dist(turnSide) <= beforeDist, `defender stepped away from goal at ply ${ply}`);
        }
    }
    assert.equal(cur.winner, mover);
});

test("every served fence puzzle has fences in hand, 2-4 forced moves, fails simple solvers and Novice, and replays to win", () => {
    assert.ok(fencePuzzles.length >= 100, `expected >= 100 puzzles, got ${fencePuzzles.length}`);
    assert.equal(new Set(fencePuzzles.map(p => p.id)).size, fencePuzzles.length);

    let fenceAnswers = 0, pawnWithFences = 0;
    for (const puzzle of fencePuzzles) {
        assert.equal(Tactics.hasFencesInHand(puzzle), true, `${puzzle.id} must have fences in hand`);
        assert.ok(puzzle.forcedMoves >= 2 && puzzle.forcedMoves <= 4, `${puzzle.id} forcedMoves=${puzzle.forcedMoves}`);
        assert.ok(puzzle.verification === "proven" || puzzle.verification === "checked", puzzle.id);
        assert.ok(typeof puzzle.botLevel === "string" && puzzle.botLevel.length > 0, puzzle.id);
        assert.ok((puzzle.levels?.Novice ?? 5) <= 2, `${puzzle.id} Novice solved ${puzzle.levels?.Novice}/5`);
        assert.ok(puzzle.fools.includes("shortest-path") && puzzle.fools.includes("greedy"), puzzle.id);

        const game = Tactics.restore(puzzle, Game);
        const mover = game.pawnIndexOfTurn;
        assert.equal(puzzle.side, mover === 0 ? "White" : "Black", puzzle.id);
        assert.equal(legalMoves(game).length, puzzle.losingMoves + 1, puzzle.id);
        assert.deepEqual(puzzle.move, puzzle.line[0], puzzle.id);

        if (puzzle.move[0] === null) fenceAnswers++;
        else if (game.pawnOfTurn.numberOfLeftWalls > 0) pawnWithFences++;

        // Simple solvers (shortest-path and greedy) must both pick a wrong (losing) first move.
        const state0 = Any.State.fromOriginal(game);
        const spMove = Any.toOriginalMove(Simple.shortestPath(state0), puzzle.board.rows, puzzle.board.cols);
        const grMove = Any.toOriginalMove(Simple.greedy(state0), puzzle.board.rows, puzzle.board.cols);
        assert.equal(Tactics.checkMove(game, spMove, puzzle.move), "wrong", `${puzzle.id} shortest-path matched answer`);
        assert.equal(Tactics.checkMove(game, grMove, puzzle.move), "wrong", `${puzzle.id} greedy matched answer`);

        // Full answer line replays legally to the mover's goal.
        for (const move of puzzle.line) {
            assert.equal(game.winner, null, puzzle.id);
            assert.equal(game.doMove(move, true), true, puzzle.id);
        }
        assert.equal(game.winner?.index, mover, puzzle.id);
    }

    assert.ok(fenceAnswers >= Math.ceil(fencePuzzles.length / 3),
        `expected >= 1/3 fence answers, got ${fenceAnswers}/${fencePuzzles.length}`);
    assert.ok(pawnWithFences >= 10, `expected pawn answers with fences in hand, got ${pawnWithFences}`);
});

test("proven fence puzzles re-verify with exact.js that only the answer wins and simple solvers lose", () => {
    const sample = fencePuzzles.filter(p => p.verification === "proven" &&
        p.board.rows * p.board.cols <= 30 && p.position.left[0] + p.position.left[1] <= 3).slice(0, 6);
    assert.ok(sample.length >= 4);
    let confirmed = 0;
    for (const puzzle of sample) {
        const game = Tactics.restore(puzzle, Game);
        const state = Any.State.fromOriginal(game);
        const res = Exact.solve(state, {maxNodes: 1.5e6, timeMs: 3000});
        if (!res || !res.complete) continue;
        confirmed++;
        assert.equal(res.moverWins, true, puzzle.id);
        assert.equal(res.wins.length, 1, `${puzzle.id} expected 1 exact win, got ${res.wins.length}`);
        assert.deepEqual(Any.toOriginalMove(res.wins[0], puzzle.board.rows, puzzle.board.cols), puzzle.move, puzzle.id);
        assert.equal(res.wins.includes(Simple.shortestPath(state)), false, `${puzzle.id} shortest-path won`);
        assert.equal(res.wins.includes(Simple.greedy(state)), false, `${puzzle.id} greedy won`);
    }
    assert.ok(confirmed >= 4, `only ${confirmed} of ${sample.length} proven fence puzzles re-verified`);
});

test("no served fence puzzle line has a defender step away from its goal while an equally good move exists", () => {
    for (const puzzle of fencePuzzles) {
        const game = Tactics.restore(puzzle, Game);
        const mover = game.pawnIndexOfTurn;
        const rows = puzzle.board.rows, cols = puzzle.board.cols;
        for (let ply = 0; ply < puzzle.line.length; ply++) {
            const mv = puzzle.line[ply];
            const stBefore = Any.State.fromOriginal(game);
            const defSide = stBefore.toMove;
            const myBefore = stBefore.dist(defSide);
            game.doMove(mv, true);
            if (defSide === mover || mv[0] === null) continue;
            const stAfter = Any.State.fromOriginal(game);
            const myAfter = stAfter.dist(defSide);
            if (myAfter <= myBefore) continue;

            // Checked puzzles must never pick a backward defender step when a forward pawn step exists.
            if (puzzle.verification === "checked") {
                const buf = new Int16Array(8), n = stBefore.pawnMoves(buf);
                let hasForward = false;
                for (let k = 0; k < n; k++) {
                    const c = stBefore.clone(); c.play(buf[k]);
                    if (c.dist(defSide) < myBefore) hasForward = true;
                }
                assert.equal(hasForward, false, `${puzzle.id} ply ${ply}: checked defender stepped away from goal`);
            } else if (stBefore.wallsLeft[0] === 0 && stBefore.wallsLeft[1] === 0) {
                // In pawn-only endgames, verify via exact raceTable that every non-backward pawn step loses strictly faster.
                const rt = raceTable(stBefore);
                const chosenCode = mv[0][0] * cols + mv[0][1];
                const jChosen = defSide === 0 ? rt.at(chosenCode, stBefore.pos[1], 1) : rt.at(stBefore.pos[0], chosenCode, 0);
                const chosenPlies = rt.dist[jChosen];
                const chosenOpDist = stAfter.dist(mover);
                const buf = new Int16Array(8), n = stBefore.pawnMoves(buf);
                for (let k = 0; k < n; k++) {
                    const to = buf[k];
                    const c = stBefore.clone(); c.play(to);
                    if (c.dist(defSide) >= myAfter) continue;
                    const j = defSide === 0 ? rt.at(to, stBefore.pos[1], 1) : rt.at(stBefore.pos[0], to, 0);
                    const equallyGood = rt.val[j] === 1 && (rt.dist[j] > chosenPlies ||
                        (rt.dist[j] === chosenPlies && c.dist(mover) >= chosenOpDist));
                    assert.equal(equallyGood, false,
                        `${puzzle.id} ply ${ply}: defender stepped away (${chosenPlies} plies) while a shorter-path step lasted ${rt.dist[j]} plies`);
                }
            }
        }
    }
});
