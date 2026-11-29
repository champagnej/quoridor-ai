const test = require("node:test");
const assert = require("node:assert/strict");
const { loadOriginal } = require("../harness/load-original.js");
const { Game } = loadOriginal();

const directions = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const wallTypes = [["horizontal", 1], ["vertical", 2]];
const pawnMove = (row, col) => [[row, col], null, null];
const horizontalWall = (row, col) => [null, [row, col], null];
const verticalWall = (row, col) => [null, null, [row, col]];

function setPawn(game, index, row, col) {
  Object.assign(game.board.pawns[index].position, { row, col });
  game._validNextPositionsUpdated = false;
}

function trueCells(grid) {
  const cells = [];
  for (let row = 0; row < grid.length; row++) {
    for (let col = 0; col < grid[row].length; col++) {
      if (grid[row][col] === true) cells.push([row, col]);
    }
  }
  return cells;
}

function legalWallMoves(game) {
  const moves = [];
  for (const [orientation, index] of wallTypes) {
    for (const cell of trueCells(game.validNextWalls[orientation])) {
      const move = [null, null, null];
      move[index] = cell;
      if (game.isPossibleNextMove(move)) moves.push(move);
    }
  }
  return moves;
}

function adjacentPawns(row = 4) {
  const game = new Game(true);
  setPawn(game, 0, row, 4);
  setPawn(game, 1, row - 1, 4);
  return game;
}

test("opening positions, goals, legal moves, and wall slots", () => {
  // Pawn 0 opens with three steps and both wall orientations are available everywhere.
  const game = new Game(true);
  assert.equal(game.turn, 0);
  assert.equal(game.pawnOfTurn, game.board.pawns[0]);
  for (const [index, row, goalRow] of [[0, 8, 0], [1, 0, 8]]) {
    const pawn = game.board.pawns[index];
    assert.equal(pawn.position.row, row);
    assert.equal(pawn.position.col, 4);
    assert.equal(pawn.goalRow, goalRow);
    assert.equal(pawn.numberOfLeftWalls, 10);
  }
  assert.deepEqual(trueCells(game.validNextPositions), [[7, 4], [8, 3], [8, 5]]);
  const walls = legalWallMoves(game);
  assert.equal(walls.filter((move) => move[1]).length, 64);
  assert.equal(walls.filter((move) => move[2]).length, 64);
});

test("an adjacent pawn can be jumped straight ahead", () => {
  // An open landing square lets the mover jump over the occupied square.
  const game = adjacentPawns();
  assert.equal(game.validNextPositions[3][4], false);
  assert.equal(game.validNextPositions[2][4], true);
  assert.equal(game.doMove(pawnMove(2, 4), true), true);
  assert.equal(game.board.pawns[0].position.row, 2);
  assert.equal(game.board.pawns[0].position.col, 4);
});

test("a wall behind the adjacent pawn allows both diagonals", () => {
  // If a wall blocks the straight landing, either open side of the pawn is legal.
  const game = adjacentPawns();
  assert.equal(game.doMove(horizontalWall(2, 4), true), true);
  game.turn = 0;
  assert.deepEqual(trueCells(game.validNextPositions), [[3, 3], [3, 5], [4, 3], [4, 5], [5, 4]]);
});

test("the board edge behind the adjacent pawn allows both diagonals", () => {
  // A straight landing beyond the board also opens both diagonal jumps.
  const game = adjacentPawns(1);
  assert.deepEqual(trueCells(game.validNextPositions), [[0, 3], [0, 5], [1, 3], [1, 5], [2, 4]]);
});

test("an open straight jump rules out diagonal jumps", () => {
  // Diagonal jumps are unavailable when the straight landing is open.
  const game = adjacentPawns();
  assert.deepEqual(trueCells(game.validNextPositions), [[2, 4], [4, 3], [4, 5], [5, 4]]);
});

test("a wall beside the adjacent pawn blocks only that diagonal", () => {
  // With the straight landing blocked, each diagonal needs its own open edge.
  const game = adjacentPawns();
  assert.equal(game.doMove(horizontalWall(2, 4), true), true);
  assert.equal(game.doMove(verticalWall(3, 3), true), true);
  assert.deepEqual(trueCells(game.validNextPositions), [[3, 5], [4, 5], [5, 4]]);
});

test("both segments of each wall block ordinary steps in both directions", () => {
  // Horizontal walls block up/down and vertical walls block left/right.
  const cases = [
    [horizontalWall(3, 3), [[3, 3, 4, 3], [3, 4, 4, 4], [4, 3, 3, 3], [4, 4, 3, 4]]],
    [verticalWall(3, 3), [[3, 3, 3, 4], [4, 3, 4, 4], [3, 4, 3, 3], [4, 4, 4, 3]]],
  ];
  for (const [wall, crossings] of cases) {
    const game = new Game(true);
    assert.equal(game.doMove(wall, true), true);
    game.turn = 0;
    for (const [row, col, blockedRow, blockedCol] of crossings) {
      setPawn(game, 0, row, col);
      assert.equal(game.validNextPositions[blockedRow][blockedCol], false,
        `wall ${JSON.stringify(wall)} blocks (${row}, ${col}) to (${blockedRow}, ${blockedCol})`);
      assert.equal(trueCells(game.validNextPositions).length, 3);
    }
  }
});

