"use strict";

const fs = require("fs");
const files = process.argv.slice(2);
if (!files.length) {
    console.error("Usage: node harness/score-summary.js <jsonl...>");
    process.exit(1);
}

let wins = 0, losses = 0, stuck = 0, wonSteps = 0, lostSteps = 0;
let newEmpty = 0, oldEmpty = 0, wallRecords = 0;
for (const file of files) {
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    for (const [i, line] of lines.entries()) {
        if (!line.trim()) continue;
        const row = JSON.parse(line);
        if (Number.isInteger(row.newEmptyWalls) && Number.isInteger(row.oldEmptyWalls)) {
            newEmpty += row.newEmptyWalls;
            oldEmpty += row.oldEmptyWalls;
            wallRecords++;
        }
        if (row.stuck) {
            stuck++;
            continue;
        }
        if (typeof row.newWon !== "boolean" || !Number.isFinite(row.margin)) {
            throw new Error(`${file}:${i + 1}: expected a game result and margin`);
        }
        if (row.newWon) { wins++; wonSteps += row.margin; }
        else { losses++; lostSteps += row.margin; }
    }
}

const games = wins + losses;
const pct = x => `${(100 * x).toFixed(1)}%`;
const mean = (sum, n) => n ? `${(sum / n).toFixed(2)} steps` : "n/a";
console.log(`Games: ${games} finished, ${stuck} stuck`);
if (games) {
    const p = wins / games, z = 1.96, z2 = z * z;
    const mid = (p + z2 / (2 * games)) / (1 + z2 / games);
    const half = z * Math.sqrt((p * (1 - p) + z2 / (4 * games)) / games) / (1 + z2 / games);
    console.log(`New wins: ${wins}/${games} (${pct(p)}, 95% Wilson CI ${pct(mid - half)} to ${pct(mid + half)})`);
} else {
    console.log("New wins: n/a");
}
console.log(`New mean margin: ${mean(wonSteps, wins)} when winning, ${mean(lostSteps, losses)} when losing`);
console.log(wallRecords
    ? `Empty walls: new ${newEmpty}, old ${oldEmpty} (${wallRecords}/${games + stuck} games logged)`
    : "Empty walls: n/a (no wall counts logged)");
