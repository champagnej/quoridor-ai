"use strict";
// Save the starter maps, distinct 9x9 maps from uploaded games, and ten seeded layouts.
// node harness/make-map-set.js <games/remote>
const fs = require("fs"), path = require("path");
const {loadReferee} = require("./map-start.js");
const Maps = require("../src/js/maps.js");

function generateMaps(Game, seed, count) {
    const rand = n => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n;
    const maps = [];
    while (maps.length < count) {
        const cells = Array.from({length: 81}, (_, c) => [(c / 9) | 0, c % 9]);
        const take = test => {
            const choices = cells.filter(test);
            const cell = choices[rand(choices.length)];
            cells.splice(cells.indexOf(cell), 1);
            return cell;
        };
        const band = (min, max) => ([r]) => r >= min && r <= max;
        const name = "Seeded map " + String(maps.length + 1).padStart(2, "0");
        const map = Maps.clean({
            name, bottom: take(band(7, 8)), top: take(band(0, 1)),
            goals: {
                bottom: Array.from({length: 1 + rand(4)}, () => take(band(0, 3))),
                top: Array.from({length: 1 + rand(3)}, () => take(band(5, 8))),
            },
            barriers: Array.from({length: 5 + rand(16)}, () => take(band(0, 8))),
            walls: {bottom: 4 + rand(9), top: 4 + rand(9)},
        });
        try { new Game(true, false, null, map); } catch (e) {
            if (!e.message.includes("no path")) throw e;
            continue;
        }
        const fences = 1 + rand(5);
        for (let i = 0; i < 64 && map.fences.length < fences; i++) {
            const fence = [rand(3) ? "h" : "v", rand(9) % 8, rand(9) % 8];
            const trial = {...map, fences: [...map.fences, fence]};
            try { new Game(true, false, null, trial); map.fences.push(fence); } catch (e) {
                if (!/^map: /.test(e.message)) throw e;
            }
        }
        maps.push(map);
    }
    return maps;
}

function build(remote) {
    const dir = path.join(__dirname, "..", "src", "js");
    const {Game} = loadReferee(dir);
    const out = path.join(__dirname, "map-set");
    fs.mkdirSync(out, {recursive: true});
    const maps = fs.readdirSync(out).filter(f => f.endsWith(".json"))
        .map(f => JSON.parse(fs.readFileSync(path.join(out, f), "utf8")));
    function save(source, input) {
        const map = Maps.clean(input);
        if (!Game.supportsMap(map) || Maps.findIdentical(maps, map) !== -1) return;
        new Game(true, false, null, map);
        maps.push(map);
        const slug = map.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-+$/, "");
        const stem = path.join(out, source + "-" + slug);
        let file = stem + ".json";
        for (let suffix = 2; fs.existsSync(file); suffix++) file = stem + "-" + suffix + ".json";
        const rows = Object.entries(map).map(([k, v]) => "  " + JSON.stringify(k) + ": " + JSON.stringify(v));
        fs.writeFileSync(file, "{\n" + rows.join(",\n") + "\n}\n", {flag: "wx"});
    }
    [...Maps.SAMPLES, ...(Maps.RETIRED || [])].forEach(map => save("starter", map));
    for (const file of fs.readdirSync(remote).filter(f => f.endsWith(".json")).sort()) {
        const {map} = JSON.parse(fs.readFileSync(path.join(remote, file), "utf8"));
        if (map?.map) save("uploaded", map.map);
    }
    generateMaps(Game, 20261203, 10).forEach(map => save("seeded", map));
    console.log(maps.length + " distinct 9x9 maps");
}

if (require.main === module) build(process.argv[2]);
module.exports = {generateMaps};
