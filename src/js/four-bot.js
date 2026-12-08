"use strict";

const FourBot = (() => {
    const Game = typeof module !== "undefined" && module.exports ? require("./game-four.js") : FourPlayerGame;
    const SEATS = 4;
    const pass = [null, null, null];
    const turnOffset = (seat, turn) => (seat - turn + SEATS) % SEATS / SEATS;
    const defaults = {temperature: 2.2, noise: 0.15, exploration: 0.55, fenceValue: 0.5, fenceCost: 0.65,
        teamDelay: 2, wallValue: 0.5, wallTemp: 0, rollout: 0};
    const teamDefaults = {teamDelay: 1, exploration: 0.42, fenceValue: 0.6, fenceCost: 0.85};
    const sameMove = (a, b) => a && b && a.every((point, i) =>
        point === b[i] || (point && b[i] && point[0] === b[i][0] && point[1] === b[i][1]));
    const shapes = new Map();

    function shape(rows, cols) {
        const key = rows + "x" + cols;
        if (shapes.has(key)) return shapes.get(key);
        const area = rows * cols, square = (r, c) => r * cols + c;
        const edges = [], neighbors = Array.from({length: area}, () => []);
        function addEdge(a, b, kind, row, col) {
            const id = edges.length;
            edges.push({kind, row, col});
            neighbors[a].push([b, id]);
            neighbors[b].push([a, id]);
            return id;
        }
        const down = Array.from({length: rows - 1}, (_, r) => Array.from({length: cols}, (_, c) =>
            addEdge(square(r, c), square(r + 1, c), "upDown", r, c)));
        const right = Array.from({length: rows}, (_, r) => Array.from({length: cols - 1}, (_, c) =>
            addEdge(square(r, c), square(r, c + 1), "leftRight", r, c)));
        const fences = [], fencesByEdge = edges.map(() => []);
        for (const kind of ["horizontal", "vertical"]) {
            for (let r = 0; r < rows - 1; r++) {
                for (let c = 0; c < cols - 1; c++) {
                    const horizontal = kind === "horizontal";
                    const [a, b] = horizontal ? [down[r][c], down[r][c + 1]] : [right[r][c], right[r + 1][c]];
                    const fence = {kind, r, c, a, b, move: horizontal ? [null, [r, c], null] : [null, null, [r, c]]};
                    fences.push(fence);
                    fencesByEdge[a].push(fence);
                    fencesByEdge[b].push(fence);
                }
            }
        }
        const board = {area, square, edges, neighbors, fences, fencesByEdge};
        shapes.set(key, board);
        return board;
    }

    class Routes {
        constructor(game) {
            this.game = game;
            this.shape = shape(game.size, game.width);
            const {area, square, edges} = this.shape;
            this.turn = game.pawnIndexOfTurn;
            this.open = edges.map(({kind, row, col}) => game.openWays[kind][row][col]);
            this.squares = game.board.pawns.map(({position: {row, col}}) => square(row, col));
            this.goals = game.board.pawns.map(p => p.goals.map(([r, c]) => square(r, c)));
            this.queue = new Uint16Array(area);
            this.scratch = new Int16Array(area);
            this.maps = this.goals.map(goals => {
                const distances = new Int16Array(area);
                this.distances(goals, distances);
                return distances;
            });
            this.steps = this.maps.map((map, seat) => map[this.squares[seat]]);
            this.order = this.steps.map((_, seat) => seat).sort((a, b) =>
                this.steps[a] - this.steps[b] || turnOffset(a, this.turn) - turnOffset(b, this.turn));
            this.gains = new Map();
        }

        get paths() {
            return this.shortestPaths ??= this.maps.map((map, seat) => {
                const path = new Set();
                let at = this.squares[seat];
                while (map[at] > 0) {
                    const [next, edge] = this.shape.neighbors[at].find(([to, id]) => this.open[id] && map[to] === map[at] - 1);
                    path.add(edge);
                    at = next;
                }
                return path;
            });
        }

        distances(goals, distances, stop = -1, blockedA = -1, blockedB = -1) {
            distances.fill(-1);
            let end = 0;
            for (const goal of goals) {
                distances[goal] = 0;
                this.queue[end++] = goal;
            }
            for (let i = 0; i < end; i++) {
                const at = this.queue[i];
                if (at === stop) return distances[at];
                const adjacent = this.shape.neighbors[at];
                for (let j = 0; j < adjacent.length; j++) {
                    const [to, edge] = adjacent[j];
                    if (distances[to] >= 0 || !this.open[edge] || edge === blockedA || edge === blockedB) continue;
                    distances[to] = distances[at] + 1;
                    this.queue[end++] = to;
                }
            }
            return -1;
        }

        fenceGains(fence) {
            if (this.gains.has(fence)) return this.gains.get(fence);
            const {kind, r, c, a, b} = fence;
            if (!this.game.validNextWalls[kind][r][c]) return null;
            const gains = this.paths.map((path, seat) => {
                if (!path.has(a) && !path.has(b)) return 0;
                // An intact shortest path proves both legality and zero gain for that seat.
                const distance = this.distances(this.goals[seat], this.scratch, this.squares[seat], a, b);
                return distance < 0 ? -1 : distance - this.steps[seat];
            });
            const result = gains.includes(-1) ? null : gains;
            this.gains.set(fence, result);
            return result;
        }

        fencesAgainst(seats) {
            const candidates = new Set();
            for (const seat of seats) {
                for (const edge of this.paths[seat]) {
                    for (const fence of this.shape.fencesByEdge[edge]) candidates.add(fence);
                }
            }
            return candidates;
        }

        walks() {
            const map = this.maps[this.turn], legal = this.game.validNextPositions, moves = [];
            for (let r = 0; r < this.game.size; r++) {
                for (let c = 0; c < this.game.width; c++) {
                    if (legal[r][c]) moves.push({move: [[r, c], null, null], steps: map[this.shape.square(r, c)]});
                }
            }
            return moves.sort((a, b) => a.steps - b.steps);
        }
    }

    function ruleChoice(routes, walks, team, settings) {
        const {game, turn, order: [leader, second], steps} = routes;
        const walk = walks[0]?.move ?? null;
        const walls = game.pawnOfTurn.numberOfLeftWalls;
        if (!walk) return (walls > 0 && routes.shape.fences.find(fence => routes.fenceGains(fence))?.move) || pass;
        if (walks[0].steps === 0 || !walls) return walk;
        if (team?.includes(turn)) {
            const partners = routes.order.filter(seat => seat !== turn && team.includes(seat));
            const partner = partners[0];
            const rival = routes.order.find(seat => !team.includes(seat));
            const urgent = steps[rival] <= 2;
            if (!urgent && (walls === 1 || team.includes(leader) || routes.order[1] === partner)) return walk;
            let best = walk, bestScore = -Infinity;
            for (const fence of routes.fencesAgainst([rival])) {
                const gains = routes.fenceGains(fence);
                if (!gains || partners.some(seat => gains[seat] > 0) || gains[rival] < settings.teamDelay) continue;
                if (gains[turn] > 0 && routes.order.indexOf(turn) < routes.order.indexOf(partner)) continue;
                const score = gains[rival] - gains[turn];
                if (score > bestScore) {
                    best = fence.move;
                    bestScore = score;
                }
            }
            return best;
        }
        const urgent = steps[leader] <= 2;
        if (turn === leader || !urgent && (turn !== second || walls === 1)) {
            return walk;
        }
        let best = walk, delay = 1;
        for (const fence of routes.fencesAgainst([leader])) {
            const gains = routes.fenceGains(fence);
            if (gains && gains[turn] === 0 && gains[leader] > delay) {
                best = fence.move;
                delay = gains[leader];
            }
        }
        return best;
    }

    function rule(game, {team, weights} = {}) {
        if (game.winner || game.draw) return null;
        const routes = new Routes(game);
        return ruleChoice(routes, routes.walks(), team, {...defaults, ...(team && teamDefaults), ...weights});
    }

    function winChances(routes, settings) {
        if (routes.game.winner) return routes.steps.map((_, seat) => Number(seat === routes.game.winner.index));
        if (routes.game.draw) return routes.steps.map(() => 1 / SEATS);
        const pawns = routes.game.board.pawns;
        const effective = routes.steps.map((steps, seat) =>
            steps + turnOffset(seat, routes.turn) - settings.wallValue * pawns[seat].numberOfLeftWalls);
        const lead = Math.min(...effective);
        const walls = pawns.reduce((sum, pawn) => sum + pawn.numberOfLeftWalls, 0);
        const temperature = settings.temperature + settings.wallTemp * walls;
        const weights = effective.map(value => Math.exp(-(value - lead) / temperature));
        const sum = weights.reduce((total, weight) => total + weight, 0);
        return weights.map(weight => weight / sum);
    }

    function candidates(routes, walks, preferred, own, team, settings) {
        const {game, turn, order} = routes;
        const partners = team?.includes(turn) ? order.filter(seat => seat !== turn && team.includes(seat)) : [];
        const partner = partners[0];
        const rivals = order.filter(seat => seat !== turn && !partners.includes(seat));
        if (walks[0]?.steps === 0) return [walks[0].move];
        const choices = walks.map(({move, steps}) => ({move, priority: routes.steps[turn] - steps}));
        if (game.pawnOfTurn.numberOfLeftWalls > 0) {
            for (const fence of routes.fencesAgainst(own ? rivals : rivals.slice(0, 1))) {
                const gains = routes.fenceGains(fence);
                if (!gains || (partner === undefined ? gains[turn] > 1 : partners.some(seat => gains[seat] > 0))) continue;
                const delay = rivals.reduce((sum, seat, rank) => sum + gains[seat] / (1 + rank), 0);
                const ownCost = partner !== undefined && order.indexOf(partner) < order.indexOf(turn) ? 0.25 : 1;
                if (delay > 0) choices.push({move: fence.move,
                    priority: settings.fenceValue * delay - ownCost * gains[turn] - settings.fenceCost});
            }
        }
        choices.sort((a, b) => b.priority - a.priority);
        const others = choices.map(({move}) => move).filter(move => !sameMove(move, preferred));
        return [preferred, ...others].filter(Boolean).slice(0, own ? 12 : 4);
    }

    class Node {
        constructor(game) {
            this.game = game;
            this.visits = 0;
            this.total = [0, 0, 0, 0];
            this.children = [];
        }

        routes() {
            return this.position ??= new Routes(this.game);
        }

        select(rootSeat, team, settings, random) {
            const turn = this.game.pawnIndexOfTurn;
            const own = team ? team.includes(turn) : turn === rootSeat;
            const seats = own && team ? team : [turn];
            if (!this.moves) {
                const routes = this.routes(), walks = routes.walks();
                this.moves = candidates(routes, walks, ruleChoice(routes, walks, team, settings), own, team, settings);
            }
            if (this.moves.length === 0) return null;
            // The default opponent reply is the rule move. On noisy replies, explore the best alternatives
            // from the acting opponent's perspective.
            if (own) {
                const width = Math.min(this.moves.length, 2 + Math.floor(Math.sqrt(this.visits) / 2));
                return this.best(seats, 0, width, settings.exploration);
            }
            return this.moves.length === 1 || random() >= settings.noise ? 0
                : this.best(seats, 1, this.moves.length, settings.exploration);
        }

        best(seats, start, end, exploration) {
            let best = start, high = -Infinity;
            for (let i = start; i < end; i++) {
                const child = this.children[i];
                if (!child) return i;
                const wins = seats.reduce((sum, seat) => sum + child.total[seat], 0);
                const score = wins / child.visits + exploration * Math.sqrt(Math.log(this.visits + 1) / child.visits);
                if (score > high) {
                    best = i;
                    high = score;
                }
            }
            return best;
        }

        child(index) {
            if (!this.children[index]) {
                const game = Game.clone(this.game);
                if (!game.doMove(this.moves[index])) throw new Error("Four-player bot generated an illegal move");
                this.children[index] = new Node(game);
            }
            return this.children[index];
        }
    }

    // Leaf value: play a few rule moves ahead (fences included), then score the race.
    function evaluate(node, team, settings) {
        let routes = node.routes();
        if (!settings.rollout || node.game.winner || node.game.draw) return winChances(routes, settings);
        const game = Game.clone(node.game);
        for (let ply = 0; ply < settings.rollout; ply++) {
            const move = ruleChoice(routes, routes.walks(), team, settings);
            if (!move || !game.doMove(move)) break;
            if (game.winner || game.draw) break;
            routes = new Routes(game);
        }
        return winChances(game.winner || game.draw ? {game, steps: routes.steps} : routes, settings);
    }

    function search(game, {iterations = Infinity, ms = 950, random = Math.random, team, weights} = {}) {
        const settings = {...defaults, ...(team && teamDefaults), ...weights};
        const root = new Node(game), seat = game.pawnIndexOfTurn, routes = root.routes();
        const chances = winChances(routes, settings);
        if (game.winner || game.draw) return {move: null, chances, iterations: 0};
        const walks = routes.walks();
        if (walks[0]?.steps === 0) {
            return {move: walks[0].move, chances: chances.map((_, i) => Number(i === seat)), iterations: 0};
        }
        const deadline = performance.now() + ms;
        let count = 0;
        for (; count < iterations && performance.now() < deadline; count++) {
            let node = root;
            const line = [root];
            while (!node.game.winner && !node.game.draw) {
                const index = node.select(seat, team, settings, random);
                if (index === null) break;
                node = node.child(index);
                line.push(node);
                if (node.visits === 0) break;
            }
            const value = node.value ??= evaluate(node, team, settings);
            for (const visited of line) {
                visited.visits++;
                for (let i = 0; i < SEATS; i++) visited.total[i] += value[i];
            }
        }
        let best = null, bestIndex = 0;
        for (const [i, child] of root.children.entries()) {
            if (child && (!best || child.visits > best.visits)) {
                best = child;
                bestIndex = i;
            }
        }
        return {move: best ? root.moves[bestIndex] : ruleChoice(routes, walks, team, settings),
            chances: best ? best.total.map(total => total / best.visits) : chances, iterations: count};
    }

    function legalMoves(game) {
        if (game.winner || game.draw) return [];
        const routes = new Routes(game);
        const moves = routes.walks().map(({move}) => move);
        if (game.pawnOfTurn.numberOfLeftWalls > 0) {
            for (const fence of routes.shape.fences) {
                if (routes.fenceGains(fence)) moves.push(fence.move);
            }
        }
        return moves.length ? moves : [pass];
    }

    function estimate(game) {
        return winChances(new Routes(game), defaults);
    }

    return {rule, search, legalMoves, estimate};
})();

if (typeof module !== "undefined" && module.exports) module.exports = FourBot;
