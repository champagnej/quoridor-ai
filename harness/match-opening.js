"use strict";

// Six seeded plies shared by the phone match and scoreboard. Avoid ending the game in the opening.
function opening(start, engine, seed) {
    const s = start.clone(), buf = new Int32Array(8), moves = [];
    const firstFence = s.H0 ?? engine.H0;
    const fenceCount = (s.numMoves ?? engine.NUM_MOVE_CODES) - firstFence;
    let state = 1000 + seed;
    const rand = () => (state = (Math.imul(state, 1103515245) + 12345) >>> 0) / 4294967296;
    function randomFence() {
        if (s.wallsLeft[s.turn & 1] <= 0) return null;
        for (let n = 0; n < fenceCount; n++) {
            const move = firstFence + Math.floor(rand() * fenceCount);
            if (s.canPlay(move)) return move;
        }
        const legal = [];
        for (let move = firstFence; move < firstFence + fenceCount; move++) if (s.canPlay(move)) legal.push(move);
        return legal.length ? legal[Math.floor(rand() * legal.length)] : null;
    }
    for (let ply = 0; ply < 6; ply++) {
        let move = rand() < 0.6 ? null : randomFence();
        if (move === null) {
            const n = s.pawnMoves(buf);
            let choices = 0;
            for (let i = 0; i < n; i++) if (!s.isGoal(s.toMove, buf[i])) buf[choices++] = buf[i];
            if (!choices) break;
            move = buf[Math.floor(rand() * choices)];
        }
        moves.push(move);
        s.play(move);
    }
    return {state: s, moves};
}

module.exports = {opening};
