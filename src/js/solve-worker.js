"use strict";

// Solves a small map in the background for "Solve this map" (labs). The page sends {game, check} with the game's
// start: check only says whether it is solved or would fit; otherwise it solves, saves to IndexedDB and replies.
importScripts("engine-any.js", "solve-map.js");

onmessage = async ({data}) => {
    const {MapSolution, BROWSER_CAP, saveSolution, noteStart, solvedInfo} = QSolveMap;
    try {
        const state = QEngineAny.State.fromOriginal(data.game);
        const known = await solvedInfo(state);
        if (known?.result) { postMessage({solved: true, ...known}); return; }
        if (known) {
            // The table covers this map. Read the verdict for this start and remember it for next time.
            const loaded = await QSolveMap.loadSolution(state);
            const result = loaded && await noteStart(loaded, state);
            if (result) { postMessage({solved: true, info: known.info, result}); return; }
        }
        const sol = new MapSolution(state, {cap: BROWSER_CAP});
        sol.maxLayouts = Math.floor(4 * BROWSER_CAP / sol.N);     // full and mirrored layouts store nothing, so allow 4x
        let estimate;
        try { estimate = sol.estimate(); } catch (e) { postMessage({fits: false, reason: e.message}); return; }
        if (estimate.bytes > BROWSER_CAP) { postMessage({fits: false, bytes: estimate.bytes}); return; }
        if (data.check) { postMessage({fits: true, bytes: estimate.bytes}); return; }
        sol.solve((done, ms) => postMessage({progress: done, ms}));
        const info = await saveSolution(sol);
        postMessage({solved: true, info, result: await noteStart(sol, state)});
    } catch (e) {
        postMessage({error: String(e && e.message || e)});
    }
};
