"use strict";

// Only fully proven puzzles are kept (night-briefs/RULES.md, Tactics, 12/11). A puzzle picked by engine search
// ("engine search", "checked", or an engine flag) is not proven. Builders call this before they write a puzzle file.
function unprovenReason(p) {
    if (p.verification !== "proven") return `verification is "${p.verification}", not "proven"`;
    if (p.engine) return "it is flagged as an engine pick";
    return null;
}

function requireProven(puzzles, label) {
    const bad = puzzles.map(p => [p, unprovenReason(p)]).filter(([, why]) => why);
    if (!bad.length) return;
    const list = bad.slice(0, 10).map(([p, why]) => `  ${p.id}: ${why}`).join("\n");
    throw new Error(`${label} refuses to write ${bad.length} unproven puzzle(s); only proven puzzles are kept:\n${list}` +
        `${bad.length > 10 ? `\n  ... and ${bad.length - 10} more` : ""}\nProve them with src/js/prover.js first, or leave them out.`);
}

module.exports = {unprovenReason, requireProven};
