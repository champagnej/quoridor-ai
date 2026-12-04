"use strict";
// Custom maps (0.13.0): game.js places a map's permanent fences and start squares, rejects broken maps, and the fast
// engine agrees with game.js on every legal move in random games on each starter map, from both sides.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const Q = require("../src/js/engine.js");

const src = path.join(__dirname, "..", "src", "js");
const ctx = vm.createContext({console, performance});
vm.runInContext(fs.readFileSync(path.join(src, "game.js"), "utf8") + "\n;globalThis.Game = Game;", ctx);
vm.runInContext(fs.readFileSync(path.join(src, "ai.js"), "utf8"), ctx);  // Game.clone lives in ai.js
const { Game } = ctx;
global.Game = Game;
const M = require("../src/js/maps.js");

function rng(seed) { return () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296); }

test("starter maps and their turned-around versions are playable", () => {
    for (const m of M.SAMPLES) {
        assert.equal(M.problem(m), null, m.name);
        assert.equal(M.problem(M.rotate(m)), null, m.name + " (side 2)");
        assert.deepEqual(M.rotate(M.rotate(m)), m);
    }
});

test("broken maps are rejected with a reason", () => {
    const base = {bottom: [8, 4], top: [0, 4], fences: []};
    assert.match(M.problem({...base, fences: [["h", 2, 2], ["h", 2, 3]]}), /overlaps/);
    assert.match(M.problem({...base, fences: [["h", 2, 2], ["v", 2, 2]]}), /overlaps/);
    assert.match(M.problem({...base, bottom: [0, 4]}), /goal row/);
    assert.match(M.problem({...base, top: [8, 4], bottom: [8, 4]}), /goal row|same square/);
    assert.match(M.problem({...base, bottom: [8, 0], fences: [["h", 7, 0], ["v", 7, 1]]}), /no path/);
});

test("a map game starts with its fences down, nobody's fences spent, and the first player to move", () => {
    const m = M.SAMPLES[0];
    for (const humanFirst of [true, false]) {
        const g = new Game(humanFirst, false, {human: 7, bot: 3}, m);
        assert.equal(g.turn, 0);
        const human = g.board.pawns.find(p => p.isHumanSide), bot = g.board.pawns.find(p => !p.isHumanSide);
        assert.deepEqual([human.position.row, human.position.col], m.bottom);
        assert.deepEqual([bot.position.row, bot.position.col], m.top);
        assert.equal(human.numberOfLeftWalls, 7);
        assert.equal(bot.numberOfLeftWalls, 3);
        const s = Q.State.fromOriginal(g);
        assert.equal(s.numWalls, m.fences.length);
        assert.equal(s.turn, 0);
    }
});

test("links carry a map exactly, names included", () => {
    const m = {...M.SAMPLES[1], name: "Café maze ✓"};
    const back = M.decode(M.encode(m));
    assert.equal(back.name, m.name);
    assert.deepEqual(back.fences, m.fences);
    assert.deepEqual([back.bottom, back.top], [m.bottom, m.top]);
    assert.doesNotMatch(M.encode(m), /[+/=]/);
});

test("map links load in the browser and reject broken maps", () => {
    const browser = vm.createContext({atob, btoa});
    for (const file of ["game.js", "maps.js"]) {
        vm.runInContext(fs.readFileSync(path.join(src, file), "utf8"), browser);
    }
    assert.equal(browser.QMaps.fromHash("#about"), null);
    assert.equal(browser.QMaps.fromHash("#map=" + M.encode(M.SAMPLES[0])).name, "Two lanes");
    assert.throws(() => browser.QMaps.fromHash("#map=e30"), /Invalid map link/);
    const broken = {...M.SAMPLES[0], top: [8, 1]};
    assert.throws(() => browser.QMaps.fromHash("#map=" + M.encode(broken)), /goal row/);
});

test("a shared map matches a saved copy regardless of fence placement order", () => {
    const map = M.SAMPLES[1];
    const same = {...map, fences: [...map.fences].reverse()};
    assert.equal(M.findIdentical(M.SAMPLES, same), 1);
    assert.equal(M.findIdentical(M.SAMPLES, {...same, walls: {bottom: 10, top: 0}}), -1);
    assert.equal(M.findIdentical(M.SAMPLES, {...same, name: "Another map"}), -1);
});

