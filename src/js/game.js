"use strict";

/*
* game.js
*
* Model part in the MVC pattern.
*/

/*    
*          PawnPosition: represents position of pawn
*              col
*          0 1 2 3 ... 8
*        0
*        1
*  row   2
*        3
*       ...
*        8
* 
*
*          Walls (Horizontal/Vertical): represents position of walls
*              col
*          0 1 2 3 ... 7
*        0
*        1
*  row   2
*        3
*       ...
*        7
*
*
*          OpenWays UpDown: represents whether open(true) or blocked(false) between up down adjecent pawn positions.
*              col
*          0 1 2 3 ... 7 8
*        0
*        1
*  row   2
*        3
*       ...
*        7
*
*
*          OpenWays LeftRight: represents whether open(true) or blocked(false) between left right adjecent pawn positions.
*              col
*          0 1 2 3 ... 7
*        0
*        1
*  row   2
*        3
*       ...
*        7
*        8
*
*  Follow the notation above.
*/

// pawnMoveTuple: represent pawn move
const MOVE_UP = [-1, 0];
const MOVE_DOWN = [1, 0];
const MOVE_LEFT = [0, -1];
const MOVE_RIGHT = [0, 1];

function create2DArrayInitializedTo(numOfRow, numOfCol, initialValue) {
    const arr2D = [];
    for (let i = 0; i < numOfRow; i++) {
        let row = [];
        for (let j = 0; j < numOfCol; j++) {
            row.push(initialValue);
        }
        arr2D.push(row);
    }
    return arr2D;
}

function set2DArrayEveryElementToValue(arr2D, value) {
    for (let i = 0; i < arr2D.length; i++) {
        for (let j = 0; j < arr2D[0].length; j++) {
            arr2D[i][j] = value;
        }
    }
}

function create2DArrayClonedFrom(arr2D) {
    const arr2DCloned = [];
    for (let i = 0; i < arr2D.length; i++) {
        arr2DCloned.push([...arr2D[i]]);
    }
    return arr2DCloned;
}

// dimension of arr2DA and arr2DB should be the same.
function logicalAndBetween2DArray(arr2DA, arr2DB) {
    const arr2D = [];
    for (let i = 0; i < arr2DA.length; i++) {
        let row = [];
        for (let j = 0; j < arr2DA[0].length; j++) {
            row.push(arr2DA[i][j] && arr2DB[i][j]);
        }
        arr2D.push(row);
    }
    return arr2D;
}


/*
* Represents a pawn's position on board
*/
class PawnPosition {
    constructor(row, col) {
        this.row = row;
        this.col = col;
    }

    equals(otherPosition) {
        return this.row === otherPosition.row && this.col === otherPosition.col;
    }

    // "new" indicates that it returns new PawnPosition instance.
    newAddMove(pawnMoveTuple) {
        return new PawnPosition(this.row + pawnMoveTuple[0], this.col + pawnMoveTuple[1]);
    }
}


/*
* Represents a pawn
*/
class Pawn {
    constructor(index, isHumanSide, isHumanPlayer, forClone = false, walls = 10, size = 9, width = size) {
        this.index = null;
        this.isHumanSide = null;
        this.isHumanPlayer = null;
        this.position = null;
        this.goalRow = null;
        this.goals = null;
        this.goalGrid = null;
        this.numberOfLeftWalls = null;
        if (!forClone) {
            // index === 0 represents a light-colored pawn (which moves first).
            // index === 1 represents a dark-colored pawn.
            this.index = index;
            this.isHumanPlayer = isHumanPlayer;
            if (isHumanSide === true) {
                this.isHumanSide = true;
                this.position = new PawnPosition(size - 1, Math.floor(width / 2));
                this.goalRow = 0;
            } else {
                this.isHumanSide = false;
                this.position = new PawnPosition(0, Math.floor(width / 2));
                this.goalRow = size - 1;
            }
            this.numberOfLeftWalls = walls;
        }
    }

    isGoal(row, col) {
        return this.goalGrid ? this.goalGrid[row][col] : row === this.goalRow;
    }
}


/*
* Represents a Board
*/
class Board {
    // fences: starting fences {human, bot} for odds games (2026-12-03); 10 each when left out.
    constructor(isHumanPlayerFirst, forClone = false, fences = null, size = 9, width = size) {
        this.pawns = null;
        this.walls = null;
        if (!forClone) {
            // this.pawns[0] represents a light-colored pawn (which moves first).
            // this.pawns[1] represents a dark-colored pawn.
            const h = fences ? fences.human : 10, b = fences ? fences.bot : 10;
            if (isHumanPlayerFirst === true) {
                this.pawns = [new Pawn(0, true, true, false, h, size, width), new Pawn(1, false, false, false, b, size, width)];
            } else {
                this.pawns = [new Pawn(0, false, false, false, b, size, width), new Pawn(1, true, true, false, h, size, width)];
            }
            // Each orientation has (size - 1) rows and (width - 1) columns of fence slots.
            this.walls = {horizontal: create2DArrayInitializedTo(size - 1, width - 1, false), vertical: create2DArrayInitializedTo(size - 1, width - 1, false)};
        }
    }
}


