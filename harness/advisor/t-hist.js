// Test build of the bot with a "fence history" in the search (no file in src/ is changed: the source is patched in
// memory). Option histK > 0 turns it on. For each side it keeps, per fence, how much better than its node's average
// that fence has scored wherever it was tried in this search. A fence that refuted one move is then tried early
// against the sibling moves too, the way a chess engine's killer and history tables work.
//   const {Bot} = require("./t-hist.js");   new Bot({histK: 4, ...})
const fs = require("fs"), path = require("path"), Module = require("module");
const file = path.join(__dirname, "../../src/js/bot.js");
let code = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
function patch(find, put) {
    if (code.split(find).length !== 2) throw new Error("t-hist.js: patch point not found once: " + find.slice(0, 50));
    code = code.replace(find, () => put);
}
patch("        this.searchRootTurn = rootState.turn;\n",
    "        this.searchRootTurn = rootState.turn;\n" +
    "        const histK = rootState.generic ? (o.histK || 0) : 0, histMin = o.histMin || 2, histH0 = rootState.H0;\n" +
    "        const hW = histK > 0 ? [new Float64Array(rootState.numMoves), new Float64Array(rootState.numMoves)] : null;\n" +
    "        const hN = histK > 0 ? [new Uint32Array(rootState.numMoves), new Uint32Array(rootState.numMoves)] : null;\n");
patch("                    for (let i = first; i < end; i++) {\n" +
    "                        const ni = nN[i];\n" +
    "                        const u = (ni ? nMean[i] : unvisited) + scale * (keep * pool.nPrior[i] + even) / (1 + ni);\n",
    "                    const hw = hW ? hW[s.turn & 1] : null, hn = hW ? hN[s.turn & 1] : null;\n" +
    "                    for (let i = first; i < end; i++) {\n" +
    "                        const ni = nN[i];\n" +
    "                        let q = ni ? nMean[i] : unvisited;\n" +
    "                        if (hw) { const mv = nMove[i]; if (mv >= histH0 && hn[mv] >= histMin) q = (ni * q + histK * (unvisited + hw[mv] / hn[mv])) / (ni + histK); }\n" +
    "                        const u = q + scale * (keep * pool.nPrior[i] + even) / (1 + ni);\n");
patch("            for (let d = depth; d >= 0; d--) {\n                const cur = path[d];\n",
    "            for (let d = depth; d >= 0; d--) {\n                const cur = path[d];\n" +
    "                if (hW && d > 0 && nMove[cur] >= histH0) {\n" +
    "                    const par = path[d - 1], pm = nN[par] > 0 ? (movers[d] === movers[d - 1] ? nMean[par] : 1 - nMean[par]) : 0.5;\n" +
    "                    hW[movers[d]][nMove[cur]] += win - pm; hN[movers[d]][nMove[cur]]++;\n" +
    "                }\n");
// Second test option, parry > 0: a prior credit for fences that answer the other side's best single block.
// At a node within parryDepth plies of the root, y is the best single block against the side to move, found by a
// full scan of the fences on its route, net of what it costs the blocker (pathAttack's own pick missed hf5 at
// cylf 17). If y nets parryMin steps or more (default 4), each fence x of the mover is credited
// parry x (y's gain now - y's gain once x is down). The gain once x is down is 0 when x takes y's slot or makes y
// illegal. Two route searches a fence.
patch("            for (const id of candidates) {\n                if (!s.fenceDistances(id, distances)) continue;\n",
    "            let pY = -1, pG = 0;\n" +
    "            if (this.o.parry > 0 && s.turn - this.searchRootTurn <= (this.o.parryDepth ?? 3)) {\n" +
    "                s.markPaths();\n" +
    "                for (let y = 0; y < s.fences.length; y++) {\n" +
    "                    if (s.fences[y] || !(s.cut[y] & (1 << t)) || !s.fenceDistances(y, distances)) continue;\n" +
    "                    const g = distances[t] - here - (distances[op] - there);\n" +
    "                    if (g > pG) { pG = g; pY = y; }\n" +
    "                }\n" +
    "                if (pG < (this.o.parryMin ?? 4)) pY = -1;\n" +
    "            }\n" +
    "            for (const id of candidates) {\n                if (!s.fenceDistances(id, distances)) continue;\n");
patch("                let delta = distances[op] - there - (distances[t] - here);\n",
    "                let delta = distances[op] - there - (distances[t] - here);\n" +
    "                if (pY >= 0 && id !== pY) {\n" +
    "                    let after = 0;\n" +
    "                    const cf = s.shape.conflicts;\n" +
    "                    if (cf[id * 3] !== pY && cf[id * 3 + 1] !== pY && cf[id * 3 + 2] !== pY) {\n" +
    "                        const bx = s.closeFence(id), by = s.closeFence(pY);\n" +
    "                        const dT = s.buildDistanceMap(t)[s.pos[t]], dO = s.buildDistanceMap(op)[s.pos[op]];\n" +
    "                        s.restoreFence(pY, by); s.restoreFence(id, bx);\n" +
    "                        if (dT !== 32767 && dO !== 32767) after = Math.max(0, dT - distances[t]);\n" +
    "                    }\n" +
    "                    if (after < pG) delta += this.o.parry * (pG - after);\n" +
    "                }\n");
const m = new Module(file, module);
m.filename = file; m.paths = Module._nodeModulePaths(path.dirname(file));
m._compile(code, file);
module.exports = m.exports;
