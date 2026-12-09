"use strict";
/*
* Replays each shipped puzzle's line after the moves it asks for, and the reply that punishes each listed wrong first
* move, with the current best-line.js, and writes the files back. The asked moves and the replies between them stay, so
* no puzzle's answer changes. plies and winIn keep the true forced length; only the shown moves change.
*
*   node harness/redo-lines.js
*/
const fs = require("node:fs");
const path = require("node:path");
const dir = path.resolve(__dirname, "../src/js");
const Any = require(path.join(dir, "engine-any.js"));
const {BestLine, cost} = require(path.join(dir, "best-line.js"));
const Tactics = require(path.join(dir, "tactics.js"));
const {Game} = require("./map-start.js").loadReferee(dir);

// puzzles-middle.json is left out: its lines come from deep search, not from this solver. File names on the command
// line redo only those (night-labsall: puzzles-multi.json and puzzles-hard.json, since puzzles.json keeps its 1.0.39
// lines outside Labs).
const names = process.argv.slice(2);
for (const name of names.length ? names : ["puzzles.json", "puzzles-multi.json", "puzzles-calc.json"]) {
    const file = path.resolve(__dirname, "../src/data", name);
    let text = fs.readFileSync(file, "utf8"), lines = 0, replies = 0, skipped = 0;
    for (const p of JSON.parse(text)) {
        const old = JSON.stringify(p), solver = new BestLine({keep: 12000});
        const start = Tactics.restore(p, Game), asked = 2 * Tactics.forcedCount(p) - 1;
        const orig = code => Any.toOriginalMove(code, start.size, start.width);
        // null when the position after these moves is over or too big to solve.
        const after = moves => {
            const game = Tactics.restore(p, Game);
            for (const move of moves) game.doMove(move, true);
            if (game.winner !== null) return null;
            const state = Any.State.fromOriginal(game);
            if (cost(state) > 4e8) { skipped++; return null; }
            return state;
        };
        const state = after(p.line.slice(0, asked));
        const tail = state ? solver.line(state).map(orig) : [];
        const line = [...p.line.slice(0, asked), ...tail];
        if (tail.length && JSON.stringify(line) !== JSON.stringify(p.line)) { p.line = line; lines++; }
        for (const pair of p.refutes ?? []) {
            const child = after([pair[0]]);
            // Only a forced win has an exact best reply.
            if (!child || solver.value(child).result !== "win") continue;
            const reply = orig(solver.best(child)), same = m => JSON.stringify(m) === JSON.stringify(pair[0]);
            if (JSON.stringify(reply) === JSON.stringify(pair[1])) continue;
            pair[1] = reply;
            for (const c of p.candidates ?? []) if (same(c.move)) c.reply = reply;
            if (p.tempt && same(p.tempt.move)) p.tempt.reply = reply;
            replies++;
        }
        // Swap just this puzzle, so the file keeps its layout.
        if (JSON.stringify(p) === old) continue;
        if (!text.includes(old)) throw new Error("puzzle not found: " + p.id);
        text = text.replace(old, () => JSON.stringify(p));
    }
    fs.writeFileSync(file, text);
    console.log(name, "lines changed", lines, "replies changed", replies, "too big to solve", skipped);
}
