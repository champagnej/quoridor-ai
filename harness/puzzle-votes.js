"use strict";
/*
* Good/bad votes on tactics puzzles next to how that player did, from the tries backups. Read-only.
*
*   node harness/pull-games.js            first, to bring the backups down
*   node harness/puzzle-votes.js [folder] every showing, then good/bad split by solved vs missed (default: games/tactics)
*
* A player is the backup's guest id (first 8 characters, plus the tester-link name if it has one). Only puzzles whose
* vote buttons were shown are listed. "no tap" means shown and not voted.
*/
const fs = require("fs");
const path = require("path");
const Tactics = require("../src/js/tactics.js");

const PUZZLES = [...require("../src/data/puzzles.json"), ...require("../src/data/puzzles-multi.json")];
// Praise he gave in chat before the app had vote buttons. He missed both (night-briefs/asks.md, 2026-12-07).
const PRAISED = ["small-5x5-5847:5", "x9-n12-g3a-vs-race-t900-26:65-02"];
const CHAT = "Jason, in chat";

// One try log, up to the moment of the vote: "first try", "solved later" or "missed". A solve after seeing the answer
// is a miss.
function outcome(tries) {
    if (tries[0].firstTry) return {outcome: "first try", ms: tries[0].ms};
    const solve = tries.find(a => a.solved && !a.usedHint);
    return solve ? {outcome: "solved later", ms: solve.ms} : {outcome: "missed", ms: tries.at(-1).ms};
}

// records are the backup files' contents.
function votes(records, praised = PRAISED, puzzles = PUZZLES) {
    const players = new Map();
    for (const r of records) {
        const id = String(r.guest || "unknown").slice(0, 8);
        const player = players.get(id) || players.set(id, {name: "", attempts: []}).get(id);
        player.name = r.player || player.name;
        player.attempts = Tactics.mergeAttempts(player.attempts, r.attempts || []);
    }
    const data = new Map(puzzles.map(p => [p.id, p]));
    const rows = [], tapped = new Set();
    for (const [id, {name, attempts}] of players) {
        for (const puzzle of new Set(attempts.map(a => a.puzzle))) {
            const all = attempts.filter(a => a.puzzle === puzzle);
            const asked = all.map(a => a.asked).filter(Boolean).sort()[0];
            if (!asked) continue;
            const voted = all.map(a => a.voteAt).filter(Boolean).sort().at(-1);
            const when = voted || asked;
            const upTo = all.filter(a => a.time <= when);
            const result = outcome(upTo.length ? upTo : all);
            if (voted && /^jason/i.test(name)) tapped.add(puzzle);
            rows.push({
                player: name ? `${id} ${name}` : id, puzzle, vote: Tactics.puzzleVote(all, puzzle),
                outcome: result.outcome, seconds: Math.round(result.ms / 1000),
                // Both ratings as they stood before the first try.
                playerRating: Tactics.replayRatings(attempts.filter(a => a.time < all[0].time), puzzles).player,
                puzzleRating: all[0].pr || (data.has(puzzle) ? Tactics.puzzleRating(data.get(puzzle)) : null),
                when
            });
        }
    }
    // His own tap in the app replaces what he said in chat.
    for (const puzzle of praised) {
        if (!tapped.has(puzzle)) rows.push({player: CHAT, puzzle, vote: "good", outcome: "missed", seconds: null,
            playerRating: null, puzzleRating: null, when: "2026-12-07"});
    }
    return rows.sort((a, b) => a.when.localeCompare(b.when));
}

function split(rows) {
    const out = {solved: {good: 0, bad: 0, none: 0}, missed: {good: 0, bad: 0, none: 0}};
    for (const r of rows) out[r.outcome === "missed" ? "missed" : "solved"][r.vote || "none"]++;
    return out;
}

function summary(rows) {
    return Object.entries(split(rows)).map(([how, {good, bad, none}]) =>
        `${how}: ${good} good, ${bad} bad, ${none} no tap` +
        (good + bad ? ` (${Math.round(100 * good / (good + bad))}% good)` : "")).join(" | ");
}

module.exports = {votes, split, PRAISED};

if (require.main === module) {
    const folder = process.argv[2] || path.join(__dirname, "..", "games", "tactics");
    const files = fs.existsSync(folder) ? fs.readdirSync(folder).filter(f => f.endsWith(".json")) : [];
    if (!files.length) console.log(`No backups in ${folder}. Run node harness/pull-games.js --all first.`);
    const rows = votes(files.map(f => JSON.parse(fs.readFileSync(path.join(folder, f), "utf8"))));
    const dash = x => x ?? "-";
    console.log("when | player | puzzle | vote | outcome | seconds | player rating | puzzle rating");
    for (const r of rows) {
        console.log([r.when.slice(0, 16), r.player, r.puzzle, r.vote || "no tap", r.outcome, dash(r.seconds),
            dash(r.playerRating), dash(r.puzzleRating)].join(" | "));
    }
    for (const key of ["player", "puzzle"]) {
        console.log(`\nPer ${key}`);
        for (const value of [...new Set(rows.map(r => r[key]))].sort()) {
            console.log(`${value}  ${summary(rows.filter(r => r[key] === value))}`);
        }
    }
}
