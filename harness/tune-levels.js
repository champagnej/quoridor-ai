"use strict";
/*
* Suggest level caps from how the levels felt to a person.
*
*   node harness/tune-levels.js                     games/ (games played through harness/serve.py)
*   node harness/tune-levels.js export.json ...     files from "Export my games", game files or folders
*
* After each game the page asks "How did <level> feel for its level?" (1 too easy, 3 about right,
* 5 too hard) and saves the answer in the game record. This groups the games by app version and
* level, since caps can change between versions, and prints a suggestion per level.
* His rules of thumb come first (2026-12-01): any win against Expert, with undos or extra time,
* means Expert is too easy, and a win against Strong without undos means Strong is likely too easy
* (he should only barely beat Strong by thinking hard).
* It only suggests. Change the caps in src/js/worker.js by hand, then check the new cap against
* the original level with harness/match.js before shipping it.
*/
const fs = require("fs");
const path = require("path");

const MIN_RATINGS = 3;   // fewer than this and one bad game decides
const STEP = 1.5;        // cap change per suggestion; Average 250 -> 400 moved bot-vs-bot from 5/23 to 16/23
const NAMES = {2500: "Novice", 7500: "Average", 10000: "Steady", 12000: "Solid", 15000: "Sharp", 20000: "Good", 60000: "Strong", expert: "Expert"};

// Current caps, read from worker.js so this never drifts from the real ones.
function currentCaps(workerSource) {
    const caps = {};
    for (const m of workerSource.matchAll(/^\s*(\w+): \{(?:maxIters: (\d+), )?timeMs: \d+[^}]*\}/gm)) {
        caps[m[1]] = m[2] ? Number(m[2]) : null;
    }
    return caps;
}

