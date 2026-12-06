"use strict";

/*
* Web worker.
* The code in this file will run in the worker thread (which is a background thread)
* so that the web page UI (which runs in the main thread) is not interfered.
* (If AI calculates the next move on main thread, the web page UI is stuck
* -- no button works and progress bar does not work too -- while the calculation is in progress.)
*/

importScripts('game.js');
importScripts('engine.js');
importScripts('engine-any.js');
importScripts('waiting.js');
importScripts('endgame.js');
importScripts('bot.js');
importScripts('neteval.js');
importScripts('net-weights.js');
importScripts('solve-map.js');

// On boards the fast engine supports, every level uses the new bot. The page still sends the original levels'
// simulation counts (2500 Novice, 7500 Average, 20000 Good, 60000 Strong) or "expert". Each level gets a search cap
// calibrated so it plays about as well as that original level (harness/match.js against orig:sims=N,
// 2026-11-29: Novice 120 won 16/30, Average 250 won 5/23 and 400 won 16/23, Good 6000 won 4/9 and 8000 won 11/19),
// and a time cap from his targets for the phone: Novice/Average 0.1 s, Good 0.25 s, Strong 0.5 s,
// Expert 0.9 s (about 1 s). The cap in searches keeps a level equally strong on a fast or slow device.
// Expert also thinks on your turn for up to ponderMs (his call, 2026-12-01: about 2 s) and takes up to
// coldTimeMs when your move surprised it. It stops early once no other move could catch up (earlyStop).
// Strong does both too (his ask, 2026-12-01), but ponders at most one move's worth of searches so it stays
// below Expert. With both it scored 64/120 against the old Strong while doing about 70% fewer searches on its own
// turn (4,232 vs 13,835 a move, from random openings). Early stop alone leaned weaker on capped levels (88/180 at Good, 54/119 at Strong against
// the same bot without it), so Novice to Good keep neither.
// Strong and Expert have a floor (his call, 2026-12-01): on a slow device they keep searching past timeMs
// until the root has minVisits visits (Strong: its full cap; Expert: twice that), but never past maxTimeMs.
// On 18x18 and 19x19 Expert's cap is bigMaxTimeMs, 10 s (his call, 2026-12-05): the seal tools make each search
// slower there, and 5 s gave it about 10k searches (game dnkz, move 49: it picked a 3% move over a 92% one).
// Strong never thinks longer than Expert (his call, 2026-12-01): its worst case, 1.2 s, is below Expert's 1.5 s for
// a surprise. At 2.5 s, Strong was slower than Expert on his phone.
// Strong and Expert also try to win by as many steps as they can (his idea, 2026-12-01): once you are out of
// walls and the bot can force the win, an exact search picks the line that leaves you furthest from your goal
// (marginPlay). In his lost Strong game from 2026-12-01, the bot won by 2 and could have won by 6 to 8.
// Against plain Strong from 60 random openings it scored 59/120 (even) and won by 7.0 steps on average vs 5.9.
// The exact search stops after 0.3 s (at phone speed the full search took up to 12 s) and keeps its deepest answer.
// Expert for slow phones (his call, 2026-12-01, after he beat it twice on his phone, which runs JavaScript without
// its compiler at about 2,200 searches a second): it thinks through your whole turn, up to 10 s or 100,000 positions,
// so a slow device ponders longer and a fast one stops early. On its own turn the floor of 32,000 positions now
// beats the usual time limit up to 5 s. At his phone speed (simulated, with his 3.4 s average think time) it won
// 62/96 against the old Expert, at 1.8 s a move on average vs 1.4 s. Pondering longer alone did not help (46/96),
// and an 8 s ceiling was no stronger than 5 s.
// openingMoves 3 (2026-12-01, his ask: the opening should be quick): step straight forward at once for the first
// three moves until a wall is down. A 40,000-search bot made the same move in 238 of 240 such positions.
// Expert also weighs the finish margin, not only the win chance (2026-12-03, his report: "the bot seems to kinda give
// up when lost, like it'll place random fences"). Once every move looked lost (or won), the win chances were all
// alike and the pick was near random. scoreWeight 0.2 gives a fifth of each position's value to how many steps it
// wins or loses by, centered on the margin it expects now (KataGo's score utility). At his phone speed it won
// 114/200 against plain Expert at the same think time. In those games its losses were shorter than plain Expert's
// (5.6 vs 7.2 steps), and it placed fewer walls that did nothing (264 vs 332). Weight 0.1 won 227/399. The lower
// levels keep plain win chances so their calibration holds.
const LEVELS = {
    2500: {maxIters: 120, timeMs: 100, openingMoves: 3, variety: 1},
    7500: {maxIters: 320, timeMs: 100, openingMoves: 3, variety: 1},
    20000: {maxIters: 7000, timeMs: 250, openingMoves: 3, variety: 1},
    60000: {maxIters: 16000, timeMs: 500, minVisits: 16000, maxTimeMs: 1200, earlyStop: 1, ponderMs: 2000, ponderMaxIters: 16000, marginPlay: 1, waitingPlay: 1, openingMoves: 3, variety: 1},
    expert: {timeMs: 900, coldTimeMs: 1500, ponderMs: 10000, ponderMaxIters: 100000, earlyStop: 1, minVisits: 32000, maxTimeMs: 5000, bigMaxTimeMs: 10000, marginPlay: 1, waitingPlay: 1, openingMoves: 3, scoreWeight: 0.2, scoreScale: 4, variety: 1},
};
const PONDER_SLICE_MS = 40; // pondering yields this often, so your move is picked up within ~40 ms
const MIN_MOVE_MS = 100; // a reply that lands instantly feels like a glitch
// One bot per worker, so the search tree and endgame tables carry over between moves
// (the page makes a new worker for each new game, and on an undo only while the bot is mid-move).
let bot = null, botLevel = null, botEngine = null;
let ponderRun = 0; // bumped by every message, which ends any pondering in progress