test("the engine agrees with game.js on every map position (random games)", () => {
    const pbuf = new Int32Array(16);
    let positions = 0;
    const legacy = M.SAMPLES.filter(Game.supportsMap).map(({name, fences, bottom, top, walls}) =>
        ({v: 1, name, fences, bottom, top, walls}));
    for (const base of legacy) for (const m of [base, M.rotate(base)]) for (let gi = 0; gi < 6; gi++) {
        const r = rng(7 + gi * 31 + m.fences.length), g = new Game(gi % 2 === 0, false, null, m);
        for (let ply = 0; ply < 120 && g.winner === null; ply++) {
            const s = Q.State.fromOriginal(g);
            const mine = [...pbuf.slice(0, s.pawnMoves(pbuf))].sort((a, b) => a - b);
            const theirs = [];
            const v = g.validNextPositions;
            for (let rr = 0; rr < 9; rr++) for (let c = 0; c < 9; c++) if (v[rr][c]) theirs.push(rr * 9 + c);
            assert.deepEqual(mine, theirs, `${m.name} ply ${ply}: pawn moves`);
            const walls = [];
            if (g.pawnOfTurn.numberOfLeftWalls > 0) for (let rr = 0; rr < 8; rr++) for (let c = 0; c < 8; c++) {
                const h = g.validNextWalls.horizontal[rr][c] && g.testIfExistPathsToGoalLinesAfterPlaceHorizontalWall(rr, c);
                const vv = g.validNextWalls.vertical[rr][c] && g.testIfExistPathsToGoalLinesAfterPlaceVerticalWall(rr, c);
                assert.equal(s.canPlay(Q.H0 + rr * 8 + c), h, `${m.name} ply ${ply}: hwall ${rr},${c}`);
                assert.equal(s.canPlay(Q.V0 + rr * 8 + c), vv, `${m.name} ply ${ply}: vwall ${rr},${c}`);
                if (h) walls.push(Q.H0 + rr * 8 + c);
                if (vv) walls.push(Q.V0 + rr * 8 + c);
            }
            positions++;
            const pick = r() < 0.65 || walls.length === 0 ? theirs[(r() * theirs.length) | 0] : walls[(r() * walls.length) | 0];
            const move = Q.toOriginalMove(pick);
            assert.ok(g.doMove(move, true), `${m.name} ply ${ply}: game.js refused ${JSON.stringify(move)}`);
        }
    }
    assert.ok(positions > 500, "too few positions: " + positions);
});

test("analysis replays a map game on the side it was played, with its fences", () => {
    const A = require("../src/js/analysis.js");
    const base = M.SAMPLES[0], played = M.rotate(base), fences = {human: 4, bot: 12};
    const g = new Game(false, false, fences, played), moves = [], r = rng(99), pbuf = new Int32Array(16);
    for (let ply = 0; ply < 40 && g.winner === null; ply++) {
        const s = Q.State.fromOriginal(g), n = s.pawnMoves(pbuf);
        let m = pbuf[(r() * n) | 0];
        if (r() < 0.3) for (let k = 0; k < 20; k++) { const w = Q.H0 + ((r() * 128) | 0); if (s.canPlay(w)) { m = w; break; } }
        const move = Q.toOriginalMove(m);
        assert.ok(g.doMove(move, true));
        moves.push({by: ply % 2 ? "human" : "bot", move});
    }
    const record = {humanFirst: false, fences, map: {map: M.clean(base), side: 2}, moves};
    const positions = A.replay(record, Game);
    const last = positions[positions.length - 1];
    assert.equal(positions.length, moves.length + 1);
    assert.deepEqual(Q.State.fromOriginal(last).pos, Q.State.fromOriginal(g).pos);
    assert.deepEqual([...Q.State.fromOriginal(last).wallsLeft], [...Q.State.fromOriginal(g).wallsLeft]);
});

test("v1 objects and links upgrade with the original board, goals and fence counts", () => {
    const {name, fences, bottom, top, walls} = M.SAMPLES[0];
    const legacy = {v: 1, name, fences, bottom, top, walls};
    const link = Buffer.from(JSON.stringify(legacy)).toString("base64url");
    assert.deepEqual(M.fromHash("#map=" + link), M.SAMPLES[0]);
    assert.deepEqual(M.clean(legacy), M.SAMPLES[0]);
    const game = new Game(false, false, null, legacy);
    assert.equal(game.engineCompatible, true);
    assert.equal(game.pawn0.goalRow, 8);
    assert.equal(game.pawn1.goalRow, 0);
});

