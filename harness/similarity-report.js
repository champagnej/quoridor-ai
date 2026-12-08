"use strict";
/*
* Writes docs/puzzle-similarity.md and design/similarity-pairs.html from the live puzzle files. Read-only on them.
* Rerun whenever the set or the weights change, since uniqueness is relative to the set.
*
*   node harness/similarity-report.js [tactics-backup folder]
*
* The folder is the tries backups pull-games.js brings down (default games/tactics). Their good/bad taps are shown as
* counts only, never with a player.
*/
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Tactics = require("../src/js/tactics.js");
const {WEIGHTS, SAME, analyse, livePuzzles} = require("./similarity.js");

const root = path.resolve(__dirname, "..");
const FAVORITES = ["x9-n12-g3a-vs-race-t900-26:65-02", "x9-r3-ww25-vs-avg-6:24-20", "small-5x5-5847:5"];
const TARGETS = [1, 0.93, 0.85, 0.78, 0.72, 0.66, 0.6, 0.55, 0.5, 0.45, 0.4, 0.34, 0.27, 0.18, 0.08];

try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (error) { /* not allowed here */ }

const puzzles = livePuzzles();
const source = new Map(puzzles.map(p => [p.id, p]));
const {rows, counts, byId} = analyse(puzzles);
const two = x => x.toFixed(2);
const code = id => "`" + id + "`";

// ---- Votes ----

function readVotes(folder) {
    const taps = new Map();
    if (!fs.existsSync(folder)) return null;
    for (const file of fs.readdirSync(folder).filter(f => f.endsWith(".json"))) {
        const {attempts = []} = JSON.parse(fs.readFileSync(path.join(folder, file), "utf8"));
        for (const id of new Set(attempts.map(a => a.puzzle))) {
            const vote = Tactics.puzzleVote(attempts, id);
            if (!vote) continue;
            const row = taps.get(id) || taps.set(id, {good: 0, bad: 0}).get(id);
            row[vote === "good" ? "good" : "bad"]++;
        }
    }
    return taps;
}
const taps = readVotes(path.resolve(process.argv[2] || path.join(root, "games", "tactics")));

function liked(id) {
    const parts = [];
    if (FAVORITES.includes(id)) parts.push("favorite");
    const t = taps?.get(id);
    if (t?.good) parts.push(`${t.good} good`);
    if (t?.bad) parts.push(`${t.bad} bad`);
    return parts.join(", ") || "-";
}

// ---- Words ----

const plain = tag => tag.replace(/-/g, " ");

function moveWords(m) {
    if (m.type === "pawn") {
        const [x, y] = m.step;
        const way = y < 0 ? "forward" : y > 0 ? "back" : "sideways";
        const kind = m.jump ? (x && y ? "diagonal jump " : "jump ") : "step ";
        const next = Math.abs(m.other[0]) + Math.abs(m.other[1]) === 1;
        return kind + way + (next && !m.jump ? " beside them" : "");
    }
    const y = m.fromThem[1], far = Math.abs(y) < 1 ? "just" : Math.abs(y) < 2 ? "one row further" : "well";
    // They head down the board, so a fence below them is in front of them.
    return `${m.type === "h" ? "flat" : "upright"} fence ${far} ${y > 0 ? "in front of" : "behind"} them`;
}

const sameMove = (a, b) => a.type === b.type && (a.type === "pawn"
    ? String(a.step) === String(b.step) && String(a.other) === String(b.other)
    : String(a.fromThem) === String(b.fromThem));

function why(a, x) {
    const b = byId.get(x.id).item;
    const first = a.views[0].keys[0], second = b.views[x.mirrored ? 1 : 0].keys[0];
    const shared = [...a.tags].filter(t => b.tags.has(t) && !["key-fence", "key-pawn", "one-tempo"].includes(t));
    const move = sameMove(first, second) ? `same first move (${moveWords(first)})`
        : first.type === second.type ? `first moves differ (${moveWords(second)})`
        : `other kind of first move (${moveWords(second)})`;
    const ideas = shared.length ? "shares " + shared.map(plain).join(", ") : "no motif in common beyond the basics";
    return `${move}; ${ideas}`;
}

function rareWhy(row) {
    const rare = [...row.item.tags].sort((a, b) => counts[a] - counts[b]).slice(0, 2)
        .map(t => `${plain(t)} (${counts[t]} of ${rows.length})`);
    return `${rare.join(" and ")}; nearest puzzle only ${two(row.near[0].score)}`;
}

const forcedness = item => `${item.forced} asked, ${item.losingMoves ?? "?"} losing first moves` +
    (item.proven ? "" : ", engine search, not proven");

// ---- Groups of copies ----

function groups(joined) {
    const parent = rows.map((_, i) => i);
    const find = i => parent[i] === i ? i : (parent[i] = find(parent[i]));
    rows.forEach((row, i) => row.near.forEach(x => { if (x.index > i && joined(x)) parent[find(x.index)] = find(i); }));
    const out = new Map();
    rows.forEach((row, i) => (out.get(find(i)) || out.set(find(i), []).get(find(i))).push(row.item.id));
    return [...out.values()].filter(g => g.length > 1).sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));
}