/*
* Represents a Quoridor game and the rule
*/
class Game {
    // map (2026-12-03): {fences: [["h"|"v", row, col], ...], bottom: [row, col], top: [row, col]} or null for the
    // standard board. Its fences are permanent and belong to nobody. You always play from the bottom.
    constructor(isHumanPlayerFirst, forClone = false, fences = null, map = null, headStart = 0, options = {}) {
        const size = map?.size ?? 9, width = map?.width ?? size;
        if (!Number.isInteger(size) || size < 5 || size > 19) throw new Error("map: size must be 5 to 19");
        if (!Number.isInteger(width) || width < 5 || width > 19) throw new Error("map: width must be 5 to 19");
        this.size = size;
        this.width = width;
        this.type = options.type ?? "bot";
        this.flipEachTurn = this.type === "local-two" && !!options.flipEachTurn;
        this.barriers = [];
        this.mapFences = [];
        this.engineCompatible = Game.supportsMap(map);
        this.board = null;
        this.winner = null;
        this._turn = null;
        this.extraMoves = [0, 0];
        this.validNextWalls = null;
        this._probableNextWalls = null;
        this._probableValidNextWalls = null;
        this._probableValidNextWallsUpdated = null;
        this.openWays = null;
        this._validNextPositions = null;
        this._validNextPositionsUpdated = null;
        if (!forClone) {
            const defaultWalls = Math.min(20, Math.round(10 * (Math.max(size, width) - 1) / 8));
            const starting = fences || {human: map?.walls?.bottom ?? defaultWalls, bot: map?.walls?.top ?? defaultWalls};
            // A fence consumes its anchor in both orientations. Giving an unlimited seat every anchor
            // keeps the referee and the search engines in sync without ever making stock the constraint.
            const stock = count => count === 100 ? Math.max(100, (size - 1) * (width - 1)) : count;
            this.board = new Board(isHumanPlayerFirst, false,
                {human: stock(starting.human), bot: stock(starting.bot)}, size, width);
            if (this.type === "local-two") this.board.pawns.forEach(pawn => pawn.isHumanPlayer = true);
            this.winner = null;
            this._turn = 0;

            // horizontal, vertical: each is a (size - 1) by (width - 1) array; true indicates valid location, false indicates not valid wall location.
            // this should be only updated each time placing a wall 
            this.validNextWalls = {horizontal: create2DArrayInitializedTo(size - 1, width - 1, true), vertical: create2DArrayInitializedTo(size - 1, width - 1, true)};

            // probable next probable walls: it's for expansion phase of Monte Carlo Tree Search.
            this._probableNextWalls = {horizontal: create2DArrayInitializedTo(size - 1, width - 1, false), vertical: create2DArrayInitializedTo(size - 1, width - 1, false)};
            this._probableValidNextWalls = null;
            this._probableValidNextWallsUpdated = false;

            // whether ways to adjacency is blocked (not open) or not blocked (open) by a wall
            // this should be only updated each time placing a wall
            this.openWays = {upDown: create2DArrayInitializedTo(size - 1, width, true), leftRight: create2DArrayInitializedTo(size, width - 1, true)};

            this._validNextPositions = create2DArrayInitializedTo(this.size, this.width, false);
            this._validNextPositionsUpdated = false;
            if (map) this._applyMap(map);
            if (Number.isInteger(headStart) && headStart !== 0 && Math.abs(headStart) <= 4) this._applyHeadStart(headStart);
        }
    }

    get turn() {
        return this._turn;
    }

    set turn(newTurn) {
        this._turn = newTurn;
        this._validNextPositionsUpdated = false;
        this._probableValidNextWallsUpdated = false;
    }

    get pawn0() {
        return this.board.pawns[0];
    }

    get pawn1() {
        return this.board.pawns[1];
    }

    get pawnIndexOfTurn() {
        return this.turn % 2;
    }

    get pawnIndexOfNotTurn() {
        return (this.turn + 1) % 2;
    }

    get pawnOfTurn() {
        return this.board.pawns[this.pawnIndexOfTurn];
    }

    get pawnOfNotTurn() {
        return this.board.pawns[this.pawnIndexOfNotTurn];
    }

