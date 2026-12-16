"use strict";

(function (root) {
const node = typeof module !== "undefined" && module.exports;
const QUICK_SEARCHES = 2000, DEEP_SEARCHES = 20000;
// Starting defaults, in percentage points lost by the mover.
const INACCURACY = 10, MISTAKE = 20, BLUNDER = 35;

function notation(move, rows = 9) {
    const [pawn, horizontal, vertical] = move;
    const point = pawn || horizontal || vertical;
    if (!point) return "Pass";
    const [row, col] = point;
    // A fence uses the square at its top-left anchor.
    return (pawn ? "" : horizontal ? "h" : "v") + "abcdefghijklmnopqrs"[col] + (rows - row);
}

// The map a saved game was played on, turned to the side he played (game records keep {map, side}), or null.
function recordMap(record) {
    const m = record.map;
    if (!m || !m.map) return null;
    const Maps = node ? require("./maps.js") : root.QMaps;
    return m.side === 2 ? Maps.rotate(m.map) : m.map;
}

function replay(record, Referee) {
    const map = recordMap(record);
    // A map game whose record has no fences used the map's fence counts.
    const fences = record.fences || (map && map.walls ? {human: map.walls.bottom, bot: map.walls.top} : null);
    const four = map?.players === 4 || record.type === "local-four" || record.type === "local-hill";
    Referee = four ? (node ? require("./game-four.js") : FourPlayerGame) : Referee ?? Game;
    const Tactics = record.puzzle ? (node ? require("./tactics.js") : root.QTactics) : null;
    const game = record.puzzle ? Tactics.restore(record.puzzle, Referee)
        : four ? new Referee(record.type, {...record, map})
        : new Referee(record.humanFirst, false, fences, map, record.headStart, record);
    const positions = [Referee.clone(game)];
    for (const {move} of record.moves) {
        if (game.winner !== null || !game.doMove(move, true)) {
            throw new Error("Invalid move at ply " + positions.length);
        }
        positions.push(Referee.clone(game));
    }
    return positions;
}

// Scores use the bottom side's perspective, independent of who controls either pawn.
function sideMoves(record, positions) {
    if (record.type !== "local-two" && record.type !== "tactics" && !record.switches?.length) return record.moves;
    return record.moves.map((move, ply) => ({...move, by: positions[ply].pawnOfTurn.isHumanSide ? "human" : "bot"}));
}

function mistakeMark(before, after, by) {
    const drop = (by === "human" ? before - after : after - before) * 100 + 1e-9;
    if (drop >= BLUNDER) return "??";
    if (drop >= MISTAKE) return "?";
    if (drop >= INACCURACY) return "?!";
    return "";
}

const sameMove = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const lostPoints = (best, played, by) => Math.max(0, (by === "human" ? best - played : played - best) * 100);

// Each chance is already measured for the human, even after the turn changes.
function moveLoss(before, after, {by, move}) {
    if (sameMove(before.bestMove, move)) return 0;
    if (before.solved) {
        const exact = before.lines?.find(line => sameMove(line.moves[0], move));
        if (exact) return lostPoints(before.humanChance, exact.humanChance, by);
    }
    if (!after || !!before.solved !== !!after.solved) return undefined;
    return lostPoints(before.humanChance, after.humanChance, by);
}

// A whole-game pass supplies the grade from its own depth, even while the graph mixes quick and deep scores.
function losses(results, moves) {
    return moves.map((move, i) => {
        const before = results[i];
        if (!before) return undefined;
        return "moveLoss" in before ? before.moveLoss : moveLoss(before, results[i + 1], move);
    });
}

function lossMark(loss) {
    if (loss === undefined) return "";
    return mistakeMark(loss / 100, 0, "human");
}

// A bot for analysis, with the evaluator used on that board, and a seeded random source.
function analysisBot(game, searches, weights) {
    const Any = node ? require("./engine-any.js") : root.QEngineAny;
    const generic = Any.usesGeneric(game);
    const Q = generic ? Any : node ? require("./engine.js") : root.QEngine;
    const {Bot} = node ? require("./bot.js") : root.QBot;
    const {Net} = node ? require("./neteval.js") : root.QNet;
    const random = {seed: 1};
    const rand = () => {
        let seed = random.seed;
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        random.seed = seed;
        return (seed >>> 0) / 4294967296;
    };
    const bot = new Bot({net: generic ? null : new Net(weights), maxIters: searches, timeMs: Infinity, openingMoves: 0, reuse: 0, rand});
    return {bot, Q, random};
}

// Exact distances for positions small enough to solve (best-line.js): no fences in hand on any board, one on 9x9, a
// few on the smallest boards. Bigger positions return null and stay with the search, which claims nothing exact.
// The solved layers are kept, so the later positions of a game cost nothing after an earlier one.
const EXACT_LINE_COST = 8e6;
let bestLines = null;
// Labs (night-bestline): the fixed winner tie-break. The worker turns it off unless the page has Labs on
// (analysis-worker.js), so Analysis without Labs shows the same lines as 1.0.39.
let winTie = 1;
// Labs (q-waiting-tests): turning points count positions, not seconds. Without Labs, the 3.5 s clock of 1.0.49 stays.
let countedTurns = true;
function setLabs(on) {
    countedTurns = !!on;
    const tie = on ? 1 : -1;
    if (tie !== winTie) { winTie = tie; bestLines = null; }
}
function exactState(game) {
    const Best = node ? require("./best-line.js") : root.QBestLine;
    if (!Best || game.winner !== null || game.board.pawns.length !== 2) return null;
    const Any = node ? require("./engine-any.js") : root.QEngineAny;
    const state = Any.State.fromOriginal(game);
    if (state.winner !== -1 || state.extra[0] || state.extra[1] || Best.cost(state) > EXACT_LINE_COST) return null;
    bestLines ??= new Best.BestLine({keep: 8000, winTie});
    return {state, Any, solver: bestLines};
}

// The shown lines when the position is solved: both sides play their strongest move (the winner the fastest win, the
// loser the longest defence that does not walk away from its goal). The strongest first move leads; the search's other first moves keep their place with
// the same best play after them.
function strongestLines(game, searched, depth) {
    const exact = exactState(game);
    if (!exact) return null;
    const {state, Any, solver} = exact, value = solver.value(state);
    if (value.result === "draw") return null;
    const best = solver.best(state), win = value.result === "win";
    const orig = code => Any.toOriginalMove(code, game.size, game.width);
    const follow = code => {
        const child = state.clone();
        child.play(code);
        const after = solver.value(child);
        const winRate = child.winner !== -1 ? Number(child.winner === state.toMove)
            : after.result === "draw" ? 0.5 : Number(after.result === "loss");
        return {moves: [code, ...solver.line(child, depth - 1)].map(orig), visits: 0, winRate};
    };
    const others = searched.map(line => Any.fromOriginalMove(line.moves[0], game.size, game.width))
        .filter(code => code !== best).slice(0, 2);
    return {bestMove: orig(best), winRate: Number(win), lines: [best, ...others].map(follow)};
}

// One fresh search of one position: the best move, win chances and top lines.
function score({bot, Q, random}, game, seed, depth = 6) {
    const state = Q.State.fromOriginal(game);
    let bestMove = null, winRate, lines = [], solved = false;
    if (state.winner === -1) {
        random.seed = seed;
        const move = bot.chooseMove(state);
        if (move >= 0) bestMove = Q.toOriginalMove(move, game.size, game.width);
        winRate = bot.lastStats.winRate;
        solved = !!bot.lastStats.solved;
        // Lines are ranked by how much the search looked at them, like the bot's own pick, so a lower line can show a
        // slightly higher chance from fewer looks; share says how much (his question, 2026-12-04, 83% above 85%).
        const searched = Math.max(1, bot.lastStats.iters || 0);
        lines = bot.topLines(3, depth).map(line => ({...line, share: Math.min(1, line.visits / searched),
            moves: line.moves.map(code => Q.toOriginalMove(code, game.size, game.width))}));
        // Exact endgames can choose a move without building a search tree.
        if (!lines.length && bestMove) lines = [{moves: [bestMove], visits: 0, winRate}];
    } else {
        winRate = Number(state.winner === (state.turn & 1));  // after a win, the side to move is the loser
        solved = true;
    }
    // A locked position is solved exactly (waiting.js): the search reads such waiting games as about even.
    const exact = state.winner === -1 ? locked(game) : null;
    if (exact) {
        const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), wins = m => exact.wins.some(w => same(w, m));
        winRate = Number(exact.moverWins);
        solved = true;
        if (exact.moverWins && !wins(bestMove)) bestMove = exact.wins[0];
        for (const line of lines) line.winRate = Number(wins(line.moves[0]));
        if (exact.moverWins && !lines.some(line => wins(line.moves[0]))) lines.unshift({moves: [bestMove], visits: 0, winRate: 1});
    }
    const strongest = state.winner === -1 ? strongestLines(game, lines, depth) : null;
    if (strongest) {
        ({bestMove, winRate, lines} = strongest);
        solved = true;
    }
    const humanChance = game.pawnOfTurn.isHumanSide ? winRate : 1 - winRate;
    // Lines show your chance too, like the summary above them, whoever is to move.
    for (const line of lines) line.humanChance = game.pawnOfTurn.isHumanSide ? line.winRate : 1 - line.winRate;
    return {bestMove, winRate, humanChance, lines, solved};
}

// Exact verdicts for locked positions (waiting.js), kept per position since both passes ask for the same ones. When
// the waiting tables prove nothing, an exact search (exact.js) gets EXACT_LIMITS per position. Its claims are exact
// too; one that hits its cap claims nothing. deep = false asks the tables only.
const EXACT_LIMITS = {maxNodes: 400000, timeMs: 1500};
const lockedCache = new WeakMap();
function locked(game, deep = true, limits = EXACT_LIMITS) {
    const W = node ? require("./waiting.js") : root.QWaiting;
    if (!W) return null;
    if (!lockedCache.has(game)) lockedCache.set(game, W.solveLocked(game, deep ? limits : undefined));
    return lockedCache.get(game);
}

// Exact verdicts for a whole game, from the end back (the late positions are the quick ones). The exact search stops
// after EXACT_MISSES positions in a row it couldn't finish, or once its budget is spent: earlier positions are bigger
// still. Without Labs the budget is EXACT_TOTAL_MS. With Labs it counts positions searched, not seconds, so a phone, a fast PC and a busy one all find the
// same turning points (12/12: a 3.5 s clock dropped vc3 from move 39 of his 11x5 game when other work shared the CPU).
// 250,000 positions is about what 3.5 s searched on a quiet PC; the search runs in the analysis worker. The count is
// the main search's: the re-searches exact.js runs to list every winning move stay inside each position's own cap.
const EXACT_MISSES = 1, EXACT_TOTAL_NODES = 250000, EXACT_TOTAL_MS = 3500;
function lockedAll(positions) {
    const W = node ? require("./waiting.js") : root.QWaiting, Any = node ? require("./engine-any.js") : root.QEngineAny;
    if (!W) return;
    const counted = countedTurns, t0 = Date.now();
    let misses = 0, left = EXACT_TOTAL_NODES;
    for (let i = positions.length - 1; i >= 0; i--) {
        const game = positions[i];
        if (game.winner || lockedCache.has(game)) continue;
        const ms = counted ? Infinity : EXACT_TOTAL_MS - (Date.now() - t0);
        const budget = counted ? left > 1000 : ms > 0;
        const deep = misses < EXACT_MISSES && budget && W.isLocked(Any.State.fromOriginal(game));
        const maxNodes = counted ? Math.min(EXACT_LIMITS.maxNodes, left) : EXACT_LIMITS.maxNodes;
        const verdict = locked(game, deep, {maxNodes, timeMs: counted ? Infinity : Math.min(EXACT_LIMITS.timeMs, ms)});
        if (!deep) continue;
        if (verdict) { misses = 0; left -= verdict.searched || 0; }
        else { misses++; left -= maxNodes; }
    }
}

// Where the game turned (his words, 2026-12-04: "if we know the result, couldn't it use that information somehow to
// come up with a better picture of where i messed up?" and "the analysis in general should be able to find the move
// where i lost it more quickly"). Locked positions get exact verdicts (the waiting tables, or an exact search under a
// cap), so each move that changed who wins is read off directly, with the moves that would have kept it. His 11x5
// game turned seven times from move 31 to 39; the last turn is where the loser lost it. Positions with no verdict
// (unlocked, or too big to search: his game before move 34) give no swings.
function turningPoints(positions, moves) {
    lockedAll(positions);
    const humanWins = positions.map(game => {
        if (game.winner) return game.winner.isHumanSide;
        const exact = locked(game);
        return exact ? exact.moverWins === game.pawnOfTurn.isHumanSide : undefined;
    });
    const swings = [];
    moves.forEach(({by, move}, i) => {
        const before = humanWins[i], after = humanWins[i + 1];
        if (before === undefined || after === undefined || before === after) return;
        swings.push({ply: i + 1, by, move, wins: locked(positions[i])?.wins || []});
    });
    return {humanWins, swings};
}

// Your chance at each ply, with later searches correcting earlier ones (his ask, 2026-12-04: "when the best move is
// played, and the respective side win % goes down.. any way we can minimize this?"). Each ply is searched on its own,
// and the search after a move looks deeper down that line than the search before it, so going back from the end:
// a move as good as the best one (within NEAR_BEST) hands its chance back unchanged, and any other move can only
// have been as good or worse for whoever played it. So a best move never drops, and drops land on real mistakes.
// results[i] is {humanChance, bestMove, lines} or missing; moves[i] is {by, move}, played from position i.
// A best move only hands back a chance within JUMP of its own. A bigger change means the search's own pick was wrong,
// so that drop stays on the move (his 7x7 game, 2026-12-04: every move was the search's pick, so his final win was
// handed back to move 1 and the graph read 99% from the start, while a fresh search there said 35%).
const NEAR_BEST = 0.02, JUMP = 0.15;
const nearBestMove = (result, move) => {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const top = result.lines?.[0], line = result.lines?.find(l => same(l.moves[0], move));
    return same(result.bestMove, move) || !!(top && line && Math.abs(line.humanChance - top.humanChance) <= NEAR_BEST);
};
function settle(results, moves) {
    const chances = results.map(result => result ? result.humanChance : undefined);
    for (let i = chances.length - 2; i >= 0; i--) {
        const result = results[i], after = chances[i + 1];
        // A proven verdict is the truth at that ply, so hindsight never overrides it.
        if (!result || after === undefined || !moves[i] || result.solved) continue;
        const {by, move} = moves[i];
        if (nearBestMove(result, move) && Math.abs(after - chances[i]) <= JUMP) chances[i] = after;
        // Otherwise the mover could have done at least as well as what was played, so only that bound carries back.
        else chances[i] = by === "human" ? Math.max(chances[i], after) : Math.min(chances[i], after);
    }
    return chances;
}

// Search misses: moves that were the search's own pick (or within NEAR_BEST of it), yet the settled chance after
// them, which carries the deeper searches of later positions, is more than JUMP worse for the mover. These are blind
// spots of the bot's search, the bugs he hunts, so they are marked even though the move matched the best move (his
// ask, 2026-12-04). They are where settle() refuses to hand a chance back. Returns the drop in points, or 0.
function misses(results, moves) {
    const chances = settle(results, moves);
    return moves.map(({by, move}, i) => {
        const result = results[i], after = chances[i + 1];
        if (!result || after === undefined || result.solved || !nearBestMove(result, move)) return 0;
        const drop = (by === "human" ? result.humanChance - after : after - result.humanChance) * 100;
        return drop > JUMP * 100 ? drop : 0;
    });
}

const MIN_REPLY_SHARE = 0.1;

function reviewedLoss(before, after, afterReply, played, reply, searchBest) {
    const loss = moveLoss(before, after, played);
    if (!lossMark(loss) || before.solved || !before.bestMove) return loss;

    // Hold the grade if a sparsely searched reply was played and its own search refutes the claimed drop.
    const replyLine = after.lines.find(line => sameMove(line.moves[0], after.bestMove));
    if (replyLine?.share < MIN_REPLY_SHARE && reply && afterReply && sameMove(after.bestMove, reply.move)
        && lostPoints(after.humanChance, afterReply.humanChance, reply.by) > JUMP * 100) return undefined;

    // Verify a potential error by giving the played move and the suggested move the same search budget.
    const best = searchBest(before.bestMove);
    return best ? lostPoints(best.humanChance, after.humanChance, played.by) : undefined;
}

// Reviewing moves runs backward so the searches after the move and reply are ready with the current result.
// firstPly skips the plies before it, for checks that only need the later positions.
function analyze(positions, searches, weights, report, backward = false, moves = null, firstPly = 0) {
    if (firstPly >= positions.length) return;
    const bot = analysisBot(positions[0], searches, weights);
    const order = Array.from({length: positions.length - firstPly}, (_, i) => i + firstPly);
    if (backward || moves) order.reverse();
    let after, afterReply;
    // Seed each ply so the quick pass and the headless replay start from the same search, in either order.
    for (const ply of order) {
        const game = positions[ply], result = score(bot, game, ply + 1);
        if (moves?.[ply]) {
            result.moveLoss = reviewedLoss(result, after, afterReply, moves[ply], moves[ply + 1], move => {
                const alternative = game.constructor.clone(game);
                return alternative.doMove(move, true) ? score(bot, alternative, ply + 2) : undefined;
            });
        }
        report({ply, ...result});
        afterReply = after;
        after = result;
    }
}

// Infinite analysis (his ask, 2026-12-04: "can infinite analysis be something you can toggle"): search one position
// again and again, doubling the searches each time, until the next search would pass nodeLimit tree nodes.
// The tree takes about 40 nodes a search (1 GB at 320,000 searches on his 19x19 game), so a phone must stop sooner.
const LIVE_SEARCHES = [40000, 80000, 160000, 320000, 640000, 1280000];
function deepen(game, weights, nodeLimit, report) {
    const bot = analysisBot(game, LIVE_SEARCHES[0], weights);
    let nodesPerSearch = 45;
    for (const searches of LIVE_SEARCHES) {
        if (searches * nodesPerSearch > nodeLimit) break;
        bot.bot.o.maxIters = searches;
        // Lines run as deep as the search trusts them, so the depth shown grows the longer it thinks.
        const result = score(bot, game, 1, 60);
        const pool = bot.bot.lastSearchPool;
        if (pool && !result.solved) nodesPerSearch = Math.max(1, pool.nodeCount / searches);
        report({searches, depth: result.lines[0]?.moves.length || 0, ...result});
        if (result.solved) break;
    }
}

// The move Space may play on a side line of a tactic (his ask, 2026-12-07: "wait till you are fairly confident that the
// move is the right continuation"): a solved position's move, or one the deepening search has picked three times in a
// row. A search that ran out of memory first needs every round it did run, at least two, to agree. Otherwise null.
// live: {result, rounds, same, done, failed}; same = how many rounds in a row picked result.bestMove. pass: the
// position's one-off search, if it has one.
function sureMove(live, pass) {
    if (live?.result?.solved) return live.result.bestMove;
    if (pass?.solved) return pass.bestMove;
    if (!live?.result || live.failed) return null;
    return live.same >= 3 || (live.done && live.rounds >= 2 && live.same === live.rounds) ? live.result.bestMove : null;
}

// Proven results for the late positions of a game (Labs, src/js/prover.js). From the last position back, each one
// with few fences left gets a short proof search; only proofs are reported, so an unknown never reads as a result.
// report({ply, human, moves, rules, atMost}): human = the winner is the human side, moves = its moves to win (null when
// only the winner is known). Solvable positions give the exact count (best-line.js); the prover's count is only an
// upper limit, marked atMost.
const PROVE_FENCES = 8, PROVE_MS = 1500, PROVE_BUDGET_MS = 40000;
function proveLate(positions, report, {fences = PROVE_FENCES, ms = PROVE_MS, budget = PROVE_BUDGET_MS} = {}) {
    const Any = node ? require("./engine-any.js") : root.QEngineAny;
    const {Prover, movesToWin} = node ? require("./prover.js") : root.QProver;
    const end = performance.now() + budget;
    for (let ply = positions.length - 1; ply >= 0 && performance.now() < end; ply--) {
        const game = positions[ply];
        if (game.winner !== null || game.board.pawns.length !== 2) continue;
        const state = Any.State.fromOriginal(game);
        if (state.extra[0] || state.extra[1] || state.wallsLeft[0] + state.wallsLeft[1] > fences) continue;
        const solvable = exactState(game);
        let v;
        if (solvable) {
            const {result, plies} = solvable.solver.value(solvable.state);
            v = result === "draw" ? null : {winner: result === "win" ? state.toMove : state.toMove ^ 1, plies, rules: []};
        } else v = new Prover(state, {ms: Math.min(ms, end - performance.now())}).verdict(7);
        if (!v) continue;
        report({ply, human: game.board.pawns[v.winner].isHumanSide, moves: movesToWin(v.plies, v.winner === state.toMove),
            rules: v.rules, atMost: !solvable});
    }
}

// Your lead in moves, fences counted (his idea, 2026-12-04: "assume it gives me x moves, what would it take for it to
// be losing, and binary search type thing and see how many till it's about equilibrium"). Give the side that is
// behind k free moves and search again; the k where its chance crosses 50% is how far behind it was. Same idea as a
// Go bot's score lead. It uses the any-size engine on every board, since the 9x9 net can't take free moves.
const LEAD_SEARCHES = 2000;
function lead(game, searches = LEAD_SEARCHES) {
    const Any = node ? require("./engine-any.js") : root.QEngineAny;
    const {Bot} = node ? require("./bot.js") : root.QBot;
    const you = game.board.pawns.findIndex(pawn => pawn.isHumanSide);
    if (you < 0 || game.winner !== null) return null;
    let seed = 1;
    const rand = () => {
        seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
        return (seed >>> 0) / 4294967296;
    };
    const bot = new Bot({maxIters: searches, timeMs: Infinity, openingMoves: 0, reuse: 0, rand});
    const youChance = (k, side) => {
        const state = Any.State.fromOriginal(game);
        // The free moves start now: if the other side is to move, the trailing side takes this turn as its first one
        // (else a pawn one step from its goal wins first, and no number of free moves after that counts).
        if (k > 0 && (state.turn & 1) !== side) {
            state.turn++;
            state.extra[side] += k - 1;
        } else state.extra[side] += k;
        seed = 7;
        bot.chooseMove(state);
        const w = bot.lastStats.winRate;
        return (state.turn & 1) === you ? w : 1 - w;
    };
    const chance = youChance(0, 0), behind = chance < 0.5, side = behind ? you : 1 - you;
    const trailing = k => behind ? youChance(k, side) : 1 - youChance(k, side);
    let lo = 0, plo = behind ? chance : 1 - chance, hi = 1, phi = trailing(1);
    while (phi < 0.5 && hi < 64) { lo = hi; plo = phi; hi *= 2; phi = trailing(hi); }
    while (hi - lo > 1) {
        const mid = (lo + hi) >> 1, p = trailing(mid);
        if (p < 0.5) { lo = mid; plo = p; } else { hi = mid; phi = p; }
    }
    // Where the chance crosses 50% between lo and hi, plus half a move: a sharp jump from 0% at 2 free moves to 100%
    // at 3 means 3 behind (his 9x9 game, ply 44: 4 steps to go against 1, he moves first, lost by 3).
    const crossing = lo + Math.min(1, Math.max(0, (0.5 - plo) / Math.max(1e-6, phi - plo)));
    // Nearly 50% already (the start of a game): call it even rather than let search noise pick a side.
    if (crossing < 0.25) return {lead: 0, chance};
    return {lead: (behind ? -1 : 1) * Math.min(64, crossing + 0.5), chance};
}

// How well each side played (his ask, 2026-12-04: "if it's win % decreases after it plays a move, then it may have not
// been the best move, and therefore resulting in a loss"). Each move's loss is the drop in the mover's own win chance
// across it (or, given losses, its loss against the best move at that ply), so a best move loses nothing. Accuracy per move uses lichess's curve,
// 103.17 e^(-0.0435 d) - 3.17 for a drop of d points (0 points = 100%, 10 = 61%, 35 = 19%), averaged over the game.
function report(chances, moves, lost) {
    const sides = {};
    for (const by of ["human", "bot"]) sides[by] = {moves: 0, lost: 0, accuracy: 0, marks: {"?!": 0, "?": 0, "??": 0}, worst: null};
    moves.forEach(({by}, i) => {
        const before = chances[i], after = chances[i + 1];
        if (lost ? lost[i] === undefined : before === undefined || after === undefined) return;
        if (!sides[by]) return;
        const drop = lost ? lost[i] : Math.max(0, (by === "human" ? before - after : after - before) * 100);
        const side = sides[by];
        side.moves++;
        side.lost += drop;
        side.accuracy += Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669));
        const mark = lost ? lossMark(drop) : mistakeMark(before, after, by);
        if (mark) side.marks[mark]++;
        if (drop > (side.worst?.drop ?? 0.5)) side.worst = {ply: i + 1, drop};
    });
    for (const side of Object.values(sides)) if (side.moves) side.accuracy /= side.moves;
    return sides;
}