test("wall slots reject duplicates, half-overlaps, and crossings", () => {
  // The geometric mask excludes overlaps and crossings while allowing walls to meet end to end.
  const cases = [
    ["horizontal", horizontalWall(3, 3), [horizontalWall(3, 2), horizontalWall(3, 4), verticalWall(3, 3)],
      horizontalWall(3, 5)],
    ["vertical", verticalWall(3, 3), [verticalWall(2, 3), verticalWall(4, 3), horizontalWall(3, 3)],
      verticalWall(5, 3)],
  ];
  for (const [orientation, wall, conflicts, neighbor] of cases) {
    const game = new Game(true);
    assert.equal(game.doMove(wall, true), true);
    for (const conflict of [wall, ...conflicts]) {
      const conflictOrientation = conflict[1] ? "horizontal" : "vertical";
      const [row, col] = conflict[1] ?? conflict[2];
      assert.equal(game.validNextWalls[conflictOrientation][row][col], false, JSON.stringify(conflict));
    }
    assert.equal(game.isPossibleNextMove(wall), true); // Upstream checks paths separately from overlaps.
    const [row, col] = neighbor[1] ?? neighbor[2];
    assert.equal(game.validNextWalls[orientation][row][col], true);
    assert.equal(game.isPossibleNextMove(neighbor), true);
  }
});

test("a wall may leave a one-cell exit but cannot seal either pawn", () => {
  // Closing a corner box is illegal regardless of whose pawn is inside.
  for (const [boxedPawn, pawnRow, sideRow, exitRow] of [[0, 8, 7, 6], [1, 0, 0, 1]]) {
    const game = new Game(true);
    setPawn(game, boxedPawn, pawnRow, 0);
    assert.equal(game.doMove(verticalWall(sideRow, 1), true), true);
    game.turn = 0;

    const seal = horizontalWall(exitRow, 0);
    assert.equal(game.validNextWalls.horizontal[exitRow][0], true);
    assert.equal(game.isPossibleNextMove(seal), false, `sealing pawn ${boxedPawn}`);
    assert.equal(game.doMove(seal, true), false);
    assert.equal(game.turn, 0);

    const leaveGap = horizontalWall(exitRow, 1);
    assert.equal(game.validNextWalls.horizontal[exitRow][1], true);
    assert.equal(game.isPossibleNextMove(leaveGap), true);
    assert.equal(game.doMove(leaveGap, true), true);
  }
});

test("all move types advance the turn, walls cost one, and the goal row wins", () => {
  // Each accepted move advances play and only the player placing a wall spends one.
  const game = new Game(true);
  const [pawn0, pawn1] = game.board.pawns;
  setPawn(game, 1, 7, 4);
  const moves = [
    [horizontalWall(2, 2), [9, 10]],
    [verticalWall(5, 5), [9, 9]],
    [pawnMove(8, 3), [9, 9]],
    [pawnMove(8, 4), [9, 9]],
  ];
  for (const [index, [move, wallCounts]] of moves.entries()) {
    assert.equal(game.winner, null);
    assert.equal(game.pawnOfTurn, index % 2 === 0 ? pawn0 : pawn1);
    assert.equal(game.doMove(move, true), true);
    assert.equal(game.turn, index + 1);
    assert.deepEqual([pawn0.numberOfLeftWalls, pawn1.numberOfLeftWalls], wallCounts);
  }
  assert.equal(game.winner, pawn1);
});

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let bits = Math.imul(seed ^ (seed >>> 15), seed | 1);
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
    return ((bits ^ (bits >>> 14)) >>> 0) / 0x100000000;
  };
}

function hasPathToGoal({ horizontal, vertical }, { position, goalRow }) {
  // Derive edges from wall placements without using Game's connectivity or move methods.
  const queue = [[position.row, position.col]];
  const visited = new Uint8Array(81);
  visited[position.row * 9 + position.col] = 1;
  for (let head = 0; head < queue.length; head++) {
    const [row, col] = queue[head];
    if (row === goalRow) return true;
    for (const [dr, dc] of directions) {
      const nextRow = row + dr;
      const nextCol = col + dc;
      if (nextRow < 0 || nextRow > 8 || nextCol < 0 || nextCol > 8) continue;
      const cell = nextRow * 9 + nextCol;
      if (visited[cell]) continue;

      const wallRow = Math.min(row, nextRow);
      const wallCol = Math.min(col, nextCol);
      const blocked = dr === 0
        ? vertical[wallRow]?.[wallCol] || vertical[wallRow - 1]?.[wallCol]
        : horizontal[wallRow]?.[wallCol] || horizontal[wallRow]?.[wallCol - 1];
      if (blocked) continue;

      visited[cell] = 1;
      queue.push([nextRow, nextCol]);
    }
  }
  return false;
}

test("300 seeded games preserve both goal paths and separate pawn positions", () => {
  // Every legal move preserves reachability and leaves the pawns on distinct squares.
  const seed = 0x51a7e;
  const random = mulberry32(seed);
  for (let trial = 1; trial <= 300; trial++) {
    const game = new Game(true);
    const [pawn0, pawn1] = game.board.pawns;
    for (let ply = 1; ply <= 300 && game.winner === null; ply++) {
      const moves = trueCells(game.validNextPositions).map(([row, col]) => pawnMove(row, col));
      if (game.pawnOfTurn.numberOfLeftWalls > 0) moves.push(...legalWallMoves(game));
      const context = `seed ${seed}, game ${trial}, ply ${ply}`;
      assert.ok(moves.length > 0, `no legal moves at ${context}`);
      const move = moves[Math.floor(random() * moves.length)];
      assert.equal(game.doMove(move, true), true, `${context}, move ${JSON.stringify(move)}`);
      assert.ok(pawn0.position.row !== pawn1.position.row || pawn0.position.col !== pawn1.position.col,
        `pawns share a cell after ${context}`);
      assert.ok(hasPathToGoal(game.board.walls, pawn0), `pawn 0 lost its path after ${context}`);
      assert.ok(hasPathToGoal(game.board.walls, pawn1), `pawn 1 lost its path after ${context}`);
    }
  }
});
