"use strict";

(function (root) {
    // Glickman, Example of the Glicko-2 system, https://www.glicko.net/glicko/glicko2.pdf
    const SCALE = 173.7178;
    const INITIAL = Object.freeze({rating: 1200, rd: 350, volatility: 0.06});
    const LEVELS = Object.freeze(["Novice", "Average", "Steady", "Solid", "Sharp", "Good", "Strong", "Expert"]);
    const LEVEL_IDS = ["2500", "7500", "10000", "12000", "15000", "20000", "60000", "expert"];
    const MIN_REVIEW_MOVES = 8;

    function volatility(phi, sigma, variance, delta, tau) {
        const a = Math.log(sigma ** 2), phi2 = phi ** 2, delta2 = delta ** 2;
        const f = x => {
            const exp = Math.exp(x);
            return exp * (delta2 - phi2 - variance - exp) / (2 * (phi2 + variance + exp) ** 2) - (x - a) / tau ** 2;
        };
        let lo = a, hi = a - tau;
        if (delta2 > phi2 + variance) hi = Math.log(delta2 - phi2 - variance);
        else while (f(hi) < 0) hi -= tau;
        let flo = f(lo);
        while (Math.abs(hi - lo) > 0.000001) {
            const mid = (lo + hi) / 2, fm = f(mid);
            if (fm * flo > 0) { lo = mid; flo = fm; }
            else hi = mid;
        }
        return Math.exp((lo + hi) / 4);
    }

    // Opponents use the same rating scale, with rd=0 for a fixed bot.
    function update(player, games, tau = 0.5) {
        const phi = player.rd / SCALE;
        let information = 0, surprise = 0;
        for (const game of games) {
            const g = 1 / Math.sqrt(1 + 3 * (game.rd / SCALE) ** 2 / Math.PI ** 2);
            // Computing both tails separately preserves the information in very lopsided pairings.
            const logit = g * (player.rating - game.rating) / SCALE;
            const win = 1 / (1 + Math.exp(-logit)), loss = 1 / (1 + Math.exp(logit));
            information += g ** 2 * win * loss;
            surprise += g * (game.score * loss - (1 - game.score) * win);
        }
        const sigma = information ? volatility(phi, player.volatility, 1 / information, surprise / information, tau)
            : player.volatility;
        const rdSquared = 1 / (1 / (phi ** 2 + sigma ** 2) + information);
        return {rating: player.rating + SCALE * rdSquared * surprise, rd: SCALE * Math.sqrt(rdSquared), volatility: sigma};
    }

    function standard(record) {
        return !!record && !record.map && !record.headStart &&
            (record.size == null || record.size === 9) && (record.width == null || record.width === 9) &&
            (record.height == null || record.height === 9) &&
            (!record.fences || record.fences.human === 10 && record.fences.bot === 10);
    }

    function botLevel(record) {
        return LEVELS.find(level => level.toLowerCase() === String(record.levelName).toLowerCase())
            || LEVELS[LEVEL_IDS.indexOf(String(record.level))];
    }

    function ratedGame(record, calibration) {
        if (!standard(record) || record.aborted || record.shared || record.online ||
            (record.type != null && record.type !== "bot") || record.undos || record.redos ||
            record.branches?.length || record.trash?.length || record.switches?.length) return null;  // a game with a mid-game level or side switch is not one level (2026-12-15)
        const result = record.resigned ? "bot" : record.botResigned ? "human" : record.result;
        if (result !== "bot" && result !== "human") return null;
        const level = botLevel(record), rating = calibration.levels?.[level];
        if (!level || !Number.isFinite(rating)) return null;
        const first = Number.isFinite(calibration.firstMoveAdvantage) ? calibration.firstMoveAdvantage : 0;
        const offset = record.humanFirst === true ? -first : record.humanFirst === false ? first : 0;
        return {rating: rating + offset, rd: 0, score: Number(result === "human")};
    }

    // One game per rating period gives a result immediately. Use stable start order because
    // a later edit to a game (such as level feedback) can change its updated timestamp.
    function playerRating(records, calibration, current = null) {
        const saved = Object.assign({}, records);
        if (current?.id) saved[current.id] = current;
        const games = Object.entries(saved).flatMap(([id, record]) => {
            const game = ratedGame(record, calibration);
            return game ? [{id, time: String(record.started || id), game}] : [];
        }).sort((a, b) => a.time.localeCompare(b.time) || a.id.localeCompare(b.id));
        let state = {...INITIAL}, previous = state, changed = false;
        for (const {id, game} of games) {
            state = update(state, [game]);
            if (id === current?.id) changed = true;
            else previous = update(previous, [game]);
        }
        const rating = Math.round(state.rating), provisional = state.rd > 100;
        return {...state, games: games.length, provisional, label: rating + (provisional ? "?" : ""),
            interval: [state.rating - 1.96 * state.rd, state.rating + 1.96 * state.rd],
            change: changed ? rating - Math.round(previous.rating) : null};
    }

    function reviewRating(side, review) {
        const points = review?.points;
        if (!Array.isArray(points) || points.length < 2 || side.moves < MIN_REVIEW_MOVES ||
            !Number.isFinite(side.accuracy)) return null;
        const right = points.findIndex(([accuracy]) => accuracy >= side.accuracy);
        if (right < 0) return points.at(-1)[1];
        if (right === 0) return points[0][1];
        const [a, r] = points[right - 1], [b, s] = points[right];
        return r + (s - r) * (side.accuracy - a) / (b - a);
    }

    const api = {INITIAL, LEVELS, MIN_REVIEW_MOVES, update, standard, ratedGame, playerRating, reviewRating};
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.QRatings = api;
})(typeof self !== "undefined" ? self : globalThis);
