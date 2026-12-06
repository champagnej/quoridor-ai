"use strict";
/*
* Every Challenge the bot game a player won: the bug reports (his rule, 2026-12-04: "if anyone... can design a map that
* beats the bot, that all turns into bug reports"). Reads games/remote (run harness/pull-games.js first) and games/.
* Newest first: when, who, the map, the head start, what the bot thought at the start, and the file to analyze.
*
*   node harness/beat-the-bot-wins.js          wins only
*   node harness/beat-the-bot-wins.js --all    every finished Challenge the bot game
*/
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const all = process.argv.includes("--all");
const files = [];
for (const dir of ["games/remote", "games"]) {
    const full = path.join(ROOT, dir);
    if (!fs.existsSync(full)) continue;
    for (const f of fs.readdirSync(full)) if (f.endsWith(".json")) files.push(path.join(full, f));
}
const rows = [];
for (const file of files) {
    let r;
    try { r = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { continue; }
    if (!r || (r.type && r.type !== "bot") || !r.botPick || !r.result) continue;
    const won = r.result === "human" && !r.resigned;
    if (!won && !all) continue;
    const map = r.map?.map;
    rows.push({when: r.started, won, guest: (r.guest || "").slice(0, 8),
        map: map ? `${map.name || "map"} ${map.size}x${map.width || map.size}` : "standard",
        headStart: r.headStart || 0, botChance: Math.round(r.botPick.botChance * 100) + "%",
        plies: r.moves.length, bot: r.bot, file: path.relative(ROOT, file)});
}
rows.sort((a, b) => b.when.localeCompare(a.when));
const won = rows.filter(r => r.won).length;
console.log(all ? `${rows.length} finished Challenge the bot games, ${won} won by the player` : `${won} Challenge the bot wins`);
for (const r of rows) {
    console.log(`${r.when.slice(0, 16)}  ${r.won ? "WIN " : "loss"}  guest ${r.guest}  ${r.map}  head start ${r.headStart}`
        + `  bot thought ${r.botChance}  ${r.plies} plies  bot ${r.bot}  ${r.file}`);
}
