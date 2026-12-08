"use strict";
// Build a proposed fixture from a read-only copy of games/remote. Review and commit it as a new version.
// node harness/make-scoreboard-set.js <games/remote> <output.json> <version>
const fs = require("node:fs");
const path = require("node:path");
const Maps = require("../src/js/maps.js");

function build(remote, version) {
    const entries = [];
    const shape = board => ({...board, name: "Layout", walls: {bottom: 0, top: 0}});
    function add(id, reason, board) {
        const index = Maps.findIdentical(entries.map(entry => shape(entry.board)), shape(board));
        if (index !== -1) return entries[index];
        const entry = {id, reasons: [reason], board, starts: []};
        entries.push(entry);
        return entry;
    }
    function start(entry, {side = 1, humanFirst = true, fences, headStart = 0} = {}, win) {
        const {walls} = side === 1 ? entry.board : Maps.rotate(entry.board);
        const odds = {side, humanFirst, fences: fences ?? {human: walls.bottom, bot: walls.top}, headStart};
        let variant = entry.starts.find(row => Object.keys(odds).every(key =>
            JSON.stringify(row[key]) === JSON.stringify(odds[key])));
        if (!variant) entry.starts.push(variant = odds);
        if (win) (variant.wins ??= []).push(win);
    }
    const fixtures = path.join(__dirname, "map-set");
    const read = file => JSON.parse(fs.readFileSync(path.join(fixtures, file), "utf8"));
    const slug = name => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    for (const board of Maps.SAMPLES) start(add(slug(board.name), "featured", Maps.clean(board)));
    for (const size of [7, 9, 11, 13]) {
        const board = size === 9 ? Maps.clean({name: "Standard 9"}) : read(`any/${size}-standard.json`);
        start(add(`standard-${size}`, "plain", board));
    }
    for (const seed of ["01", "02", "03", "04", "05", "06"]) {
        start(add(`seeded-${seed}`, "seeded", read(`seeded-seeded-map-${seed}.json`)));
    }
    for (const file of fs.readdirSync(remote).filter(file => file.endsWith(".json")).sort()) {
        const game = JSON.parse(fs.readFileSync(path.join(remote, file), "utf8"));
        // The Challenge report counts bot concessions as wins. Also include ordinary bot-game wins.
        if (game.result !== "human" || game.resigned || /HeadlessChrome/.test(game.ua || "")) continue;
        const board = Maps.clean(game.map?.map ?? {name: "Standard 9"});
        const id = `win-${slug(board.name)}-${game.id.slice(-4)}`;
        const entry = add(id, "human-win", board);
        if (!entry.reasons.includes("human-win")) entry.reasons.push("human-win");
        const {walls} = game.map?.side === 2 ? Maps.rotate(board) : board;
        start(entry, {...game, side: game.map?.side, fences: game.fences ?? {human: walls.bottom, bot: walls.top}}, game.id.slice(-4));
    }
    return {version, entries};
}

function format({version, entries}) {
    const blocks = entries.map(({id, reasons, board, starts}) => [
        "    {",
        `      "id": ${JSON.stringify(id)},`,
        `      "reasons": ${JSON.stringify(reasons)},`,
        `      "board": ${JSON.stringify(board)},`,
        '      "starts": [',
        starts.map(start => "        " + JSON.stringify(start)).join(",\n"),
        "      ]",
        "    }",
    ].join("\n"));
    return `{\n  "version": ${version},\n  "entries": [\n${blocks.join(",\n")}\n  ]\n}\n`;
}

if (require.main === module) {
    const [remote, file, version] = process.argv.slice(2);
    if (!remote || !file || !/^[1-9]\d*$/.test(version)) throw new Error("Expected <games/remote> <output.json> <version>");
    fs.writeFileSync(file, format(build(remote, Number(version))), {flag: "wx"});
}

module.exports = {build, format};
