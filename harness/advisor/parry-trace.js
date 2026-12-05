"use strict";

// Compare one actual subtree with a search rooted at the same board.
// node harness/advisor/parry-trace.js py97 17 vf4 30000
const {B, loadId} = require("./t-lib.js");
const {Bot} = require("../../src/js/bot.js");
const [id, ply, reply, iterations = "30000"] = process.argv.slice(2);
const game = loadId(id), start = B.state(game.positions[Number(ply)]);
const after = start.clone();
const replyMove = B.parse(start, reply);
if (!start.canPlay(replyMove)) throw Error("Illegal reply");
after.play(replyMove);
if (start.toMove === game.bot || after.toMove !== game.bot) throw Error("Expected an opponent reply followed by the bot's turn");
function create() {
    let seed = 12345;
    const rand = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
    return new Bot({timeMs: Infinity, maxIters: Number(iterations), reuse: 0,
        openingFull: 0, scoreWeight: 0.2, waitingPlay: 1, rand, ...JSON.parse(process.env.OPTS || "{}")});
}
function children(p, n) {
    if (!p.nFirst[n]) return [];
    return Array.from({length: p.nLen[n]}, (_, i) => p.nFirst[n] + i);
}
const pct = x => (100 * x).toFixed(2);
function inspect(state, nested, follow = new Set()) {
    const bot = create(), pick = bot.chooseMove(state.clone()), p = bot.lastSearchPool, root = bot.lastSearchRootId;
    const node = nested ? children(p, root).find(i => p.nMove[i] === replyMove) : root;
    if (node === undefined || !p.nN[node]) throw Error("Reply was never searched");
    const kids = children(p, node).filter(i => p.nN[i]).sort((a, b) => p.nN[b] - p.nN[a]);
    // Each visit ends either here or at exactly one of our children.
    let depthSum = 0, max = 0;
    function walk(i, depth) {
        let stops = p.nN[i];
        for (const child of children(p, i)) if (p.nN[child]) {
            stops -= p.nN[child];
            walk(child, depth + 1);
        }
        if (stops) { depthSum += depth * stops; max = Math.max(max, depth); }
    }
    walk(node, 0);
    const sum = kids.reduce((n, i) => n + p.nW[i], 0), visits = kids.reduce((n, i) => n + p.nN[i], 0);
    console.log(nested ? "subtree" : "fresh", "pick", B.name(state, pick), "read%", pct(bot.lastStats.winRate),
        "visits reused", bot.lastStats.reusedVisits, "reply mean%", pct(sum / visits),
        "node visits", p.nN[node], "bot mean%", pct(1 - p.nW[node] / p.nN[node]), "relative depth mean/max",
        (depthSum / p.nN[node]).toFixed(2), max, "replies visited", kids.length, "/", p.nLen[node]);
    for (const i of kids.slice(0, 5)) follow.add(p.nMove[i]);
    for (const i of kids.filter(i => follow.has(p.nMove[i]))) {
        const responses = children(p, i).filter(j => p.nN[j]).sort((a, b) => p.nN[b] - p.nN[a]);
        console.log(B.name(after, p.nMove[i]), p.nN[i], "bot%", pct(p.nW[i] / p.nN[i]), "prior%", pct(p.nPrior[i]),
            "responses", responses.slice(0, 3).map(j => B.name(after, p.nMove[j]) + "/" + p.nN[j]).join(" "));
    }
    return follow;
}
const leaf = create();
leaf.useEngine(after);
console.log("post-reply distances", after.dist(0), after.dist(1), "reserves", ...after.wallsLeft,
    "reserve balance", leaf.reserveBalance(after), "bot leaf%", pct(leaf.evaluate(after.clone(), true, game.bot)), "margin", leaf.leafMargin);
inspect(after, false, inspect(start, true));
