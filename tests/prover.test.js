"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const {loadReferee} = require("../harness/map-start.js");
const Any = require("../src/js/engine-any.js");
const {Prover, playOut, raceTable, immuneRoute, walkProof, movesToWin, ALL_RULES} = require("../src/js/prover.js");
const {Solver, WIN, LOSS} = require("../harness/advisor/exact.js");
const {position, random} = require("../harness/prover-gate.js");
const {Game} = loadReferee(path.resolve(__dirname, "../src/js"));

function start(rows, cols, bottom, top, fences = {human: 0, bot: 0}) {
    const mid = Math.floor(cols / 2);
    return Any.State.fromOriginal(new Game(true, false, fences, {size: rows, width: cols, fences: [], barriers: [],
        bottom: bottom ?? [rows - 1, mid], top: top ?? [0, mid]}));
}

test("rule C (the waiting game) stays off until it passes the gate", () => {
    assert.equal(ALL_RULES.C, false);
    assert.equal(ALL_RULES.A, true);
    assert.equal(ALL_RULES.B, true);
});

test("the pawn race table counts plies exactly in a plain race", () => {
    const s = start(5, 5, [4, 0], [0, 4]);
    const t = raceTable(s);
    // Both four steps away in far columns, the mover first: it wins on its 4th move, the 7th ply.
    const i = t.at(s.pos[0], s.pos[1], s.toMove);
    assert.equal(t.val[i], 1);
    assert.equal(t.dist[i], 7);
});

test("an immune route needs a lead and no contact", () => {
    const s = start(5, 5, [4, 0], [0, 4]);
    // Far apart, equal distances, mover first: no fence can cut a route on an open board, so rule B does not apply.
    assert.equal(immuneRoute(s, s.toMove), null);
});

test("the prover agrees with brute force on random small positions", () => {
    let proven = 0;
    for (let i = 0; i < 40; i++) {
        const {state} = position(random(0x5eed ^ Math.imul(i + 1, 0x85ebca6b)), i);
        const solver = new Solver(state, 18);
        solver.maxNodes = 1.5e5;
        let exact = -1;
        try {
            const v = solver.solve(0);
            exact = v === WIN ? state.toMove : v === LOSS ? state.toMove ^ 1 : -1;
        } catch (error) {
            if (!/node limit/.test(error.message)) throw error;
        }
        const v = new Prover(state, {ms: 500}).verdict(5);
        if (!v || exact < 0) continue;
        proven++;
        assert.equal(v.winner, exact, `position ${i}`);
    }
    assert.ok(proven >= 20, `only ${proven} positions checked`);
});

test("a proven puzzle has one winning move, every other move refuted, and a line that ends in the win", () => {
    let found = 0;
    for (let i = 0; i < 60 && found < 3; i++) {
        const {state} = position(random(0xabc ^ Math.imul(i + 1, 0x9e3779b1)), i);
        const r = new Prover(state, {ms: 400}).unique(5);
        if (!r) continue;
        found++;
        const legal = new Set([r.move, ...r.losses.map(l => l.move)]);
        assert.equal(legal.size, r.losses.length + 1);
        const line = playOut(state, state.toMove, r);
        assert.ok(line, "play-out reaches the win");
        assert.equal(line[0], r.move);
        // Every refuted move really loses: brute force agrees.
        for (const loss of r.losses.slice(0, 5)) {
            const c = state.clone();
            c.play(loss.move);
            if (c.winner !== -1) continue;
            const solver = new Solver(c, 18);
            solver.maxNodes = 1.5e5;
            try { assert.equal(solver.solve(0), WIN); } catch (error) { if (!/node limit/.test(error.message)) throw error; }
        }
    }
    assert.ok(found >= 1);
});

function exactWinner(state, maxNodes = 1.5e5) {
    const solver = new Solver(state, 18);
    solver.maxNodes = maxNodes;
    try {
        const v = solver.solve(0);
        return v === WIN ? state.toMove : v === LOSS ? state.toMove ^ 1 : -1;
    } catch (error) {
        if (!/node limit/.test(error.message)) throw error;
        return -1;
    }
}

test("rule D (the walk race) agrees with brute force while the other side still holds fences", () => {
    assert.equal(ALL_RULES.D, true);
    let checked = 0;
    for (let i = 0; i < 400 && checked < 40; i++) {
        const {state} = position(random(0xd00d ^ Math.imul(i + 1, 0x85ebca6b)), i);
        for (const w of [0, 1]) {
            if (!state.wallsLeft[w ^ 1]) continue;
            const r = walkProof(state, w, 5000);
            if (!r) continue;
            const exact = exactWinner(state);
            if (exact < 0) continue;
            checked++;
            assert.equal(exact, w, `position ${i}`);
            if (state.toMove === w) assert.ok(state.canPlay(r.move), `position ${i}: first step is legal`);
        }
    }
    assert.ok(checked >= 20, `only ${checked} walk proofs checked`);
});

test("a rule D proof plays out to the win against the other side's best-looking replies", () => {
    let played = 0;
    for (let i = 0; i < 400 && played < 10; i++) {
        const {state} = position(random(0xface ^ Math.imul(i + 1, 0x9e3779b1)), i);
        const w = state.toMove;
        if (!state.wallsLeft[w ^ 1] || !walkProof(state, w, 5000)) continue;
        played++;
        assert.ok(playOut(state, w, {line: [], route: null}), `position ${i}`);
    }
    assert.ok(played >= 5);
});

test("skipping fences outside a null-move proof's zone never changes a verdict", () => {
    let both = 0, skipped = 0;
    for (let i = 0; i < 60; i++) {
        const {state} = position(random(0x2047 ^ Math.imul(i + 1, 0x85ebca6b)), i);
        const on = new Prover(state, {ms: 400}), off = new Prover(state, {ms: 400, zones: false});
        const a = on.verdict(5), b = off.verdict(5);
        skipped += on.skipped;
        const exact = a || b ? exactWinner(state) : -1;
        if (a && exact >= 0) assert.equal(a.winner, exact, `position ${i}, zones on`);
        if (a && b) { both++; assert.equal(a.winner, b.winner, `position ${i}`); }
    }
    assert.ok(both >= 20, `only ${both} positions proved both ways`);
    assert.ok(skipped > 0, "the zones never skipped a fence");
});

test("wins count the winner's own moves", () => {
    assert.equal(movesToWin(1, true), 1);
    assert.equal(movesToWin(3, true), 2);
    assert.equal(movesToWin(4, false), 2);
    assert.equal(movesToWin(Infinity, true), null);
});
