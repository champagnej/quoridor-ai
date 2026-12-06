"use strict";
// How well the bot played in each of his games, by the analysis board's own measure (QAnalysis.report), so games
// where it plays worse stand out (his words, 2026-12-04: "if the loss is higher in certain games, then the bot plays
// worse in those games"). Quick pass only, to keep it cheap. The judge is the bot's own search, so a blind spot it
// shares with the judge (big fence-heavy maps today) reads as fine; swap in a stronger judge when there is one.
//   node harness/bot-accuracy.js [games/remote] [searches=2000] > log/bot-accuracy.jsonl
const fs = require("fs"), path = require("path");
const A = require("../src/js/analysis.js"), {loadReferee} = require("./map-start.js");
const {Game} = loadReferee(path.resolve(__dirname, "../src/js"));
globalThis.self = globalThis; require("../src/js/net-weights.js");
const versions = require("./bot-versions.json").apps;
const dir = process.argv[2] || "games/remote", searches = Number(process.argv[3] || A.QUICK_SEARCHES);
for (const file of fs.readdirSync(dir).filter(f => f.endsWith(".json")).sort()) {
    const record = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
    if ((record.type && record.type !== "bot") || !record.result || record.moves.length < 10) continue;
    let positions;
    try { positions = A.replay(record, Game); } catch (e) { continue; }
    const results = [];
    A.analyze(positions, searches, self.QNetWeights, r => { results[r.ply] = r; }, true);
    const chances = A.settle(results, record.moves), sides = A.report(chances, record.moves);
    const map = record.map?.map;
    console.log(JSON.stringify({file, app: record.app, bot: record.bot || versions[record.app] || null, level: record.level, result: record.result, margin: record.margin,
        size: map ? map.size + "x" + (map.width || map.size) : "9x9", map: map?.name || "standard", fences: record.fences,
        plies: record.moves.length, bot: round(sides.bot), you: round(sides.human)}));
}
function round(side) {
    return {accuracy: Math.round(side.accuracy), lost: Math.round(side.lost), marks: side.marks, worst: side.worst?.ply};
}
