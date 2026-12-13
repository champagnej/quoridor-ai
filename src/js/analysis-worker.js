"use strict";

importScripts("game.js", "maps.js", "tactics.js", "ai.js", "engine.js", "engine-any.js", "waiting.js", "exact.js", "endgame.js", "bot.js", "best-line.js", "neteval.js", "net-weights.js", "analysis.js");

onmessage = function(event) {
    QAnalysis.setLabs(!!event.data.labs);
    const positions = QAnalysis.replay(event.data);
    // Infinite analysis of the last position only (analysis-board.js startLive); the board ends it with terminate().
    // The lead in moves for one position (analysis-board.js updateLead).
    if (event.data.lead) {
        postMessage({lead: true, result: QAnalysis.lead(positions[positions.length - 1])});
        close();
        return;
    }
    // One deep search of a side-line position he played (analysis-board.js updateSide).
    if (event.data.single) {
        QAnalysis.analyze([positions[positions.length - 1]], event.data.searches || QAnalysis.DEEP_SEARCHES, self.QNetWeights, result => {
            postMessage(result);
        });
        close();
        return;
    }
    if (event.data.live) {
        QAnalysis.deepen(positions[positions.length - 1], self.QNetWeights, event.data.nodeLimit, result => {
            postMessage({live: true, ...result});
        });
        postMessage({live: true, done: true});
        close();
        return;
    }
    // Exact turning points of locked waiting games come first, so the quick pass reuses their verdicts. They are capped
    // in positions searched (analysis.js lockedAll): his 11x5 game took 5 s in Chrome, and 50 s with the JIT off (12/12).
    postMessage({turns: true, ...QAnalysis.turningPoints(positions, event.data.moves)});
    for (const searches of [QAnalysis.QUICK_SEARCHES, QAnalysis.DEEP_SEARCHES]) {
        QAnalysis.analyze(positions, searches, self.QNetWeights, result => {
            postMessage({searches, ...result});
        }, true, event.data.moves);
        // Labs: after the quick pass, prove who wins the late positions (analysis.js proveLate).
        if (event.data.proven && searches === QAnalysis.QUICK_SEARCHES) {
            try { importScripts("prover.js"); } catch (e) { /* the optional prover may be unavailable offline */ }
            if (self.QProver) QAnalysis.proveLate(positions, result => postMessage({proven: true, ...result}));
        }
    }
    close();
};
