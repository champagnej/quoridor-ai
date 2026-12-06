"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {Bot} = require("../src/js/bot.js");
const Any = require("../src/js/engine-any.js");

function seeded(seed) {
    return () => {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        return (seed >>> 0) / 4294967296;
    };
}

function* selfPlay(Game, count, deadline) {
    const dir = path.join(__dirname, "map-set");
    const maps = [
        ...["5", "7", "9", "11"].flatMap(size => fs.readdirSync(path.join(dir, "any")).sort()
            .filter(file => file.startsWith(size + "-")).map(file => "any/" + file)),
        ...fs.readdirSync(dir).sort().filter(file => file.startsWith("seeded-") || file.startsWith("starter-"))
    ].map(file => JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")));

    for (let seed = 1; seed <= count && performance.now() < deadline; seed++) {
        const rand = seeded(seed * 0x9e3779b1);
        const template = maps[(seed - 1) % maps.length];
        const map = {...template, fences: [...template.fences]};
        // Vary the fixed fences and the supply on each existing map to get different late races.
        const start = Any.State.fromOriginal(new Game(true, false, {human: 12, bot: 12}, map));
        const additions = 2 + Math.floor(rand() * 8);
        for (let placed = 0, tries = 0; tries < additions * 5 && placed < additions; tries++) {
            const move = start.H0 + Math.floor(rand() * start.fences.length);
            if (!start.canPlay(move)) continue;
            const [, h, v] = Any.toOriginalMove(move, start.shape.rows, start.shape.cols);
            map.fences.push([h ? "h" : "v", ...(h || v)]);
            start.play(move);
            placed++;
        }
        const record = {id: `tactics-selfplay-${seed}`, humanFirst: rand() < 0.5,
            fences: {human: Math.floor(rand() * 3), bot: Math.floor(rand() * 3)}, map: {map, side: 1}, moves: []};
        const game = new Game(record.humanFirst, false, record.fences, map);
        const bots = [0, 1].map(() => new Bot({maxIters: 44, timeMs: Infinity, rand, reuse: 0}));
        const state = Any.State.fromOriginal(game);
        const positions = [Game.clone(game)];
        for (let ply = 0; ply < 80 && game.winner === null && performance.now() < deadline; ply++) {
            const move = bots[state.toMove].chooseMove(state);
            if (move < 0) break;
            const original = Any.toOriginalMove(move, game.size, game.width);
            if (!game.doMove(original, true)) throw new Error(`Illegal self-play move in ${record.id}`);
            state.play(move);
            record.moves.push({move: original});
            positions.push(Game.clone(game));
        }
        if (game.winner !== null) yield {record, positions};
    }
}

module.exports = {selfPlay};
