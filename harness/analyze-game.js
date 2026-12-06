"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const analysis = require("../src/js/analysis.js");

const [, , file, count = analysis.DEEP_SEARCHES] = process.argv;
const searches = Number(count);
if (!file || !Number.isSafeInteger(searches) || searches < 1) {
    console.error("Usage: node harness/analyze-game.js <game.json> [searches]");
    process.exit(1);
}

const self = {};
const source = name => fs.readFileSync(path.join(__dirname, "../src/js", name), "utf8");
const Game = vm.runInNewContext(source("game.js") + "\n" + source("ai.js") + "\nGame;", {});
vm.runInNewContext(source("net-weights.js"), {self});
const record = JSON.parse(fs.readFileSync(file, "utf8"));
const positions = analysis.replay(record, Game);
if (!positions[0].engineCompatible) {
    console.error(/^local-(four|hill)/.test(record.type || "") ? "A four-player game: replay it in the app; the bot can't score it."
        : "This game's board isn't supported by the analysis engine.");
    process.exit(1);
}
const moves = analysis.sideMoves(record, positions);
let before;
analysis.analyze(positions, searches, self.QNetWeights, ({ply, humanChance}) => {
    const played = record.moves[ply - 1];
    const by = played ? played.by : "-";
    const move = played ? analysis.notation(played.move, positions[0].size) : "-";
    const mark = played ? analysis.mistakeMark(before, humanChance, moves[ply - 1].by) : "";
    console.log(`${String(ply).padStart(2)}  ${by.padEnd(5)}  ${move.padEnd(3)}  ${(humanChance * 100).toFixed(1).padStart(5)}%  ${mark}`.trimEnd());
    before = humanChance;
});
