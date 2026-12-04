"use strict";
// Tests for the new bot and the no-walls endgame solver.
const test = require("node:test");
const assert = require("node:assert");
const Q = require("../src/js/engine.js");
const E = require("../src/js/endgame.js");
const { Bot } = require("../src/js/bot.js");
const { isLegal, summarize } = require("../harness/match.js");
const { loadOriginal } = require("../harness/load-original.js");

function mulberry32(a) {
    return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function replay(codes) {
    const s = Q.State.initial();
    for (const m of codes) { assert.ok(s.canPlay(m), `illegal move ${m}`); s.play(m); }
    return s;
}

// Found by the Astra review: both sides out of walls, pawn 0 on 29 and pawn 1 on 30.
// 38 wins by force, 39 (the only shortest step) loses by force.
const ASTRA_CODES = [150, 118, 121, 160, 170, 90, 146, 193, 131, 199, 208, 184, 183, 99, 164, 136, 114, 145, 190, 165, 67, 13, 58, 22, 49, 31, 48, 40, 39, 38, 29, 30];

test("no-walls endgame: the bot finds the forced win the original pruning misses", () => {
    const s = replay(ASTRA_CODES);
    assert.strictEqual(s.wallsLeft[0] + s.wallsLeft[1], 0);
    const bot = new Bot({ timeMs: 200 });
    assert.strictEqual(bot.chooseMove(s), 38);
    assert.strictEqual(bot.lastStats.solved, true);
    assert.deepStrictEqual(bot.topLines(), []);
});

test("top lines follow the most visited legal moves on square and rectangular boards", () => {
    const path = require("node:path");
    const Any = require("../src/js/engine-any.js");
    const {loadReferee} = require("../harness/map-start.js");
    const {Game} = loadReferee(path.resolve(__dirname, "../src/js"));
    for (const [rows, cols] of [[9, 9], [5, 5], [7, 5]]) {
        const engine = rows === 9 ? Q : Any;
        const map = rows === 9 ? null : {size: rows, width: cols, bottom: [rows - 1, 2], top: [0, 2],
            walls: {bottom: 10, top: 10}, fences: [], barriers: []};
        const game = new Game(true, false, null, map);
        const state = engine.State.fromOriginal(game);
        const bot = new Bot({maxIters: 1000, openingMoves: 0, reuse: 0, rand: mulberry32(1)});
        const chosen = bot.chooseMove(state);
        const lines = bot.topLines(3, 6);
        assert.strictEqual(lines.length, 3);
        assert.strictEqual(new Set(lines.map(line => line.moves[0])).size, 3);
        const visits = bot.prevRoot.children.map(child => child.n).sort((a, b) => b - a);
        assert.deepStrictEqual(lines.map(line => line.visits), visits.slice(0, 3));
        assert.ok(lines.some(line => line.moves.length > 1));
        assert.deepStrictEqual(bot.topLines(1, 1)[0].moves, lines[0].moves.slice(0, 1));
        for (const {moves, winRate, visits} of lines) {
            const first = bot.prevRoot.children.find(child => child.move === moves[0]);
            assert.strictEqual(winRate, first.w / visits);
            const replay = Game.clone(game);
            assert.ok(moves.length <= 6);
            for (const code of moves) {
                assert.strictEqual(replay.winner, null);
                assert.ok(replay.doMove(engine.toOriginalMove(code, rows, cols), true));
            }
        }
        assert.strictEqual(bot.lastMove, chosen);
        assert.deepStrictEqual(bot.topLines(), lines);
        new Bot({maxIters: 3, openingMoves: 0, reuse: 0}).chooseMove(state);
        assert.deepStrictEqual(bot.topLines(), []);
    }
});

test("scoreWeight 0 keeps the pre-score seeded move choices", () => {
    const raceNet = { value(s) {
        const t = s.turn & 1;
        return 1 / (1 + Math.exp(0.35 * (s.dist(t) - s.dist(t ^ 1))));
    } };
    for (const useNet of [false, true]) {
        const expected = useNet ? [67, 58, 49, 141, 31, 22] : [67, 58, 49, 40, 31, 132];
        for (const opts of [{}, { scoreWeight: 0 }]) {
            const net = useNet ? raceNet : null;
            const bot = new Bot({ net, maxIters: 512, timeMs: Infinity, rand: mulberry32(129), ...opts });
            const s = Q.State.initial(), buf = new Int16Array(8);
            const moves = [];
            for (let ply = 0; ply < 12; ply++) {
                if (ply % 2 === 0) {
                    moves.push(bot.chooseMove(s));
                    s.play(moves.at(-1));
                } else {
                    const n = s.pawnMoves(buf), map = s.distMap(1, new Int8Array(81));
                    let best = buf[0];
                    for (let i = 1; i < n; i++) if (map[buf[i]] < map[best]) best = buf[i];
                    s.play(best);
                }
            }
            assert.deepStrictEqual(moves, expected);
            assert.ok(bot.lastStats.reusedVisits > 0);
        }
    }
});

test("score utility makes search race forward in clearly won and lost positions", () => {
    for (const won of [false, true]) {
        const s = Q.State.initial();
        s.pos.set(won ? [22, 2] : [76, 65]);
        s.wallsLeft.set([0, 1]);
        s.turn = 40;
        assert.ok((won ? 1 : -1) * (s.dist(1) - s.dist(0)) >= 6);
        const winner = won ? 0 : 1;
        const net = { value: state => Number((state.turn & 1) === winner) };
        const bot = new Bot({ net, scoreWeight: 0.1, maxIters: 4096, timeMs: Infinity, rand: mulberry32(1), policy: 0 });
        const forward = s.pos[0] - 9;
        assert.strictEqual(bot.chooseMove(s), forward);
        assert.strictEqual(bot.lastStats.winRate, Number(won));
        // The search itself prefers the step before preferProgress can choose it.
        const children = bot.prevRoot.children;
        const visits = children.find(c => c.move === forward).n;
        assert.ok(children.every(c => c.move === forward || c.n < visits));
    }
});

test("score utility backs up margins from terminal and solved race nodes", () => {
    const s = Q.State.initial();
    s.pos.set([13, 11]); s.wallsLeft.set([0, 1]); s.turn = 40;
    const opts = { scoreWeight: 0.1, maxIters: 512, timeMs: Infinity, rand: mulberry32(1), policy: 0 };
    const terminal = new Bot(opts);
    terminal.chooseMove(s);
    const p = terminal.pool, idx = p.nFirst[0];
    assert.strictEqual(p.nFlags[idx], 1);
    assert.strictEqual(p.score.exact[idx], s.dist(1));
    assert.strictEqual(terminal.lastStats.winRate, 1);
    const utility = (win, margin, center) => 0.9 * win + 0.1 / (1 + Math.exp((center - margin) / 4));
    assert.ok(Math.abs(p.nMean[idx] - utility(1, s.dist(1), 7 - 1 + 0.5 - 1.8)) < 1e-12);

    s.pos[0] = 22; s.wallsLeft.set([1, 0]);
    const racing = new Bot(opts);
    racing.chooseMove(s);
    const r = racing.pool;
    const solved = racing.prevRoot.children.findIndex((c, i) => c.n > 1 && r.nFlags[r.nFirst[0] + i] >= 2);
    assert.ok(solved >= 0, "no solved race node was revisited");
    const i = r.nFirst[0] + solved, child = s.clone();
    child.play(r.nMove[i]);
    const win = 1 - new E.RaceTable(child).valueToMove(child);
    const margin = child.dist(1) - child.dist(0) - 0.5;
    assert.strictEqual(r.nW[i] / r.nN[i], win);
    assert.strictEqual(r.nFirst[i], 0);
    assert.ok(Math.abs(r.nMean[i] - utility(win, margin, 7 - 2 + 0.5 + 1.8)) < 1e-12);
});

test("a pondered reply reuses visits and refreshes score samples at the new center", () => {
    const s = Q.State.initial();
    s.pos.set([49, 31]); s.turn = 40;
    const bot = new Bot({ scoreWeight: 0.1, maxIters: 256, timeMs: Infinity, ponderMaxIters: 512, rand: () => 0.3 });
    s.play(bot.chooseMove(s));
    assert.ok(bot.ponderStart(s));
    assert.ok(bot.ponderStep(Infinity) > 0);
    const center = bot.pool.score.center;
    assert.ok(s.canPlay(49));
    s.play(49);
    assert.ok(s.canPlay(bot.chooseMove(s)));
    const { iters, reusedVisits } = bot.lastStats;
    const p = bot.pool, root = bot.prevRootId;
    assert.ok(reusedVisits > 0);
    assert.notStrictEqual(p.score.center, center);
    assert.strictEqual(p.nN[root], reusedVisits + iters);
    assert.strictEqual(p.score.count[root], iters);
});

test("spare fences stop counting toward the score margin once the bot is clearly behind", () => {
    const s = Q.State.initial();
    s.pos.set([49, 31]); s.turn = 40;
    s.wallsLeft[0] = 5; s.wallsLeft[1] = 10;
    const bot = new Bot({ scoreWeight: 0.2, scoreScale: 4, maxIters: 64, timeMs: Infinity, rand: mulberry32(2) });
    const credit = bot.o.wallWeight;
    assert.strictEqual(bot.scoreWallW, credit);
    bot.lastStats = { winRate: 0.4 };
    bot.chooseMove(s.clone());
    assert.strictEqual(bot.scoreWallW, credit);
    const keptCenter = bot.pool.score.center;
    bot.lastStats = { winRate: 0.02 };
    bot.chooseMove(s.clone());
    assert.strictEqual(bot.scoreWallW, 0);
    // Pawn 0 (to move) has 5 fewer fences, so the center rises by 5 * credit once fences count for nothing.
    assert.ok(Math.abs(bot.pool.score.center - keptCenter - 5 * credit) < 1e-9);
    assert.strictEqual(new Bot({ scoreWallWeight: 1 }).scoreWallW, 1);
});

// Plain minimax on the pawn-only game, independent of the retrograde sweeps.
function minimax(s, depth) {
    // value for the player to move: 1 win, -1 loss, 0 unknown within depth
    if (depth === 0) return 0;
    const buf = new Int16Array(8), n = s.pawnMoves(buf), t = s.turn & 1;
    if (n === 0 && s.rules.custom) return 0;
    let best = -1;
    for (let k = 0; k < n; k++) {
        const c = s.clone();
        c.movePawn(buf[k]);
        const v = c.winner === t ? 1 : -minimax(c, depth - 1);
        if (v > best) best = v;
        if (best === 1) break;
    }
    return best;
}

test("race table agrees with plain minimax on random boards and maps", () => {
    const path = require("node:path");
    const {loadReferee} = require("../harness/map-start.js");
    const {generateMaps} = require("../harness/make-map-set.js");
    const {Game} = loadReferee(path.join(__dirname, "..", "src", "js"));
    const maps = generateMaps(Game, 54542, 4);
    const rand = mulberry32(99);
    let checked = 0, customChecked = 0;
    for (let layout = 0; layout < 6 + maps.length; layout++) {
        // Random legal layout: 20 walls, pawns parked.
        const map = maps[layout - 6];
        const s = map ? Q.State.fromOriginal(new Game(true, false, null, map)) : Q.State.initial();
        let placed = 0;
        while (!map && placed < 20) {
            const m = Q.H0 + Math.floor(rand() * 128);
            if (s.canPlay(m)) { s.play(m); placed++; }
        }
        const tab = new E.RaceTable(s);
        for (let trial = 0; trial < 40; trial++) {
            const p0 = Math.floor(rand() * 81), p1 = Math.floor(rand() * 81);
            if (p0 === p1 || s.isBarrier(p0) || s.isBarrier(p1) || s.isGoal(0, p0) || s.isGoal(1, p1)) continue;
            const c = s.clone();
            c.pos[0] = p0; c.pos[1] = p1; c.turn = trial & 1; c.winner = -1;
            if (map && (!c.canReach(0) || !c.canReach(1))) continue;
            const i = E.stateIndex(p0, p1, c.turn);
            const d = tab.depth[i], v = tab.val[i];
            if (v === 0 || d > 9) continue; // keep minimax affordable
            assert.strictEqual(minimax(c, d), v, `layout ${layout} p0 ${p0} p1 ${p1} turn ${c.turn}`);
            if (d > 1) assert.notStrictEqual(minimax(c, d - 1), v, "the solver's depth is not the shortest");
            if (map) customChecked++;
            else checked++;
        }
    }
    assert.ok(customChecked > 15, `only ${customChecked} custom positions checked`);
    assert.ok(checked > 50, `only ${checked} positions checked`);
});

test("bot never returns an illegal move and handles odd roots", () => {
    const { Game } = loadOriginal();
    const rand = mulberry32(5);
    for (let g = 0; g < 6; g++) {
        const game = new Game(g % 2 === 0); // both board orientations
        for (let ply = 0; ply < 120 && game.winner === null; ply++) {
            const bot = new Bot({ maxIters: 200 + Math.floor(rand() * 300), timeMs: Infinity, rand });
            const m = bot.chooseMove(Q.State.fromOriginal(game));
            const om = Q.toOriginalMove(m);
            assert.ok(isLegal(game, om), `illegal ${JSON.stringify(om)} at game ${g} ply ${ply}`);
            game.doMove(om, true);
        }
    }
    // maxIters = 0 still returns a legal move instead of crashing.
    const s = replay([67, 13]);
    const m = new Bot({ maxIters: 0 }).chooseMove(s);
    assert.ok(s.canPlay(m));
    // A finished game is refused clearly.
    const done = replay([67, 13]); done.winner = 0;
    assert.throws(() => new Bot({}).chooseMove(done));
});

test("harness referee rejects malformed moves and summary survives long runs", () => {
    const { Game } = loadOriginal();
    const g = new Game(true);
    assert.strictEqual(isLegal(g, [["7", "4"], null, null]), false);
    assert.strictEqual(isLegal(g, [[7, 4], [0, 0], null]), false);
    assert.strictEqual(isLegal(g, [[7, 4], null, null]), true);
    assert.strictEqual(isLegal(g, [null, [7, 0], null]), true);
    let threw = false;
    try { isLegal(g, [null, [8, 0], null]); } catch (e) { threw = true; }
    assert.strictEqual(threw, false);
    assert.strictEqual(isLegal(g, [null, [8, 0], null]), false);
    const rows = Array.from({ length: 1000 }, (_, i) => ({ winner: i % 2 ? "A" : "B", aFirst: i % 2 === 0, msA: Array(200).fill(1), msB: Array(200).fill(2), plies: 50 }));
    const sum = summarize(rows);
    assert.strictEqual(sum.games, 1000);
    assert.strictEqual(sum.msPerMoveA.max, 1);
});

test("persistent bots (tree reuse on) play legal games in both orientations", () => {
    const { Game } = loadOriginal();
    const rand = mulberry32(17);
    for (let g = 0; g < 4; g++) {
        const game = new Game(g % 2 === 0);
        const bots = [new Bot({ maxIters: 600, timeMs: Infinity, rand }), new Bot({ maxIters: 600, timeMs: Infinity, rand })];
        let reusedSomewhere = false;
        for (let ply = 0; ply < 200 && game.winner === null; ply++) {
            const bot = bots[game.pawnIndexOfTurn];
            const om = Q.toOriginalMove(bot.chooseMove(Q.State.fromOriginal(game)));
            if (bot.lastStats.reusedVisits > 0) reusedSomewhere = true;
            assert.ok(isLegal(game, om), `illegal ${JSON.stringify(om)} at game ${g} ply ${ply}`);
            game.doMove(om, true);
        }
        assert.ok(reusedSomewhere, "tree reuse never kicked in");
    }
});

test("a winning bot steps forward instead of wandering (Jason's 11/28 game)", () => {
    // Bot (pawn 0) two steps from goal, out of walls; the human has 3 walls. Every move
    // scores about 0.9, and before the fix the bot stepped sideways about 3 times in 8.
    for (let i = 0; i < 8; i++) {
        const s = Q.State.initial();
        s.pos[0] = 2 * 9 + 4; s.pos[1] = 1 * 9 + 1; s.wallsLeft[0] = 0; s.wallsLeft[1] = 3; s.turn = 40;
        const m = new Bot({ timeMs: 150 }).chooseMove(s);
        const map = s.distMap(0, new Int8Array(81));
        assert.ok(m < Q.H0 && map[m] < map[s.pos[0]], `trial ${i}: move ${m} does not step toward the goal`);
    }
});

test("preferProgress picks a near-equal forward step over a sideways one (deterministic guard)", () => {
    const s = Q.State.initial();
    s.pos[0] = 2 * 9 + 4; s.pos[1] = 1 * 9 + 1; s.wallsLeft[0] = 0; s.wallsLeft[1] = 3; s.turn = 40;
    const mk = (move, n, mean) => ({ move, n, w: n * mean });
    const sideways = mk(2 * 9 + 3, 100, 0.92), forward = mk(1 * 9 + 4, 90, 0.90), back = mk(3 * 9 + 4, 10, 0.5);
    const root = { children: [sideways, forward, back] };
    const bot = new Bot({});
    assert.strictEqual(bot.preferProgress(root, s, sideways), forward);
    // A clearly better sideways move is kept.
    const clear = mk(2 * 9 + 3, 100, 0.99);
    assert.strictEqual(bot.preferProgress({ children: [clear, forward] }, s, clear), clear);
    // When losing badly, race forward even if the search slightly prefers sideways.
    const lostSide = mk(2 * 9 + 3, 100, 0.05), lostFwd = mk(1 * 9 + 4, 50, 0.0);
    assert.strictEqual(bot.preferProgress({ children: [lostSide, lostFwd] }, s, lostSide), lostFwd);
    // A wall that adds nothing to the opponent's path loses to a near-equal forward step (his game, 2026-12-01:
    // Expert walled off a pocket that was already a dead end).
    s.pos[1] = 1 * 9 + 0;  // opponent on the edge, so one wall can cost it 2+ steps
    s.wallsLeft[0] = 3;
    const opDist = s.dist(1), gainOf = m => { const c = s.clone(); c.play(m); return c.dist(1) - opDist; };
    let quiet = -1, big = -1;
    for (let m = Q.H0; m < Q.H0 + 128; m++) {
        if (!s.canPlay(m)) continue;
        const g = gainOf(m);
        if (g === 0 && quiet < 0) quiet = m;
        if (g >= 2 && big < 0) big = m;
    }
    assert.ok(quiet >= 0 && big >= 0, "test position has a quiet wall and a wall worth 2+ steps");
    const quietWall = mk(quiet, 100, 0.97);
    const sureStep = mk(forward.move, 90, 0.96);
    assert.strictEqual(bot.preferProgress({ children: [quietWall, sureStep] }, s, quietWall), sureStep);
    // In a close game the search's wall stands, even a quiet one: it may be setting up a later wall.
    const closeQuiet = mk(quiet, 100, 0.6), closeStep = mk(forward.move, 90, 0.6);
    assert.strictEqual(bot.preferProgress({ children: [closeQuiet, closeStep] }, s, closeQuiet), closeQuiet);
    // A wall worth 2+ steps is kept over a step (it gains more).
    const bigWall = mk(big, 100, 0.97);
    assert.strictEqual(bot.preferProgress({ children: [bigWall, forward] }, s, bigWall), bigWall);
    // Once the win is near sure, a near-equal wall worth more steps replaces a forward step; before that it does not.
    const sureFwd = mk(1 * 9 + 4, 100, 0.97), sureWall = mk(big, 80, 0.96);
    assert.strictEqual(bot.preferProgress({ children: [sureFwd, sureWall] }, s, sureFwd), sureWall);
    const closeFwd = mk(1 * 9 + 4, 100, 0.6), closeWall = mk(big, 80, 0.59);
    assert.strictEqual(bot.preferProgress({ children: [closeFwd, closeWall] }, s, closeFwd), closeFwd);
});

// Astra review, 2026-12-01: when our pawn blocks every shortest step of the opponent, the margin search
// counted the empty reply list as an endless win. A random game (seed 9000) reaches such a position at ply 49.
test("margin search never claims an endless win", () => {
    let seed = 9000;
    const r = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
    const s = Q.State.initial(), buf = new Int32Array(8);
    let checked = 0;
    for (let k = 0; k < 200 && s.winner === -1; k++) {
        const t = s.turn & 1;
        if (s.wallsLeft[t] > 0 && r() < 0.45) {
            let ok = false;
            for (let a = 0; a < 60; a++) { const m = Q.H0 + ((r() * 128) | 0); if (s.canPlay(m)) { s.play(m); ok = true; break; } }
            if (ok) continue;
        }
        const n = s.pawnMoves(buf); s.play(buf[(r() * n) | 0]);
        if (s.winner !== -1) break;
        const me = s.turn & 1;
        if (s.wallsLeft[me ^ 1] === 0 && s.wallsLeft[me] > 0 && r() < 0.3) {
            const res = new Bot({ marginMaxMs: 1e9, marginMaxWalls: 2 }).marginSolve(s.clone());
            if (res) assert.ok(Number.isFinite(res.margin), `margin ${res.margin} at ply ${k}`);
            checked++;
        }
    }
    assert.ok(checked > 0);
});