const boards = new Map();
for (const {item} of rows) {
    const key = item.start;
    (boards.get(key) || boards.set(key, []).get(key)).push(item.id);
}
const exact = [...boards.values()].filter(g => g.length > 1).sort((a, b) => b.length - a.length);
const same = groups(x => x.score >= SAME);
const close = [];
rows.forEach((row, i) => row.near.forEach(x => { if (x.index > i && x.position > 0.9) close.push([row.item.id, x]); }));
close.sort((a, b) => b[1].score - a[1].score || a[0].localeCompare(b[0]));
const spare = list => list.reduce((sum, g) => sum + Math.max(0, g.length - 1), 0);
const publicIds = new Set(require("../src/data/puzzles.json").map(p => p.id));
const publicSpare = spare(exact.map(g => g.filter(id => publicIds.has(id))));
const extra = spare(same);

// ---- Report ----

const ranked = [...rows].sort((a, b) => b.uniqueness - a.uniqueness || a.item.id.localeCompare(b.item.id));
const rank = id => ranked.findIndex(r => r.item.id === id) + 1;
const out = [];
const w = WEIGHTS;
out.push("# How alike the tactics are", "",
    "Made by `node harness/similarity-report.js`. Rerun it when the puzzle files or the weights change.", "",
    `Set: ${rows.length} puzzles from the four files the app loads. \`puzzles-round1.json\` is retired and left out.`, "",
    "## The score", "",
    `- Score = ${w.combined.idea} idea + ${w.combined.position} position, from 0 to 1. At ${SAME} or more it is one puzzle.`,
    `- Idea = ${w.idea.keys} key moves + ${w.idea.motifs} motif tags + ${w.idea.shape} line shape + ${w.idea.margin} tempo margin.`,
    "- Key moves are the solver moves the puzzle asks for, with the replies. Each is measured from the pawns and nearby fences.",
    "- Position = pawns, fences and fences in hand around the key moves. The board's edge does not count.",
    `- Uniqueness = ${w.uniqueness.neighbors} × (1 − mean score of the ${w.nearest} nearest) + ${w.uniqueness.rarity} × rarity of its ${w.rareTags} rarest tags.`,
    "- All weights are in `WEIGHTS` at the top of `harness/similarity.js`. They are first guesses until the pairs page is answered.", "",
    "## Motifs across the set", "", "| Tag | Puzzles |", "|---|---|");
const MEANING = {
    "key-fence": "the first move is a fence",
    "key-pawn": "the first move is a pawn move",
    "one-tempo": "they were one step short at the end",
    "own-jump": "an asked move jumps over them",
    "pocket-seal": "a fence adds 3 or more steps and their way out starts by walking back",
    "defender-fence": "they play a fence, or their fence punishes the tempting move",
    "fence-pair": "two or more of the asked moves are fences",
    "quiet-fence": "an asked fence adds nothing to their path yet",
    "jump-costs-them": "their jump over you gets them no closer",
    "self-cost-fence": "an asked fence lengthens your own path too",
    "back-step": "an asked pawn move steps away from your goal",
    "back-step-for-jump": "you step back, and later their jump gets them no closer"
};
for (const [tag, n] of Object.entries(counts).sort((a, b) => b[1] - a[1])) out.push(`| ${plain(tag)}: ${MEANING[tag]} | ${n} |`);

out.push("", "## Ten most unique", "",
    "Uniqueness is not quality, so read it next to the last two columns.", "",
    "| # | Puzzle | Board | Uniqueness (alone / rare) | Why | How forced | Taps |", "|---|---|---|---|---|---|---|");
ranked.slice(0, 10).forEach((r, i) => out.push(`| ${i + 1} | ${code(r.item.id)} | ${r.item.board} | ${two(r.uniqueness)} ` +
    `(${two(r.alone)} / ${two(r.rarity)}) | ${rareWhy(r)} | ${forcedness(r.item)} | ${liked(r.item.id)} |`));

out.push("", "## His three favorites", "",
    "| Puzzle | Uniqueness (alone / rare) | Rank | Tags | How forced |", "|---|---|---|---|---|");
for (const id of FAVORITES) {
    const r = byId.get(id);
    if (!r) continue;
    out.push(`| ${code(id)} | ${two(r.uniqueness)} (${two(r.alone)} / ${two(r.rarity)}) | ${rank(id)} of ${rows.length} | ` +
        `${[...r.item.tags].map(plain).join(", ")} | ${forcedness(r.item)} |`);
}
for (const id of FAVORITES) {
    const r = byId.get(id);
    if (!r) continue;
    out.push("", `### 20 nearest to ${code(id)}`, "", "| # | Puzzle | Score | Idea / position | Why | Taps |", "|---|---|---|---|---|---|");
    r.near.slice(0, 20).forEach((x, i) => out.push(`| ${i + 1} | ${code(x.id)} | ${two(x.score)} | ${two(x.idea)} / ` +
        `${two(x.position)} | ${why(r.item, x)} | ${liked(x.id)} |`));
}