    // heuristic:
    // In expansion phase,
    // do not consider all possible wall positions,
    // only consider probable next walls.
    // This heuristic decreases the branching factor.
    //
    // Probable next walls are
    // 1. near pawns (to disturb opponent or support myself)
    // 2. near already placed walls
    // 3. leftest side, rightest side horizontal walls
    get probableValidNextWalls() {
        if (this._probableValidNextWallsUpdated) {
            return this._probableValidNextWalls;
        }
        this._probableValidNextWallsUpdated = true;
        
        // near already placed walls
        const _probableValidNextWalls = {
            horizontal: create2DArrayClonedFrom(this._probableNextWalls.horizontal),
            vertical: create2DArrayClonedFrom(this._probableNextWalls.vertical)
        }

        // leftmost and rightmost horizontal walls
        // after several turns
        if (this.turn >= 6) {
            for (let i = 0; i < this.size - 1; i++) {
                _probableValidNextWalls.horizontal[i][0] = true;
                _probableValidNextWalls.horizontal[i][this.width - 2] = true;
            }
        }
        
        // near pawns
        // place walls to diturb opponent or support myself
        // only after several turns
        if (this.turn >= 3) {
            // disturb opponent
            Game.setWallsBesidePawn(_probableValidNextWalls, this.pawnOfNotTurn);
        }
        if (this.turn >= 6
            || indicesOfValueIn2DArray(this.board.walls.horizontal, true).length > 0
            || indicesOfValueIn2DArray(this.board.walls.vertical, true).length > 0) {
            // support myself    
            Game.setWallsBesidePawn(_probableValidNextWalls, this.pawnOfTurn);
        }
        _probableValidNextWalls.horizontal = logicalAndBetween2DArray(_probableValidNextWalls.horizontal, this.validNextWalls.horizontal);
        _probableValidNextWalls.vertical = logicalAndBetween2DArray(_probableValidNextWalls.vertical, this.validNextWalls.vertical);
        this._probableValidNextWalls = _probableValidNextWalls;
        return _probableValidNextWalls;
    }

    get validNextPositions() {
        if (this._validNextPositionsUpdated === true) {
            return this._validNextPositions;
        }
        this._validNextPositionsUpdated = true;

        set2DArrayEveryElementToValue(this._validNextPositions, false);
        
        this._set_validNextPositionsToward(MOVE_UP, MOVE_LEFT, MOVE_RIGHT);
        this._set_validNextPositionsToward(MOVE_DOWN, MOVE_LEFT, MOVE_RIGHT);
       
        this._set_validNextPositionsToward(MOVE_LEFT, MOVE_UP, MOVE_DOWN);
        this._set_validNextPositionsToward(MOVE_RIGHT, MOVE_UP, MOVE_DOWN);
        
        return this._validNextPositions;
    }

    // check and set this._validNextPostions toward mainMove.
    // subMoves are needed for jumping case.
    _set_validNextPositionsToward(mainMove, subMove1, subMove2) {
        if (this.isValidNextMoveNotConsideringOtherPawn(this.pawnOfTurn.position, mainMove)) {
            // mainMovePosition: the pawn's position after main move
            let mainMovePosition = this.pawnOfTurn.position.newAddMove(mainMove);
            // if the other pawn is on the position after main move (e.g. up)
            if (mainMovePosition.equals(this.pawnOfNotTurn.position)) {
                // check for jumping toward main move (e.g. up) direction
                if (this.isValidNextMoveNotConsideringOtherPawn(mainMovePosition, mainMove)) {
                    // mainMainMovePosition: the pawn's position after two main move
                    let mainMainMovePosition = mainMovePosition.newAddMove(mainMove);
                    this._validNextPositions[mainMainMovePosition.row][mainMainMovePosition.col] = true;
                } else {
                    // check for jumping toward sub move 1 (e.g. left) direction
                    if (this.isValidNextMoveNotConsideringOtherPawn(mainMovePosition, subMove1)) {
                        // mainSub1MovePosition: the pawn's position after (main move + sub move 1)
                        let mainSub1MovePosition = mainMovePosition.newAddMove(subMove1);
                        this._validNextPositions[mainSub1MovePosition.row][mainSub1MovePosition.col] = true;
                    }
                    // check for jumping toward sub move 2 (e.g. right) direction
                    if (this.isValidNextMoveNotConsideringOtherPawn(mainMovePosition, subMove2)) {
                        // mainSub2MovePosition: the pawn's position after (main move + sub move 2)
                        let mainSub2MovePosition = mainMovePosition.newAddMove(subMove2);
                        this._validNextPositions[mainSub2MovePosition.row][mainSub2MovePosition.col] = true;
                    }
                }
            } else {
                this._validNextPositions[mainMovePosition.row][mainMovePosition.col] = true;
            }
        }
    }

