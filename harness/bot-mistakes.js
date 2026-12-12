"use strict";
/*
* Score a bot version on the moves it got wrong against real players (results/bot-mistakes.json).
*
*   node harness/bot-mistakes.js [--cases <file>] [--root <repo to test>] [--seeds 5] [--searches 32000]
*
* 32,000 searches is what Expert got on Jason's iPhone on most moves. Each case is searched once per seed, and its
* score is the share of seeds that pick a move in `good` (or, with no `good`, anything but the move played).
* Cases marked "unsure" are printed but left out of the total.
*/
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const args = process.argv.slice(2);
const arg = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const HERE = path.join(__dirname, "..");
const ROOT = path.resolve(arg("--root", HERE));
const SEEDS = Number(arg("--seeds", 5));
const SEARCHES = Number(arg("--searches", 32000));
const CASES = path.resolve(arg("--cases", path.join(HERE, "results", "bot-mistakes.json")));
const BASE = path.join(path.dirname(CASES), "..");  // each case's game path starts here

const js = name => path.join(ROOT, "src", "js", name);
const analysis = require(js("analysis.js"));
const Any = require(js("engine-any.js"));
const {Bot} = require(js("bot.js"));
const source = name => fs.readFileSync(js(name), "utf8");
const Game = vm.runInNewContext(source("game.js") + "\n" + source("ai.js") + "\nGame;", {});

const {cases} = JSON.parse(fs.readFileSync(CASES, "utf8"));
const games = new Map();
const replay = file => {
    if (!games.has(file)) games.set(file, analysis.replay(JSON.parse(fs.readFileSync(path.join(BASE, file), "utf8")), Game));
    return games.get(file);
};

let total = 0, count = 0;
for (const c of cases) {
    const game = replay(c.game)[c.ply];
    const rows = game.size, cols = game.width ?? rows;
    const state = Any.State.fromOriginal(game);
    const picked = [];
    for (let k = 1; k <= SEEDS; k++) {
        let seed = k;
        const rand = () => {
            seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
            return (seed >>> 0) / 4294967296;
        };
        // The Expert settings from src/js/worker.js that decide the move, with a search count instead of a clock.
        const bot = new Bot({maxIters: SEARCHES, timeMs: Infinity, openingMoves: 0, reuse: 0, rand,
            scoreWeight: 0.2, scoreScale: 4, marginPlay: 1, waitingPlay: 1, variety: 1});
        picked.push(analysis.notation(Any.toOriginalMove(bot.chooseMove(state.clone()), rows, cols), rows, cols));
    }
    const ok = picked.filter(m => c.good.length ? c.good.includes(m) : m !== c.played).length / SEEDS;
    if (c.confidence !== "unsure") { total += ok; count++; }
    console.log(`${c.id.padEnd(10)} ${c.confidence.padEnd(7)} ${(100 * ok).toFixed(0).padStart(3)}%  played ${c.played}, good ${c.good.join("/") || "not " + c.played}, picked ${picked.join(" ")}`);
}
console.log(`SCORE ${total.toFixed(2)} of ${count} asserted cases`);