out.push("", "## Copies", "",
    `- ${exact.length} groups start from the very same board, pawns and fences in hand, seen from the solver's side or mirrored. ` +
    `That is ${spare(exact)} spare puzzles, ${publicSpare} of them inside the public set of ${publicIds.size}.`,
    `- ${same.length} groups score ${SAME} or more. Keeping one of each would drop ${extra} of ${rows.length} puzzles.`,
    `- ${close.length} pairs are above 0.9 on position. A pair can sit in the same spot and still ask for something else.`, "",
    "### Same starting board", "");
for (const g of exact) out.push(`- ${g.map(code).join(", ")}`);
out.push("", `### Groups scoring ${SAME} or more`, "");
for (const g of same) out.push(`- ${g.length}: ${g.map(code).join(", ")}`);
out.push("", "### All pairs above 0.9 on position", "", "| Puzzle | Puzzle | Position | Score |", "|---|---|---|---|");
for (const [id, x] of close) out.push(`| ${code(id)} | ${code(x.id)} | ${two(x.position)} | ${two(x.score)} |`);
fs.writeFileSync(path.join(root, "docs", "puzzle-similarity.md"), out.join("\n") + "\n");

// ---- Pairs page ----

// Fifteen pairs spread from the same puzzle to nothing alike, leaning on his favorites and the longer puzzles.
function pickPairs() {
    const all = [];
    rows.forEach((row, i) => row.near.forEach(x => { if (x.index > i) all.push([row.item.id, x]); }));
    const used = new Map(), chosen = [];
    const interest = id => (FAVORITES.includes(id) ? 6 : 0) + byId.get(id).item.forced + byId.get(id).item.tags.size / 2;
    for (const target of TARGETS) {
        const free = ([a, x]) => [a, x.id].every(id => (used.get(id) || 0) < (FAVORITES.includes(id) ? 3 : 1));
        let pool = [];
        for (let reach = 0.015; !pool.length && reach < 1; reach *= 2) {
            pool = all.filter(pair => Math.abs(pair[1].score - target) <= reach && free(pair));
        }
        if (!pool.length) continue;
        const value = ([a, x]) => interest(a) + interest(x.id) - 20 * Math.abs(x.score - target);
        pool.sort((p, q) => value(q) - value(p) || (p[0] + p[1].id).localeCompare(q[0] + q[1].id));
        const [first, x] = pool[0];
        // A favorite reads best on the left.
        const [a, b] = FAVORITES.includes(x.id) && !FAVORITES.includes(first) ? [x.id, first] : [first, x.id];
        for (const id of [a, b]) used.set(id, (used.get(id) || 0) + 1);
        chosen.push({a, b, score: x.score, idea: x.idea, keys: x.keys, motifs: x.motifs, position: x.position, mirrored: x.mirrored});
    }
    return chosen.sort((p, q) => q.score - p.score);
}

function drawing(id) {
    const shown = Tactics.orient(source.get(id)), {board, position, line} = shown;
    const me = position.turn % 2;
    return {rows: board.rows, cols: board.cols, me: position.bottom, them: position.top,
        walls: [...position.fixed, ...position.fences], barriers: position.barriers,
        hand: [position.left[me], position.left[1 - me]], line: line.map(([p, h, v]) => p ? ["p", ...p] : h ? ["h", ...h] : ["v", ...v]),
        keys: Math.min(line.length, 2 * Tactics.forcedCount(shown) - 1), favorite: FAVORITES.includes(id)};
}

const pairs = pickPairs();
const data = {pairs, puzzles: Object.fromEntries(pairs.flatMap(p => [p.a, p.b]).map(id => [id, drawing(id)])), weights: WEIGHTS};
const template = fs.readFileSync(path.join(__dirname, "similarity-pairs.template.html"), "utf8");
fs.mkdirSync(path.join(root, "design"), {recursive: true});
fs.writeFileSync(path.join(root, "design", "similarity-pairs.html"),
    template.replace("/*DATA*/null", () => JSON.stringify(data).replace(/</g, "\\u003c")));

console.log("motifs", JSON.stringify(counts));
for (const id of FAVORITES) {
    const r = byId.get(id);
    console.log(`\n${id}  uniqueness ${two(r.uniqueness)}, rank ${rank(id)}`);
    for (const x of r.near.slice(0, 5)) console.log(`  ${x.id} ${two(x.score)}  ${why(r.item, x)}`);
}
console.log("\nmost unique");
for (const r of ranked.slice(0, 10)) console.log(`  ${r.item.id} ${two(r.uniqueness)}  ${rareWhy(r)}  [${forcedness(r.item)}; ${liked(r.item.id)}]`);
console.log(`\nspare same-board puzzles ${spare(exact)}, in public set ${publicSpare}; same board groups ${exact.length}, same-puzzle groups ${same.length} (extra ${extra}), position>0.9 pairs ${close.length}`);
console.log("largest groups", same.slice(0, 4).map(g => g.length).join(" "));
console.log("pairs", pairs.map(p => two(p.score)).join(" "));
