// Inside the bot's search at a ply: the human replies under one bot move, with visits, value and prior.
// node tree.js <ply index> <iters> <bot move> [reply to highlight]
const W = "C:/Users/jasonnew/projects/quoridor-walk";
const B = require(W + "/harness/advisor/big.js"), {Bot} = require(W + "/src/js/bot.js");
const g = B.load(W + "/../quoridor-ai-ui/games/remote/2026-12-05T22-34-20-253Z-c51i--21ce7ce2.json");
const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const EXPERT = Object.assign({earlyStop: 0, marginPlay: 1, waitingPlay: 1, openingMoves: 0, scoreWeight: 0.2, scoreScale: 4}, JSON.parse(process.env.OPTS || "{}"));
const [, , pArg, it, mvName, hi] = process.argv;
const s = B.state(g.positions[+pArg]);
const bot = new Bot(Object.assign({}, EXPERT, {rand: rng(7), maxIters: +it, timeMs: Infinity}));
bot.chooseMove(s.clone());
const pool = bot.lastSearchPool, root = bot.lastSearchRootId, {nFirst, nLen, nN, nMove, nW} = pool;
const P = pool.nPrior || pool.nP;
const want = B.parse(s, mvName);
let child = -1;
for (let i = nFirst[root]; i < nFirst[root] + nLen[root]; i++) if (nMove[i] === want) child = i;
console.log(`${mvName}: visits ${nN[child]}, bot value ${(100 * nW[child] / nN[child]).toFixed(1)}%, replies expanded ${nLen[child]}`);
const s2 = s.clone(); s2.play(want);
const kids = [];
for (let i = nFirst[child]; i < nFirst[child] + nLen[child]; i++) kids.push(i);
kids.sort((a, b) => nN[b] - nN[a]);
const show = i => `${B.name(s2, nMove[i])} n=${nN[i]} human=${nN[i] ? (100 * nW[i] / nN[i]).toFixed(1) : "-"}%${P ? " prior=" + (100 * P[i]).toFixed(2) + "%" : ""}`;
console.log("top replies: " + kids.slice(0, 6).map(show).join(" | "));
if (hi) { const h = B.parse(s2, hi), k = kids.find(i => nMove[i] === h); console.log(`${hi}: ` + (k === undefined ? "not expanded" : show(k) + `, rank ${kids.indexOf(k) + 1} of ${kids.length}`)); }
