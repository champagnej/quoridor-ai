"use strict";
// Run from the repo root. --smoke keeps one map, 15 s of self-play and 8 games per match.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { parseArgs } = require("util");
const Maps = require("../src/js/maps.js"), SAMPLES = [...(Maps.RETIRED || []), ...Maps.SAMPLES];
const { summarize } = require("./learn-map-summary.js");

const REPO = path.resolve(__dirname, "..");
const EXPERT = JSON.stringify({timeMs: 900, coldTimeMs: 1500, ponderMs: 10000, ponderMaxIters: 100000,
    earlyStop: 1, minVisits: 32000, maxTimeMs: 5000, marginPlay: 1, openingMoves: 3});

function run(script, args, env = process.env) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [path.join(__dirname, script), ...args], {env, stdio: "inherit"});
        child.on("error", reject);
        child.on("exit", (code, signal) => {
            if (code === 0) resolve();
            else reject(new Error(`${script} exited with ${signal || code}`));
        });
    });
}

async function main() {
    const { values: { smoke } } = parseArgs({options: {smoke: {type: "boolean"}}});
    os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
    fs.mkdirSync(path.join(REPO, "log"), {recursive: true});
    const dir = fs.mkdtempSync(path.join(REPO, "log", smoke ? "learn-map-smoke-" : "learn-map-"));
    const maps = (smoke ? SAMPLES.slice(0, 1) : SAMPLES).map(({name}) => ({name, id: name.toLowerCase().replace(/ /g, "-")}));
    const tunedGames = smoke ? 8 : 200, searchGames = smoke ? 8 : 100;
    fs.writeFileSync(path.join(dir, "run.json"), JSON.stringify({maps, tunedGames, searchGames, smoke}));
    console.log(`Run: ${path.relative(REPO, dir)}`);
    let opening = 4000;

    async function match(map, id, label, games, net) {
        const folder = path.join(dir, id, label);
        fs.mkdirSync(folder, {recursive: true});
        const sides = map ? [1, 2] : [1];
        const perSide = games / (2 * sides.length);  // Two colors per opening.
        const jobs = [];
        for (const side of sides) {
            const env = {...process.env, NEW: EXPERT, OLD: EXPERT, HUMAN_MS: "3400", K_OLD: "39",
                K_NEW: String(net ? 39 : 39 / 4), MAP: map || "", MAP_SIDE: String(side), NEW_NET: net || ""};
            delete env.NEW_BOT;
            delete env.OLD_BOT;
            for (let i = 0; i < perSide; i += 5) {
                const count = Math.min(5, perSide - i), file = path.join(folder, `${side}-${opening}.jsonl`);
                jobs.push({env, args: [REPO, String(opening), String(count), file]});
                opening += count;
            }
        }
        console.log(`${map || "Standard board"}: ${games} games, ${net ? "tuned vs shipped" : "4x vs shipped"}`);
        // The runner itself takes one of the 12 Node process slots.
        const workers = Math.min(smoke ? 2 : 11, jobs.length);
        let next = 0, failure;
        await Promise.all(Array.from({length: workers}, async () => {
            while (!failure && next < jobs.length) {
                const {args, env} = jobs[next++];
                try { await run("phone-match.js", args, env); }
                catch (e) { failure = e; }
            }
        }));
        if (failure) throw failure;
    }

    for (const {name, id} of maps) {
        const net = path.join(dir, id, "tuned.json");
        await run("learn-map.js", ["--map", name, "--seconds", smoke ? "15" : "90",
            "--threads", smoke ? "2" : "16", "--epochs", smoke ? "1" : "3", "--out", net]);
        await match(name, id, "tuned", tunedGames, net);
    }
    for (const {name, id} of maps) await match(name, id, "search", searchGames);
    await match(null, "standard", "search", searchGames);
    summarize(dir);
}

main().catch(e => { console.error(e.message); process.exitCode = 1; });