    // this method checks if the pawnMoveTuple of the pawn of this turn is valid against walls on the board and the board size.
    // this method do not check the validity against the other pawn's position. 
    isValidNextMoveNotConsideringOtherPawn(currentPosition, pawnMoveTuple) {
        return this.isOpenWay(currentPosition.row, currentPosition.col, pawnMoveTuple);
    }

    isOpenWay(currentRow, currentCol, pawnMoveTuple) {
        if (pawnMoveTuple[0] === -1 && pawnMoveTuple[1] === 0)  {   // up
            return (currentRow > 0 && this.openWays.upDown[currentRow - 1][currentCol]);
        } else if (pawnMoveTuple[0] === 1 && pawnMoveTuple[1] === 0) {  //down
            return (currentRow < this.size - 1 && this.openWays.upDown[currentRow][currentCol]);
        } else if (pawnMoveTuple[0] === 0 && pawnMoveTuple[1] === -1) {  // left
            return (currentCol > 0 && this.openWays.leftRight[currentRow][currentCol - 1]);
        } else if (pawnMoveTuple[0] === 0 && pawnMoveTuple[1] === 1) {  // right
            return (currentCol < this.width - 1 && this.openWays.leftRight[currentRow][currentCol]);
        } else {
            throw "pawnMoveTuple should be one of [1, 0], [-1, 0], [0, 1], [0, -1]"
        }
    }

    movePawn(row, col, needCheck = false) {
        if (needCheck && this.validNextPositions[row]?.[col] !== true) {
            return false;
        }
        this.pawnOfTurn.position.row = row;
        this.pawnOfTurn.position.col = col;
        if (this.pawnOfTurn.isGoal(row, col)) {
            this.winner = this.pawnOfTurn;
        }
        this._nextTurn();
        return true;
    }

    testIfAdjecentToOtherWallForHorizontalWallLeft(row, col) {
        if (col >= 1) {
            if (this.board.walls.vertical[row][col-1]) {
                return true;
            }
            if (row >= 1) {
                if (this.board.walls.vertical[row-1][col-1]) {
                    return true;
                }
            }
            if (row <= this.size - 3) {
                if (this.board.walls.vertical[row+1][col-1]) {
                    return true;
                }
            }
            if (col >= 2) {
                if (this.board.walls.horizontal[row][col-2]) {
                    return true;
                }
            }
        }
        return false;
    }

    testIfAdjecentToOtherWallForHorizontalWallRight(row, col) {
        if (col <= this.width - 3) {
            if (this.board.walls.vertical[row][col+1]) {
                return true;
            }
            if (row >= 1) {
                if (this.board.walls.vertical[row-1][col+1]) {
                    return true;
                }
            }
            if (row <= this.size - 3) {
                if (this.board.walls.vertical[row+1][col+1]) {
                    return true;
                }
            }
            if (col <= this.width - 4) {
                if (this.board.walls.horizontal[row][col+2]) {
                    return true;
                }
            }
        }
        return false;
    }

    testIfAdjecentToOtherWallForHorizontalWallMiddle(row, col) {
        if (row >= 1) {
            if (this.board.walls.vertical[row-1][col]) {
                return true;
            }
        }
        if (row <= this.size - 3) {
            if (this.board.walls.vertical[row+1][col]) {
                return true;
            }
        }
        return false;
    }

    testIfConnectedOnTwoPointsForHorizontalWall(row, col) {
        // if left side is connected with border of board or other wall
        const left = (col === 0 || this.testIfAdjecentToOtherWallForHorizontalWallLeft(row, col));
        // if right side is connected with border of board or other wall
        const right = (col === this.width - 2 || this.testIfAdjecentToOtherWallForHorizontalWallRight(row, col));
        const middle = this.testIfAdjecentToOtherWallForHorizontalWallMiddle(row, col);
        return (left && right) || (right && middle) || (middle && left);
    }

    testIfAdjecentToOtherWallForVerticalWallTop(row, col) {
        if (row >= 1) {
            if (this.board.walls.horizontal[row-1][col]) {
                return true;
            }
            if (col >= 1) {
                if (this.board.walls.horizontal[row-1][col-1]) {
                    return true;
                }
            }
            if (col <= this.width - 3) {
                if (this.board.walls.horizontal[row-1][col+1]) {
                    return true;
                }
            }
            if (row >= 2) {
                if (this.board.walls.vertical[row-2][col]) {
                    return true;
                }
            }
        }
        return false;
    }

    testIfAdjecentToOtherWallForVerticalWallBottom(row, col) {
        if (row <= this.size - 3) {
            if (this.board.walls.horizontal[row+1][col]) {
                return true;
            }
            if (col >= 1) {
                if (this.board.walls.horizontal[row+1][col-1]) {
                    return true;
                }
            }
            if (col <= this.width - 3) {
                if (this.board.walls.horizontal[row+1][col+1]) {
                    return true;
                }
            }
            if (row <= this.size - 4) {
                if (this.board.walls.vertical[row+2][col]) {
                    return true;
                }
            }
        }
        return false;
    }

