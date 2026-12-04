"use strict";
// node harness/map-match.js <level> <classic|hand> <out.jsonl>
// MAP_FIRST and MAP_OPENINGS override the two paired openings used on each map.
const fs = require("fs"), path = require("path"), vm = require("vm");
const {execFileSync} = require("child_process");
const {wilson} = require("./match.js");

function run(level, against, out) {
    if (!out || !["classic", "hand"].includes(against)) {
        throw new Error("Usage: node harness/map-match.js <level> <classic|hand> <out.jsonl>");
    }
    const repo = path.join(__dirname, ".."), dir = path.join(__dirname, "map-set");
    const worker = fs.readFileSync(path.join(repo, "src", "js", "worker.js"), "utf8");
    const config = vm.compileFunction(worker + "\nreturn LEVELS;", ["importScripts", "onmessage"])(() => {})[level];
    if (!config) throw new Error("Unknown level: " + level);
    const first = process.env.MAP_FIRST || "3200", count = process.env.MAP_OPENINGS || "2";
    if (!/^\d+$/.test(first) || !/^\d+$/.test(count) || +count < 1) throw new Error("Invalid opening range");
    fs.mkdirSync(path.dirname(path.resolve(out)), {recursive: true});
    fs.closeSync(fs.openSync(out, "wx"));
    for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".json")).sort()) {
        const env = {...process.env, MAP: path.join(dir, f), K_NEW: "39", K_OLD: "39", HUMAN_MS: "3400",
            NEW: JSON.stringify(config), OLD: JSON.stringify({...config, netMix: 0}),
            CLASSIC: against === "classic" ? level : ""};
        execFileSync(process.execPath, [path.join(__dirname, "phone-match.js"), repo, first, count, path.resolve(out)], {env, stdio: "inherit"});
        console.log(f);
    }
    const rows = fs.readFileSync(out, "utf8").trim().split("\n").map(line => JSON.parse(line));
    const summary = games => {
        const n = games.length, wins = games.filter(g => g.newWon).length;
        const draws = games.filter(g => g.stuck).length, illegal = games.filter(g => g.illegal).length;
        return {n, wins, losses: n - wins - draws, draws, illegal, winRate: wins / n, interval95: wilson(wins, n)};
    };
    console.log(JSON.stringify({level, against, ...summary(rows),
        first: summary(rows.filter(g => g.newFirst)), second: summary(rows.filter(g => !g.newFirst))}));
}

run(...process.argv.slice(2));