// The lead in moves, kept in step with the win chance (his words, 2026-12-04: "even should only show if the win
// chance is roughly 50%", "if it's 100% it should be like 1+ move(s) ahead", "if win % is above 50%, it should
// never show 1+ move(s) behind"). The two come from different searches, so when they disagree the chance sets the
// side and the count drops to "1+". Returns [count or "1+" or 0, side: 1 ahead, -1 behind, 0 even].
function leadSide(lead, chance) {
    let n = Math.round(Math.abs(lead)), side = Math.sign(Math.round(lead));
    if (chance === null || chance === undefined) return [n, side];
    const favored = chance > 0.6 ? 1 : chance < 0.4 ? -1 : 0;
    if (favored === 0) return side === 0 || side === Math.sign(chance - 0.5) ? [n, side] : [0, 0];
    return side === favored ? [n, side] : ["1+", favored];
}

function leadWords(lead, chance, long) {
    const [n, side] = leadSide(lead, chance);
    if (!side) return long ? "You're even" : "even";
    const word = side > 0 ? "ahead" : "behind";
    return (long ? "You're " : "") + n + (n === 1 ? " move " : " moves ") + word;
}

// Position links, #game=9qmm&ply=8 (2026-12-05): the code is the last part of a saved record's id. Shared game links,
// #g=<packed>&ply=8, carry the whole game instead (see packGame).
function parseLink(hash) {
    if (hash.startsWith("#g=")) {
        const params = new URLSearchParams(hash.slice(1)), packed = (params.get("g") || "").trim();
        const ply = Number.parseInt(params.get("ply"), 10);
        return packed ? {packed, ply: ply >= 0 ? ply : 0} : null;
    }
    if (!hash.startsWith("#game=")) return null;
    const params = new URLSearchParams(hash.slice(1)), code = (params.get("game") || "").trim().toLowerCase();
    const ply = Number.parseInt(params.get("ply"), 10);
    return code ? {code, ply: ply >= 0 ? ply : 0} : null;
}

