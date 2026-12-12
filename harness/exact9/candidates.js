"use strict";

// Candidate positions for the exact solver, taken from stored 9x9 games.
//   node harness/exact9/candidates.js <gamesDir> <solverWalls> <otherWalls> <limit> [fencesOnBoard] > candidates.txt
// The board and pawns are from the game. Fences in hand are set to the given counts (the exact solver needs few),
// never more than 20 in the whole game, and only positions where the side to move is behind in a plain race are kept, so walking alone loses.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "../..");
const Classic = require(path.join(root, "src/js/engine.js"));
const Any = require(path.join(root, "src/js/engine-any.js"));
const {Game} = require(path.join(root, "harness/map-start.js")).loadReferee(path.join(root, "src/js"));

const [dir, mine = "2", theirs = "0", limit = "2000", board = "8"] = process.argv.slice(2);
// More fences already down leaves fewer free slots, which keeps a solve with a defender fence affordable.
const MIN_BOARD = +board;

let seed = 20261207;
const rand = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };

const games = [];
for (const file of fs.readdirSync(dir).filter(f => f.endsWith(".jsonl")).sort()) {
    fs.readFileSync(path.join(dir, file), "utf8").split("\n").filter(Boolean).forEach((line, i) => {
        try {
            const o = JSON.parse(line);
            if (Array.isArray(o.moves) && o.moves.length >= 18 && Number.isInteger(o.moves[0])) {
                games.push({id: `${file.slice(0, -6)}-${i}`, moves: o.moves});
            }
        } catch (error) { /* not a game line */ }
    });
}
for (let i = games.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [games[i], games[j]] = [games[j], games[i]];
}

const seen = new Set();
let count = 0;
for (const {id, moves} of games) {
    if (count >= +limit) break;
    const game = new Game(true, false, {human: 10, bot: 10});
    const found = [];
    for (let ply = 0; ply < moves.length; ply++) {
        if (ply >= 14) {
            const s = Any.State.fromOriginal(game), side = s.toMove;
            const behind = s.dist(side) - s.dist(side ^ 1);
            const fences = [];
            for (let f = 0; f < s.fences.length; f++) if (s.fences[f] === 2) fences.push(f);
            // Fences must be able to make up the gap: twice the best single detour covers it.
            let gain = 0;
            if (behind >= 1 && behind <= 6 && s.dist(side) >= 3 && fences.length >= MIN_BOARD &&
                fences.length <= 20 - mine - theirs) {
                s.markPaths();
                const d = [0, 0], now = s.dist(side ^ 1);
                for (let f = 0; f < s.fences.length; f++) {
                    if (!s.fences[f] && s.fenceDistances(f, d)) gain = Math.max(gain, d[side ^ 1] - now - Math.max(0, d[side] - s.dist(side)));
                }
            }
            if (gain && 2 * gain >= behind) {
                const walls = side === 0 ? [mine, theirs] : [theirs, mine];
                const goal = p => Math.floor(s.rules.goals[p][0] / 9);
                found.push(`${id}:${ply} ${s.pos[0]} ${s.pos[1]} ${side} ${walls[0]} ${walls[1]} ${goal(0)} ${goal(1)} ${fences.join(",")}`);
            }
        }
        if (!game.doMove(Classic.toOriginalMove(moves[ply], 9, 9), true)) break;
    }
    // Two positions a game at most, so the set doesn't repeat one board.
    for (let k = 0; k < 2 && found.length; k++) {
        const [line] = found.splice(Math.floor(rand() * found.length), 1);
        const key = line.slice(line.indexOf(" "));
        if (seen.has(key)) continue;
        seen.add(key);
        console.log(line);
        count++;
    }
}