function getBot(level, engine) {
    if (bot === null || botLevel !== level || botEngine !== engine) {
        const net = engine === QEngine ? new QNet.Net(self.QNetWeights) : null;
        bot = new QBot.Bot(Object.assign({net}, level));
        botLevel = level;
        botEngine = engine;
    }
    return bot;
}

// Think on the human's turn in short slices, so a new message (their move) gets in between.
function ponder(state, level, engine) {
    const run = ++ponderRun;
    if (!level.ponderMs || !getBot(level, engine).ponderStart(state)) return;
    const stopAt = performance.now() + level.ponderMs;
    const step = () => {
        const left = stopAt - performance.now();
        if (run !== ponderRun || left <= 0) return;
        bot.ponderStep(Math.min(PONDER_SLICE_MS, left));
        setTimeout(step, 0);
    };
    setTimeout(step, 0);
}

// Perfect (labs): on a solved small map the bot plays from the table (solve-map.js), never erring. Among equally
// good moves it picks at random. The table comes from IndexedDB, or is solved here if it is missing and fits.
// If the map can't be solved in the browser, it plays Expert instead.
let perfect = null;   // {key, sol}
async function perfectMove(event) {
    const {MapSolution, BROWSER_CAP, loadSolution, saveSolution} = QSolveMap;
    const {game: position, start} = event.data;
    const state = QEngineAny.State.fromOriginal(position), first = QEngineAny.State.fromOriginal(start || position);
    const key = MapSolution.keyFor(first);
    if (!perfect || perfect.key !== key) {
        perfect = null;
        let sol = await loadSolution(first).catch(() => null);
        if (!sol) {
            sol = new MapSolution(first, {cap: BROWSER_CAP});
            sol.maxLayouts = Math.floor(BROWSER_CAP / sol.N);
            sol.solve();
            await saveSolution(sol).catch(() => null);
        }
        perfect = {key, sol};
    }
    const best = perfect.sol.forStart(first).bestMove(state, n => Math.floor(Math.random() * n));
    if (!best) return null;
    return {move: QEngineAny.toOriginalMove(best.move, position.size, position.width), stats: {
        winRate: best.result === "win" ? 1 : best.result === "loss" ? 0 : 0.5, iters: 0, ms: 0, reused: 0, pondered: 0,
        solved: 1, perfect: best.result, plies: best.plies}};
}

onmessage = function(event) {
    ponderRun++;
    const {game: position, numOfMCTSSimulations: simulations} = event.data;
    if (simulations === "perfect") {
        if (event.data.ponder) return;
        const t0 = performance.now();
        postMessage(0);
        perfectMove(event).catch(e => { console.warn("Perfect play is not available here", e); return null; }).then(reply => {
            if (reply) {
                setTimeout(() => { postMessage(1); postMessage(reply); }, Math.max(0, MIN_MOVE_MS - (performance.now() - t0)));
                return;
            }
            onmessage({data: {...event.data, numOfMCTSSimulations: "expert"}});
        });
        return;
    }
    const level = LEVELS[simulations] ?? LEVELS.expert;
    const engine = QEngineAny.usesGeneric(position) ? QEngineAny : QEngine;
    const t0 = performance.now();
    const state = engine.State.fromOriginal(position);
    if (event.data.ponder) {
        ponder(state, level, engine);
        return;
    }
    if (state.winner !== -1) return;
    postMessage(0);
    const move = getBot(level, engine).chooseMove(state);
    if (move < 0) {
        postMessage(1);
        postMessage({move: null});
        return;
    }
    const st = bot.lastStats || {};
    const reply = {move: engine.toOriginalMove(move, position.size, position.width), stats: {
        winRate: +(st.winRate ?? 0.5).toFixed(3), iters: st.iters | 0,
        ms: Math.round(st.ms || 0), reused: st.reusedVisits | 0, pondered: st.pondered | 0, solved: st.solved ? 1 : 0}};
    setTimeout(() => {
        postMessage(1);
        postMessage(reply);
        const mover = state.toMove;
        state.play(move);
        if (!state.generic || state.toMove !== mover) ponder(state, level, engine);
    }, Math.max(0, MIN_MOVE_MS - (performance.now() - t0)));
};