// Accepts an export ({games: [...]}), one game record, a localStorage dump ({id: record}) or a folder.
function loadGames(paths) {
    const byId = new Map();
    const add = g => {
        if (!g || !g.id || !Array.isArray(g.moves)) return;
        const old = byId.get(g.id);
        if (!old || (g.seq || 0) >= (old.seq || 0)) byId.set(g.id, g);
    };
    for (const p of paths) {
        if (!fs.existsSync(p)) continue;
        if (fs.statSync(p).isDirectory()) {
            for (const f of fs.readdirSync(p)) if (f.endsWith(".json")) loadGames([path.join(p, f)]).forEach(add);
            continue;
        }
        const j = JSON.parse(fs.readFileSync(p, "utf8"));
        if (Array.isArray(j.games)) j.games.forEach(add);
        else if (j.id) add(j);
        else Object.values(j).forEach(add);
    }
    // Skip test games: headless runs and the Claude app's browser pane.
    // Leave odds games and maps out of level tuning.
    return [...byId.values()].filter(g => !/HeadlessChrome| Claude\//.test(g.ua || "") && !g.fences && !g.map && !g.headStart);
}

// Caps only apply to the version that is live now; older games get stats but no advice.
function summarize(games, caps, appVersion) {
    const groups = new Map();
    for (const g of games) {
        if (g.switches?.length || g.type && g.type !== "bot") continue;
        if (!g.moves.some(m => m.by === "human")) continue;  // opened and left
        const key = (g.app || "before 0.10") + "  " + (NAMES[g.level] || g.level);
        if (!groups.has(key)) groups.set(key, {app: g.app || "before 0.10", level: g.level, games: []});
        groups.get(key).games.push(g);
    }
    const rows = [];
    for (const grp of groups.values()) {
        const finished = grp.games.filter(g => g.result);
        const wins = finished.filter(g => g.result === "human").length;
        const cleanWins = finished.filter(g => g.result === "human" && !g.undos).length;
        // Searches per bot move: below the cap means the device ran out of time first.
        const iters = grp.games.flatMap(g => g.moves.filter(m => m.by === "bot" && m.stats && m.stats.iters).map(m => m.stats.iters)).sort((a, b) => a - b);
        const medianIters = iters.length ? iters[iters.length >> 1] : null;
        const ratings = grp.games.filter(g => g.rating).map(g => g.rating.value);
        const mean = ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null;
        const undos = grp.games.reduce((a, g) => a + (g.undos || 0), 0) / grp.games.length;
        rows.push({
            app: grp.app, level: NAMES[grp.level] || grp.level, played: grp.games.length,
            finished: finished.length, wins, cleanWins, ratings, mean, undos, medianIters,
            advice: grp.app === appVersion
                ? advise(grp.level, mean, ratings.length, caps[grp.level], wins, cleanWins, medianIters)
                : "older version, caps may have changed: stats only" + (ruleBroken(grp.level, wins, cleanWins) ? " (" + ruleBroken(grp.level, wins, cleanWins) + ")" : ""),
        });
    }
    return rows.sort((a, b) => a.app.localeCompare(b.app) || Object.values(NAMES).indexOf(a.level) - Object.values(NAMES).indexOf(b.level));
}

// His rules of thumb, or null.
function ruleBroken(level, wins, cleanWins) {
    if (level === "expert" && wins > 0) return `you beat Expert ${wins} time${wins === 1 ? "" : "s"}: too easy by your rule`;
    if (String(level) === "60000" && cleanWins > 0) return `you beat Strong without undos ${cleanWins} time${cleanWins === 1 ? "" : "s"}: likely too easy by your rule`;
    return null;
}

function advise(level, mean, n, cap, wins = 0, cleanWins = 0, medianIters = null) {
    // On a slow device a level can run out of time long before its cap, so a bigger cap changes nothing.
    const slow = cap && medianIters !== null && medianIters < 0.8 * cap
        ? `. Note: the bot averaged ${medianIters} of its ${cap} searches here, so it ran out of time first: a bigger cap only helps on a faster device`
        : "";
    const rule = ruleBroken(level, wins, cleanWins);
    if (rule) {
        if (cap === null || cap === undefined) return rule + ": it needs more time per move or a stronger net";
        return `${rule}: try cap ${cap} -> ${Math.round(cap * STEP)}${slow}`;
    }
    return adviseFromRatings(level, mean, n, cap) + (/try cap/.test(adviseFromRatings(level, mean, n, cap)) ? slow : "");
}

function adviseFromRatings(level, mean, n, cap) {
    if (n < MIN_RATINGS) return `need ${MIN_RATINGS - n} more rating${MIN_RATINGS - n === 1 ? "" : "s"}`;
    if (mean > 2.4 && mean < 3.6) return "about right, keep the cap";
    const easy = mean <= 2.4;
    if (cap === null || cap === undefined) {
        return easy ? "felt too easy, but Expert has no cap: it needs more time per move or a stronger net"
                    : "felt too hard: Expert is meant to be the strongest, so only act if Strong also feels too hard";
    }
    const next = Math.round(easy ? cap * STEP : cap / STEP);
    return `felt too ${easy ? "easy" : "hard"}: try cap ${cap} -> ${next}`;
}

if (require.main === module) {
    const root = path.join(__dirname, "..");
    const args = process.argv.slice(2);
    const games = loadGames(args.length ? args : [path.join(root, "games")]);
    const caps = currentCaps(fs.readFileSync(path.join(root, "src", "js", "worker.js"), "utf8"));
    const appVersion = fs.readFileSync(path.join(root, "src", "js", "recorder.js"), "utf8").match(/APP_VERSION = "([^"]+)"/)[1];
    const rows = summarize(games, caps, appVersion);
    if (!rows.length) { console.log("No games with moves found."); process.exit(0); }
    console.log("Ratings: 1 too easy, 3 about right, 5 too hard (for the level's name).");
    for (const r of rows) {
        const rated = r.ratings.length ? `rated ${r.mean.toFixed(1)} from [${r.ratings.join(", ")}]` : "not rated";
        console.log(`\n${r.app}  ${r.level}: ${r.played} played, you won ${r.wins} of ${r.finished} finished, ` +
`${r.cleanWins} without undos, ${r.undos.toFixed(1)} undos a game, ${rated}` +
            (r.medianIters !== null ? `, bot searched ${r.medianIters} a move` : ""));
        console.log(`  -> ${r.advice}`);
    }
}

module.exports = {currentCaps, loadGames, summarize, advise, ruleBroken};
