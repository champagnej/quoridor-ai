"use strict";
// Turns duel games (duel-opts.js --log lines) into the annotated-game format the report reads, without the search
// details: per move the board, both routes, best blocks, fences left, region, seal cost and the mover's read.
//   node harness/advisor/report/from-duel.js <log.jsonl> <start dir> <out dir> <name prefix> <A name> <B name>
// Each game is saved as <prefix>-<start>-<seat>.json, plus a games.json index with who played which color.
const fs = require("fs"), path = require("path");
const L = require("../t-lib.js"), {B} = L;
const [logFile, startDir, outDir, prefix, aName, bName] = process.argv.slice(2);
fs.mkdirSync(outDir, {recursive: true});
const index = [];
for (const line of fs.readFileSync(logFile, "utf8").split("\n").filter(Boolean)) {
    const r = JSON.parse(line);
    const rec = path.join(startDir, r.key + ".json");
    const s = B.state(B.load(path.resolve(rec)).positions.at(r.ply));
    const {rows, cols, slots} = s.shape;
    const block = (st, p) => { const b = L.bestBlock(st.clone(), p); return {add: b.id < 0 ? 0 : b.dist - st.dist(p)}; };
    const snap = st => ({pos: [0, 1].map(p => [Math.floor(st.pos[p] / cols), st.pos[p] % cols]),
        route: [st.dist(0), st.dist(1)], left: [st.wallsLeft[0], st.wallsLeft[1]], block: [block(st, 0), block(st, 1)]});
    const terr = st => ({region: [st.regionSize(0), st.regionSize(1)], seal: [st.sealCost(0), st.sealCost(1)]});
    const start = {rows, cols, goals: [0, 1].map(p => [...Array(rows * cols).keys()].filter(c => s.isGoal(p, c)).map(c => [Math.floor(c / cols), c % cols])), ...snap(s), terr: terr(s)};
    const plies = [], fences = [];
    r.moves.split(" ").forEach((name, i) => {
        const me = s.toMove, m = B.parse(s, name);
        if (m < 0 || !s.canPlay(m)) throw new Error(`${r.key} seat ${r.seat} ply ${i}: can't play ${name}`);
        const before = snap(s);
        if (m >= s.H0) {
            const fid = m - s.H0, a = s.shape.anchors[fid];
            fences.push({ply: i, by: me, v: fid >= slots ? 1 : 0, r: Math.floor(a / cols), c: a % cols, name});
        }
        s.play(m);
        plies.push({ply: i, mover: me, move: name, fence: m >= s.H0, read: r.vals[i], top: [], before, after: snap(s), terr: terr(s)});
    });
    const name = `${prefix}-${r.key.split("-").pop()}-${r.seat}`;
    const players = r.seat === 0 ? [aName, bName] : [bName, aName];
    fs.writeFileSync(path.join(outDir, name + ".json"), JSON.stringify({id: "@" + rec.replace(/\\/g, "/"), start, plies, fences, winner: s.winner, players, won: r.won, lead: r.lead}));
    index.push({name, players, aWon: r.won, lead: r.lead, plies: plies.length, capped: s.winner === -1});
    console.log(name, players.join(" vs "), r.won ? "A won" : "A lost", "by", Math.abs(r.lead), plies.length, "plies");
}
fs.writeFileSync(path.join(outDir, prefix + "-index.json"), JSON.stringify(index, null, 1));
