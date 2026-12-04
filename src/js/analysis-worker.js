"use strict";

importScripts("game.js", "maps.js", "ai.js", "engine.js", "engine-any.js", "endgame.js", "bot.js", "neteval.js", "net-weights.js", "analysis.js");

onmessage = function(event) {
    const positions = QAnalysis.replay(event.data);
    for (const searches of [QAnalysis.QUICK_SEARCHES, QAnalysis.DEEP_SEARCHES]) {
        QAnalysis.analyze(positions, searches, self.QNetWeights, result => {
            postMessage({searches, ...result});
        });
    }
    close();
};
