"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function loadMap(dir, name) {
    const { SAMPLES, RETIRED = [] } = require(path.join(dir, "maps.js"));
    const map = [...SAMPLES, ...RETIRED].find(m => m.name === name) || JSON.parse(fs.readFileSync(name, "utf8"));
    if (!map || typeof map !== "object" || Array.isArray(map)) throw new Error(`Invalid map: ${name}`);
    return map;
}

function loadReferee(dir, quiet = true) {
    const src = ["game.js", "ai.js"].map(f => fs.readFileSync(path.join(dir, f), "utf8")).join("\n");
    const load = vm.compileFunction(src + "\nreturn {Game, AI};", ["console"], {filename: "referee.js"});
    return load(quiet ? {log() {}} : console);
}

function startingGame(dir, map, side = 1, Game = loadReferee(dir).Game, headStart = 0) {
    if (side !== 1 && side !== 2) throw new Error("Map side must be 1 or 2");
    if (map && side === 2) map = require(path.join(dir, "maps.js")).rotate(map);
    return new Game(true, false, null, map, headStart);
}

function startingState(dir, map, side = 1) {
    const Q = require(path.join(dir, "engine.js"));
    return Q.State.fromOriginal(startingGame(dir, map, side));
}

module.exports = { loadMap, loadReferee, startingGame, startingState };
