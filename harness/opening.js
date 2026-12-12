"use strict";

function rng(seed) {
    return () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
}

// Shared with phone-match, including its fallback for maps with few legal slots.
function randomFence(state, firstFence, fenceCount, random) {
    if (state.wallsLeft[state.toMove] <= 0) return null;
    for (let i = 0; i < fenceCount; i++) {
        const move = firstFence + Math.floor(random() * fenceCount);
        if (state.canPlay(move)) return move;
    }
    const legal = [];
    for (let move = firstFence; move < firstFence + fenceCount; move++) {
        if (state.canPlay(move)) legal.push(move);
    }
    return legal.length ? legal[Math.floor(random() * legal.length)] : null;
}

function randomOpening(start, firstFence, fenceCount, random, plies = 6) {
    const state = start.clone();
    const moves = [], buf = new Int32Array(8);
    for (let i = 0; i < plies; i++) {
        let move = random() < 0.6 ? null : randomFence(state, firstFence, fenceCount, random);
        if (move === null) {
            const n = state.pawnMoves(buf);
            let choices = 0;
            for (let j = 0; j < n; j++) {
                if (!state.isGoal(state.toMove, buf[j])) buf[choices++] = buf[j];
            }
            if (choices === 0) break;
            move = buf[Math.floor(random() * choices)];
        }
        moves.push(move);
        state.play(move);
    }
    return {state, moves};
}

function ratingOpening(engine, game, random) {
    const start = engine.State.fromOriginal(game);
    const plies = 4 + 2 * Math.floor(random() * 3);
    for (let attempt = 0; attempt < 1000; attempt++) {
        const {state, moves} = randomOpening(start, engine.H0, engine.NUM_MOVE_CODES - engine.H0, random, plies);
        const spent = [0, 1].map(side => start.wallsLeft[side] - state.wallsLeft[side]);
        if (moves.length !== plies || spent.some(n => n < 1 || n >= plies / 2) || Math.abs(spent[0] - spent[1]) > 1) continue;
        const distance = [state.dist(0), state.dist(1)];
        if (distance.some((n, side) => Math.abs(n - start.dist(side)) > 2) || Math.abs(distance[0] - distance[1]) > 2) continue;
        // Compare with the wall-free route from each pawn's new square.
        const detours = distance.map((n, side) => n - Math.abs(Math.floor(state.pos[side] / 9) -
            Math.floor(start.pos[1 - side] / 9)));
        if (detours.some(n => n > 2)) continue;
        return moves;
    }
    throw new Error("Could not sample a balanced rated opening");
}

module.exports = {rng, randomOpening, ratingOpening};
