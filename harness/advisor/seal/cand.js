// Value of each candidate bot move at a ply: play it, search the human's reply deeply, report the bot's chance.
// node cand.js <ply index> <iters> <seed,seed> <move...>
const W = "C:/Users/jasonnew/projects/quoridor-walk";
const B = require(W + "/harness/advisor/big.js"), {Bot} = require(W + "/src/js/bot.js");
const g = B.load(W + "/../quoridor-ai-ui/games/remote/" + (process.env.GAME || "2026-12-05T22-34-20-253Z-c51i--21ce7ce2.json"));
const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const EXPERT = {earlyStop: 0, marginPlay: 1, waitingPlay: 1, openingMoves: 0, scoreWeight: 0.2, scoreScale: 4};
const [, , pArg, it, seeds, ...cands] = process.argv;
for (const c of cands) {
  const reads = [];
  for (const sd of seeds.split(",").map(Number)) {
    const s = B.state(g.positions[+pArg]); s.play(B.parse(s, c));
    const bot = new Bot(Object.assign({}, EXPERT, {rand: rng(sd), maxIters: +it, timeMs: Infinity}));
    const reply = bot.chooseMove(s.clone());
    reads.push(`${(100 * (1 - bot.lastStats.winRate)).toFixed(1)}% (reply ${B.name(s, reply)})`);
  }
  console.log(`after ${c}: bot ${reads.join(", ")}`);
}
