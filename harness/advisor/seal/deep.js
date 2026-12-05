// Deep reads at the bot's moves of game c51i (5x11, unlimited fences). node deep.js <iters> <ply...>
const path = require("path"), W = "C:/Users/jasonnew/projects/quoridor-walk";
const B = require(W + "/harness/advisor/big.js"), {Bot} = require(W + "/src/js/bot.js");
const g = B.load(W + "/../quoridor-ai-ui/games/remote/" + (process.env.GAME || "2026-12-05T22-34-20-253Z-c51i--21ce7ce2.json"));
const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const EXPERT = Object.assign({earlyStop: 0, marginPlay: 1, waitingPlay: 1, openingMoves: 0, scoreWeight: 0.2, scoreScale: 4}, JSON.parse(process.env.OPTS || "{}"));
const [, , it, ...plies] = process.argv;
for (const p of plies.map(Number)) {
  const s = B.state(g.positions[p]); const t0 = Date.now();
  const bot = new Bot(Object.assign({}, EXPERT, {rand: rng(7), maxIters: +it, timeMs: Infinity}));
  const mv = bot.chooseMove(s.clone());
  const played = g.record.moves[p] && g.record.moves[p].by === "bot" ? B.name(s, null) : "";
  const lines = bot.topLines(4, 6).map(l => `${l.moves.map((m, k) => { return k === 0 ? B.name(s, m) : "?"; })[0]} ${(100 * l.winRate).toFixed(1)}% n=${l.visits}`);
  const wr = bot.lastStats.winRate, game = g.record.moves[p].stats;
  console.log(`ply ${p + 1}: best ${B.name(s, mv)} read ${(100 * wr).toFixed(1)}% (game read ${game ? (100 * game.winRate).toFixed(1) : "-"}%) ${((Date.now() - t0) / 1000).toFixed(0)}s | ${lines.join(" | ")}`);
}
