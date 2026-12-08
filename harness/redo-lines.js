"use strict";
/*
* Replays each shipped puzzle's line after the moves it asks for, with the current best-line.js, and writes the files
* back. The asked moves and the replies between them stay, so no puzzle's answer changes. plies and winIn keep the true
* forced length; only the shown line changes.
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

// puzzles-middle.json is left out: its lines come from deep search, not from this solver.
for (const name of ["puzzles.json", "puzzles-multi.json", "puzzles-calc.json"]) {
    const file = path.resolve(__dirname, "../src/data", name);
    let text = fs.readFileSync(file, "utf8"), changed = 0, skipped = 0;
    for (const p of JSON.parse(text)) {
        const game = Tactics.restore(p, Game), asked = 2 * Tactics.forcedCount(p) - 1;
        for (const move of p.line.slice(0, asked)) game.doMove(move, true);
        if (game.winner !== null) continue;
        const state = Any.State.fromOriginal(game);
        if (cost(state) > 4e8) { skipped++; continue; }
        const solver = new BestLine({keep: 12000});
        const tail = solver.line(state).map(code => Any.toOriginalMove(code, game.size, game.width));
        const line = [...p.line.slice(0, asked), ...tail];
        if (!tail.length || JSON.stringify(line) === JSON.stringify(p.line)) continue;
        // Swap just this puzzle's line, so the file keeps its layout.
        const at = text.indexOf(`"id":${JSON.stringify(p.id)}`), old = `"line":${JSON.stringify(p.line)}`;
        const from = text.indexOf(old, at);
        if (at < 0 || from < 0) throw new Error("line not found: " + p.id);
        text = text.slice(0, from) + `"line":${JSON.stringify(line)}` + text.slice(from + old.length);
        changed++;
    }
    fs.writeFileSync(file, text);
    console.log(name, "changed", changed, "too big to solve", skipped);
}
