"use strict";
// Bot specs for the harness. Each bot takes an original game.js Game (the referee's
// position) and returns a move in game.js format.
//   orig:sims=60000            the untouched upstream AI (Strong = 60000, Good = 20000), uctConst 0.2
//   new:timeMs=450,rolloutPlies=6,...   src/js/bot.js with option overrides
//   new:timeMs=900,net=train/gen1.json  the same bot with the learned evaluation
const path = require("path");
const { loadOriginal } = require("./load-original.js");

// The new bot is loaded from a snapshot of src/js taken when the match started
// (match.js passes it in QBOT_DIR), so editing the code mid-run cannot mix versions.
const dir = process.env.QBOT_DIR || path.join(__dirname, "..", "src", "js");
const Q = require(path.join(dir, "engine.js"));
const { Bot } = require(path.join(dir, "bot.js"));

const original = loadOriginal();

function parseSpec(spec) {
    const [kind, rest = ""] = spec.split(":");
    const opts = {};
    for (const kv of rest.split(",").filter(Boolean)) {
        const [k, v] = kv.split("=");
        opts[k] = isNaN(Number(v)) ? v : Number(v);
    }
    return { kind, opts };
}

let ratedBot;
function makeBot(spec, seed, opening) {
    const { kind, opts } = parseSpec(spec);
    if (kind === "rated") {
        const {ratedBotFactory} = require("./rated-bots.js");
        ratedBot ??= ratedBotFactory(dir, Q, Bot);
        return ratedBot(opts.level, opts.cap, seed, opening);
    }
    if (kind === "ab") {
      const search = new (require("../src/js/search").Search)();
      return {choose(game){return Q.toOriginalMove(search.chooseMove(Q.State.fromOriginal(game),opts))},stats:()=>search.lastStats};
    }
    if (kind === "orig") {
        const sims = opts.sims ?? 60000, uct = opts.uct ?? 0.2;
        return {
            spec,
            choose(game) {
                const ai = new original.AI(sims, uct, false, false);
                return ai.chooseNextMove(original.Game.clone(game));
            },
        };
    }
    if (kind === "new") {
        // net=train/gen1.json: score leaves with that learned evaluation (path from the repo root).
        if (typeof opts.net === "string") {
            const N = require(path.join(dir, "neteval.js"));
            const fs = require("fs");
            opts.net = new N.Net(JSON.parse(fs.readFileSync(path.join(__dirname, "..", opts.net), "utf8")));
        }
        const bot = new Bot(opts);
        return {
            spec,
            choose(game) {
                const st = Q.State.fromOriginal(game);
                return Q.toOriginalMove(bot.chooseMove(st));
            },
            stats: () => bot.lastStats,
        };
    }
    throw new Error("unknown bot kind: " + spec);
}

module.exports = { makeBot, original, Q };
