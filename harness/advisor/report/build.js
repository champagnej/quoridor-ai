"use strict";
// Builds the overnight report page: template.html + the games (trimmed) + notes where there are any + the intro.
//   node harness/advisor/report/build.js <out.html> <intro.html> <group|label|dir|name> ...
// e.g. "11×11 ∞|0.17.51 self-play|log/annotate/v51|ginf". dir is relative to the repo root. Games without notes
// (duel games from from-duel.js) get a short summary made from the data: who won, by how much, who sealed first.
const fs = require("fs"), path = require("path");
const [out, introFile, ...specs] = process.argv.slice(2);
const root = path.join(__dirname, "../../..");
const notesCache = {};
const notesFor = dir => {
    if (!(dir in notesCache)) {
        const f = path.join(root, dir, "notes.json");
        notesCache[dir] = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : {};
    }
    return notesCache[dir];
};
function autoSummary(G) {
    const cells = G.start.rows * G.start.cols, last = G.plies.at(-1), n = G.plies.length;
    const col = p => (p ? "Orange" : "Blue") + (G.players ? ` (${G.players[p]})` : "");
    const w = G.winner >= 0 ? G.winner : (last.after.route[0] <= last.after.route[1] ? 0 : 1);
    const m = Math.abs(last.after.route[0] - last.after.route[1]);
    const sealed = [0, 1].map(p => { const i = G.plies.findIndex(q => q.terr.region[p] <= cells / 2); return i < 0 ? null : i + 1; });
    const first = sealed[0] === null ? 1 : sealed[1] === null ? 0 : sealed[0] <= sealed[1] ? 0 : 1, other = 1 - first;
    const out = [G.winner >= 0 ? `${col(w)} won by ${m} steps in ${n} moves.`
        : `The game hit the ${n}-move limit with ${col(w)} ${m} steps ahead, so ${col(w)} is scored the winner.`];
    if (sealed[first] === null) out.push("Neither side ever got its region under half the board.");
    else out.push(`${col(first)} got its region under half the board first, at move ${sealed[first]}. ` +
        (sealed[other] === null ? `${col(other)} never did.` : `${col(other)} did at move ${sealed[other]}.`));
    out.push("This game has no move notes. Step through it with the arrows.");
    return out.join(" ");
}
const games = specs.map(spec => {
    const [group, label, dir, name] = spec.split("|");
    const G = JSON.parse(fs.readFileSync(path.join(root, dir, name + ".json"), "utf8"));
    const N = notesFor(dir)[name] || {plies: {}};
    // A position packs into 14 numbers (the page unpacks it): pawns, routes, fences left, best blocks, regions, seal costs.
    const snap = (st, terr) => [...st.pos[0], ...st.pos[1], ...st.route, ...st.left, st.block[0].add, st.block[1].add, ...terr.region, ...terr.seal];
    // Each move's "before" is the previous move's "after", so the page rebuilds it instead of storing it twice.
    const plies = G.plies.map((p, i) => {
        const n = N.plies[i + 1] || {};
        const row = {mover: p.mover, move: p.move, read: p.read ?? null, a: snap(p.after, p.terr)};
        if (p.top && p.top.length) row.top = p.top.map(l => ({moves: l.moves, win: l.win, visits: l.visits}));
        if (n.note) row.note = n.note;
        if (n.weird) row.weird = n.weird;
        return row;
    });
    const start = {rows: G.start.rows, cols: G.start.cols, goals: G.start.goals, p: snap(G.start, G.start.terr)};
    return {group, label, players: G.players, summary: N.summary || autoSummary(G), startNote: N.start || "", start, plies,
        fences: G.fences.map(f => [f.ply, f.by, f.v, f.r, f.c])};
});
const json = JSON.stringify(games).replace(/</g, "\\u003c");
let html = fs.readFileSync(path.join(__dirname, "template.html"), "utf8");
html = html.replace("/*DATA*/null", json).replace('/*INTRO*/""', JSON.stringify(fs.readFileSync(introFile, "utf8")).replace(/</g, "\\u003c"));
fs.writeFileSync(out, html);
console.log(out, (html.length / 1024).toFixed(0) + " KB");