function linkCode(record) {
    return String(record.id).split("-").pop();
}

// The whole id works too.
function findGame(games, code) {
    return Object.values(games).find(g => g.id === code || linkCode(g) === code) || null;
}

// Game links that carry the whole game (his ask, 2026-12-05: "if my brother sends me his game he plays, is there an
// easy way to do that so i can analyze it?"). The link holds the board, the fences, the head start and every move, so
// it opens on any device with no server. Undone lines and the bot's estimates stay out. Each move is 3 characters:
// p, h or v (pawn, horizontal fence, vertical fence; upper case for the bot's moves), then row and column in base 36.
// The JSON is deflated where the browser can (code starts "1"), else sent as is ("0"), then base64url.
const MOVE_KINDS = "phv";
function packMoves(moves) {
    return moves.map(({by, move}) => {
        const k = move.findIndex(x => x);
        if (k < 0) return "s00";
        const [r, c] = move[k];
        const kind = by === "bot" ? MOVE_KINDS[k].toUpperCase() : MOVE_KINDS[k];
        return kind + r.toString(36) + c.toString(36);
    }).join("");
}
function unpackMoves(text) {
    const moves = [];
    for (let i = 0; i + 3 <= text.length; i += 3) {
        const kind = text[i], k = MOVE_KINDS.indexOf(kind.toLowerCase());
        if (text.slice(i, i + 3) === "s00") {
            moves.push({by: "human", move: [null, null, null]});
            continue;
        }
        if (k < 0) throw new Error("bad move " + text.slice(i, i + 3));
        const move = [null, null, null];
        move[k] = [parseInt(text[i + 1], 36), parseInt(text[i + 2], 36)];
        moves.push({by: kind === kind.toLowerCase() ? "human" : "bot", move});
    }
    return moves;
}
const toBase64url = bytes => btoa(Array.from(bytes, b => String.fromCharCode(b)).join(""))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromBase64url = text => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), ch => ch.charCodeAt(0));
async function squeeze(bytes, stream) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

