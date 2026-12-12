"use strict";
/*
 * FastLine against plain src/js/best-line.js on random small positions: every legal move's result and distance, and
 * the chosen move.
 *
 *   node harness/small/check-fast-line.js [positions]
 */
const C = require("./common.js");
const {FastLine} = require("./fast-line.js");

function seeded(seed) {
    let x = (seed >>> 0) || 1;
    return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
}

// A random position reached by random legal moves, with the given hands.
function randomState(rows, cols, hands, fences, rand) {
    const goals = row => Array.from({length: cols}, (_, col) => [row, col]);
    const map = {size: rows, width: cols, bottom: [rows - 1, cols >> 1], top: [0, cols >> 1], barriers: [], fences: [],
        goals: {bottom: goals(0), top: goals(rows - 1)}, walls: {bottom: 20, top: 20}};
    const s = C.Any.State.fromOriginal(new C.Game(true, false, {human: 20, bot: 20}, map));
    const buf = new Int16Array(8);
    let placed = 0;
    for (let step = 0; step < 200 && s.winner === -1; step++) {
        if (placed >= fences && step > fences + 6) break;
        if (placed < fences && rand() < 0.5) {
            const id = Math.floor(rand() * s.fences.length);
            if (s.canPlay(s.H0 + id)) { s.play(s.H0 + id); placed++; }
        } else {
            const n = s.pawnMoves(buf), safe = [...buf.subarray(0, n)].filter(c => !s.isGoal(s.toMove, c));
            if (safe.length) s.play(safe[Math.floor(rand() * safe.length)]);
        }
    }
    s.wallsLeft.set(hands);
    return s;
}

function compare(count = 60, log = () => {}) {
    const rand = seeded(8);
    const shapes = [[5, 5, [1, 1], 3], [5, 5, [2, 1], 6], [5, 6, [1, 1], 6], [5, 5, [0, 0], 5], [6, 6, [1, 0], 8],
        [5, 5, [2, 2], 8], [6, 5, [1, 2], 8], [7, 7, [1, 1], 10], [6, 6, [1, 1], 9]];
    let checked = 0, moves = 0;
    for (let i = 0; checked < count && i < count * 3; i++) {
        const [rows, cols, hands, fences] = shapes[i % shapes.length];
        const s = randomState(rows, cols, hands, fences, rand);
        if (s.winner !== -1) continue;
        const plain = new C.BestLine(), fast = new FastLine();
        const view = list => list.map(m => `${m.move}:${m.result}:${m.plies}`).join(" ");
        const a = plain.moveValues(s), b = fast.moveValues(s);
        const where = `position ${i} ${rows}x${cols} ${hands}`;
        if (view(a) !== view(b)) throw new Error(`${where}: ${view(a)} / ${view(b)}`);
        if (JSON.stringify(plain.value(s)) !== JSON.stringify(fast.value(s))) throw new Error(`${where}: value`);
        if (plain.best(s) !== fast.best(s)) throw new Error(`${where}: best move`);
        checked++;
        moves += a.length;
        log(`${where} ok, ${a.length} moves, ${JSON.stringify(plain.value(s))}`);
    }
    return {checked, moves};
}

if (require.main === module) {
    C.lowPriority();
    const result = compare(+(process.argv[2] || 60), process.argv[3] ? console.log : undefined);
    console.log(`FastLine matches best-line.js: ${result.checked} positions, ${result.moves} moves`);
}

module.exports = {compare};