    testIfAdjecentToOtherWallForVerticalWallMiddle(row, col) {
        if (col >= 1) {
            if (this.board.walls.horizontal[row][col-1]) {
                return true;
            }
        }
        if (col <= this.width - 3) {
            if (this.board.walls.horizontal[row][col+1]) {
                return true;
            }
        }
        return false;
    }

    testIfConnectedOnTwoPointsForVerticalWall(row, col) {
        // if top side is connected with border of board or other wall
        const top = (row === 0) || this.testIfAdjecentToOtherWallForVerticalWallTop(row, col);
        // if bottom side is connected with border of board or other wall
        const bottom = (row === this.size - 2) || this.testIfAdjecentToOtherWallForVerticalWallBottom(row, col);
        const middle = this.testIfAdjecentToOtherWallForVerticalWallMiddle(row, col);
        return (top && bottom) || (bottom && middle) || (middle && top);
    }

    testIfExistPathsToGoalLinesAfterPlaceHorizontalWall(row, col) {
        if (!this.validNextWalls.horizontal[row]?.[col]) return false;
        // wall which does not connected on two points do not block path.
        if (!this.barriers.length && !this.testIfConnectedOnTwoPointsForHorizontalWall(row, col)) {
            return true;
        }
        // Put back what was there: a barrier beside the fence already closes one of these edges.
        const ways = this.openWays.upDown[row], was = [ways[col], ways[col + 1]];
        ways[col] = ways[col + 1] = false;
        const result = this._existPathsToGoalLines();
        [ways[col], ways[col + 1]] = was;
        return result
    }

    testIfExistPathsToGoalLinesAfterPlaceVerticalWall(row, col) {
        if (!this.validNextWalls.vertical[row]?.[col]) return false;
        // wall which does not connected on two points do not block path.
        if (!this.barriers.length && !this.testIfConnectedOnTwoPointsForVerticalWall(row, col)) {
            return true;
        }
        const ways = this.openWays.leftRight, was = [ways[row][col], ways[row + 1][col]];
        ways[row][col] = ways[row + 1][col] = false;
        const result = this._existPathsToGoalLines();
        [ways[row][col], ways[row + 1][col]] = was;
        return result
    }

    isPossibleNextMove(move) {
        const movePawnTo = move[0];
        const placeHorizontalWallAt = move[1];
        const placeVerticalWallAt = move[2];
        if (movePawnTo) {
            return this.validNextPositions[movePawnTo[0]]?.[movePawnTo[1]] === true;
        } else if (placeHorizontalWallAt) {
            return this.testIfExistPathsToGoalLinesAfterPlaceHorizontalWall(placeHorizontalWallAt[0], placeHorizontalWallAt[1]);
        } else if (placeVerticalWallAt) {
            return this.testIfExistPathsToGoalLinesAfterPlaceVerticalWall(placeVerticalWallAt[0], placeVerticalWallAt[1]);
        }
    }

    adjustProbableValidNextWallForAfterPlaceHorizontalWall(row, col) {
        if (row >= 1) {
            this._probableNextWalls.vertical[row-1][col] = true;
        }
        if (row <= this.size - 3) {
            this._probableNextWalls.vertical[row+1][col] = true;
        }
        if (col >= 1) {
            this._probableNextWalls.vertical[row][col-1] = true;
            if (row >= 1) {
                this._probableNextWalls.vertical[row-1][col-1] = true;
            }
            if (row <= this.size - 3) {
                this._probableNextWalls.vertical[row+1][col-1] = true;
            }
            if (col >= 2) {
                this._probableNextWalls.horizontal[row][col-2] = true;
                this._probableNextWalls.vertical[row][col-2] = true;
                if (col >= 3) {
                    this._probableNextWalls.horizontal[row][col-3] = true;
                }
            }
        }
        if (col <= this.width - 3) {
            this._probableNextWalls.vertical[row][col+1] = true;
            if (row >= 1) {
                this._probableNextWalls.vertical[row-1][col+1] = true;
            }
            if (row <= this.size - 3) {
                this._probableNextWalls.vertical[row+1][col+1] = true;
            }
            if (col <= this.width - 4) {
                this._probableNextWalls.horizontal[row][col+2] = true;
                this._probableNextWalls.vertical[row][col+2] = true;
                if (col <= this.width - 5) {
                    this._probableNextWalls.horizontal[row][col+3] = true;
                }
            }
        }
    }

