"use strict";
// Differential test: the fast engine (src/js/engine.js) must agree with the original
// game.js on every legal pawn move, every legal wall, the "probable walls" set,
// distances and the winner, position by position over many random games.
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const {loadReferee} = require("../harness/map-start.js");
const {generateMaps} = require("../harness/make-map-set.js");
const { loadOriginal } = require("../harness/load-original.js");
const Q = require("../src/js/engine.js");

const { Game, AI } = loadOriginal();
// QDIFF_FULL=1 runs the long version (about 85 s); the default is quick.
const FULL = process.env.QDIFF_FULL === "1";
const GAMES_A = FULL ? 400 : 60, GAMES_B = FULL ? 300 : 40;

function mulberry32(a) {
    return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function origPawnCells(game) {
    const out = [];
    const v = game.validNextPositions;
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) if (v[r][c]) out.push(r * 9 + c);
    return out.sort((a, b) => a - b);
}

function origLegalWalls(game) {
    const out = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        if (game.validNextWalls.horizontal[r][c] && game.testIfExistPathsToGoalLinesAfterPlaceHorizontalWall(r, c)) out.push(Q.H0 + r * 8 + c);
        if (game.validNextWalls.vertical[r][c] && game.testIfExistPathsToGoalLinesAfterPlaceVerticalWall(r, c)) out.push(Q.V0 + r * 8 + c);
    }
    return out.sort((a, b) => a - b);
}

function origProbable(game) {
    const p = game.probableValidNextWalls, out = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        if (p.horizontal[r][c]) out.push(Q.H0 + r * 8 + c);
        if (p.vertical[r][c]) out.push(Q.V0 + r * 8 + c);
    }
    return out.sort((a, b) => a - b);
}

function engPawnCells(s) {
    const buf = new Int16Array(8);
    const n = s.pawnMoves(buf);
    return Array.from(buf.slice(0, n)).sort((a, b) => a - b);
}

function engLegalWalls(s) {
    const out = [];
    for (let k = 0; k < 64; k++) {
        if (s.canPlaceH(k)) out.push(Q.H0 + k);
        if (s.canPlaceV(k)) out.push(Q.V0 + k);
    }
    return out.sort((a, b) => a - b);
}

function engProbable(s) {
    const buf = new Int16Array(128);
    const n = s.probableWalls(buf);
    return Array.from(buf.slice(0, n)).sort((a, b) => a - b);
}

function refereeDistances(game, pawn) {
    const dist = new Int8Array(81).fill(99), queue = [];
    for (let c = 0; c < 81; c++) if (pawn.isGoal((c / 9) | 0, c % 9)) {
        dist[c] = 0; queue.push(c);
    }
    const ways = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (let i = 0; i < queue.length; i++) {
        const cell = queue[i], row = (cell / 9) | 0, col = cell % 9;
        for (const way of ways) if (game.isOpenWay(row, col, way)) {
            const next = cell + way[0] * 9 + way[1];
            if (dist[next] === 99) { dist[next] = dist[cell] + 1; queue.push(next); }
        }
    }
    return dist;
}

function compare(game, s, where, RefAI = AI) {
    assert.deepStrictEqual(engPawnCells(s), origPawnCells(game), `pawn moves differ ${where}`);
    assert.deepStrictEqual(engLegalWalls(s), origLegalWalls(game), `legal walls differ ${where}`);
    assert.deepStrictEqual(engProbable(s), origProbable(game), `probable walls differ ${where}`);
    for (let i = 0; i < 2; i++) {
        const od = RefAI.getShortestDistanceToGoalFor(game.board.pawns[i], game);
        assert.strictEqual(s.dist(i), od === Infinity ? 99 : od, `dist(${i}) differs ${where}`);
        const map = s.distMap(i, new Int8Array(81));
        assert.strictEqual(map[s.pos[i]], s.dist(i), `distMap(${i}) disagrees with dist ${where}`);
        if (s.rules.custom) {
            assert.deepStrictEqual(map, refereeDistances(game, game.board.pawns[i]), `distMap(${i}) ${where}`);
            assert.strictEqual(s.canReach(i), map[s.pos[i]] !== 99, where);
            const cells = engPawnCells(s), dists = new Int8Array(cells.length);
            s.cellDists(i, cells, cells.length, dists, 0);
            assert.deepStrictEqual([...dists], cells.map(c => map[c]), `cellDists(${i}) ${where}`);
        }
    }
    assert.strictEqual(s.winner, game.winner === null ? -1 : game.winner.index, `winner differs ${where}`);
    // Converting the original position must give the same state as playing the moves.
    const conv = Q.State.fromOriginal(game);
    for (const key of ["pos", "goal", "wallsLeft", "open", "hWall", "vWall", "hOk", "vOk", "probH", "probV"]) {
        assert.deepStrictEqual(Array.from(conv[key]), Array.from(s[key]), `fromOriginal ${key} differs ${where}`);
    }
    assert.strictEqual(conv.turn, s.turn);
    assert.strictEqual(conv.rules.key, s.rules.key);
}

