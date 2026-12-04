"use strict";
// node harness/any-match.js <classic|pruning> <out.jsonl> [paired openings per map]
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const {execFileSync} = require("node:child_process");
const {wilson} = require("./match.js");

const [mode, out, count = "1"] = process.argv.slice(2);
if (!out || !["classic", "pruning"].includes(mode) || !/^\d+$/.test(count) || +count < 1) {
    throw new Error("Usage: node harness/any-match.js <classic|pruning> <out.jsonl> [paired openings]");
}
const root = path.join(__dirname, ".."), maps = path.join(__dirname, "map-set", "any");
const source = fs.readFileSync(path.join(root, "src/js/worker.js"), "utf8");
const expert = vm.compileFunction(source + "\nreturn LEVELS.expert;", ["importScripts", "onmessage"])(() => {});
const dest = path.resolve(out);
fs.mkdirSync(path.dirname(dest), {recursive: true});
fs.closeSync(fs.openSync(dest, "wx"));
for (const file of fs.readdirSync(maps).filter(file => file.endsWith(".json")).sort()) {
    const map = path.join(maps, file);
    const {size} = JSON.parse(fs.readFileSync(map, "utf8"));
    if (mode === "pruning" && size < 15) continue;
    const env = {...process.env, MAP: map, K_NEW: "39", K_OLD: "39", HUMAN_MS: "3400",
        NEW: JSON.stringify(expert), OLD: JSON.stringify({...expert, pruneWalls: false}),
        CLASSIC: mode === "classic" ? "expert" : ""};
    execFileSync(process.execPath, [path.join(__dirname, "phone-match.js"), root, "3200", count, dest], {env, stdio: "inherit"});
    console.log(file);
}
const results = fs.readFileSync(dest, "utf8").trim().split("\n").map(line => JSON.parse(line));
const summarize = games => {
    const wins = games.filter(game => game.newWon && !game.illegal).length;
    const draws = games.filter(game => game.stuck).length;
    const illegal = games.filter(game => game.illegal).length;
    return {wins, losses: games.length - wins - draws - illegal, draws, illegal,
        interval95: wilson(wins, games.length)};
};
const bySize = {};
for (const size of [5, 7, 11, 13, 15, 19]) {
    const games = results.filter(game => game.mapFile.startsWith(size + "-"));
    if (games.length) bySize[size] = summarize(games);
}
console.log(JSON.stringify({mode, ...summarize(results), bySize,
    first: summarize(results.filter(game => game.newFirst)), second: summarize(results.filter(game => !game.newFirst))}));
if (results.some(game => game.illegal)) process.exitCode = 1;