test("compact v2 links preserve custom maps, and goal and barrier placement order doesn't matter", () => {
    const map = {...M.SAMPLES[3], walls: {bottom: 5, top: 13}, fences: [["h", 0, 0], ["v", 4, 0]]};
    const copy = M.fromHash("#map=" + M.encode(map));
    assert.deepEqual(copy, map);
    const turned = M.rotate(map);
    assert.deepEqual(turned.barriers, [[4, 4], [3, 3], [2, 2]]);
    assert.deepEqual(turned.fences, [["h", 5, 5], ["v", 1, 5]]);
    assert.deepEqual(turned.goals.bottom, [[0, 6], [0, 0]]);
    assert.deepEqual(turned.walls, {bottom: 13, top: 5});
    assert.deepEqual(M.rotate(turned), map);
    assert.equal(M.findIdentical([map], {...map, barriers: [...map.barriers].reverse(),
        goals: {...map.goals, bottom: [...map.goals.bottom].reverse()}}), 0);
});

test("resizing keeps in-bounds edits, restores missing starts and goals, and scales default fence counts", () => {
    const map = M.clean({size: 15, bottom: [14, 14], top: [1, 1],
        fences: [["h", 2, 0], ["v", 1, 4]], barriers: [[3, 2], [2, 5]],
        goals: {bottom: [[0, 4], [1, 7]], top: [[14, 4]]}, walls: {top: 3}});
    const next = M.resize(map, 5);
    assert.deepEqual(next.fences, [["h", 2, 0]]);
    assert.deepEqual(next.barriers, [[3, 2]]);
    assert.deepEqual(next.bottom, [4, 2]);
    assert.deepEqual(next.top, [1, 1]);
    assert.deepEqual(next.goals, {bottom: [[0, 4]], top: M.defaultGoals(5).top});
    assert.deepEqual(next.walls, {bottom: 5, top: 3});
    assert.equal(M.clean({size: 19}).walls.bottom, 20);
    assert.match(M.problem({...map, size: 20}), /size/);
});

test("barriers block steps and straight jumps, opening both diagonals", () => {
    const map = M.clean({size: 5, bottom: [3, 2], top: [2, 2], barriers: [[1, 2], [3, 3]]});
    const g = new Game(true, false, null, map);
    assert.equal(g.movePawn(3, 3, true), false);
    assert.equal(g.movePawn(1, 2, true), false);
    assert.equal(g.validNextPositions[2][1], true);
    assert.equal(g.validNextPositions[2][3], true);
    assert.equal(new Game(true, false, null, {...map, barriers: []}).validNextPositions[1][2], true);
    const clone = Game.clone(g);
    assert.equal(clone.pawnOfTurn.isHumanSide, true);
    assert.equal(clone.size, 5);
    assert.equal(clone.engineCompatible, true);
    assert.equal(clone.movePawn(2, 3, true), true);
    assert.equal(g.turn, 0);
});

test("fences run along barriers by default, and the barrier's own edges stay closed", () => {
    const map = M.clean({size: 5, barriers: [[1, 2]]});
    assert.equal(map.barrierFences, undefined);
    const g = new Game(true, false, null, map);
    // Path test then placement: the fence's other half closes (0,1)-(1,1), the barrier keeps (0,2)-(1,2) closed.
    assert.equal(g.testIfExistPathsToGoalLinesAfterPlaceHorizontalWall(0, 1), true);
    assert.equal(g.openWays.upDown[0][2], false);
    assert.equal(g.placeHorizontalWall(0, 1, true), true);
    assert.equal(g.openWays.upDown[0][1], false);
    assert.equal(g.openWays.upDown[0][2], false);
    assert.equal(M.problem({...map, fences: [["h", 0, 2]]}), null);
    const off = M.decode(M.encode({...map, barrierFences: false}));
    assert.equal(off.barrierFences, false);
    assert.equal(M.decode(M.encode(map)).barrierFences, undefined);
});

