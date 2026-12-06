"use strict";
/*
* Who played what on the live site, by tester name (his ask, 2026-12-05: "send the link to a couple people... so i want
* to make sure i can get their games/results"). A tester opens https://champagnej.github.io/quoridor-ai/?from=alex,
* and every game they send carries player "alex" (recorder.js). Reads games/remote/ (harness/pull-games.js fills it,
* and runs this after each pull) and games/maps/.
*
*   node harness/players.js          one line per player: games, results, maps
*   node harness/players.js alex     alex's games, one line each
*/
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");

// A guest's name is the player field on any of its records, so games sent before the link still count as theirs.
function summarize(records, maps = []) {
    const names = new Map();
    for (const r of [...records, ...maps]) if (r.player && r.guest) names.set(r.guest, r.player);
    const players = new Map();
    const of = guest => {
        const key = names.get(guest) || "guest " + String(guest).slice(0, 8);
        if (!players.has(key)) players.set(key, {name: key, guests: new Set(), games: [], maps: 0});
        return players.get(key);
    };
    for (const r of records) {
        if ((r.type && r.type !== "bot") || !r.moves || !r.moves.length) continue;
        const p = of(r.guest);
        p.guests.add(String(r.guest).slice(0, 8));
        p.games.push(r);
    }
    for (const m of maps) if (Array.isArray(m.maps)) of(m.guest).maps = m.maps.length;
    return [...players.values()].map(p => {
        const won = p.games.filter(g => g.result === "human").length, lost = p.games.filter(g => g.result === "bot").length;
        const aborted = p.games.filter(g => g.aborted).length;
        const last = p.games.map(g => g.updated || g.started || "").sort().pop() || "";
        return {name: p.name, guests: [...p.guests], games: p.games.length, won, lost, aborted,
            unfinished: p.games.length - won - lost - aborted, maps: p.maps, last, list: p.games};
    }).sort((a, b) => b.last.localeCompare(a.last));
}

function line(p) {
    const parts = [`${p.games} game${p.games === 1 ? "" : "s"}`, `won ${p.won}`, `lost ${p.lost}`];
    if (p.aborted) parts.push(`${p.aborted} aborted`);
    if (p.unfinished) parts.push(`${p.unfinished} unfinished`);
    if (p.maps) parts.push(`${p.maps} map${p.maps === 1 ? "" : "s"} saved`);
    return `${p.name}: ${parts.join(", ")}${p.last ? ", last " + p.last.slice(0, 16).replace("T", " ") + " UTC" : ""}`;
}

function load(dir) {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter(f => f.endsWith(".json")).map(f => {
        try {
            const r = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
            // Files are <id>--<guest>.json (pull-games.js); a few old bodies lack the guest field.
            if (!r.guest) r.guest = f.includes("--") ? f.replace(/\.json$/, "").split("--").pop() : "unknown";
            return r;
        } catch (e) { return null; }
    }).filter(Boolean);
}

function report(only = null) {
    const players = summarize(load(path.join(ROOT, "games", "remote")), load(path.join(ROOT, "games", "maps")));
    if (!only) {
        for (const p of players) console.log(line(p));
        return;
    }
    const p = players.find(x => x.name.toLowerCase() === only.toLowerCase());
    if (!p) { console.log("no games from " + only); return; }
    console.log(line(p));
    for (const g of p.list.sort((a, b) => String(a.started).localeCompare(String(b.started)))) {
        const result = g.aborted ? "aborted" : g.result === "human" ? (g.botResigned ? "won, bot resigned" : "won")
            : g.result === "bot" ? (g.resigned ? "resigned" : "lost") : "unfinished";
        const board = g.map?.map ? g.map.map.name || "map" : "standard";
        console.log(`  ${String(g.started).slice(0, 16).replace("T", " ")}  ${String(g.levelName || g.level).padEnd(8)} ${result.padEnd(18)} `
            + `${String(g.moves.length).padStart(3)} plies  ${board}  ${String(g.id).split("-").pop()}`);
    }
}

if (require.main === module) report(process.argv[2] || null);
module.exports = {summarize, line, report};
