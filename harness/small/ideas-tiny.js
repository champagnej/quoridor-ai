"use strict";
/*
 * Names a puzzle's idea from its asked moves: what the first move is, then the most notable thing that follows.
 * The name is computed, so the same kind of puzzle always gets the same name and the limit per idea can be tested.
 *
 * First move (and the kinds used later):
 *   Step forward / Sidestep / Step back / Jump        the pawn's road gets shorter, stays, gets longer, or it jumps
 *   Pocket them       a wall that adds 3 or more steps and makes their new road start by walking back
 *   Big wall          adds 3 or more steps to their road
 *   Wall you pay for  adds 1 or 2 to theirs and also adds steps to your own
 *   Shield wall       takes 2 or more steps off the worst wall they could still play against you
 *   Small wall        adds 1 or 2 steps to their road
 *   Quiet wall        adds nothing yet
 * What follows is the first of these that happens: their jump gets them no closer, then your jump, your step back,
 * a pocket, a wall you pay for, a shield wall, two or more walls, one wall (big, small, quiet), a sidestep, and last
 * simply walking home.
 */
const C = require("./common.js");
const {sealsPocket} = require("../similarity.js");

const OPENING = {
    step: "Step forward", side: "Sidestep", back: "Step back", jump: "Jump", pocket: "Pocket them", big: "Big wall",
    pay: "Wall you pay for", shield: "Shield wall", slow: "Small wall", quiet: "Quiet wall"
};
const FOLLOW = {
    theirJump: "their jump goes nowhere", jump: "jump them", back: "step back", pocket: "pocket them",
    pay: "a wall you pay for", shield: "shield your road", two: "two more walls", big: "a big wall",
    slow: "a small wall", quiet: "a quiet wall", side: "sidestep", run: "walk home"
};

// The most their next wall could add to `side`'s road.
function threat(state, side) {
    state.markPaths();
    const now = state.dist(side), after = [0, 0];
    let worst = 0;
    for (let id = 0; id < state.fences.length; id++) {
        if (state.fences[id] || !state.fenceDistances(id, after)) continue;
        worst = Math.max(worst, after[side] - now);
    }
    return worst;
}

// The asked moves as kinds: [{mine, kind}], replies included.
function kinds(puzzle) {
    const game = C.Tactics.restore(puzzle, C.Game);
    let state = C.Any.State.fromOriginal(game);
    const me = state.toMove, asked = 2 * puzzle.forcedMoves - 1, out = [];
    for (let ply = 0; ply < asked; ply++) {
        const move = puzzle.line[ply], side = state.toMove, before = state.clone();
        const from = [Math.floor(before.pos[side] / before.shape.cols), before.pos[side] % before.shape.cols];
        if (!game.doMove(move, true)) throw new Error(`${puzzle.id}: illegal move at ply ${ply + 1}`);
        state = C.Any.State.fromOriginal(game);
        let kind;
        if (move[0]) {
            const jump = Math.abs(move[0][0] - from[0]) + Math.abs(move[0][1] - from[1]) !== 1;
            const gain = before.dist(side) - state.dist(side);
            if (side !== me) kind = jump && gain <= 0 ? "theirJump" : "pawn";
            else kind = jump ? "jump" : gain > 0 ? "step" : gain === 0 ? "side" : "back";
        } else if (side !== me) {
            kind = "wall";
        } else {
            const theirs = state.dist(side ^ 1) - before.dist(side ^ 1), own = state.dist(side) - before.dist(side);
            if (theirs >= 3) kind = sealsPocket(before, state, side ^ 1) ? "pocket" : "big";
            else if (own > 0 && theirs > 0) kind = "pay";
            else if (threat(before.clone(), side) - threat(state.clone(), side) >= 2) kind = "shield";
            else kind = theirs > 0 ? "slow" : "quiet";
        }
        out.push({mine: side === me, kind});
    }
    return out;
}

const WALLS = ["pocket", "big", "pay", "shield", "slow", "quiet"];

function ideaOf(puzzle) {
    const list = kinds(puzzle), first = list[0].kind, later = list.slice(1);
    const mine = later.filter(m => m.mine).map(m => m.kind);
    let follow;
    if (later.some(m => m.kind === "theirJump")) follow = "theirJump";
    else if (mine.includes("jump")) follow = "jump";
    else if (mine.includes("back")) follow = "back";
    else if (mine.includes("pocket")) follow = "pocket";
    else if (mine.includes("pay")) follow = "pay";
    else if (mine.includes("shield")) follow = "shield";
    else if (mine.filter(k => WALLS.includes(k)).length >= 2) follow = "two";
    else follow = ["big", "slow", "quiet", "side"].find(k => mine.includes(k)) || "run";
    const again = follow === first && WALLS.includes(first) ? " again" : "";
    return `${OPENING[first]}, then ${FOLLOW[follow]}${again}`;
}

module.exports = {ideaOf, kinds, OPENING, FOLLOW};