    adjustProbableValidNextWallForAfterPlaceVerticalWall(row, col) {
        if (col >= 1) {
            this._probableNextWalls.horizontal[row][col-1] = true;
        }
        if (col <= this.width - 3) {
            this._probableNextWalls.horizontal[row][col+1] = true;
        }
        if (row >= 1) {
            this._probableNextWalls.horizontal[row-1][col] = true;
            if (col >= 1) {
                this._probableNextWalls.horizontal[row-1][col-1] = true;
            }
            if (col <= this.width - 3) {
                this._probableNextWalls.horizontal[row-1][col+1] = true;
            }
            if (row >= 2) {
                this._probableNextWalls.vertical[row-2][col] = true;
                this._probableNextWalls.horizontal[row-2][col] = true;
                if (row >= 3) {
                    this._probableNextWalls.vertical[row-3][col] = true;
                }
            }
        }
        if (row <= this.size - 3) {
            this._probableNextWalls.horizontal[row+1][col] = true;
            if (col >= 1) {
                this._probableNextWalls.horizontal[row+1][col-1] = true;
            }
            if (col <= this.width - 3) {
                this._probableNextWalls.horizontal[row+1][col+1] = true;
            }
            if (row <= this.size - 4) {
                this._probableNextWalls.vertical[row+2][col] = true;
                this._probableNextWalls.horizontal[row+2][col] = true;
                if (row <= this.size - 5) {
                    this._probableNextWalls.vertical[row+3][col] = true;
                }
            }
        }
    }

    placeHorizontalWall(row, col, needCheck = false) {
        if (needCheck && (this.pawnOfTurn.numberOfLeftWalls <= 0 || !this.testIfExistPathsToGoalLinesAfterPlaceHorizontalWall(row, col))) {
            return false;
        }
        this.openWays.upDown[row][col] = false;
        this.openWays.upDown[row][col + 1] = false;
        this.validNextWalls.vertical[row][col] = false;
        this.validNextWalls.horizontal[row][col] = false;
        if (col > 0) {
            this.validNextWalls.horizontal[row][col - 1] = false;
        }
        if (col < this.width - 2) {
            this.validNextWalls.horizontal[row][col + 1] = false;
        }
        this.board.walls.horizontal[row][col] = true;
        
        this.adjustProbableValidNextWallForAfterPlaceHorizontalWall(row, col);
        this.pawnOfTurn.numberOfLeftWalls--;
        this._nextTurn();
        return true;
    }

    placeVerticalWall(row, col, needCheck = false) {
        if (needCheck && (this.pawnOfTurn.numberOfLeftWalls <= 0 || !this.testIfExistPathsToGoalLinesAfterPlaceVerticalWall(row, col))) {
            return false;
        }
        this.openWays.leftRight[row][col] = false;
        this.openWays.leftRight[row+1][col] = false;
        this.validNextWalls.horizontal[row][col] = false;
        this.validNextWalls.vertical[row][col] = false;
        if (row > 0) {
            this.validNextWalls.vertical[row-1][col] = false;
        }
        if (row < this.size - 2) {
            this.validNextWalls.vertical[row+1][col] = false;
        }
        this.board.walls.vertical[row][col] = true;
        
        this.adjustProbableValidNextWallForAfterPlaceVerticalWall(row, col);
        this.pawnOfTurn.numberOfLeftWalls--;
        this._nextTurn();
        return true;
    }

    static isGoalRow(goals, width, row) {
        return goals.length === width && new Set(goals.map(([, c]) => c)).size === width
            && goals.every(([r, c]) => r === row && Number.isInteger(c) && c >= 0 && c < width);
    }

    static supportsMap(map) {
        const rows = map?.size ?? 9, cols = map?.width ?? rows;
        return Number.isInteger(rows) && rows >= 5 && rows <= 19 &&
            Number.isInteger(cols) && cols >= 5 && cols <= 19;
    }

