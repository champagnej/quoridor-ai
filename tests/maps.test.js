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
const ctx = vm.createContext({console});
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
        assert.deepEqual(M.rotate(M.rotate(m)).fences, m.fences.map(f => [...f]));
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
    for (const base of M.SAMPLES) for (const m of [base, M.rotate(base)]) for (let gi = 0; gi < 6; gi++) {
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
