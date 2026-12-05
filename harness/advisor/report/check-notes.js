"use strict";
// Checks every numeric claim in a notes.json (drafted per move for the report) against the annotated games.
//   node harness/advisor/report/check-notes.js <game dir>      e.g. log/annotate/v51
// A claim is {side: "Blue"|"Orange", field: route|region|seal|cut|left, from, to} or {field: "read", to}.
// "from" is the value before the move, "to" the value after. Prints each mismatch and a count.
const fs = require("fs"), path = require("path");
const dir = process.argv[2];
const N = JSON.parse(fs.readFileSync(path.join(dir, "notes.json"), "utf8"));
let total = 0, bad = 0, missing = 0;
for (const [name, notes] of Object.entries(N)) {
    const G = JSON.parse(fs.readFileSync(path.join(dir, name + ".json"), "utf8"));
    const keys = Object.keys(notes.plies).map(Number);
    for (let i = 1; i <= G.plies.length; i++) if (!keys.includes(i)) { missing++; console.log(`${name} ply ${i}: no note`); }
    let prevTerr = G.start.terr;
    G.plies.forEach((p, i) => {
        const n = notes.plies[i + 1], before = {...p.before, terr: prevTerr}, after = {...p.after, terr: p.terr};
        prevTerr = p.terr;
        for (const c of n?.claims || []) {
            total++;
            const side = c.side === "Orange" ? 1 : 0;
            const get = st => c.field === "route" ? st.route[side] : c.field === "left" ? st.left[side]
                : c.field === "cut" ? st.block[side].add : c.field === "region" ? st.terr.region[side]
                : c.field === "seal" ? st.terr.seal[side] : undefined;
            let ok;
            if (c.field === "read") ok = Math.abs(c.to - p.read) <= 0.15;
            else ok = get(after) === c.to && (c.from === null || c.from === undefined || get(before) === c.from);
            if (!ok) {
                bad++;
                const want = c.field === "read" ? p.read : `${get(before)} -> ${get(after)}`;
                console.log(`${name} ply ${i + 1} ${c.side || ""} ${c.field}: claimed ${c.from ?? ""} -> ${c.to}, data ${want}`);
            }
        }
    });
}
console.log(`${total} claims, ${bad} mismatches, ${missing} plies without a note`);
