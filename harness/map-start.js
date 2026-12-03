"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function loadMap(dir, name) {
    const { SAMPLES } = require(path.join(dir, "maps.js"));
    const map = SAMPLES.find(m => m.name === name) || JSON.parse(fs.readFileSync(name, "utf8"));
    if (!map || typeof map !== "object" || Array.isArray(map)) throw new Error(`Invalid map: ${name}`);
    return map;
}

function startingState(dir, map, side = 1) {
    if (side !== 1 && side !== 2) throw new Error("Map side must be 1 or 2");
    const Q = require(path.join(dir, "engine.js"));
    if (!map) return Q.State.initial();
    if (side === 2) map = require(path.join(dir, "maps.js")).rotate(map);
    const src = fs.readFileSync(path.join(dir, "game.js"), "utf8");
    const Game = vm.compileFunction(src + "\nreturn Game;", [], {filename: "game.js"})();
    const fences = {human: map.walls?.bottom ?? 10, bot: map.walls?.top ?? 10};
    return Q.State.fromOriginal(new Game(true, false, fences, map));
}

module.exports = { loadMap, startingState };
