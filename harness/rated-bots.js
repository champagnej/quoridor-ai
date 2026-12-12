"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const LEVEL_IDS = {Novice: 2500, Average: 7500, Good: 20000, Strong: 60000, Expert: "expert"};
const levelSpec = (level, cap) => `rated:level=${LEVEL_IDS[level]}${cap === undefined ? "" : `,cap=${cap}`}`;
function readLevelSpec(spec) {
    const [base, capText, extra] = spec.split(",cap=");
    const level = Object.keys(LEVEL_IDS).find(name => levelSpec(name) === base);
    const cap = capText === undefined ? undefined : Number(capText);
    if (!level || extra !== undefined || (cap !== undefined && (!Number.isSafeInteger(cap) || cap < 1))) {
        throw new Error("Invalid rated bot spec: " + spec);
    }
    return {level, cap};
}
const levelName = spec => readLevelSpec(spec).level;

function random(seed) {
    return () => {
        seed = (seed + 0x6D2B79F5) | 0;
        let n = Math.imul(seed ^ (seed >>> 15), seed | 1);
        n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
        return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
    };
}

function ratedBotFactory(dir, engine, Bot) {
    const context = vm.createContext({importScripts() {}, onmessage: null, self: {}});
    const read = name => fs.readFileSync(path.join(dir, name), "utf8");
    vm.runInContext(read("worker.js"), context);
    vm.runInContext(read("net-weights.js"), context);
    const levels = vm.runInContext("LEVELS", context);
    const {Net} = require(path.join(dir, "neteval.js"));
    const net = new Net(context.self.QNetWeights);

    return (id, cap, seed, opening) => {
        if (!Object.hasOwn(levels, id)) throw new Error(`Unknown rated level ${id}`);
        const opts = {...levels[id], net};
        if (opening) opts.openingMoves = 0;
        if (seed !== undefined) opts.rand = random(seed);
        if (cap !== undefined) {
            if (!Number.isSafeInteger(cap) || cap < 1) throw new Error("Search cap must be a positive integer");
            opts.maxIters = cap;
            if (opts.minVisits) opts.minVisits = cap;
            if (opts.ponderMaxIters) opts.ponderMaxIters = cap;
        }
        const bot = new Bot(opts);
        return {
            choose(game) {
                return engine.toOriginalMove(bot.chooseMove(engine.State.fromOriginal(game)));
            },
            stats: () => bot.lastStats,
        };
    };
}

module.exports = {LEVEL_IDS, levelSpec, levelName, readLevelSpec, random, ratedBotFactory};
