"use strict";

// node harness/tactics.js [--min NUMBER] [--threads 2] [--puzzles PATH]
// The committed set uses the initial Expert score as its release gate. A custom set can pass --min.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const {parseArgs} = require("node:util");
const {Worker, isMainThread, parentPort, workerData} = require("node:worker_threads");
const dir = path.resolve(__dirname, "../src/js");
const {Game} = require("./map-start.js").loadReferee(dir);
const Tactics = require(path.join(dir, "tactics.js"));
const Classic = require(path.join(dir, "engine.js"));
const Any = require(path.join(dir, "engine-any.js"));
const {Bot} = require(path.join(dir, "bot.js"));
const {Net} = require(path.join(dir, "neteval.js"));
globalThis.self = globalThis;
require(path.join(dir, "net-weights.js"));
const BASELINE = 308;

function benchmark(puzzles, report) {
    const source = fs.readFileSync(path.join(dir, "worker.js"), "utf8");
    const level = vm.compileFunction(source + "\nreturn LEVELS.expert;", ["importScripts", "onmessage"])(() => {});
    const net = new Net(globalThis.QNetWeights);
    for (const puzzle of puzzles) {
        const game = Tactics.restore(puzzle, Game);
        const engine = Any.usesGeneric(game) ? Any : Classic;
        const state = engine.State.fromOriginal(game);
        // Isolate each position and seed tie-breaking. The shipped visit and time caps still apply.
        let seed = 0x9e3779b1;
        for (const char of puzzle.id) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
        const rand = () => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed / 4294967296;
        };
        const bot = new Bot({...level, rand, net: engine === Classic ? net : null});
        const code = bot.chooseMove(state);
        const move = code < 0 ? null : engine.toOriginalMove(code, game.size, game.width);
        report({id: puzzle.id, move, answer: puzzle.move,
            ok: move && Tactics.checkMove(game, move, puzzle.move) === "correct"});
    }
}

async function main() {
    const {values: args} = parseArgs({options: {
        min: {type: "string"}, puzzles: {type: "string"}, threads: {type: "string", default: "2"}
    }});
    const puzzles = JSON.parse(fs.readFileSync(args.puzzles ?? path.join(dir, "../data/puzzles.json"), "utf8"));
    const minimum = Number(args.min ?? (args.puzzles ? 0 : BASELINE)), threads = Number(args.threads);
    if (!puzzles.length || !Number.isInteger(minimum) || minimum < 0 || minimum > puzzles.length ||
        !Number.isInteger(threads) || threads < 1 || threads > 3) throw new Error("Invalid corpus, score floor or thread count");
    os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
    const start = performance.now();
    const elapsed = () => ((performance.now() - start) / 1000).toFixed(1);
    let solved = 0, count = 0;
    const report = ({id, move, answer, ok}) => {
        if (ok) solved++;
        else console.log(`Miss ${id}: played ${JSON.stringify(move)}, expected ${JSON.stringify(answer)}`);
        if (++count % 25 === 0) console.log(`Expert ${solved}/${count} after ${elapsed()} s`);
    };
    if (threads === 1) benchmark(puzzles, report);
    else {
        const jobs = Array.from({length: threads}, (_, i) => new Promise((resolve, reject) => {
            const worker = new Worker(__filename, {workerData: puzzles.filter((_, k) => k % threads === i)});
            worker.on("message", report);
            worker.on("error", reject);
            worker.on("exit", code => code ? reject(new Error(`Worker exited with code ${code}`)) : resolve());
        }));
        await Promise.all(jobs);
    }
    console.log(`Expert solved ${solved}/${puzzles.length} (${(100 * solved / puzzles.length).toFixed(1)}%) in ${elapsed()} s.`);
    if (solved < minimum) {
        console.error(`Score fell below the required ${minimum}.`);
        process.exitCode = 1;
    }
}

if (isMainThread) main().catch(error => { console.error(error); process.exitCode = 1; });
else benchmark(workerData, result => parentPort.postMessage(result));