async function packGame(record, player = null) {
    const data = {v: 1, t: record.started, l: record.level, n: record.levelName || null, f: record.fences || null,
        h: record.headStart || 0, hf: !!record.humanFirst, r: record.result || null, rs: record.resigned ? 1 : 0,
        m: record.map || null, p: player || record.player || null, mv: packMoves(record.moves)};
    if (record.type?.startsWith("local-")) {
        data.mode = record.type;
        data.flip = !!record.flipEachTurn;
        data.by = record.moves.map(m => m.by.slice(-1)).join("");
        if (record.fourBots) data.fb = record.fourBots;
    }
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    if (typeof CompressionStream === "undefined") return "0" + toBase64url(bytes);
    return "1" + toBase64url(await squeeze(bytes, new CompressionStream("deflate-raw")));
}

async function unpackGame(packed) {
    let bytes = fromBase64url(packed.slice(1));
    if (packed[0] === "1") bytes = await squeeze(bytes, new DecompressionStream("deflate-raw"));
    else if (packed[0] !== "0") throw new Error("unknown game link");
    const d = JSON.parse(new TextDecoder().decode(bytes));
    const moves = unpackMoves(d.mv || "");
    if (d.mode?.startsWith("local-")) moves.forEach((m, i) => { m.by = "player" + d.by[i]; });
    return {id: "shared-" + String(d.t || "game").replace(/[:.]/g, "-"), started: d.t, level: d.l, levelName: d.n,
        fences: d.f, headStart: d.h, humanFirst: d.hf, result: d.r, resigned: !!d.rs, map: d.m, player: d.p,
        type: d.mode, flipEachTurn: !!d.flip, ...(d.fb && {fourBots: d.fb}), moves, shared: true};
}