    // Barriers close every edge into their square, including the landing edge of a straight jump.
    // Fences may run along barriers (his call, 2026-12-03: "it feels more intuitive"), unless the map sets
    // barrierFences: false, then a fence needs four open squares. Fences cannot cross or overlap, and must leave
    // each pawn a path to any of its goals. Each side needs a goal. Its start must be open, distinct and outside its own goals.
    _applyMap(map) {
        const {size, width} = this, lastRow = size - 1, lastCol = width - 1;
        const inside = pos => Array.isArray(pos) && pos.length === 2 &&
            pos.every((x, i) => Number.isInteger(x) && x >= 0 && x < (i === 0 ? size : width));
        const blocked = create2DArrayInitializedTo(size, width, false);
        if (map.barriers !== undefined && !Array.isArray(map.barriers)) throw new Error("map: invalid barriers");
        for (const pos of map.barriers || []) {
            if (!inside(pos)) throw new Error("map: a barrier is off the board");
            const [r, c] = pos;
            if (blocked[r][c]) throw new Error("map: duplicate barrier");
            blocked[r][c] = true;
            this.barriers.push([r, c]);
            if (r > 0) this.openWays.upDown[r - 1][c] = false;
            if (r < lastRow) this.openWays.upDown[r][c] = false;
            if (c > 0) this.openWays.leftRight[r][c - 1] = false;
            if (c < lastCol) this.openWays.leftRight[r][c] = false;
            if (map.barrierFences !== false) continue;
            for (let i = Math.max(0, r - 1); i <= Math.min(r, lastRow - 1); i++) {
                for (let j = Math.max(0, c - 1); j <= Math.min(c, lastCol - 1); j++) {
                    this.validNextWalls.horizontal[i][j] = false;
                    this.validNextWalls.vertical[i][j] = false;
                }
            }
        }

        for (const pawn of this.board.pawns) {
            const side = pawn.isHumanSide ? "bottom" : "top";
            if (map.goals !== undefined) {
                const goals = map.goals?.[side];
                if (!Array.isArray(goals) || !goals.length) throw new Error("map: each side needs a goal square");
                const goalGrid = create2DArrayInitializedTo(size, width, false);
                for (const goal of goals) {
                    if (!inside(goal)) throw new Error("map: a goal square is off the board");
                    const [r, c] = goal;
                    if (blocked[r][c]) throw new Error("map: a goal square is on a barrier");
                    if (goalGrid[r][c]) throw new Error("map: duplicate goal square");
                    goalGrid[r][c] = true;
                }
                if (!Game.isGoalRow(goals, width, pawn.goalRow)) {
                    pawn.goals = goals.map(pos => [...pos]);
                    pawn.goalGrid = goalGrid;
                }
            } else if (blocked[pawn.goalRow].some(Boolean)) {
                throw new Error("map: a goal square is on a barrier");
            }
            const start = map[side];
            if (!inside(start)) throw new Error("map: a start square is off the board");
            const [r, c] = start;
            if (blocked[r][c]) throw new Error("map: a start square is on a barrier");
            if (pawn.isGoal(r, c)) {
                throw new Error("map: a start square is on its own " + (pawn.goals ? "goal square" : "goal row"));
            }
            pawn.position = new PawnPosition(r, c);
        }
        if (this.pawn0.position.equals(this.pawn1.position)) throw new Error("map: both pawns start on the same square");

        const left = this.board.pawns.map(p => p.numberOfLeftWalls);
        if (map.fences !== undefined && !Array.isArray(map.fences)) throw new Error("map: invalid fences");
        for (const fence of map.fences || []) {
            if (!Array.isArray(fence) || fence.length !== 3) throw new Error("map: invalid fence");
            const [t, r, c] = fence;
            const free = t === "h" ? this.validNextWalls.horizontal : t === "v" ? this.validNextWalls.vertical : null;
            if (!free || !inside([r, c]) || r === lastRow || c === lastCol) {
                throw new Error("map: a fence is off the board");
            }
            if (map.barrierFences === false &&
                (blocked[r][c] || blocked[r + 1][c] || blocked[r][c + 1] || blocked[r + 1][c + 1])) {
                throw new Error("map: a fence touches a barrier");
            }
            if (!free[r][c]) throw new Error("map: a fence overlaps or crosses another");
            this.mapFences.push([t, r, c]);
            if (t === "h") this.placeHorizontalWall(r, c); else this.placeVerticalWall(r, c);
        }
        this.board.pawns.forEach((p, i) => { p.numberOfLeftWalls = left[i]; });
        this.turn = 0;
        if (!this._existPathsToGoalLines()) throw new Error("map: a pawn has no path to its goal");
    }

    // A head start is extra moves in a row at the start, any moves, fences too (his ask, 2026-12-03: "like play
    // moves or build fences too", it matters on custom maps). Positive is the human's, negative the bot's.
    // extraMoves[i] is what pawn i has left; a move that uses one skips the other side's turn.
    _applyHeadStart(headStart) {
        const pawn = this.pawn0.isHumanSide === (headStart > 0) ? this.pawn0 : this.pawn1;
        this.extraMoves[pawn === this.pawn0 ? 0 : 1] = Math.abs(headStart);
    }

    _nextTurn() {
        const i = this.pawnIndexOfTurn;
        if (this.extraMoves[i] > 0 && this.winner === null) {
            this.extraMoves[i]--;
            this.turn += 2;
        } else {
            this.turn++;
        }
    }

