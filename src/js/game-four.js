"use strict";

const FourPlayerGame = (() => {
    const SIDES = ["bottom", "left", "top", "right"];
    const STEPS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

    const grid = (rows, cols, value) => Array.from({length: rows}, () => Array(cols).fill(value));
    const copy = grids => Object.fromEntries(Object.entries(grids).map(([key, rows]) =>
        [key, rows.map(row => row.slice())]));

    return class FourPlayerGame {
        constructor(type = "local-four", {fourBots, map} = {}) {
            this.type = type;
            this.fourBots = FourPlayerGame.botSeats(fourBots);
            const size = this.size = map?.size ?? 9;
            const width = this.width = map?.width ?? size;
            const rows = size - 1, cols = width - 1;
            this.engineCompatible = false;
            this.barriers = [];
            this.mapFences = [];
            this.turn = 0;
            this.passes = 0;
            this.winner = null;
            this.openWays = {upDown: grid(rows, width, true), leftRight: grid(size, cols, true)};
            this.validNextWalls = {horizontal: grid(rows, cols, true), vertical: grid(rows, cols, true)};
            this.board = {pawns: [], walls: {horizontal: grid(rows, cols, false), vertical: grid(rows, cols, false)}};

            const inside = pos => Array.isArray(pos) && pos.length === 2 &&
                pos.every((n, i) => Number.isInteger(n) && n >= 0 && n < (i ? width : size));
            const blocked = grid(size, width, false);
            for (const pos of map?.barriers ?? []) {
                if (!inside(pos)) throw new Error("map: a barrier is off the board");
                const [r, c] = pos;
                if (blocked[r][c]) throw new Error("map: duplicate barrier");
                blocked[r][c] = true;
                this.barriers.push(pos.slice());
                for (const edgeRow of [r - 1, r]) {
                    if (this.openWays.upDown[edgeRow]) this.openWays.upDown[edgeRow][c] = false;
                }
                for (const edgeCol of [c - 1, c]) {
                    if (edgeCol >= 0 && edgeCol < cols) this.openWays.leftRight[r][edgeCol] = false;
                }
                if (map.barrierFences !== false) continue;
                for (const rr of [r - 1, r]) for (const cc of [c - 1, c]) {
                    if (!this.validNextWalls.horizontal[rr]?.[cc]) continue;
                    this.validNextWalls.horizontal[rr][cc] = this.validNextWalls.vertical[rr][cc] = false;
                }
            }

            const names = ["White", "Green", "Black", "Blue"], taken = new Set();
            const defaults = FourPlayerGame.edgeSeats(size, width);
            this.board.pawns = SIDES.map((side, index) => {
                const start = map?.[side] ?? defaults[side].start;
                const goals = map?.goals?.[side] ?? (type === "local-hill" ?
                    [[Math.floor(size / 2), Math.floor(width / 2)]] : defaults[side].goals);
                if (!inside(start)) throw new Error("map: a start square is off the board");
                const [row, col] = start;
                if (blocked[row][col]) throw new Error(`map: ${names[index]}'s start is on a barrier`);
                if (taken.has(row * width + col)) throw new Error("map: pawns start on the same square");
                taken.add(row * width + col);
                if (!goals.length) throw new Error(`map: ${names[index]} needs a goal square`);
                const seen = new Set();
                for (const goal of goals) {
                    if (!inside(goal)) throw new Error("map: a goal square is off the board");
                    const [r, c] = goal, key = r * width + c;
                    if (blocked[r][c]) throw new Error(`map: ${names[index]}'s goal is on a barrier`);
                    if (r === row && c === col) throw new Error(`map: ${names[index]} starts on its own goal`);
                    if (seen.has(key)) throw new Error("map: duplicate goal square");
                    seen.add(key);
                }
                return {index, position: {row, col}, numberOfLeftWalls: map?.walls?.[side] ?? 5,
                    isHumanPlayer: !this.fourBots?.seats.includes(index), goals: goals.map(goal => goal.slice())};
            });

            for (const fence of map?.fences ?? []) {
                const [type, row, col] = fence;
                const kind = type === "h" ? "horizontal" : type === "v" ? "vertical" : null;
                if (!kind || !inside([row, col]) || row >= rows || col >= cols) throw new Error("map: a fence is off the board");
                if (map.barrierFences === false &&
                    (blocked[row][col] || blocked[row + 1][col] || blocked[row][col + 1] || blocked[row + 1][col + 1])) {
                    throw new Error("map: a fence touches a barrier");
                }
                if (!this.validNextWalls[kind][row][col]) throw new Error("map: a fence overlaps or crosses another");
                this._closeFence(type === "h", row, col);
                this.mapFences.push(fence.slice());
            }
            if (map) for (const pawn of this.board.pawns) {
                if (!this._hasPath(pawn)) throw new Error(`map: ${names[pawn.index]} has no path to its goal`);
            }
        }

        static get sides() { return SIDES; }

        static edgeSeats(size, width = size) {
            const row = Math.floor(size / 2), col = Math.floor(width / 2);
            const across = r => Array.from({length: width}, (_, c) => [r, c]);
            const down = c => Array.from({length: size}, (_, r) => [r, c]);
            return {
                bottom: {start: [size - 1, col], goals: across(0)},
                left: {start: [row, 0], goals: down(width - 1)},
                top: {start: [0, col], goals: across(size - 1)},
                right: {start: [row, width - 1], goals: down(0)}
            };
        }

        static botSeats(config) {
            if (!Array.isArray(config?.seats) || config.seats.length === 0 ||
                new Set(config.seats).size !== config.seats.length ||
                !config.seats.every(seat => Number.isInteger(seat) && seat >= 0 && seat < SIDES.length) ||
                !["easy", "hard"].includes(config.level)) return null;
            return {seats: config.seats.slice(), level: config.level};
        }

        static clone(game) {
            const clone = Object.assign(Object.create(this.prototype), game);
            clone.board = {
                pawns: game.board.pawns.map(pawn => ({...pawn, position: {...pawn.position}})),
                walls: copy(game.board.walls)
            };
            clone.openWays = copy(game.openWays);
            clone.validNextWalls = copy(game.validNextWalls);
            clone.winner = game.winner ? clone.board.pawns[game.winner.index] : null;
            return clone;
        }

        get draw() { return this.passes === SIDES.length; }
        get pawnIndexOfTurn() { return this.turn % SIDES.length; }
        get pawnOfTurn() { return this.board.pawns[this.pawnIndexOfTurn]; }

        _isOpen(row, col, dr, dc) {
            return dr ? this.openWays.upDown[row + Math.min(dr, 0)]?.[col]
                : this.openWays.leftRight[row][col + Math.min(dc, 0)];
        }

        get validNextPositions() {
            const valid = grid(this.size, this.width, false);
            if (this.winner || this.draw) return valid;
            const {row, col} = this.pawnOfTurn.position;
            const occupied = (r, c) => this.board.pawns.some(p => p.position.row === r && p.position.col === c);
            for (const [dr, dc] of STEPS) {
                if (!this._isOpen(row, col, dr, dc)) continue;
                const r = row + dr, c = col + dc;
                if (!occupied(r, c)) {
                    valid[r][c] = true;
                } else if (this._isOpen(r, c, dr, dc) && !occupied(r + dr, c + dc)) {
                    valid[r + dr][c + dc] = true;
                } else {
                    // An edge, a fence or a second pawn behind the adjacent pawn allows a step to either side.
                    for (const sign of [-1, 1]) {
                        const sideRow = dc * sign, sideCol = dr * sign;
                        if (this._isOpen(r, c, sideRow, sideCol) && !occupied(r + sideRow, c + sideCol)) {
                            valid[r + sideRow][c + sideCol] = true;
                        }
                    }
                }
            }
            return valid;
        }

        _hasPath(pawn, markEdge) {
            const {row, col} = pawn.position;
            const visited = grid(this.size, this.width, false), queue = [[row, col]];
            const parents = markEdge ? [] : null;
            const goals = new Set(pawn.goals.map(([r, c]) => r * this.width + c));
            visited[row][col] = true;
            for (let i = 0; i < queue.length; i++) {
                const [r, c] = queue[i];
                if (goals.has(r * this.width + c)) {
                    if (markEdge) for (let j = i; j > 0; j = parents[j - 1]) {
                        markEdge(queue[j], queue[parents[j - 1]]);
                    }
                    return true;
                }
                for (const [dr, dc] of STEPS) {
                    if (!this._isOpen(r, c, dr, dc) || visited[r + dr][c + dc]) continue;
                    visited[r + dr][c + dc] = true;
                    queue.push([r + dr, c + dc]);
                    parents?.push(i);
                }
            }
            return false;
        }

        _fenceEdges(horizontal, row, col) {
            return horizontal ? [this.openWays.upDown[row], col, this.openWays.upDown[row], col + 1]
                : [this.openWays.leftRight[row], col, this.openWays.leftRight[row + 1], col];
        }

        _fenceLeavesPaths(horizontal, row, col, affected = 0b1111) {
            const kind = horizontal ? "horizontal" : "vertical";
            if (this.winner || this.draw || !this.validNextWalls[kind][row]?.[col] || this.pawnOfTurn.numberOfLeftWalls <= 0) return false;
            const [a, i, b, j] = this._fenceEdges(horizontal, row, col), oldA = a[i], oldB = b[j];
            a[i] = b[j] = false;
            const valid = this.board.pawns.every(pawn => !(affected & (1 << pawn.index)) || this._hasPath(pawn));
            a[i] = oldA;
            b[j] = oldB;
            return valid;
        }

        testIfExistPathsToGoalLinesAfterPlaceHorizontalWall(row, col) {
            return this._fenceLeavesPaths(true, row, col);
        }

        testIfExistPathsToGoalLinesAfterPlaceVerticalWall(row, col) {
            return this._fenceLeavesPaths(false, row, col);
        }

        get legalFenceTargets() {
            const rows = this.size - 1, cols = this.width - 1;
            const legal = {horizontal: grid(rows, cols, false), vertical: grid(rows, cols, false)};
            if (this.winner || this.draw || this.pawnOfTurn.numberOfLeftWalls <= 0) return legal;
            const horizontal = grid(rows, cols, 0), vertical = grid(rows, cols, 0);
            // A fence can only invalidate a pawn's known path if it closes one of that path's edges.
            for (const pawn of this.board.pawns) {
                const bit = 1 << pawn.index;
                this._hasPath(pawn, ([r, c], [rr, cc]) => {
                    if (r !== rr) {
                        const row = horizontal[Math.min(r, rr)];
                        if (c < cols) row[c] |= bit;
                        if (c > 0) row[c - 1] |= bit;
                    } else {
                        const col = Math.min(c, cc);
                        if (r < rows) vertical[r][col] |= bit;
                        if (r > 0) vertical[r - 1][col] |= bit;
                    }
                });
            }
            for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
                legal.horizontal[r][c] = this.validNextWalls.horizontal[r][c] &&
                    (!horizontal[r][c] || this._fenceLeavesPaths(true, r, c, horizontal[r][c]));
                legal.vertical[r][c] = this.validNextWalls.vertical[r][c] &&
                    (!vertical[r][c] || this._fenceLeavesPaths(false, r, c, vertical[r][c]));
            }
            return legal;
        }

        _closeFence(horizontal, row, col) {
            const [a, i, b, j] = this._fenceEdges(horizontal, row, col);
            a[i] = b[j] = false;
            const kind = horizontal ? "horizontal" : "vertical";
            this.board.walls[kind][row][col] = true;
            this.validNextWalls.horizontal[row][col] = this.validNextWalls.vertical[row][col] = false;
            for (const offset of [-1, 1]) {
                const r = row + (horizontal ? 0 : offset), c = col + (horizontal ? offset : 0);
                if (this.validNextWalls[kind][r]?.[c]) this.validNextWalls[kind][r][c] = false;
            }
        }

        _placeFence(horizontal, row, col) {
            if (!this._fenceLeavesPaths(horizontal, row, col)) return false;
            this._closeFence(horizontal, row, col);
            if (this.pawnOfTurn.numberOfLeftWalls !== 100) this.pawnOfTurn.numberOfLeftWalls--;
            return true;
        }

        get mustPass() {
            if (this.winner || this.draw || this.validNextPositions.some(row => row.some(Boolean))) return false;
            if (!this.pawnOfTurn.numberOfLeftWalls) return true;
            return ![true, false].some(horizontal => {
                const kind = horizontal ? "horizontal" : "vertical";
                return this.validNextWalls[kind].some((row, r) =>
                    row.some((valid, c) => valid && this._fenceLeavesPaths(horizontal, r, c)));
            });
        }

        doMove([pawn, horizontal, vertical]) {
            const actions = [pawn, horizontal, vertical].filter(Boolean).length;
            if (this.winner || this.draw || actions > 1) return false;
            if (actions === 0) {
                if (pawn !== null || horizontal !== null || vertical !== null || !this.mustPass) return false;
            } else if (pawn) {
                const [row, col] = pawn;
                if (!this.validNextPositions[row]?.[col]) return false;
                const mover = this.pawnOfTurn;
                mover.position = {row, col};
                if (mover.goals.some(([r, c]) => r === row && c === col)) this.winner = mover;
            } else if (!this._placeFence(!!horizontal, ...(horizontal || vertical))) {
                return false;
            }
            // A full round of passes leaves the board and fence stocks unchanged.
            this.passes = actions ? 0 : this.passes + 1;
            this.turn++;
            return true;
        }
    };
})();

if (typeof module !== "undefined" && module.exports) module.exports = FourPlayerGame;