// A saved game's board and fences for the Games list (his ask, 2026-12-05: "how do i see which one is called"):
// "Center 9×9", plus the fences when they aren't the board's own, like "∞ fences" or "12/8 fences" (yours/the bot's).
function boardLabel(record) {
    if (record.type === "local-four" || record.type === "local-hill") {
        const map = record.map?.map;
        if (!map) return {board: "9×9", fences: "5 fences each"};
        const name = String(map.name || "Map").replace(/^Control the center\b/, "Center").replace(/\s+\d+(×\d+)?$/, "");
        const fences = [map.walls.bottom, map.walls.left, map.walls.top, map.walls.right].map(n => n === 100 ? "∞" : n);
        return {board: name + " · " + (map.width ?? map.size) + "×" + map.size,
            fences: fences.every(n => n === fences[0]) ? fences[0] + " fences each" : fences.join(" / ") + " fences"};
    }
    const map = recordMap(record), size = map ? map.size : 9, width = map ? map.width || map.size : 9;
    const name = map ? String(map.name || "Map").replace(/^Control the center\b/, "Center").replace(/\s+\d+(×\d+)?$/, "") : "Standard";
    const own = map && map.walls ? {human: map.walls.bottom, bot: map.walls.top} : {human: 10, bot: 10};
    const f = record.fences || own, count = n => n >= 100 ? "∞" : String(n);
    const fences = f.human === own.human && f.bot === own.bot ? ""
        : (f.human === f.bot ? count(f.human) : count(f.human) + "/" + count(f.bot)) + " fences";
    return {board: name + " " + width + "×" + size, fences};
}

const api = {setLabs, QUICK_SEARCHES, DEEP_SEARCHES, LIVE_SEARCHES, notation, replay, sideMoves, mistakeMark, losses, lossMark, settle, misses, report, turningPoints, proveLate, leadSide, leadWords, analyze, deepen, sureMove, lead, parseLink, linkCode, findGame, boardLabel, packGame, unpackGame};
if (node) module.exports = api;
else root.QAnalysis = api;
})(typeof self !== "undefined" ? self : globalThis);