    // Steps the loser still needed when the game ended, or null while it goes on. It uses the referee's own search,
    // so barriers and custom goal squares count, and maps show the margin too (his ask, 2026-12-03).
    winMargin() {
        if (this.winner === null) return null;
        const pawn = this.board.pawns[1 - this.winner.index], {row, col} = pawn.position;
        const d = this.distancesToGoal(pawn)[row][col];
        return Number.isFinite(d) ? d : null;
    }

    // Search from all goals to find the shortest distance from any open square.
    distancesToGoal(pawn) {
        const goals = pawn.goals ?? Array.from({length: this.width}, (_, c) => [pawn.goalRow, c]);
        const dist = create2DArrayInitializedTo(this.size, this.width, Infinity);
        const steps = [MOVE_UP, MOVE_RIGHT, MOVE_DOWN, MOVE_LEFT];
        const queue = [...goals];
        for (const [r, c] of goals) dist[r][c] = 0;
        for (let i = 0; i < queue.length; i++) {
            const [r, c] = queue[i];
            for (const step of steps) {
                const nr = r + step[0], nc = c + step[1];
                if (this.isOpenWay(r, c, step) && dist[nr][nc] === Infinity) {
                    dist[nr][nc] = dist[r][c] + 1;
                    queue.push([nr, nc]);
                }
            }
        }
        return dist;
    }

    // only one argument must be provided by 2-element array.
    // other two arguments must be null.
    doMove(move, needCheck = false) {
        if (this.winner !== null) {
            if (needCheck) return false;
            console.log("error: doMove after already terminal......") // for debug
        }
        const movePawnTo = move[0];
        const placeHorizontalWallAt = move[1];
        const placeVerticalWallAt = move[2];
        if (movePawnTo) {
            return this.movePawn(movePawnTo[0], movePawnTo[1], needCheck);
        } else if (placeHorizontalWallAt) {
            return this.placeHorizontalWall(placeHorizontalWallAt[0], placeHorizontalWallAt[1], needCheck);
        } else if (placeVerticalWallAt) {
            return this.placeVerticalWall(placeVerticalWallAt[0], placeVerticalWallAt[1], needCheck);
        }
    }

    _existPathsToGoalLines() {
        return (this._existPathToGoalLineFor(this.pawnOfTurn) && this._existPathToGoalLineFor(this.pawnOfNotTurn))
    }
    
    _existPathToGoalLineFor(pawn) {
        const visited = create2DArrayInitializedTo(this.size, this.width, false);
        const ways = [MOVE_UP, MOVE_LEFT, MOVE_RIGHT, MOVE_DOWN];
        const visit = (row, col) => {
            if (pawn.isGoal(row, col)) return true;
            visited[row][col] = true;
            for (const way of ways) {
                const r = row + way[0], c = col + way[1];
                if (this.isOpenWay(row, col, way) && !visited[r][c] && visit(r, c)) return true;
            }
            return false;
        };
        return visit(pawn.position.row, pawn.position.col);
    }

    static setWallsBesidePawn(wall2DArrays, pawn) {       
        const lastRow = wall2DArrays.horizontal.length - 1;
        const lastCol = wall2DArrays.horizontal[0].length - 1;
        const row = pawn.position.row;
        const col = pawn.position.col;
        if (row >= 1) {
            if (col >= 1) {
                wall2DArrays.horizontal[row-1][col-1] = true;
                wall2DArrays.vertical[row-1][col-1] = true;
                if (col >= 2) {
                    wall2DArrays.horizontal[row-1][col-2] = true;
                }
            }
            if (col <= lastCol) {
                wall2DArrays.horizontal[row-1][col] = true;
                wall2DArrays.vertical[row-1][col] = true;
                if (col < lastCol) {
                    wall2DArrays.horizontal[row-1][col+1] = true;
                }
            }
            if (row >= 2) {
                if (col >= 1) { 
                    wall2DArrays.vertical[row-2][col-1] = true;
                }
                if (col <= lastCol) {
                    wall2DArrays.vertical[row-2][col] = true;
                }
            }
        }
        if (row <= lastRow) {
            if (col >= 1) {
                wall2DArrays.horizontal[row][col-1] = true;
                wall2DArrays.vertical[row][col-1] = true;
                if (col >= 2) {
                    wall2DArrays.horizontal[row][col-2] = true;
                }
            }
            if (col <= lastCol) {
                wall2DArrays.horizontal[row][col] = true;
                wall2DArrays.vertical[row][col] = true;
                if (col < lastCol) {
                    wall2DArrays.horizontal[row][col+1] = true;
                }
            }
            if (row < lastRow) {
                if (col >= 1) { 
                    wall2DArrays.vertical[row+1][col-1] = true;
                }
                if (col <= lastCol) {
                    wall2DArrays.vertical[row+1][col] = true;
                }
            }
        }
    }
}
