"use strict";

const FourPlayerGame = (() => {
    const LAST = 8, MIDDLE = 4;
    const STARTS = [[LAST, MIDDLE], [MIDDLE, 0], [0, MIDDLE], [MIDDLE, LAST]];
    const STEPS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    const EDGE_GOALS = STARTS.map(([row, col], i) => Array.from({length: LAST + 1}, (_, n) =>
        i % 2 === 0 ? [LAST - row, n] : [n, LAST - col]));
    const CENTER_GOAL = [[MIDDLE, MIDDLE]];
    const grid = (rows, cols, value) => Array.from({length: rows}, () => Array(cols).fill(value));
    const copy = grids => Object.fromEntries(Object.entries(grids).map(([key, rows]) =>
        [key, rows.map(row => row.slice())]));

    return class FourPlayerGame {
        constructor(type = "local-four", {fourBots} = {}) {
            this.type = type;
            this.fourBots = FourPlayerGame.botSeats(fourBots);
            this.size = this.width = LAST + 1;
            this.engineCompatible = false;
            this.barriers = [];
            this.mapFences = [];
            this.turn = 0;
            this.winner = null;
            this.board = {
                pawns: STARTS.map(([row, col], index) => ({
                    index, position: {row, col}, numberOfLeftWalls: 5, isHumanPlayer: !this.fourBots?.seats.includes(index),
                    goals: type === "local-hill" ? CENTER_GOAL : EDGE_GOALS[index]
                })),
                walls: {horizontal: grid(LAST, LAST, false), vertical: grid(LAST, LAST, false)}
            };
            this.openWays = {upDown: grid(LAST, this.width, true), leftRight: grid(this.size, LAST, true)};
            this.validNextWalls = {horizontal: grid(LAST, LAST, true), vertical: grid(LAST, LAST, true)};
        }

        static botSeats(config) {
            if (!Array.isArray(config?.seats) || config.seats.length !== 2 ||
                new Set(config.seats).size !== 2 ||
                !config.seats.every(seat => Number.isInteger(seat) && seat >= 0 && seat < STARTS.length) ||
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

        get pawnIndexOfTurn() { return this.turn % STARTS.length; }
        get pawnOfTurn() { return this.board.pawns[this.pawnIndexOfTurn]; }

        _isOpen(row, col, dr, dc) {
            return dr ? this.openWays.upDown[row + Math.min(dr, 0)]?.[col]
                : this.openWays.leftRight[row][col + Math.min(dc, 0)];
        }

        get validNextPositions() {
            const valid = grid(this.size, this.width, false);
            if (this.winner) return valid;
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

        _hasPath(pawn) {
            const {row, col} = pawn.position;
            const visited = grid(this.size, this.width, false), queue = [[row, col]];
            const goals = new Set(pawn.goals.map(([r, c]) => r * this.width + c));
            visited[row][col] = true;
            for (let i = 0; i < queue.length; i++) {
                const [r, c] = queue[i];
                if (goals.has(r * this.width + c)) return true;
                for (const [dr, dc] of STEPS) {
                    if (!this._isOpen(r, c, dr, dc) || visited[r + dr][c + dc]) continue;
                    visited[r + dr][c + dc] = true;
                    queue.push([r + dr, c + dc]);
                }
            }
            return false;
        }

        _setFenceEdges(horizontal, row, col, open) {
            if (horizontal) this.openWays.upDown[row][col] = this.openWays.upDown[row][col + 1] = open;
            else this.openWays.leftRight[row][col] = this.openWays.leftRight[row + 1][col] = open;
        }

        _fenceLeavesPaths(horizontal, row, col) {
            const kind = horizontal ? "horizontal" : "vertical";
            if (this.winner || !this.validNextWalls[kind][row]?.[col] || this.pawnOfTurn.numberOfLeftWalls <= 0) return false;
            this._setFenceEdges(horizontal, row, col, false);
            const valid = this.board.pawns.every(pawn => this._hasPath(pawn));
            this._setFenceEdges(horizontal, row, col, true);
            return valid;
        }

        testIfExistPathsToGoalLinesAfterPlaceHorizontalWall(row, col) {
            return this._fenceLeavesPaths(true, row, col);
        }

        testIfExistPathsToGoalLinesAfterPlaceVerticalWall(row, col) {
            return this._fenceLeavesPaths(false, row, col);
        }

        _placeFence(horizontal, row, col) {
            if (!this._fenceLeavesPaths(horizontal, row, col)) return false;
            this._setFenceEdges(horizontal, row, col, false);
            const kind = horizontal ? "horizontal" : "vertical";
            this.board.walls[kind][row][col] = true;
            this.validNextWalls.horizontal[row][col] = this.validNextWalls.vertical[row][col] = false;
            for (const offset of [-1, 1]) {
                const r = row + (horizontal ? 0 : offset), c = col + (horizontal ? offset : 0);
                if (this.validNextWalls[kind][r]?.[c]) this.validNextWalls[kind][r][c] = false;
            }
            this.pawnOfTurn.numberOfLeftWalls--;
            return true;
        }

        get mustPass() {
            if (this.winner || this.validNextPositions.some(row => row.some(Boolean))) return false;
            if (!this.pawnOfTurn.numberOfLeftWalls) return true;
            return ![true, false].some(horizontal => {
                const kind = horizontal ? "horizontal" : "vertical";
                return this.validNextWalls[kind].some((row, r) =>
                    row.some((valid, c) => valid && this._fenceLeavesPaths(horizontal, r, c)));
            });
        }

        doMove([pawn, horizontal, vertical]) {
            const actions = [pawn, horizontal, vertical].filter(Boolean).length;
            if (this.winner || actions > 1) return false;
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
            this.turn++;
            return true;
        }
    };
})();

if (typeof module !== "undefined" && module.exports) module.exports = FourPlayerGame;
