"use strict";
// Run again on the logs with node harness/learn-map-summary.js log/learn-map-...
const fs = require("fs");
const path = require("path");

function matchStats(dir, expected) {
    const pairs = new Map();
    for (const file of fs.readdirSync(dir).filter(f => f.endsWith(".jsonl"))) {
        for (const line of fs.readFileSync(path.join(dir, file), "utf8").trim().split("\n")) {
            const game = JSON.parse(line);
            if (!pairs.has(game.i)) pairs.set(game.i, new Map());
            const colors = pairs.get(game.i);
            if (![0, 1].includes(game.newFirst) || colors.has(game.newFirst)) throw new Error(`Bad opening pair in ${dir}`);
            colors.set(game.newFirst, game);
        }
    }
    if (pairs.size * 2 !== expected || [...pairs.values()].some(pair => pair.size !== 2)) {
        throw new Error(`Incomplete match in ${dir}`);
    }
    let wins = 0, n = 0;
    for (const pair of pairs.values()) {
        const games = [...pair.values()];
        if (games.some(g => g.stuck)) continue;
        if (games.some(g => typeof g.newWon !== "boolean")) throw new Error(`Missing winner in ${dir}`);
        wins += games.filter(g => g.newWon).length;
        n++;
    }
    if (!n) throw new Error(`No completed opening pairs in ${dir}`);
    const rate = wins / (2 * n);
    // Approximate Wilson interval with one fractional win per opening, since its two games share a start.
    const z = 1.96, d = 1 + z * z / n;
    const center = (rate + z * z / (2 * n)) / d;
    const width = z * Math.sqrt((rate * (1 - rate) + z * z / (4 * n)) / n) / d;
    return {rate, low: center - width, high: center + width, wins, games: 2 * n, dropped: pairs.size - n};
}

const percent = n => `${(n * 100).toFixed(1)}%`;
const pp = n => `${n > 0 ? "+" : ""}${(n * 100).toFixed(1)} pp`;
function rateText(s) {
    const dropped = s.dropped ? `, ${s.dropped} opening pair(s) dropped due to stuck games` : "";
    return `${percent(s.rate)} (${s.wins}/${s.games}, 95% interval ${percent(s.low)} to ${percent(s.high)}${dropped})`;
}

function summarize(dir) {
    const { maps, tunedGames, searchGames, smoke } = JSON.parse(fs.readFileSync(path.join(dir, "run.json"), "utf8"));
    const standard = matchStats(path.join(dir, "standard", "search"), searchGames);
    console.log(`${smoke ? "Smoke summary" : "Summary"} (95% intervals use paired openings)`);
    console.log(`Standard board: 4x win rate ${rateText(standard)}`);
    let tunedGain = false, widerGap = false;
    for (const {name, id} of maps) {
        const folder = path.join(dir, id);
        const { meta: { learn_map: learn } } = JSON.parse(fs.readFileSync(path.join(folder, "tuned.json"), "utf8"));
        const tuned = matchStats(path.join(folder, "tuned"), tunedGames);
        const search = matchStats(path.join(folder, "search"), searchGames);
        const gap = search.rate - standard.rate;
        // Newcombe difference interval for independent sets of openings.
        const low = gap - Math.hypot(search.rate - search.low, standard.high - standard.rate);
        const high = gap + Math.hypot(search.high - search.rate, standard.rate - standard.low);
        tunedGain ||= tuned.low > 0.5;
        widerGap ||= low > 0;
        console.log(`${name}: ${learn.games} games, ${learn.records} records, ${learn.learnSeconds.toFixed(2)} s to learn`);
        console.log(`  tuned win rate ${rateText(tuned)}`);
        console.log(`  4x win rate ${rateText(search)}; gap vs standard ${pp(gap)} (95% interval ${pp(low)} to ${pp(high)})`);
    }
    // A clear tuned gain takes precedence. Otherwise a wider search gap flags a failed tune-up.
    console.log(tunedGain ? "Learn map needed and works" : widerGap ? "90 s is not enough" : "not needed on 9x9");
}

if (require.main === module) summarize(process.argv[2]);
module.exports = { summarize };
