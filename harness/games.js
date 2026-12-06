"use strict";
/*
* List the games played in the browser (games/*.json) and show where the bot misjudged.
*
*   node harness/games.js            all human games, newest last (unfinished + bot at 90%+ = resigned)
*   node harness/games.js <id>       one game move by move, with the bot's win estimate
*
* Games from automated browser checks (HeadlessChrome) are skipped.
* "peak" is the bot's highest win estimate in a game it lost: a high peak means it
* thought it was winning and was wrong, which is the most useful kind of loss to study.
*/
const fs = require("fs");
const path = require("path");

const dir = path.join(__dirname, "..", "games");
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith(".json")) : [];
const games = files.map(f => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")))
    .filter(g => (!g.type || g.type === "bot") && !/HeadlessChrome/.test(g.ua || ""))
    .sort((a, b) => a.started.localeCompare(b.started));

const fmt = m => m[0] ? `pawn ${m[0][0]},${m[0][1]}` : m[1] ? `hwall ${m[1][0]},${m[1][1]}` : `vwall ${m[2][0]},${m[2][1]}`;

const id = process.argv[2];
if (id) {
    const g = games.find(x => x.id.includes(id));
    if (!g) { console.log("no game matches", id); process.exit(1); }
    console.log(`${g.id}  level ${g.level}  result ${g.result || "unfinished"}  undos ${g.undos}`);
    g.moves.forEach((m, i) => {
        const s = m.stats ? `  bot thinks ${(m.stats.winRate * 100).toFixed(0)}%  (${m.stats.iters} sims)` : "";
        console.log(`${String(i + 1).padStart(3)}  ${m.by.padEnd(5)}  ${fmt(m.move).padEnd(11)}${s}`);
    });
} else {
    let won = 0, lost = 0;
    for (const g of games) {
        const est = g.moves.filter(m => m.stats).map(m => m.stats.winRate);
        const peak = est.length ? Math.max(...est) : NaN;
        // He stops when he is obviously lost: an unfinished game whose last bot estimate is
        // 90%+ counts as a resignation (a bot win).
        const last = est.length ? est[est.length - 1] : 0;
        if (g.aborted) g.result = "aborted";
        if (!g.result && last >= 0.9) g.result = "resigned";
        if (g.result === "human") won++; else if (g.result === "bot" || g.result === "resigned") lost++;
        const flag = g.result === "human" && peak > 0.8 ? "  <- bot thought it was winning" : "";
        console.log(`${g.started.slice(0, 16)}  ${g.level.padEnd(7)}  ${(g.result || "unfinished").padEnd(10)}  ${String(g.moves.length).padStart(3)} plies  undos ${g.undos}  peak ${isNaN(peak) ? "-" : (peak * 100).toFixed(0) + "%"}${flag}  ${g.id.slice(-4)}`);
    }
    console.log(`\n${games.length} games: you won ${won}, the bot won ${lost}`);
}
