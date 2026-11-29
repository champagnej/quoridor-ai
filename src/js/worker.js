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

const EXPERT_TIME_MS = 900; // his cap: about 1 s per move on the phone
// One bot per worker, so the search tree and endgame tables carry over between moves
// (the page makes a new worker for each new game and on undo).
let expertBot = null;

onmessage = function(event) {
    if (event.data.numOfMCTSSimulations === "expert") {
        // New bot: works on the fast engine, searches for a fixed time.
        const state = QEngine.State.fromOriginal(event.data.game);
        if (state.winner === -1) {
            postMessage(0);
            // Leaves are scored by the learned evaluation (neteval.js), trained on the bot's own self-play.
            if (expertBot === null) expertBot = new QBot.Bot({timeMs: EXPERT_TIME_MS, net: new QNet.Net(self.QNetWeights)});
            const move = expertBot.chooseMove(state);
            postMessage(1);
            const st = expertBot.lastStats || {};
            postMessage({move: QEngine.toOriginalMove(move), stats: {winRate: +(st.winRate || 0).toFixed(3), iters: st.iters | 0, ms: Math.round(st.ms || 0)}});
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