function compareFenceDistance(s, m, where) {
    const after = s.clone();
    after.play(m);
    for (let p = 0; p < 2; p++) assert.strictEqual(s.distAfterFence(p, m), after.dist(p), where);
}

test("engine matches game.js over random games (wall-heavy policy)", () => {
    const rand = mulberry32(12345);
    let positions = 0;
    for (let g = 0; g < GAMES_A; g++) {
        const game = new Game(true);
        const s = Q.State.initial();
        for (let ply = 0; ply < 200 && game.winner === null; ply++) {
            const where = `(game ${g}, ply ${ply})`;
            compare(game, s, where);
            positions++;
            const pawn = origPawnCells(game);
            const walls = game.pawnOfTurn.numberOfLeftWalls > 0 ? origLegalWalls(game) : [];
            // Bias toward walls so games get crowded and path cuts get exercised.
            const useWall = walls.length > 0 && rand() < 0.55;
            const list = useWall ? walls : pawn;
            const m = list[Math.floor(rand() * list.length)];
            assert.ok(s.canPlay(m), `engine refuses a move game.js allows ${where}`);
            if (m >= Q.H0) compareFenceDistance(s, m, where);
            game.doMove(Q.toOriginalMove(m), true);
            s.play(m);
            assert.strictEqual(Q.fromOriginalMove(Q.toOriginalMove(m)), m);
        }
        compare(game, s, `(game ${g}, end)`);
    }
    assert.ok(positions > GAMES_A * 30, `only ${positions} positions checked`);
});

test("engine matches game.js when pawns meet a lot (pawn-heavy policy)", () => {
    const rand = mulberry32(777);
    for (let g = 0; g < GAMES_B; g++) {
        const game = new Game(true);
        const s = Q.State.initial();
        for (let ply = 0; ply < 300 && game.winner === null; ply++) {
            compare(game, s, `(game ${g}, ply ${ply})`);
            const pawn = origPawnCells(game);
            const walls = game.pawnOfTurn.numberOfLeftWalls > 0 ? origLegalWalls(game) : [];
            const list = walls.length > 0 && rand() < 0.15 ? walls : pawn;
            const m = list[Math.floor(rand() * list.length)];
            game.doMove(Q.toOriginalMove(m), true);
            s.play(m);
        }
    }
});

test("engine matches the current referee on seeded maps at every ply", () => {
    const {Game: Referee, AI: RefAI} = loadReferee(path.join(__dirname, "..", "src", "js"));
    const rand = mulberry32(84167);
    const maps = generateMaps(Referee, 64219, FULL ? 36 : 12);
    let positions = 0, winners = 0;
    for (const map of maps) for (const humanFirst of [true, false]) {
        const game = new Referee(humanFirst, false, null, map);
        const s = Q.State.fromOriginal(game).clone();
        for (let ply = 0; ply < 100 && game.winner === null; ply++) {
            const where = `(${map.name}, first: ${humanFirst}, ply ${ply})`;
            compare(game, s, where, RefAI);
            positions++;
            const walls = game.pawnOfTurn.numberOfLeftWalls > 0 ? origLegalWalls(game) : [];
            const pawns = origPawnCells(game);
            const toward = refereeDistances(game, game.pawnOfTurn);
            const shortest = Math.min(...pawns.map(c => toward[c]));
            const choices = walls.length && (pawns.length === 0 || rand() < 0.4) ? walls
                : rand() < 0.65 ? pawns.filter(c => toward[c] === shortest) : pawns;
            if (choices.length === 0) break;
            const move = choices[(rand() * choices.length) | 0];
            assert.ok(s.canPlay(move), where);
            if (move >= Q.H0) compareFenceDistance(s, move, where);
            assert.ok(game.doMove(Q.toOriginalMove(move), true), where);
            s.play(move);
        }
        compare(game, s, `(${map.name}, first: ${humanFirst}, end)`, RefAI);
        if (game.winner) winners++;
    }
    assert.ok(positions > maps.length * 20);
    assert.ok(winners >= maps.length);
});