test("with barrierFences off, fences need four open squares, including at the board edges", () => {
    const map = M.clean({size: 5, barriers: [[1, 2]], barrierFences: false});
    const g = new Game(true, false, null, map);
    for (const [r, c] of [[0, 1], [1, 2], [4, 2], [0, 4], [-1, 1]]) {
        assert.equal(g.placeHorizontalWall(r, c, true), false);
        assert.equal(g.placeVerticalWall(r, c, true), false);
    }
    assert.equal(g.placeHorizontalWall(3, 3, true), true);
    assert.match(M.problem({...map, fences: [["h", 0, 2]]}), /touches a barrier/);
    assert.match(M.problem({...map, fences: [["v", 0, 4]]}), /off the board/);
    assert.match(M.problem({...map, bottom: [1, 2]}), /start square is on a barrier/);
    assert.match(M.problem({...map, goals: {...map.goals, bottom: [[1, 2]]}}), /goal square is on a barrier/);
});

test("any goal square wins, and walls must preserve a path to at least one goal", () => {
    const map = M.clean({size: 5, bottom: [3, 2], top: [0, 2],
        goals: {bottom: [[2, 2], [3, 3]], top: [[4, 4]]}});
    for (const goal of map.goals.bottom) {
        const g = new Game(true, false, null, map);
        assert.equal(g.doMove([goal, null, null], true), true);
        assert.equal(g.winner, g.pawn0);
    }
    assert.match(M.problem({...map, goals: {...map.goals, bottom: []}}), /needs a goal/);
    assert.match(M.problem({...map, bottom: [2, 2]}), /own goal square/);
    const corridor = M.clean({size: 5, bottom: [4, 0], top: [0, 2], barriers: [[2, 2], [2, 3], [2, 4]],
        goals: {bottom: [[0, 0], [0, 4]], top: [[0, 4]]}});
    const g = new Game(true, false, null, corridor);
    assert.equal(g.validNextWalls.horizontal[2][0], true);
    assert.equal(g.placeHorizontalWall(2, 0, true), false);
    assert.match(M.problem({...corridor, fences: [["h", 2, 0]]}), /no path/);
    corridor.goals.bottom.push([4, 4]);
    assert.equal(new Game(true, false, null, corridor).placeHorizontalWall(2, 0, true), true);
});

test("a map game's margin counts the loser's steps to their own goal squares, around barriers", () => {
    const map = M.clean({size: 5, bottom: [3, 2], top: [0, 0], barriers: [[1, 0], [1, 1]],
        goals: {bottom: [[2, 2]], top: [[4, 0]]}});
    const g = new Game(true, false, null, map);
    assert.equal(g.winMargin(), null);
    assert.equal(g.doMove([[2, 2], null, null], true), true);
    // The top pawn must go around the barriers: right two, down four, left two.
    assert.equal(g.winMargin(), 8);
});

test("seeded legal games finish on 5, 9 and 15 square custom boards", () => {
    const AI = vm.runInContext("AI", ctx);
    for (const size of [5, 9, 15]) for (let i = 0; i < 6; i++) {
        const m = size - 1, mid = Math.floor(m / 2), r = rng(size * 7 + i);
        const map = M.clean({size, barriers: [[mid, 0], [mid, m]],
            goals: {bottom: [[0, 0], [0, m]], top: [[m, 0], [m, m]]}});
        const g = new Game(i % 2 === 0, false, null, i % 3 ? map : M.rotate(map));
        for (let ply = 0; ply < 350 && g.winner === null; ply++) {
            let moves = [];
            if (g.pawnOfTurn.numberOfLeftWalls > 0 && r() < 0.2) {
                moves = [...g.getArrOfValidNoBlockNextHorizontalWallPositions().map(at => [null, at, null]),
                    ...g.getArrOfValidNoBlockNextVerticalWallPositions().map(at => [null, null, at])];
            }
            if (!moves.length) {
                const positions = r() < 0.8 ? AI.chooseShortestPathNextPawnPositionsThoroughly(g).map(p => [p.row, p.col])
                    : g.getArrOfValidNextPositionTuples();
                moves = positions.map(pos => [pos, null, null]);
            }
            assert.ok(moves.length, "no legal moves at ply " + ply);
            assert.equal(g.doMove(moves[Math.floor(r() * moves.length)], true), true);
        }
        assert.ok(g.winner, size + " square game did not finish");
        assert.ok(g.winner.isGoal(g.winner.position.row, g.winner.position.col));
    }
});

