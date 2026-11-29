"use strict";

/*
* Web worker.
* The code in this file will run in the worker thread (which is a background thread)
* so that the web page UI (which runs in the main thread) is not interfered.
* (If AI calculates the next move on main thread, the web page UI is stuck
* -- no button works and progress bar does not work too -- while the calculation is in progress.)
*/

importScripts('game.js');
importScripts('ai.js');
importScripts('engine.js');
importScripts('endgame.js');
importScripts('bot.js');
importScripts('neteval.js');
importScripts('net-weights.js');

// Every level is the new bot. The page still sends the original levels' simulation counts
// (2500 Novice, 7500 Average, 20000 Good, 60000 Strong) or "expert". Each level gets a search cap
// calibrated so it plays about as well as that original level (harness/match.js against orig:sims=N,
// 2026-11-29: Novice 120 won 16/30, Average 250 won 5/23 and 400 won 16/23, Good 6000 won 4/9 and 8000 won 11/19),
// and a time cap from his targets for the phone: Novice/Average 0.1 s, Good 0.25 s, Strong 0.5 s,
// Expert 0.9 s (about 1 s). The cap in searches keeps a level equally strong on a fast or slow device.
const LEVELS = {
    2500: {maxIters: 120, timeMs: 100},
    7500: {maxIters: 320, timeMs: 100},
    20000: {maxIters: 7000, timeMs: 250},
    60000: {maxIters: 16000, timeMs: 500},
    expert: {timeMs: 900},
};
const MIN_MOVE_MS = 100; // a reply that lands instantly feels like a glitch
// One bot per worker, so the search tree and endgame tables carry over between moves
// (the page makes a new worker for each new game and on undo).
let bot = null, botLevel = null;

onmessage = function(event) {
    const level = LEVELS[event.data.numOfMCTSSimulations];
    if (level) {
        const t0 = performance.now();
        const state = QEngine.State.fromOriginal(event.data.game);
        if (state.winner === -1) {
            postMessage(0);
            if (bot === null || botLevel !== level) {
                // Leaves are scored by the learned evaluation (neteval.js), trained on the bot's own self-play.
                bot = new QBot.Bot(Object.assign({net: new QNet.Net(self.QNetWeights)}, level));
                botLevel = level;
            }
            const move = bot.chooseMove(state);
            const st = bot.lastStats || {};
            const reply = {move: QEngine.toOriginalMove(move), stats: {winRate: +(st.winRate || 0).toFixed(3), iters: st.iters | 0, ms: Math.round(st.ms || 0)}};
            setTimeout(() => { postMessage(1); postMessage(reply); }, Math.max(0, MIN_MOVE_MS - (performance.now() - t0)));
        }
        return;
    }
    const game = Game.clone(event.data.game);
    if (game.winner === null) {
        const ai = new AI(event.data.numOfMCTSSimulations, event.data.uctConst, event.data.aiDevelopMode, true);
        const move = ai.chooseNextMove(game);
        postMessage(move);
    }
};
