"use strict";

// The Perfect level (labs): the usual bot worker plus solved small maps (solve-map.js). On a solved map it plays from
// the table and never errs, picking at random among equally good moves. The table comes from IndexedDB, or is solved
// here if it is missing and fits. A map that can't be solved in the browser gets Expert instead.
// It wraps worker.js instead of changing it, so the bot's own files (and BOT_VERSION) stay as they are.
importScripts("worker.js", "solve-map.js");

const botMessage = onmessage;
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
            sol.maxLayouts = Math.floor(4 * BROWSER_CAP / sol.N);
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
    if (event.data.numOfMCTSSimulations !== "perfect") { botMessage(event); return; }
    if (event.data.ponder) return;
    const t0 = performance.now();
    postMessage(0);
    perfectMove(event).catch(e => { console.warn("Perfect play is not available here", e); return null; }).then(reply => {
        if (reply) {
            setTimeout(() => { postMessage(1); postMessage(reply); }, Math.max(0, MIN_MOVE_MS - (performance.now() - t0)));
            return;
        }
        botMessage({data: {...event.data, numOfMCTSSimulations: "expert"}});
    });
};