test("non-9x9 records replay for Continue and engine analysis", () => {
    const A = require("../src/js/analysis.js");
    const map = M.SAMPLES[3], rotated = M.rotate(map);
    const g = new Game(false, false, null, rotated);
    const move = [g.getArrOfValidNextPositionTuples()[0], null, null];
    assert.equal(g.doMove(move, true), true);
    const record = {humanFirst: false, map: {map, side: 2}, moves: [{by: "bot", move}]};
    const positions = A.replay(record, Game);
    assert.equal(positions[1].size, rotated.size);
    assert.deepEqual(positions[1].board.pawns, g.board.pawns);
    const analysis = [];
    A.analyze(positions, 4, null, result => analysis.push(result));
    assert.equal(analysis.length, 2);
    for (const result of analysis) {
        assert.ok(positions[result.ply].isPossibleNextMove(result.bestMove));
        assert.ok(result.humanChance >= 0 && result.humanChance <= 1);
    }
});

test("analysis scores a 9x9 map with a barrier jump onto a custom goal", () => {
    const A = require("../src/js/analysis.js");
    const weights = {self: {}};
    vm.runInNewContext(fs.readFileSync(path.join(src, "net-weights.js"), "utf8"), weights);
    const map = M.clean({bottom: [3, 2], top: [2, 2], barriers: [[1, 2]],
        goals: {bottom: [[2, 1], [0, 7]], top: [[8, 1]]}});
    const move = [[2, 1], null, null];
    const positions = A.replay({humanFirst: true, map: {map}, moves: [{by: "human", move}]}, Game);
    assert.equal(Game.supportsMap(map), true);
    assert.equal(positions[0].engineCompatible, true);
    assert.equal(positions[1].winner.index, 0);
    const results = [];
    A.analyze(positions, 10, weights.self.QNetWeights, result => results.push(result));
    assert.deepEqual(results[0].bestMove, move);
    assert.equal(results[0].humanChance, 1);
    assert.equal(results[1].humanChance, 1);

    const replies = [];
    const worker = vm.createContext({atob, performance, onmessage: null,
        postMessage: message => replies.push(message), setTimeout: fn => fn()});
    worker.self = worker;
    worker.importScripts = file => vm.runInContext(fs.readFileSync(path.join(src, file), "utf8"), worker);
    worker.importScripts("worker.js");
    for (const simulations of [2500, 7500, 20000, 60000, "expert"]) {
        worker.onmessage({data: {game: structuredClone(positions[0]), numOfMCTSSimulations: simulations}});
        const reply = structuredClone(replies.at(-1));
        assert.deepEqual(reply.move, move);
        assert.equal(reply.stats.winRate, 1);
    }
});

test("a pawn-only map can leave both pawns stuck with no winner", () => {
    const {Bot} = require("../src/js/bot.js");
    const map = M.clean({bottom: [0, 0], top: [0, 1], walls: {bottom: 0, top: 0},
        barriers: [[0, 2], [1, 0], [1, 1]], goals: {bottom: [[0, 1]], top: [[0, 0]]}});
    const g = new Game(true, false, null, map);
    assert.equal(g.getArrOfValidNextPositionTuples().length, 0);
    const s = Q.State.fromOriginal(g), bot = new Bot({maxIters: 10, marginPlay: 1});
    assert.equal(bot.chooseMove(s), -1);
    assert.equal(bot.lastStats.winRate, 0.5);
    assert.equal(s.winner, -1);
    s.wallsLeft[0] = 1;
    assert.ok(s.canPlay(bot.chooseMove(s)));
});

test("every worker level reports a win chance on every generic board size", () => {
    const replies = [], worker = vm.createContext({atob, performance, onmessage: null,
        postMessage: message => replies.push(message), setTimeout: fn => fn()});
    worker.self = worker;
    worker.importScripts = file => vm.runInContext(fs.readFileSync(path.join(src, file), "utf8"), worker);
    worker.importScripts("worker.js");
    for (let size = 5; size <= 19; size++) {
        if (size === 9) continue;
        const last = size - 1;
        const map = M.clean({size, bottom: [last - 1, last], top: [0, 2],
            goals: {bottom: [[last, last]], top: [[last, 2]]}});
        const game = new Game(true, false, null, map);
        for (const simulations of [2500, 7500, 20000, 60000, "expert"]) {
            worker.onmessage({data: {game: structuredClone(game), numOfMCTSSimulations: simulations}});
            const reply = structuredClone(replies.at(-1));
            assert.deepEqual(reply.move, [[last, last], null, null]);
            assert.equal(reply.stats.winRate, 1);
            assert.equal(reply.stats.solved, 0);
        }
    }
});
