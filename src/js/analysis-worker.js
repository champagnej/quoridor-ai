"use strict";

importScripts("game.js", "maps.js", "ai.js", "engine.js", "engine-any.js", "endgame.js", "bot.js", "neteval.js", "net-weights.js", "analysis.js");

onmessage = function(event) {
    const positions = QAnalysis.replay(event.data);
    // Infinite analysis of the last position only (analysis-board.js startLive); the board ends it with terminate().
    if (event.data.live) {
        QAnalysis.deepen(positions[positions.length - 1], self.QNetWeights, event.data.nodeLimit, result => {
            postMessage({live: true, ...result});
        });
        postMessage({live: true, done: true});
        close();
        return;
    }
    for (const searches of [QAnalysis.QUICK_SEARCHES, QAnalysis.DEEP_SEARCHES]) {
        QAnalysis.analyze(positions, searches, self.QNetWeights, result => {
            postMessage({searches, ...result});
        }, true);
    }
    close();
};
