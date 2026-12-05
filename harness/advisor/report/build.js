"use strict";
// Builds the overnight report page: template.html + the annotated games (trimmed) + notes + the intro.
//   node harness/advisor/report/build.js <out.html> <intro.html> <label:dir:game,...>
// Each game spec is label|dir|name, e.g. "20 fences · bot 0.17.50|log/annotate/v50|g20".
const fs = require("fs"), path = require("path");
const [out, introFile, ...specs] = process.argv.slice(2);
const root = path.join(__dirname, "../../..");
const games = specs.map(spec => {
    const [label, dir, name] = spec.split("|");
    const G = JSON.parse(fs.readFileSync(path.join(root, dir, name + ".json"), "utf8"));
    const N = JSON.parse(fs.readFileSync(path.join(root, dir, "notes.json"), "utf8"))[name];
    const snap = (st, terr) => ({pos: st.pos, route: st.route, left: st.left, block: st.block.map(b => ({add: b.add})), terr});
    let prevTerr = G.start.terr;
    const plies = G.plies.map((p, i) => {
        const n = N.plies[i + 1] || {};
        const row = {mover: p.mover, move: p.move, read: p.read,
            top: p.top.map(l => ({moves: l.moves, win: l.win, visits: l.visits})),
            before: snap(p.before, prevTerr), after: snap(p.after, p.terr), note: n.note || "", weird: n.weird || ""};
        prevTerr = p.terr;
        return row;
    });
    const start = {rows: G.start.rows, cols: G.start.cols, goals: G.start.goals, pos: G.start.pos, ...snap(G.start, G.start.terr)};
    return {label, summary: N.summary, startNote: N.start, start, plies, fences: G.fences.map(f => ({ply: f.ply, by: f.by, v: f.v, r: f.r, c: f.c}))};
});
const json = JSON.stringify(games).replace(/</g, "\\u003c");
let html = fs.readFileSync(path.join(__dirname, "template.html"), "utf8");
html = html.replace("/*DATA*/null", json).replace('/*INTRO*/""', JSON.stringify(fs.readFileSync(introFile, "utf8")).replace(/</g, "\\u003c"));
fs.writeFileSync(out, html);
console.log(out, (html.length / 1024).toFixed(0) + " KB");
