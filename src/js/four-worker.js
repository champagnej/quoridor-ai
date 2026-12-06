"use strict";

importScripts("game-four.js", "four-bot.js");

self.onmessage = ({data}) => {
    const game = FourPlayerGame.clone(data.game);
    const {seats: team, level} = game.fourBots;
    const result = level === "hard" ? FourBot.search(game, {team}) : {
        move: FourBot.rule(game, {team}), iterations: 0
    };
    if (!result.move) {
        self.postMessage({move: null});
        return;
    }
    if (!result.chances && !game.doMove(result.move)) throw new Error("The four-player bot chose an illegal move");
    const chances = result.chances ?? FourBot.estimate(game);
    self.postMessage({move: result.move, stats: {
        teamChance: team.reduce((sum, seat) => sum + chances[seat], 0), iters: result.iterations
    }});
};
