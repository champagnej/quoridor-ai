"use strict";

/*
* bot.js: the new Quoridor bot. Monte Carlo tree search on the fast engine (engine.js).
*
* Differences from the original ai.js:
* 1. Speed: positions live in bitboards and typed arrays, the MCTS tree lives in a flat
*    struct-of-arrays node pool (zero per-node object allocations), and shortest-path
*    distance maps are lazily cached per wall layout or computed via targeted bitboard BFS.
* 2. Truncated rollouts: instead of playing every rollout to the end of the game,
*    play a few plies with the original rollout policy, then score the position by
*    the shortest-path race (distance difference, whose turn it is, walls left).
* 3. A time budget instead of a fixed rollout count.
* It keeps the original's move-generation heuristics ("probable" walls, and only
* shortest-path pawn moves plus path-blocking walls once the opponent is out of walls).
*/
(function (root) {

const Q = root.QEngine || (typeof require === "function" ? require("./engine.js") : null);
const E = root.QEndgame || (typeof require === "function" ? require("./endgame.js") : null);
const W = root.QWaiting || (typeof require === "function" ? require("./waiting.js") : null);
const {
    State, UP, DOWN, LEFT, RIGHT, H0, V0,
    popcnt32,
    BESIDE_H_LO, BESIDE_H_HI, BESIDE_V_LO, BESIDE_V_HI,
    EDGE_DOWN_H_LO, EDGE_DOWN_H_HI, EDGE_RIGHT_V_LO, EDGE_RIGHT_V_HI,
} = Q;

const DEFAULTS = {
    timeMs: 450,          // search time per move
    maxIters: Infinity,   // or a fixed iteration count (for deterministic tests)
    net: null,            // a QNet.Net (neteval.js) to score leaves with, or null for the race evaluation
    netMix: 1,            // weight of the net when blended with the race evaluation
    scoreWeight: 0,       // weight of the finish margin in search
    scoreScale: 4,        // steps per unit of the centered score sigmoid
    scoreWallWeight: null, // steps a spare fence adds to the score margin: null = wallWeight, or 0 once clearly behind
    scoreLostBelow: 0.03, // ...clearly behind = the bot's own win chance on its last move was below this
    delayBelow: 0.03,     // use the delay tie-break when this search puts our chances below 3%
    noPassFences: 1,      // other sizes: never play a fence that changes no route and no fence threat (preferProgress)
    passTol: 0.05,        // ...only when the replacement scores within this of the fence (Infinity = always, as before 0.17.50)
    noEmptyWallsBelow: 0, // below this win chance, a fence that adds nothing to the opponent's path gives way (0: off)
    noEmptyWallsBelowGeneric: 0.05, // the same on other sizes and goals (his ask, 2026-12-04: lost, it padded his margin)
    c: 0.2,               // UCT constant inside the sqrt, as in the original
    rolloutPlies: 2,      // play out near-term jumps before estimating the race
    evalScale: 0.55,      // logistic slope on the race margin (in steps)
    wallWeight: 1.8,      // steps one spare wall is worth
    tempo: 0.5,           // the player to move is half a step ahead
    raceScale: 2.5,       // slope once nobody has walls (the race is nearly decided)
    wallSet: "union",     // probable walls plus walls cutting an opposing shortest path
    pruneWalls: true,     // keep path fences and setups on large generic boards
    policy: 2,            // exploration strength for detour-weighted move priors (0 = plain UCT)
    rootUct: 1,           // other sizes: plain UCT at the root, so a quiet setup fence with a tiny prior still gets looked at
    priorMix: 0,          // other sizes: share of each move's prior spread evenly over all moves (0 = priors as computed)
    backupCut: 0,         // other sizes: prior credit, in steps, for a fence that cuts the other side's backup route
    backupDepth: 2,       // ...only in nodes this many plies below the search root (0 = root only)
    blockKeep: 1,         // boards over 81 cells: also search fences beside each side's route after its worst single block
    blockParry: 1,        // boards over 81 cells, or both sides over 20 fences: prior credit per step a fence takes off the
                          // other side's best single block against the mover (Fable 5.2, 2026-12-05; 0 = off)
    blockParryMin: 4,     // ...only when that block nets at least this many steps
    blockParryVisits: 5,  // ...given once a node has this many visits
    histK: 4,             // same gate: weight, in visits, of the fence history in selection (0 = off)
    regionK: 0.5,         // same gate (in the leaf): weight of the region balance, his forced-walk idea (0 = off; docs/sealing-territory.md)
    regionRate: 0.35,     // ...steps the other side can still force per square of region beyond the route
    sealK: 1,             // same gate (in the leaf): steps per fence of difference in seal cost (0 = off). With regionK 0.5: 16/26 vs 0.17.50
    bigMinCells: 300,     // 18x18 and 19x19 (0.17.63, his 19x19 games qm9c and o6fm):
    bigRegionK: 1,        // ...regionK there. At 0.5 it read 65% at o6fm move 88 while losing (12% at 1), and he said "it thought i was down when i was pretty clearly winning"
    sealMinCut: 0.1,      // ...a seal corridor must leave out this share of the region to count (o6fm: its whole half read as one fence from sealed)
    sealShare: 0.75,      // ...seal cost only counts for a side whose region is over this share of the board (the opening wall race)
    boxPrice: 0,          // ...the box (State.boxCut): steps per open edge around the area a side can wall off, a fence closes two (0 = off). Off in 0.17.64: at 0.75 it read 78% at o6fm move 90, but against an attacker who answers (boxrace.js, greedy) the box lost by 10-17, and his own counterplay was the point ("i could still do a lot more damage to it than it can to me")
    boxPrior: 1,          // ...prior credit per box step a fence takes off: its own box edges closed, minus his
    boxRate: 0,           // ...steps he can make of a square inside a room along the route (0 = regionRate, the old rule). o6fm 113-143: 28 steps from a 48-square room
    bigMarginRoom: 0,     // ...1: the finish margin (scoreWeight) also counts the open-room balance, so a lost position still tells a seal from a walk
    sealRace: 4,          // 18x18 and 19x19 with many fences: a side's open-room exposure is worth at most what sealing it
                          // costs that side (State.tubeCost: fences to wall its route off, plus the extra walk). His center
                          // games mfme and 4sz9 (12/5): the bot's fences cut his sealing cost (vm9, hp8, ho9) and never its
                          // own, and he mazed its open half. Astra's design (12/5). 0 = off
    sealRaceMinFences: 10, // ...weight 0 at this many fences in the smaller stock, full at 20 more (10-fence games unchanged)
    sealRaceShare: 0.25,  // sealRace 2: the race. The side behind keeps its exposure, the side ahead loses it, over a lead
                          // of this share of the fences both still need (a 1-fence lead counts more near the end)
    sealRaceLambda: 3,    // ...State.tubeCost: one wall edge costs this many steps when choosing the tube (walls first)
    sealRaceBox: [35, 75], // sealRace 3: a side's seal cost is the lesser of its tube and its box (State.boxCut at this rate and price, x100), 0 once nothing is worth walling off
    sealRaceRate: 2,      // sealRace 4: steps the side that seals first adds to the other per turn it is ahead (o6fm: he added 32 steps with 16 fences)
    sealRaceAttacks: 3,   // ...and the search also keeps fences beside each side's tube after the other side's this many biggest route attacks (his hr11, 4sz9)
    pocketRace: 1,        // multi-goal boards with plentiful fences: score the pocket/tube seal race (1 = on, 0 = off)
    pocketMinFences: 15,  // ...ramp weight from 0 at this many fences in the smaller stock to 1 at 10 more (keeps standard 11x11 at 13 fences off)
    pocketRate: 1.5,      // ...steps the first side to seal a pocket adds per turn of seal lead
    pocketK: 1,           // ...weight of the pocket race balance in steps
    pocketPrior: 1.5,     // ...prior credit for fences that close own tube sides or cut the opponent's tube (and penalty for closing theirs)
    pocketMargin: 1,      // ...below the root, a side that can step onto its goal may still fence first to win by more (0 = the win is the only move)
    pocketTubeMax: 7,     // ...all three pocket parts fade out as the cheaper side's seal (State.tubeCost fences) grows from 5 to this many
                          // fences, where the seal race is too far off to model (11x11 with 100 fences starts at 7.5: 13/40 with them on) (0 = no fade)
    lockedRace: 1,        // 18x18 and 19x19: when no single fence or setup can lengthen either route, the fences in hand change
                          // nothing, so the leaf scores it as a pure race (raceScale, as with no fences left). o6fm 143-239:
                          // 8 behind with nothing to change read 1.6% a leaf, 2.6% at the root (0 = off)
    bigAttackTerms: 1,    // ...0: the open room (regionBalance) alone counts what the other side's fences can still do (no spare-fence and threat terms)
    boxPriorVisits: 64,   // ...given once a node has this many visits
    variety: 0,          // 1 = sample well-searched root moves with nearly equal values
    robustPick: 0.05,     // boards of robustMinCells+: a root move with robustShare of the top visits that reads this much higher is played instead (0 = off). 10/16 vs 0.17.53 on 15x15+19x19
    robustShare: 0.5,
    robustMinCells: 121,  // ...from 11x11 (0.17.55: 6/8 on 13x13, 10/20 on his 11x11 starts vs 0.17.54)
    swingMinCells: 169,   // ...on boards with at least this many cells: 13x13 and up since 0.17.60 (his 15x15 wins a941, esnw: at 99.9% every move looked equal while he boxed its start square). 300 until then: bot-vs-bot on 13x13 and 15x15 sealed later and lost (0.17.56)
    swingScale: 40,       // same gate: the leaf's slope is evalScale * swingScale / (swingScale + swing), swing = both sides' region exposure (0 = off). 5/8 on 19x19, 13/26 on 11x11-9x9 vs 0.17.51
    regionPrior: 0,       // same gate: prior credit, in steps, per step of exposure a fence takes off the mover's own region (0 = off)
    regionPriorVisits: 50, // ...given once a node has this many visits
    parry: 1,             // generic PUCT: also try still-legal fences explored on this player's previous turn (Astra, 2026-12-05: his answer vf4 at py97 ply 17 went from 146 visits to 26,532)
    pathCut: 0,           // other sizes (off until tested): prior credit, in steps, for a fence that cuts the other side's route without lengthening it
    progressMargin: 0.05, // among moves scoring within this of the top choice, take the one that gains the most steps
    balanceProgress: 1,   // region-gate boards: among near-sure wins, play the move that most improves the full balance (0 = steps gained)
    balanceMinCells: 169, // ...on boards with at least this many cells (13x13 and up since 0.17.62; 11x11 and 9x9 went 7/20 and 3/6 vs 0.17.57)
    marginFrom: 0.95,     // a near-sure win (his rule, 2026-12-01): from here a wall that gains more steps may replace a step
    reuse: 1,             // keep the searched subtree between moves (1 = on)
    maxNewSolves: 3,      // exact no-walls endgame solves allowed per move (each about 10-30 ms)
    earlyStop: 0,         // 1 = stop once no other move can catch the leader in the searches left
    openingFull: 12,      // other sizes: before this ply, every move gets a fresh, full search (no reuse, no early stop)
    coldTimeMs: 0,        // if above timeMs: time per move when the bot knows little about the position
                          // (a reply it did not expect, or the first search after an undo)
    minVisits: 0,         // keep searching past timeMs until the root has this many visits (counting what
                          // it already knew), so a level stays as strong on a slow device...
    maxTimeMs: 0,         // ...but never past this (0 = no floor). Worst case only.
    bigMaxTimeMs: 0,      // the same cap on boards of bigMinCells and up, if larger (his call, 12/5: "give it 10 seconds on big
                          // boards"; in dnkz move 49 the 18x18 search got 10k looks in 5 s and picked vb15, 3%, over hb17, 92%)
    ponderMaxNodes: 2e6,  // pondering stops growing the tree here (36 bytes a node, so about 75 MB)
    ponderMaxIters: Infinity, // searches allowed on one opponent turn (keeps a capped level capped)
    openingMoves: 1,      // step straight forward at once for this many of our first moves, while no wall is down
    marginPlay: 0,        // 1 = once the opponent is out of walls and the win is certain, win by the most steps
    waitingPlay: 0,       // 1 = play a won locked waiting game (zugzwang) exactly, from waiting.js
    waitingNodes: 300000, // ...with an exact search (exact.js) of up to this many positions when its tables can't tell
    marginMaxWalls: 4,    // walls one margin search may plan ahead
    marginMaxMs: 300,     // time for the margin search; it keeps the deepest answer it finished
};

// Node flags stored in pool.nFlags:
//   0 = normal, 1 = terminal (win for mover), 2 = exact 0, 3 = exact 0.5, 4 = exact 1.
const FLAG_NORMAL = 0;
const FLAG_TERMINAL = 1;
const FLAG_EXACT_WIN = 4;

// Module-level shared distMap cache (pure function of wall bitmasks + goal[0], safe per worker thread).
// A separate 2-hit filter (seenHash) prevents one-off leaf layouts from evicting hot tree layouts.
const DM_SIZE = 4096;
const DM_MASK = DM_SIZE - 1;
const SEEN_SIZE = 8192;
const SEEN_MASK = SEEN_SIZE - 1;

const dmK0 = new Int32Array(DM_SIZE);
const dmK1 = new Int32Array(DM_SIZE);
const dmK2 = new Int32Array(DM_SIZE);
const dmK3 = new Int32Array(DM_SIZE);
const dmGen = new Uint32Array(DM_SIZE);
const dmGoal = new Int8Array(DM_SIZE).fill(-1);
const dmState = new Uint8Array(DM_SIZE); // bit 0 = map0 valid, bit 1 = map1 valid
const dmMap0 = new Int8Array(DM_SIZE * 81);
const dmMap1 = new Int8Array(DM_SIZE * 81);
const seenHash = new Int32Array(SEEN_SIZE);
let nextDmGen = 0;

// Module-level precomputed c * Math.log(n) tables (keyed by c) and logistic eval tables.
const LOG_TAB_SIZE = 32768;
const cLogCache = new Map();
function getCLogTab(c) {
    let tab = cLogCache.get(c);
    if (!tab) {
        tab = new Float64Array(LOG_TAB_SIZE);
        for (let i = 1; i < LOG_TAB_SIZE; i++) tab[i] = c * Math.log(i);
        cLogCache.set(c, tab);
    }
    return tab;
}

const evalLutCache = new Map();
function getEvalLuts(raceScale, evalScale, wallWeight, tempo) {
    const key = `${raceScale},${evalScale},${wallWeight},${tempo}`;
    let luts = evalLutCache.get(key);
    if (!luts) {
        // diff = dOp - dMe in [-80..80] -> index diff + 80; dw = wMe - wOp in [-10..10] -> index dw + 10.
        const raceLut = new Float64Array(161);
        for (let diff = -80; diff <= 80; diff++) {
            raceLut[diff + 80] = 1 / (1 + Math.exp(-raceScale * (diff + tempo)));
        }
        const evalLut = new Float64Array(161 * 21);
        for (let diff = -80; diff <= 80; diff++) {
            const base = (diff + 80) * 21;
            for (let dw = -10; dw <= 10; dw++) {
                const x = diff + tempo + wallWeight * dw;
                evalLut[base + dw + 10] = 1 / (1 + Math.exp(-evalScale * x));
            }
        }
        luts = { raceLut, evalLut };
        evalLutCache.set(key, luts);
    }
    return luts;
}

// Flat struct-of-arrays MCTS node pool.
// Note: node 0 is always the root, so nFirst[i] === 0 unambiguously means "unexpanded".
function createPool(cap, useScore, wide = false) {
    const Small = wide ? Uint16Array : Uint8Array;
    return {
        cap,
        nodeCount: 0,
        finishedRoot: null,
        dirtyEnd: 0, // slots >= dirtyEnd are guaranteed zero-initialized in nFirst/nN/nFlags
        nMove: new Small(cap),
        nFirst: new Int32Array(cap),
        nLen: new Small(cap),
        nUnvisited: new Small(cap),
        nN: new Int32Array(cap),
        nW: new Float64Array(cap),
        nMean: new Float64Array(cap),
        nPrior: new Float32Array(cap),
        nFlags: new Uint8Array(cap),
        score: useScore ? {
            center: NaN, epoch: 0,
            sum: new Float64Array(cap),
            count: new Int32Array(cap),
            stamp: new Uint32Array(cap),
            exact: new Float32Array(cap),
        } : null,
    };
}

function growPool(pool, minCap) {
    let newCap = pool.cap;
    while (newCap < minCap) newCap <<= 1;
    const copyInto = (Ctor, old) => { const a = new Ctor(newCap); a.set(old); return a; };
    pool.nMove = copyInto(pool.nMove.constructor, pool.nMove);
    pool.nFirst = copyInto(Int32Array, pool.nFirst);
    pool.nLen = copyInto(pool.nLen.constructor, pool.nLen);
    pool.nUnvisited = copyInto(pool.nUnvisited.constructor, pool.nUnvisited);
    pool.nN = copyInto(Int32Array, pool.nN);
    pool.nW = copyInto(Float64Array, pool.nW);
    pool.nMean = copyInto(Float64Array, pool.nMean);
    pool.nPrior = copyInto(Float32Array, pool.nPrior);
    pool.nFlags = copyInto(Uint8Array, pool.nFlags);
    const score = pool.score;
    if (score) {
        score.sum = copyInto(Float64Array, score.sum);
        score.count = copyInto(Int32Array, score.count);
        score.stamp = copyInto(Uint32Array, score.stamp);
        score.exact = copyInto(Float32Array, score.exact);
    }
    pool.cap = newCap;
}

// Reusable scratch pool for bots with reuse=0 (avoids allocating/faulting MBs per Bot instance).
const sharedScratchPools = [null, null, null, null];
function getScratchPool(minCap, useScore, wide) {
    const i = (useScore ? 1 : 0) + (wide ? 2 : 0);
    let pool = sharedScratchPools[i];
    if (!pool) pool = sharedScratchPools[i] = createPool(minCap, useScore, wide);
    else if (pool.cap < minCap) growPool(pool, minCap);
    return pool;
}

function sameState(a, b) {
    if (a.generic || b.generic) return a.generic && b.generic && a.samePosition(b);
    return a.turn === b.turn
        && a.pos[0] === b.pos[0] && a.pos[1] === b.pos[1]
        && a.rules.key === b.rules.key
        && a.wallsLeft[0] === b.wallsLeft[0] && a.wallsLeft[1] === b.wallsLeft[1]
        && a.hWallLo === b.hWallLo && a.hWallHi === b.hWallHi
        && a.vWallLo === b.vWallLo && a.vWallHi === b.vWallHi;
}

// 0-indexed k-th set bit from LSB in a 32-bit integer x.
function nthBit32(x, k) {
    while (k > 0) { x &= x - 1; k--; }
    return 31 - Math.clz32(x & -x);
}

function hashWalls32(hLo, hHi, vLo, vHi, g0) {
    const a = Math.imul(hLo ^ ((vLo << 7) | (vLo >>> 25)) ^ (g0 * 0x27d4eb2d), 0x9e3779b1 | 0);
    const b = Math.imul(hHi ^ ((vHi << 11) | (vHi >>> 21)), 0x85ebca6b | 0);
    const h = a ^ b;
    return (h ^ (h >>> 13)) | 0;
}

// Normal maps have at most 20 fences. Ease into a longer view as either side has more to spend.
const MAP_FENCES = 20;

function attackWeight(walls) {
    return Math.min(1, Math.max(0, walls - MAP_FENCES) / 10);
}

function availableFenceSteps(path, walls, wallWeight) {
    const setups = (path.setups || 0) * Math.max(0, walls - 1) / (walls + 3);
    const reserve = wallWeight * Math.min(walls, 10);
    // Open stretches leave room to make new detours after the first fence.
    const openness = (path.openness || 0) ** 2;
    const surplus = Math.max(0, walls - 10);
    const openReserve = reserve + wallWeight * 14 * surplus / (surplus + MAP_FENCES);
    return Math.max(Math.min(reserve, path.steps + setups), openness * openReserve);
}

// What the biggest single fence on a route could still add, priced below a real step.
// A threat still costs a move to use and can be answered, so a fence that cashes it in never scores lower
// than holding it. Only the biggest cut counts, since a side places one fence a move.
const THREAT_PRICE = 0.75;

// With few fences, what each side's fences in hand can still add to the other's route: the sum of the best single
// cut in each stretch of it, at most two steps a fence. A sealed route scores nothing, so this is the gap between
// a side's distance now and its worst case. His 7x7 center plan (2026-12-04) caps his own worst case with a cup
// around the goal while the bot's stays open; distances alone missed it until the game was lost.
// 0.3 and a spare fence at 0.6 of a step (below): at 0.6 and 1.8 the bot read 80-90% while 3 steps behind in his
// 7x7 center games and walked into walls (2026-12-04, his games e5ys, llsh, ldsh). From those positions the lower
// prices won 10 of 10 against 0.17.34.
const POTENTIAL_PRICE = 0.3;
const SPARE_FENCE = 0.6;
const fencePotential = (path, walls) => walls > 0 ? Math.min(path.steps, 2 * walls) : 0;

function attackPressure(path, walls) {
    const reserve = walls - MAP_FENCES;
    return THREAT_PRICE * path.biggest * reserve / (reserve + MAP_FENCES);
}

const now = (typeof performance !== "undefined" && performance.now) ? () => performance.now() : () => Date.now();

// The pick rule (0.17.54): among root children with at least `share` of the leader's visits, the one reading highest
// replaces the leader if it reads at least `margin` more. Every challenger is measured against the leader, so the
// order of the children doesn't matter (Astra, 12/5: the old loop raised the bar after each switch).
function robustChoice(nN, nW, first, len, leader, margin, share) {
    const top = nN[leader], bar = nW[leader] / top + margin;
    let pick = leader, best = -Infinity;
    for (let i = first; i < first + len; i++) {
        const ni = nN[i];
        if (i === leader || ni <= 0 || ni < share * top) continue;
        const mean = nW[i] / ni;
        if (mean >= bar && mean > best) { pick = i; best = mean; }
    }
    return pick;
}

class Bot {
    constructor(opts = {}) {
        this.o = Object.assign({}, DEFAULTS, opts);
        const { scoreWeight, scoreScale } = this.o;
        if (!Number.isFinite(scoreWeight) || scoreWeight < 0 || scoreWeight > 1) throw new RangeError("scoreWeight must be in [0, 1]");
        if (scoreWeight > 0 && (!Number.isFinite(scoreScale) || scoreScale <= 0)) throw new RangeError("scoreScale must be positive and finite");
        this.netDists = scoreWeight > 0 && this.o.net ? new Float64Array(2) : null;
        this.rand = this.o.rand || Math.random;
        this.s = new State();
        this.after = new State();
        this.buf = new Int16Array(160);
        this.pawnBuf = new Int16Array(8);
        this.distBuf = new Int8Array(8);
        this.childBuf = new Uint8Array(210);
        this.m4 = new Int32Array(4);
        this.t4 = new Int32Array(4);
        this.cut0 = new Int32Array(4);
        this.cut1 = new Int32Array(4);
        this.path = new Int32Array(256);
        this.map1 = new Int8Array(81);
        this.map0 = new Int8Array(81); // preferProgress scratch
        this.priorMap = new Int8Array(81); // setMovePriors: our distance from every cell
        this.cutT = new Int32Array(4);     // setMovePriors: walls on a shortest path of each pawn
        this.cutOp = new Int32Array(4);
        this.queue = new Int16Array(96);
        this.dagVis = new Uint32Array(81);
        this.dagStamp = 0;

        this.cLogTab = getCLogTab(this.o.c);
        const luts = getEvalLuts(this.o.raceScale, this.o.evalScale, this.o.wallWeight, this.o.tempo);
        this.raceLut = luts.raceLut;
        this.evalLut = luts.evalLut;
        // Each Bot gets a fresh distMap generation (reused across moves of the same Bot, cold for new Bots).
        nextDmGen++;
        if (nextDmGen === 0xffffffff) { dmGen.fill(0); nextDmGen = 1; }
        this.dmGen = nextDmGen;
        this.dmRulesKey = null;

        // Private pool for persistent bots (reuse != 0); lazy/shared scratch pool when reuse == 0.
        this.pool = null;
        if (this.o.reuse) {
            const initCap = this.o.maxIters < Infinity
                ? Math.min(524288, Math.max(8192, this.o.maxIters * 20))
                : 262144;
            this.pool = createPool(initCap, scoreWeight > 0);
        }

        this.lastStats = null;
        this._pickScoreWallWeight();
        this.prevRoot = null;
        this.prevRootId = -1;
        this.prevState = null;
        this.lastMove = -1;
        this.ponderState = null;      // position searched on the opponent's time (ponderStart)
        this.ponderRootId = -1;
        this.ponderIters = 0;
        this.lastRate = 0;            // searches per ms in the last move, to judge how much the tree knows
        this.raceCache = new Map();   // wall layout -> RaceTable (no-walls endgames)
        this._raceList = [];          // fast 4-int lookup parallel to raceCache (max 16 entries)
        this.newSolvesLeft = 0;
    }

    useEngine(state) {
        if (state.generic === this.s.generic) return;
        this.s = new state.constructor();
        this.after = new state.constructor();
        this.tmp = null;
        this.gainState = null;
        this.prevRootId = -1;
        this.ponderState = null;
        if (this.pool) this.pool = createPool(this.pool.cap, this.o.scoreWeight > 0, !!state.generic);
        this.childBuf = state.generic ? new Uint16Array(19 * 19 + 2 * 18 * 18) : new Uint8Array(210);
        this.map0 = state.generic ? new Float64Array(361) : new Int8Array(81);
        if (state.generic) {
            this.pathMover = new Uint8Array(this.path.length);
            this.fenceDists = [0, 0];
            this.anyPriors = new Float32Array(this.childBuf.length);
        }
    }

    _resetPoolToRoot(pool) {
        if (pool.nodeCount > pool.dirtyEnd) pool.dirtyEnd = pool.nodeCount;
        pool.nodeCount = 1;
        pool.nMove[0] = 255;
        pool.nFirst[0] = 0;
        pool.nLen[0] = 0;
        pool.nUnvisited[0] = 0;
        pool.nN[0] = 0;
        pool.nW[0] = 0;
        pool.nMean[0] = 0;
        pool.nFlags[0] = FLAG_NORMAL;
        return 0;
    }

    _allocChildren(pool, parentId, count) {
        const first = pool.nodeCount;
        const end = first + count;
        if (end > pool.cap) growPool(pool, end);
        pool.nodeCount = end;
        pool.nFirst[parentId] = first;
        pool.nLen[parentId] = count;
        pool.nUnvisited[parentId] = count;
        // Only zero slots that were previously used (dirtyEnd); fresh memory is already 0.
        if (first < pool.dirtyEnd) {
            const zEnd = end < pool.dirtyEnd ? end : pool.dirtyEnd;
            pool.nFirst.fill(0, first, zEnd);
            pool.nN.fill(0, first, zEnd);
            pool.nFlags.fill(0, first, zEnd);
        }
        return first;
    }

    // Compact live subtree rooted at oldRootId into fresh index 0..newCount-1 (keeps pool bounded under reuse=1).
    _compactSubtree(pool, oldRootId) {
        const score = pool.score;
        const np = createPool(pool.cap, score !== null, pool.nMove instanceof Uint16Array);
        const copyScore = score && ((from, to) => {
            np.score.sum[to] = score.sum[from];
            np.score.count[to] = score.count[from];
            np.score.stamp[to] = score.stamp[from];
            np.score.exact[to] = score.exact[from];
        });
        if (score) {
            np.score.center = score.center;
            np.score.wallW = score.wallW;
            np.score.delaySide = score.delaySide;
            np.score.delayCenter = score.delayCenter;
            np.score.epoch = score.epoch;
            copyScore(oldRootId, 0);
        }
        const oMove = pool.nMove, oFirst = pool.nFirst, oLen = pool.nLen;
        const oUnvisited = pool.nUnvisited, oN = pool.nN, oW = pool.nW, oMean = pool.nMean, oFlags = pool.nFlags;

        const qOld = new Int32Array(pool.nodeCount);
        const qNew = new Int32Array(pool.nodeCount);
        let head = 0, tail = 0;

        np.nMove[0] = 255; np.nFirst[0] = 0; np.nLen[0] = oLen[oldRootId];
        np.nUnvisited[0] = oUnvisited[oldRootId]; np.nN[0] = oN[oldRootId];
        np.nW[0] = oW[oldRootId]; np.nMean[0] = oMean[oldRootId]; np.nFlags[0] = oFlags[oldRootId];
        qOld[tail] = oldRootId; qNew[tail] = 0; tail++;
        let count = 1;

        while (head < tail) {
            const oi = qOld[head], ni = qNew[head]; head++;
            const of = oFirst[oi], ol = oLen[oi];
            if (of === 0) continue;
            const nf = count;
            np.nFirst[ni] = nf;
            count += ol;
            for (let k = 0; k < ol; k++) {
                const oc = of + k, nc = nf + k;
                np.nMove[nc] = oMove[oc];
                np.nLen[nc] = oLen[oc];
                np.nUnvisited[nc] = oUnvisited[oc];
                np.nN[nc] = oN[oc];
                np.nW[nc] = oW[oc];
                np.nMean[nc] = oMean[oc];
                np.nPrior[nc] = pool.nPrior[oc];
                np.nFlags[nc] = oFlags[oc];
                if (copyScore) copyScore(oc, nc);
                if (oFirst[oc] > 0) { qOld[tail] = oc; qNew[tail] = nc; tail++; }
            }
        }

        np.nodeCount = count;
        this.pool = np;
        return 0;
    }

    // Exact table for a no-walls position, or null if the solve budget for this move is spent.
    raceTable(s) {
        const hl = s.hWallLo, hh = s.hWallHi, vl = s.vWallLo, vh = s.vWallHi;
        const rules = s.rules.key, list = this._raceList;
        for (let i = 0; i < list.length; i++) {
            const e = list[i];
            if (e.hl === hl && e.hh === hh && e.vl === vl && e.vh === vh && e.rules === rules) return e.tab;
        }
        if (this.newSolvesLeft <= 0) return null;
        this.newSolvesLeft--;
        const tab = new E.RaceTable(s);
        const key = E.layoutKey(s);
        if (list.length >= 16) {
            const old = list.shift();
            this.raceCache.delete(old.key);
        }
        list.push({ hl, hh, vl, vh, rules, key, tab });
        this.raceCache.set(key, tab);
        return tab;
    }

    // Takes an engine State, returns a move code.
    chooseMove(rootState) {
        const t0 = now();
        const o = this.o;
        this.useEngine(rootState);
        if (rootState.winner !== -1) throw new Error("chooseMove called on a finished game");

        // Original heuristic: first move of each pawn goes straight forward if that is a shortest step.
        // openingMoves stretches it over the first few moves (his idea, 2026-12-01: the opening should be quick)
        // until anyone places a wall; a blocked step (the pawns meet) falls through to the search.
        if (!rootState.generic && !rootState.rules.custom && rootState.turn < 2 * o.openingMoves && (rootState.turn < 2 ||
            (rootState.hWallLo | rootState.hWallHi | rootState.vWallLo | rootState.vWallHi) === 0)) {
            const m = this.firstMove(rootState);
            if (m >= 0) {
                this.prevRoot = null; this.prevRootId = -1; this.ponderState = null;
                this.lastStats = { iters: 0, ms: now() - t0, winRate: 0.5 };
                return m;
            }
        }

        this.newSolvesLeft = o.maxNewSolves;

        // The opponent is out of walls and we can force the win: take the line that wins by the most steps.
        if (!rootState.generic && o.marginPlay) {
            const r = this.marginSolve(rootState);
            if (r) {
                this.prevRoot = null; this.prevRootId = -1; this.ponderState = null;
                this.lastStats = { iters: 0, ms: now() - t0, winRate: 1, solved: true, margin: r.margin };
                return r.move;
            }
        }

        // No walls left on either side: play the exact endgame move.
        if (!rootState.generic && rootState.wallsLeft[0] === 0 && rootState.wallsLeft[1] === 0) {
            const tab = this.raceTable(rootState);
            if (tab) {
                const m = tab.bestMove(rootState);
                this.prevRoot = null; this.prevRootId = -1; this.ponderState = null;
                this.lastStats = { iters: 0, ms: now() - t0, winRate: tab.valueToMove(rootState), solved: true };
                return m;
            }
        }

        // A locked waiting game, where no fence can lengthen either route: solved exactly (waiting.js), so Strong and
        // Expert stop throwing won zugzwang games (his 11x5 game, 2026-12-04: Expert gave the win back three times,
        // and at 80,000 searches it still missed the only winning fence). A lost one is left to the search.
        // When the tables prove nothing, an exact search gets half the move's time (and waitingNodes); its wins are
        // exact too, and a search that runs out claims nothing.
        let waiting = null;
        if (rootState.generic && o.waitingPlay && W) {
            const ms = Number.isFinite(o.timeMs) ? o.timeMs / 2 : Infinity;
            waiting = W.solveDeep(rootState, {maxNodes: o.waitingNodes, timeMs: ms, first: true});
            if (waiting?.moverWins && waiting.wins.length) {
                this.prevRoot = null; this.prevRootId = -1; this.ponderState = null;
                this.lastStats = { iters: 0, ms: now() - t0, winRate: 1, solved: true };
                return waiting.wins[0];
            }
        }

        this._warmRoot(rootState);

        let pool = this.pool;
        if (!pool) {
            const want = o.maxIters < Infinity
                ? Math.min(524288, Math.max(8192, o.maxIters * 20))
                : 262144;
            pool = getScratchPool(want, o.scoreWeight > 0, rootState.generic);
        }

        // His catch (2026-12-04, 9x9 center, game va3j ply 7): the same position got vb6 (wins) the first time and hb5
        // (throws the lead) after an undo, when it reused a tree and stopped early at 0.7 s. A fence that gains steps
        // at once leads a short search; the one that sets up more needs the full search. In the opening of other
        // boards, each move gets a fresh tree and the full search.
        const fullOpening = rootState.generic && rootState.turn < o.openingFull;
        const reusedId = o.reuse && !fullOpening ? this.reuseRoot(rootState) : -1;
        pool = this.pool || pool; // reuseRoot may have compacted this.pool
        const rootId = reusedId >= 0 ? reusedId : this._resetPoolToRoot(pool);
        // 18x18 and 19x19 (bigMarginRoom): the finish margin also counts the open-room balance, so when every move reads
        // lost the margin still tells sealing (o6fm 113: route unchanged, room 48 squares smaller) from walking (one step).
        this.marginRoom = o.bigMarginRoom > 0 && rootState.generic && rootState.shape.cells >= o.bigMinCells;
        if (this.marginRoom) this.setBoxes(o.boxPrice > 0 ? rootState : null);
        if (pool.score) this._centerScore(pool.score, rootState);

        // Little known about this position (a surprise reply, or no tree after an undo): think longer.
        const known = reusedId >= 0 ? pool.nN[rootId] : 0;
        let timeMs = o.timeMs;
        // Out of fences, the bot picks among a few pawn steps, so the long-think rules meant for choosing among
        // hundreds of fences only cost time: 3 s a move on his 19x19 game (his catch, 2026-12-03: "at most... 1 in 4
        // moves, and it shouldn't be that hard to find the move that loses by least amount").
        // A third of the usual time picked the same step in 19/19 of his no-fence positions and 29/30 random 9x9 ones.
        const pawnOnly = rootState.wallsLeft[rootState.turn & 1] === 0;
        // Its own last move in this game said it has no chance: think half as long, Expert too (his ask, 2026-12-03).
        // Only a move or two back, so a new game or an undo never inherits it.
        const last = this.lastStats, gap = last && last.turn !== undefined ? rootState.turn - last.turn : -1;
        // 1% (3% in 0.17.64 only, while a dead-lost 19x19 race still read 2-3%; lockedRace fixed that in 0.17.65).
        const hopeless = gap >= 1 && gap <= 4 && last.winRate <= 0.01;
        if (pawnOnly) timeMs = o.timeMs / 3;
        else if (hopeless) timeMs = o.timeMs / 2;
        if (!pawnOnly && !hopeless && o.coldTimeMs > timeMs && known < 0.5 * this.lastRate * o.timeMs) timeMs = o.coldTimeMs;
        const maxMs = o.bigMaxTimeMs > o.maxTimeMs && rootState.generic && rootState.shape.cells >= o.bigMinCells ? o.bigMaxTimeMs : o.maxTimeMs;
        const minIters = !pawnOnly && !hopeless && maxMs > timeMs ? Math.max(0, o.minVisits - known) : 0;
        const hardDeadline = t0 + Math.max(timeMs, maxMs);
        const iters = this._search(pool, rootState, rootId, t0 + timeMs, o.maxIters, fullOpening ? 0 : o.earlyStop, minIters, hardDeadline, o.delayBelow);
        const nFirst = pool.nFirst, nLen = pool.nLen, nN = pool.nN, nW = pool.nW, nMove = pool.nMove;

        // Most visits wins; ties go to the higher mean value.
        const rFirst = nFirst[rootId], rLen = nLen[rootId];
        if (rLen === 0) {
            this.prevRoot = null; this.prevRootId = -1; this.ponderState = null;
            this.lastStats = { iters, ms: now() - t0, winRate: 0.5 };
            return -1;
        }
        let bestIdx = rFirst;
        const rootChildren = new Array(rLen);
        for (let k = 0; k < rLen; k++) {
            const i = rFirst + k;
            const ni = nN[i], wi = ni ? nW[i] : 0, mi = nMove[i];
            rootChildren[k] = { move: mi, n: ni, w: wi };
            const bn = nN[bestIdx];
            if (ni > bn || (ni === bn && ni > 0 && this._nodeMean(pool, i) > this._nodeMean(pool, bestIdx))) bestIdx = i;
        }
        const visitLeader = bestIdx;
        // A move nearly as explored as the most-visited one but clearly better takes its place. At g15 ply 37 (15x15)
        // hf10 had 27,105 visits at 50.9% and ha14 24,885 at 63.5%, and a search 6 times longer agreed with ha14.
        if (o.robustPick > 0 && rootState.generic && rootState.shape.cells >= o.robustMinCells && nN[bestIdx] > 0) {
            bestIdx = robustChoice(nN, nW, rFirst, rLen, bestIdx, o.robustPick, o.robustShare);
        }
        const delaying = pool.score?.delaySide === rootState.toMove;
        const root = { children: rootChildren };
        const leader = rootChildren[bestIdx - rFirst];
        let best = delaying
            ? this._dropEmptyWall(root, rootState, rootChildren[this._delayChoice(pool, rFirst, rLen, bestIdx) - rFirst])
            : this.preferProgress(root, rootState, leader);
        if (o.variety && !waiting && !delaying && bestIdx === visitLeader && best === leader &&
            (rootState.wallsLeft[0] > 0 || rootState.wallsLeft[1] > 0)) {
            const choice = rootChildren[this._varietyChoice(pool, rFirst, rLen, bestIdx) - rFirst];
            if (choice !== best && this.preferProgress(root, rootState, choice) === choice) best = choice;
        }
        const bestMove = best.move;
        const winRate = best.n ? best.w / best.n : 0.5;
        this.lastStats = {
            iters,
            ms: now() - t0,
            winRate,
            reusedVisits: reusedId >= 0 ? nN[rootId] - iters : 0,
            pondered: this.ponderIters,
            timeMs,
            turn: rootState.turn,
            delaying,
        };
        if (iters > 200) this.lastRate = iters / Math.max(1, now() - t0);
        this.ponderState = null;
        this.ponderIters = 0;
        this.prevRoot = root;
        this.lastSearchPool = pool;
        this.lastSearchRootId = rootId;
        pool.finishedRoot = this.prevRoot;
        this.prevRootId = o.reuse ? rootId : -1;
        this.prevState = o.reuse ? rootState.clone() : null;
        this.lastMove = bestMove;
        return bestMove;
    }

    _varietyChoice(pool, first, count, leader) {
        const {nN, nW, nFlags} = pool;
        if (!nN[leader] || nFlags[leader] !== FLAG_NORMAL) return leader;

        // Require half the leader's visits and a gap of at most 1.5 points in both win chance and search value.
        const minVisits = nN[leader] * 0.5, margin = 0.015;
        const explored = [];
        const leaderWin = nW[leader] / nN[leader], leaderValue = this._nodeMean(pool, leader);
        let bestWin = leaderWin, bestValue = leaderValue;
        for (let i = first; i < first + count; i++) {
            if (nFlags[i] === FLAG_TERMINAL || nFlags[i] === FLAG_EXACT_WIN) return leader;
            if (nFlags[i] !== FLAG_NORMAL || nN[i] < minVisits) continue;
            const win = nW[i] / nN[i], value = this._nodeMean(pool, i);
            explored.push({i, win, value});
            bestWin = Math.max(bestWin, win);
            bestValue = Math.max(bestValue, value);
        }
        const close = ({win, value}) => win >= bestWin - margin && value >= bestValue - margin;
        if (!close({win: leaderWin, value: leaderValue})) return leader;
        const choices = explored.filter(close);
        return choices.length > 1 ? choices[Math.floor(this.rand() * choices.length)].i : leader;
    }

    // Side p's tube (State.tubeCost: fences, steps) and its seal cost: the tube's fences, or with sealRace 3 the lesser of
    // that and its box (0 once nothing is worth walling off). Cached per fence layout and pawn square, since many leaves
    // differ only in pawn steps (the box costs ~0.1-0.25 ms on 19x19). Null when p can't reach a goal.
    _sealCost(s, p) {
        const o = this.o;
        s.distanceMap(p);
        const L = s.layout, key = p * s.shape.cells + s.pos[p];
        const cache = this.sealCache || (this.sealCache = new WeakMap());
        let m = cache.get(L);
        if (!m) cache.set(L, m = new Map());
        if (m.has(key)) return m.get(key);
        const t = s.tubeCost(p, o.sealRaceLambda);
        let v = null;
        if (t) {
            let seal = t.fences;
            if (o.sealRace >= 3) { const b = s.boxCut(p, o.sealRaceBox[0], o.sealRaceBox[1]); seal = Math.min(seal, b ? b.n / 2 : 0); }
            v = {fences: t.fences, steps: t.steps, seal};
        }
        m.set(key, v);
        return v;
    }

    // Marks side p's tube (State.tubeCost) after each of the other side's sealRaceAttacks fences that lengthen p's route
    // the most.
    _markTubesAfterAttacks(s, p, mark) {
        const o = this.o, n = s.fences.length, gains = [];
        // Only a fence that cuts one of p's shortest routes can lengthen it.
        const cuts = this.attackCutBuf && this.attackCutBuf.length === n ? this.attackCutBuf : (this.attackCutBuf = new Uint8Array(n));
        cuts.fill(0);
        s.markAllPaths(p, cuts, s.buildDistanceMap(p));
        const d0 = s.buildDistanceMap(p)[s.pos[p]];
        for (let f = 0; f < n; f++) {
            if (s.fences[f] || !(cuts[f] & (1 << p))) continue;
            const before = s.closeFence(f);
            const d = s.buildDistanceMap(p)[s.pos[p]];
            const legal = d < 32767 && d > d0 && s.buildDistanceMap(p ^ 1)[s.pos[p ^ 1]] < 32767;
            s.restoreFence(f, before);
            if (legal) gains.push([d - d0, f]);
        }
        gains.sort((a, b) => b[0] - a[0]);
        for (let i = 0; i < gains.length && i < o.sealRaceAttacks; i++) {
            const f = gains[i][1], before = s.closeFence(f);
            s.tubeCost(p, o.sealRaceLambda, mark);
            s.restoreFence(f, before);
        }
    }

    topLines(k = 3, depth = 6) {
        const pool = this.lastSearchPool;
        // Another bot can overwrite a shared pool on its next search.
        if (!pool || !this.prevRoot || pool.finishedRoot !== this.prevRoot || k < 1 || depth < 1) return [];
        const {nFirst, nLen, nN, nMove, nW} = pool;
        const root = this.lastSearchRootId;
        const rank = (a, b) => nN[b] - nN[a] || this._nodeMean(pool, b) - this._nodeMean(pool, a);
        const children = [];
        for (let i = nFirst[root], end = i + nLen[root]; i < end; i++) {
            if (nN[i]) children.push(i);
        }
        return children.sort(rank).slice(0, k).map(first => {
            const moves = [nMove[first]];
            let node = first;
            // A reply with fewer than five visits is too lightly explored to show.
            while (moves.length < depth) {
                let best = -1;
                for (let i = nFirst[node], end = i + nLen[node]; i < end; i++) {
                    if (nN[i] >= 5 && (best < 0 || rank(i, best) < 0)) best = i;
                }
                if (best < 0) break;
                moves.push(nMove[best]);
                node = best;
            }
            return {moves, visits: nN[first], winRate: nW[first] / nN[first]};
        });
    }

    // Spare fences count toward the score margin like they do in a close game, except once the bot is clearly behind:
    // there fences left over at the end are worth nothing, so it should spend them. With them at 1.8 steps each, a lost
    // Expert kept all 5 fences rather than spend one to slow his last steps (2026-12-03, his "it doesn't even try").
    // Matches at phone speed against the shipped Expert: dropping them everywhere won 9/25, below 15% won 182/398,
    // below 3% won 97/199 and in 5-vs-unlimited-fences games kept fewer fences (1.7 vs 2.3) and lost by 16.5 vs 17.4.
    _pickScoreWallWeight() {
        const o = this.o, last = this.lastStats;
        const chance = last?.winRate;
        this.scoreWallW = o.scoreWallWeight !== null ? o.scoreWallWeight
            : typeof chance === "number" && chance < o.scoreLostBelow ? 0 : o.wallWeight;
    }

    _centerScore(score, s, delaySide = -1) {
        this._pickScoreWallWeight();
        if (delaySide !== -1) this.scoreWallW = 0;
        const delayCenter = delaySide === -1 ? 0 : this._finishTurns(s, delaySide);
        const t = s.turn & 1;
        let margin = this.estimatedMargin(s, s.dist(t), s.dist(t ^ 1));
        if (this.marginRoom) { const a = this.reserveBalance(s); if (a !== null) margin += t === 0 ? a : -a; }
        // Keep the center in pawn 0's view so a turn change alone does not discard score samples.
        const center = t === 0 ? margin : -margin;
        // A change in what the score rewards also makes the old samples go stale.
        if (center !== score.center || this.scoreWallW !== score.wallW ||
            delaySide !== score.delaySide || delayCenter !== score.delayCenter) {
            score.center = center;
            score.wallW = this.scoreWallW;
            score.delaySide = delaySide;
            score.delayCenter = delayCenter;
            score.epoch++;
        }
    }

    _finishTurns(s, loser) {
        const winner = loser ^ 1;
        // Count the winner's turns already played so a terminal leaf still records the delay.
        const elapsed = ((s.turn + loser) >> 1) + (s.generic ? s.extra[loser] : 0);
        return elapsed + s.dist(winner);
    }

    _clearlyLost(pool, root, delayBelow) {
        const first = pool.nFirst[root], end = first + pool.nLen[root];
        let visits = 0;
        for (let i = first; i < end; i++) visits = Math.max(visits, pool.nN[i]);
        if (visits < 32) return false;
        const enough = Math.max(16, visits / 8);
        for (let i = first; i < end; i++) {
            const n = pool.nN[i];
            if (n >= enough && pool.nW[i] >= n * delayBelow) return false;
        }
        return true;
    }

    _delayChoice(pool, first, count, leader) {
        const score = pool.score;
        let pick = leader, best = -Infinity;
        // Visits accumulated before the switch favor the old objective.
        for (let i = first; i < first + count; i++) {
            if (score.stamp[i] !== score.epoch || score.count[i] < 32) continue;
            if (pool.nMean[i] > best) {
                pick = i;
                best = pool.nMean[i];
            }
        }
        return pick;
    }

    _nodeMean(pool, i) {
        const score = pool.score;
        return score && score.stamp[i] !== score.epoch
            ? (1 - this.o.scoreWeight) * pool.nW[i] / pool.nN[i] + this.o.scoreWeight * 0.5
            : pool.nMean[i];
    }

    // The search loop: grows the tree under rootId from rootState until the deadline or maxIters.
    // Returns the number of searches done. Used by chooseMove and by pondering.
    _search(pool, rootState, rootId, deadline, maxIters, earlyStop, minIters = 0, hardDeadline = deadline, delayBelow = 0) {
        pool.finishedRoot = null;
        const o = this.o;
        const s = this.s;
        const rand = this.rand;
        const cConst = o.c;
        // His catch (2026-12-04, 9x9 center, game lb7x ply 7, after an undo): the priors favor fences that lengthen his
        // route now, so vb6 (gains nothing yet, wins every playout) got 0.001 against hb5's 0.68 (loses 5 of 6).
        // Once a reused tree had sampled vb6 a little low, PUCT never went back: stuck at 1,172 visits through 90,000
        // searches. Plain UCT at the root gives every move a fair look; deeper nodes keep the priors.
        const rootUct = rootState.generic && o.rootUct;
        this.searchRootTurn = rootState.turn;
        this.blockParried = new Set();
        this.regionPrimed = new Set();
        this.boxPrimed = new Set();
        // Fable 5.2's second note (2026-12-05): his answers (vf4, ve11, ha4) change no route when played, so they get
        // a prior near 0.007 and almost no visits. Two fixes, both only where he beats the bot with fences: boards
        // over 81 cells, or both sides holding more than 20 fences (26zg, 9x9 unlimited). 7x7 and 9x9 with 20 fences
        // or fewer stay exactly as they were.
        const fenceGate = rootState.generic && (rootState.H0 > 81 || (rootState.wallsLeft[0] > 20 && rootState.wallsLeft[1] > 20));
        // The box for each side, once per move (18x18 and 19x19): the leaf, the prior and the fence list use it.
        this.setBoxes(fenceGate && o.boxPrice > 0 && rootState.shape.cells >= o.bigMinCells ? rootState : null);
        // Seal race: keep the fences beside both sides' tubes (State.tubeCost) in the pruned list. Its own tube's side
        // walls and the fences that block his tube sit off both shortest routes (4sz9: vj2 at move 21).
        this.sealKeep = null;
        if (fenceGate && o.sealRace > 0 && rootState.shape.cells >= o.bigMinCells &&
            Math.min(rootState.wallsLeft[0], rootState.wallsLeft[1]) > o.sealRaceMinFences) {
            const mark = new Uint8Array(rootState.shape.cells);
            rootState.tubeCost(0, o.sealRaceLambda, mark);
            rootState.tubeCost(1, o.sealRaceLambda, mark);
            // His hr11 (4sz9 move 18): a fence off both routes that walls the tube the bot's biggest attack (hn9, +8)
            // would push his route into. The pruned list never had it, so the search never saw his answer to vm9.
            for (let p = 0; p < 2 && o.sealRaceAttacks > 0; p++) this._markTubesAfterAttacks(rootState, p, mark);
            this.sealKeep = mark;
        }
        const boxOn = this.boxes !== null && o.boxPrior > 0;
        const parryOn = fenceGate && o.blockParry > 0;
        const robustOn = o.robustPick > 0 && rootState.generic && rootState.shape.cells >= o.robustMinCells;
        // Fence history: per side and fence, how much better than its node's average the fence scored wherever it was
        // tried in this search, added to its value in selection like histK extra visits (a chess engine's history
        // table). A fence that refutes one move usually refutes its siblings too, since fences stay put.
        const histK = fenceGate ? o.histK : 0, histH0 = rootState.H0;
        const hW = histK > 0 ? [new Float64Array(rootState.numMoves), new Float64Array(rootState.numMoves)] : null;
        const hN = histK > 0 ? [new Uint32Array(rootState.numMoves), new Uint32Array(rootState.numMoves)] : null;
        const priorMix = rootState.generic ? o.priorMix : 0;
        const cLogTab = this.cLogTab;
        let path = this.path;
        let movers = rootState.generic ? this.pathMover : null;
        const rootSide = rootState.turn & 1;
        // A head start can give a parent and child the same mover.
        if (movers) movers[0] = rootSide ^ 1;
        const recordMover = movers && ((depth, side) => {
            if (depth === path.length) {
                this.path = new Int32Array(depth * 2);
                this.path.set(path);
                path = this.path;
                this.pathMover = new Uint8Array(depth * 2);
                this.pathMover.set(movers);
                movers = this.pathMover;
            }
            movers[depth] = side;
        });
        const score = pool.score;
        const weight = o.scoreWeight, winWeight = 1 - weight;
        let epoch = score ? score.epoch : 0;
        let center = score ? (rootSide === 0 ? score.center : -score.center) : 0;
        let delaying = score?.delaySide === rootSide;
        const canDelay = score && delayBelow > 0 && rootState.wallsLeft[rootSide] > 0;
        const neutral = weight * 0.5;
        let iters = 0;
        const tStart = now();

        let nFirst = pool.nFirst, nLen = pool.nLen, nFlags = pool.nFlags;
        let nUnvisited = pool.nUnvisited, nN = pool.nN, nW = pool.nW, nMean = pool.nMean, nMove = pool.nMove;

        while (iters < maxIters || nFirst[rootId] === 0) {
            if ((iters & 31) === 0 && iters > 0 && nFirst[rootId] > 0) {
                const t = now();
                if (t >= deadline && (iters >= minIters || t >= hardDeadline)) break;
                if (canDelay && !delaying && iters >= 128 && (iters === 128 || (iters & 255) === 0) &&
                    this._clearlyLost(pool, rootId, delayBelow)) {
                    this._centerScore(score, rootState, rootSide);
                    epoch = score.epoch;
                    center = rootSide === 0 ? score.center : -score.center;
                    delaying = true;
                }
                if (earlyStop && !delaying && iters >= 64) {
                    // Stop once the runner-up could not catch the leader even if it got every search left.
                    let n1 = 0, n2 = 0, lead = -1;
                    for (let i = nFirst[rootId], end = i + nLen[rootId]; i < end; i++) {
                        const n = nN[i];
                        if (n > n1) { n2 = n1; n1 = n; lead = i; } else if (n > n2) n2 = n;
                    }
                    const rate = iters / Math.max(1e-3, t - tStart);
                    const left = Math.min(maxIters - iters, rate * (hardDeadline - t), Math.max(rate * (deadline - t), minIters - iters));
                    let stop = n1 - n2 > left;
                    // With the pick rule, a clearly better move only needs robustShare of the leader's visits to win,
                    // so keep searching while one could still get there (Astra, 12/5).
                    if (stop && robustOn) {
                        const bar = nW[lead] / n1 + o.robustPick;
                        for (let i = nFirst[rootId], end = i + nLen[rootId]; i < end; i++) {
                            if (i !== lead && nN[i] > 0 && nW[i] / nN[i] >= bar && nN[i] + left >= o.robustShare * n1) { stop = false; break; }
                        }
                    }
                    if (stop) break;
                }
            }
            iters++;
            s.copyFrom(rootState);

            // Selection: note nFirst[node] > 0 implies nFlags[node] === FLAG_NORMAL (terminal/exact nodes never expand).
            let node = rootId;
            let depth = 0;
            path[0] = rootId;
            let first;
            while ((first = nFirst[node]) > 0) {
                const end = first + nLen[node];
                if (score && score.stamp[node] !== epoch) {
                    // A reused branch starts with a neutral score until it gets samples at this center.
                    nMean[node] = winWeight * (nW[node] / nN[node]) + neutral;
                    for (let i = first; i < end; i++) {
                        if (nN[i] > 0 && score.stamp[i] !== epoch) nMean[i] = winWeight * (nW[i] / nN[i]) + neutral;
                    }
                }
                let best;
                if (fenceGate && o.regionPrior > 0 && nN[node] >= o.regionPriorVisits && !this.regionPrimed.has(node) && s.wallsLeft[s.toMove] > 0) this.regionPriors(pool, node, s);
                if (boxOn && nN[node] >= o.boxPriorVisits && !this.boxPrimed.has(node) && s.wallsLeft[s.toMove] > 0) this.boxPriors(pool, node, s);
                if (parryOn && nN[node] >= o.blockParryVisits && !this.blockParried.has(node) && s.wallsLeft[s.toMove] > 0) this.blockParryPriors(pool, node, s);
                if (o.policy > 0 && !(depth === 0 && rootUct)) {
                    const scale = o.policy * Math.sqrt(nN[node] + 1);
                    const unvisited = movers && movers[depth] === (s.turn & 1) ? nMean[node] : 1 - nMean[node];
                    const keep = 1 - priorMix, even = priorMix / (end - first);
                    let bestU = -Infinity;
                    const hw = hW && movers ? hW[s.turn & 1] : null, hn = hw ? hN[s.turn & 1] : null;
                    for (let i = first; i < end; i++) {
                        const ni = nN[i];
                        let q = ni ? nMean[i] : unvisited;
                        if (hw) {
                            const mv = nMove[i];
                            if (mv >= histH0 && hn[mv] >= 2) q = (ni * q + histK * (unvisited + hw[mv] / hn[mv])) / (ni + histK);
                        }
                        const u = q + scale * (keep * pool.nPrior[i] + even) / (1 + ni);
                        if (u > bestU) { bestU = u; best = i; }
                    }
                } else if (nUnvisited[node] === 0) {
                    const pn = nN[node];
                    const cLogN = pn < LOG_TAB_SIZE ? cLogTab[pn] : cConst * Math.log(pn);
                    const cLogNSafe = cLogN * 1.000000000001;
                    best = first;
                    let bestU = nMean[first] + Math.sqrt(cLogN / nN[first]);
                    let ties = 1;
                    for (let i = first + 1; i < end; i++) {
                        const mi = nMean[i];
                        const d = bestU - mi;
                        const ni = nN[i];
                        // Conservative bound: strictly skips children that cannot tie or beat bestU.
                        if (d > 0 && d * d * ni > cLogNSafe) continue;
                        const u = mi + Math.sqrt(cLogN / ni);
                        if (u > bestU) { bestU = u; best = i; ties = 1; }
                        else if (u === bestU) { ties++; if (rand() * ties < 1) best = i; }
                    }
                } else {
                    best = -1;
                    let bestU = -Infinity, ties = 0, cLogN = -1, cLogNSafe = 0;
                    for (let i = first; i < end; i++) {
                        const ni = nN[i];
                        if (ni === 0) {
                            best = i; ties = 1;
                            let rem = nUnvisited[node] - 1;
                            for (i++; rem > 0; i++) {
                                if (nN[i] === 0) {
                                    rem--;
                                    ties++;
                                    if (rand() * ties < 1) best = i;
                                }
                            }
                            break;
                        }
                        if (cLogN < 0) {
                            const pn = nN[node];
                            cLogN = pn < LOG_TAB_SIZE ? cLogTab[pn] : cConst * Math.log(pn);
                            cLogNSafe = cLogN * 1.000000000001;
                        }
                        const mi = nMean[i];
                        const d = bestU - mi;
                        if (d > 0 && d * d * ni > cLogNSafe) continue;
                        const u = mi + Math.sqrt(cLogN / ni);
                        if (u > bestU) { bestU = u; best = i; ties = 1; }
                        else if (u === bestU) { ties++; if (rand() * ties < 1) best = i; }
                    }
                }
                node = best;
                if (movers) recordMover(depth + 1, s.turn & 1);
                path[++depth] = node;
                s.play(nMove[node]);
            }

            let win;
            const flag = nFlags[node];
            if (flag === FLAG_TERMINAL) {
                win = 1; // only the player who just moved can have won
            } else if (flag >= 2) {
                win = (flag - 2) * 0.5;
            } else if (nN[node] === 0 && node !== rootId) {
                win = this.leafValue(pool, node, s, movers ? movers[depth] : undefined);
            } else {
                // Expansion
                this.expand(pool, node, s);
                // Where the block-parry prior is on, it replaces this one: together they read py97 16 at 66% against 56%.
                if (o.parry > 0 && !parryOn && o.policy > 0 && movers && depth >= 2 && movers[depth - 1] === s.toMove &&
                    pool.nFirst[node] && pool.nLen[node] > 1) {
                    this.parryPriors(s, pool, node, path[depth - 2]);
                }
                // Re-read pool refs in case growPool reallocated.
                nFirst = pool.nFirst; nLen = pool.nLen; nFlags = pool.nFlags;
                nUnvisited = pool.nUnvisited; nN = pool.nN; nW = pool.nW; nMean = pool.nMean; nMove = pool.nMove;
                if (nLen[node] === 0) {
                    nFlags[node] = 3; // No legal move and neither pawn has won.
                    if (score) score.exact[node] = 0;
                    win = 0.5;
                } else {
                    let child = nFirst[node];
                    if (o.policy > 0) {
                        for (let i = child + 1, end = child + nLen[node]; i < end; i++) {
                            if (pool.nPrior[i] > pool.nPrior[child]) child = i;
                        }
                    } else child += (rand() * nLen[node]) | 0;
                    if (movers) recordMover(depth + 1, s.turn & 1);
                    s.play(nMove[child]);
                    node = child;
                    path[++depth] = node;
                    win = this.leafValue(pool, node, s, movers ? movers[depth] : undefined);
                }
            }

            let stepScore;
            if (score) {
                let margin = nFlags[node] === FLAG_NORMAL ? this.leafMargin : score.exact[node];
                const ours = movers ? movers[depth] === rootSide : depth & 1;
                if (delaying) {
                    // Cap the delay term at one step of margin across all lines.
                    const later = this._finishTurns(s, rootSide) - score.delayCenter;
                    const delay = Math.max(-0.5, Math.min(0.5, later / 4));
                    margin += ours ? delay * (1 - win) : -delay * win;
                }
                const moverCenter = ours ? center : -center;
                stepScore = 1 / (1 + Math.exp((moverCenter - margin) / o.scoreScale));
            }

            // Backpropagation along the recorded selection path.
            for (let d = depth; d >= 0; d--) {
                const cur = path[d];
                if (hW && movers && d > 0 && nMove[cur] >= histH0) {
                    const par = path[d - 1], pm = nN[par] > 0 ? (movers[d] === movers[d - 1] ? nMean[par] : 1 - nMean[par]) : 0.5;
                    hW[movers[d]][nMove[cur]] += win - pm;
                    hN[movers[d]][nMove[cur]]++;
                }
                const prevN = nN[cur];
                const newN = prevN + 1;
                nN[cur] = newN;
                const newW = prevN === 0 ? win : nW[cur] + win;
                nW[cur] = newW;
                const winMean = newW / newN;
                if (score) {
                    // Old visits still inform win rate. Only scores around this center can be averaged.
                    const fresh = prevN > 0 && score.stamp[cur] === epoch;
                    const count = fresh ? score.count[cur] + 1 : 1;
                    const sum = fresh ? score.sum[cur] + stepScore : stepScore;
                    score.count[cur] = count;
                    score.sum[cur] = sum;
                    score.stamp[cur] = epoch;
                    nMean[cur] = winWeight * winMean + weight * (sum / count);
                    if (!movers || movers[d] !== movers[d - 1]) stepScore = 1 - stepScore;
                } else {
                    nMean[cur] = winMean;
                }
                if (prevN === 0 && d > 0) nUnvisited[path[d - 1]]--;
                if (!movers || movers[d] !== movers[d - 1]) win = 1 - win;
            }
            if (nFlags[rootId] !== FLAG_NORMAL || (nFirst[rootId] > 0 && nLen[rootId] === 1)) break;
        }
        return iters;
    }

    // Puts rootState's wall layout into the distMap cache so hot root rollouts hit from iter 1.
    _warmRoot(rootState) {
        if (rootState.generic) return;
        const key = rootState.rules.key;
        if (this.dmRulesKey !== key) {
            if (this.dmRulesKey !== null) {
                nextDmGen++;
                if (nextDmGen === 0xffffffff) { dmGen.fill(0); nextDmGen = 1; }
                this.dmGen = nextDmGen;
            }
            this.dmRulesKey = key;
        }
        {
            const hl = rootState.hWallLo, hh = rootState.hWallHi, vl = rootState.vWallLo, vh = rootState.vWallHi;
            const g0 = rootState.goal[0], gen = this.dmGen;
            const h = hashWalls32(hl, hh, vl, vh, g0);
            const slot = h & DM_MASK;
            if (dmGen[slot] !== gen || dmGoal[slot] !== g0 || dmK0[slot] !== hl || dmK1[slot] !== hh || dmK2[slot] !== vl || dmK3[slot] !== vh) {
                dmGen[slot] = gen; dmGoal[slot] = g0; dmK0[slot] = hl; dmK1[slot] = hh; dmK2[slot] = vl; dmK3[slot] = vh;
                dmState[slot] = 0;
            }
        }
    }

    // Exact search for the biggest winning margin (his idea, 2026-12-01), used once the opponent has no walls.
    // We step forward or place a wall that lengthens the opponent's path at once (up to marginMaxWalls); the
    // opponent can only race, so it steps along a shortest path (any step when our pawn blocks them all). The margin is the steps the opponent still
    // needs when we arrive. Returns {move, margin} when we win in every line, else null (search as usual).
    // It deepens one wall at a time and keeps the deepest answer it finished within marginMaxMs: on a phone
    // without a JIT the full 4-wall search could take 12 s.
    marginSolve(root) {
        // A custom goal or barrier can make a longer step the only way around the other pawn.
        if (root.rules.custom) return null;
        const me = root.turn & 1, op = me ^ 1;
        if (root.wallsLeft[op] !== 0 || root.wallsLeft[me] === 0) return null;
        let nodes = 0;
        const deadline = now() + this.o.marginMaxMs;
        const NW = Q.NUM_MOVE_CODES;
        const solve = (st, wallsToTry, alpha, beta, top) => {
            if ((++nodes & 63) === 0 && now() > deadline) throw RangeError("margin search out of time");
            if (st.winner === me) return st.dist(op);
            if (st.winner === op) return -st.dist(me);
            const pb = new Int32Array(8), n = st.pawnMoves(pb);
            const kids = [];
            if ((st.turn & 1) === op) {
                const d0 = st.dist(op);
                for (let i = 0; i < n; i++) { const c = st.clone(); c.play(pb[i]); if (c.winner === op || c.dist(op) < d0) kids.push(c); }
                // Our pawn can stand in the way, so no step may bring it closer: then try every step it has
                // (Astra review, 2026-12-01). Before, an empty list counted as an endless win for us.
                if (kids.length === 0) for (let i = 0; i < n; i++) { const c = st.clone(); c.play(pb[i]); kids.push(c); }
                if (kids.length === 0) return -Infinity;  // no legal step: unknown, so not a forced win
                let best = Infinity;
                for (const c of kids) {
                    const v = solve(c, wallsToTry, alpha, beta, false);
                    if (v < best) best = v;
                    if (best < beta) beta = best;
                    if (alpha >= beta) break;
                }
                return best;
            }
            const d0 = st.dist(me), dOp = st.dist(op), moves = [];
            // Steps first, so a tie goes to finishing rather than an extra wall.
            for (let i = 0; i < n; i++) { const c = st.clone(); c.play(pb[i]); if (c.winner === me || c.dist(me) < d0) { kids.push(c); moves.push(pb[i]); } }
            if (wallsToTry > 0 && st.wallsLeft[me] > 0) {
                for (let m = H0; m < NW; m++) {
                    if (!st.canPlay(m)) continue;
                    const c = st.clone(); c.play(m);
                    if (c.dist(op) > dOp) { kids.push(c); moves.push(m); }
                }
            }
            // Best first, so alpha-beta cuts more: last depth's best move at the top, then the widest gap.
            const order = kids.map((c, k) => k);
            const gap = kids.map(c => c.dist(op) - c.dist(me));
            order.sort((a, b) => (top && moves[b] === this._marginMove) - (top && moves[a] === this._marginMove) || gap[b] - gap[a]);
            let best = -Infinity, bestMove = -1;
            for (const k of order) {
                const isWall = moves[k] >= H0;
                const v = solve(kids[k], wallsToTry - (isWall ? 1 : 0), alpha, beta, false);
                if (v > best) { best = v; bestMove = moves[k]; }
                if (best > alpha) alpha = best;
                if (alpha >= beta) break;
            }
            if (top) this._marginMove = bestMove;
            return best;
        };
        this._marginMove = -1;
        let result = null;
        for (let w = 0; w <= Math.min(this.o.marginMaxWalls, root.wallsLeft[me]); w++) {
            try {
                const margin = solve(root, w, -Infinity, Infinity, true);
                if (margin > 0 && margin < Infinity && this._marginMove >= 0) result = {move: this._marginMove, margin, walls: w};
            } catch (e) {
                if (e instanceof RangeError) break;
                throw e;
            }
        }
        return result;
    }

    // Thinking on the opponent's time. ponderStart(state) picks a tree for state (the opponent to
    // move): the branch our last search expected, or a fresh tree (after an undo or a forced move).
    // ponderStep(ms) grows it. When the real reply comes, chooseMove picks up the matching branch.
    ponderStart(state) {
        this.useEngine(state);
        const pool = this.pool;
        if (!pool || state.winner !== -1) return false;
        if (!state.generic && state.wallsLeft[0] === 0 && state.wallsLeft[1] === 0) return false; // exact endgame, no search
        let id = this._expectedChild(state);
        if (id < 0) id = this._resetPoolToRoot(pool);
        else if (pool.nodeCount > (pool.cap >> 1) && pool.nodeCount > 65536) {
            // Drop the moves we did not play now, on the opponent's time, so the tree has room to grow.
            id = this._compactSubtree(pool, id);
        }
        this.prevRoot = null; this.prevRootId = -1; this.prevState = null;
        this.ponderRootId = id;
        this.ponderState = state.clone();
        this.ponderIters = 0;
        this._warmRoot(state);
        if (this.pool.score) this._centerScore(this.pool.score, state);
        return true;
    }

    ponderStep(ms) {
        const left = this.o.ponderMaxIters - this.ponderIters;
        if (!this.ponderState || left <= 0 || this.pool.nodeCount >= this.o.ponderMaxNodes) return 0;
        this.newSolvesLeft = this.o.maxNewSolves;
        const n = this._search(this.pool, this.ponderState, this.ponderRootId, now() + ms, left, 0);
        this.ponderIters += n;
        return n;
    }

    // The node for prevState + lastMove (our last move played) if it is in the tree, else -1.
    // With state given, it must also be that position. Leaves that position in this.tmp.
    _expectedChild(state) {
        const pool = this.pool;
        const prev = this.prevRootId;
        if (!pool || prev < 0 || pool.nFirst[prev] === 0 || !this.prevState) return -1;
        const pFirst = pool.nFirst[prev], pEnd = pFirst + pool.nLen[prev];
        let mine = -1;
        for (let i = pFirst; i < pEnd; i++) {
            if (pool.nMove[i] === this.lastMove) { mine = i; break; }
        }
        if (mine < 0 || pool.nFlags[mine] !== FLAG_NORMAL) return -1;
        const tmp = (this.tmp = this.tmp || new this.s.constructor());
        tmp.copyFrom(this.prevState);
        tmp.play(this.lastMove);
        if (tmp.generic && tmp.toMove === this.prevState.toMove) return -1;
        if (state && !sameState(tmp, state)) return -1;
        return mine;
    }

    // When the search is nearly indifferent, take the move that gains the most steps of margin. His rule
    // (2026-12-01): win first, then "minimize moves till winning and maximize its win amount".
    // - A pawn move gains the steps it takes toward the goal (1 forward, 0 sideways, -1 back).
    // - A wall gains what it adds to the opponent's shortest path. A wall that adds nothing loses to a forward
    //   step: Expert walled off a pocket that was already a dead end in his game (2026-12-01), because every move
    //   scored as a win and the search could not tell them apart.
    // - Ties keep the search's pick: a wall worth 1 step is worth the same as a step, and it may set up a later wall.
    // Walls only change hands once the bot is clearly winning (marginFrom): there a wall that adds nothing gives way
    // to a step, and a wall worth 2+ steps replaces a step. Below that, the search's walls stand, and only a pawn
    // move that doesn't go forward is swapped for a forward one. Without that step rule a winning or losing bot
    // wanders back and forth and a human catches up (Jason's game, 2026-11-28).
    // A fence that changes neither route now nor what either side's fences can still do to them is a pass.
    passFence(s, move) {
        const tmp = (this.passState = this.passState || new s.constructor());
        tmp.copyFrom(s);
        tmp.play(move);
        if (tmp.dist(0) !== s.dist(0) || tmp.dist(1) !== s.dist(1)) return false;
        if (s.shape.cells > 81 || (s.wallsLeft[0] > 20 && s.wallsLeft[1] > 20)) {
            if (tmp.regionSize(0) !== s.regionSize(0) || tmp.regionSize(1) !== s.regionSize(1)) return false;
            if (s.rules.goals[0].length > 1 || s.rules.goals[1].length > 1) {
                const lam = this.o.sealRaceLambda;
                if (tmp.tubeCost(0, lam)?.edges !== s.tubeCost(0, lam)?.edges ||
                    tmp.tubeCost(1, lam)?.edges !== s.tubeCost(1, lam)?.edges) return false;
            }
        }
        const before = s.attackability(true), after = tmp.attackability(true);
        return [0, 1].every(p => before[p].count === after[p].count && before[p].steps === after[p].steps &&
            Math.abs(before[p].setups - after[p].setups) < 1e-9);
    }

    // His rule (2026-12-03): a lost bot never places a fence that does nothing. "at that point at least moving
    // gets you one step closer, but if you're dead lost, then at least try to do the fences". So an empty fence
    // gives way to the fence that lengthens his path most, or else to the best step toward the goal. Off on standard
    // 9x9: at 3% in 5-vs-unlimited games it cut empty fences (6 vs 10) but lost by more (18.8 vs 16.5 steps).
    // His ask (2026-12-04, 7x7 center, games gyf1 and wz1h): at 0-3% it still placed fences that changed his route
    // by nothing, losing by more than it had to. On generic boards this is on below 5%. At 500 ms on 7x7 center
    // with 10 fences it scored 19 of 38 against the old Expert, margins within noise (6.3 lost vs 6.1 won).
    // It also runs after the lost bot's delay choice, which skipped it in 0.17.38 (his 9x9 game va3j, ply 45).
    _dropEmptyWall(root, rootState, best) {
        const h0 = rootState.H0 ?? H0;
        const below = rootState.generic ? this.o.noEmptyWallsBelowGeneric : this.o.noEmptyWallsBelow;
        if (best.move < h0 || (best.n ? best.w / best.n : 0) >= below) return best;
        const t = rootState.turn & 1, op = 1 - t;
        const map = rootState.distMap(t, this.map0), here = map[rootState.pos[t]], opDist = rootState.dist(op);
        const tmp = (this.gainState = this.gainState || new this.s.constructor());
        const gain = ch => {
            if (ch.move < h0) return here - map[ch.move];
            tmp.copyFrom(rootState);
            tmp.play(ch.move);
            return tmp.dist(op) - opDist;
        };
        if (gain(best) > 0 || this.closesOwnBox(rootState, best.move) || this.closesOwnPocket(rootState, best.move)) return best;
        let wall = null, wallGain = 0, step = null, stepGain = -Infinity;
        for (const ch of root.children) {
            if (ch.n === 0) continue;
            const g = gain(ch);
            if (ch.move >= h0) {
                if (g > wallGain || (g === wallGain && wall && ch.n > wall.n)) { wall = ch; wallGain = g; }
            } else if (g > stepGain || (g === stepGain && ch.n > step.n)) { step = ch; stepGain = g; }
        }
        return wall || step || best;
    }

    preferProgress(root, rootState, best) {
        // His catch (2026-12-04, 7x7 center, ply 12): sure it was winning, the bot put a fence behind its own pawn
        // that changed nothing for either side. A pass gives way to the most searched move that does something.
        // Exact waiting games, where a pass can be the point, are solved before the search (waiting.js).
        const mean = x => (x.n ? x.w / x.n : 0);
        if (rootState.generic && this.o.noPassFences && best.move >= rootState.H0 && this.passFence(rootState, best.move)) {
            let alt = null;
            for (const ch of root.children) {
                if (ch === best || ch.n === 0 || (alt && ch.n <= alt.n)) continue;
                if (ch.move >= rootState.H0 && this.passFence(rootState, ch.move)) continue;
                alt = ch;
            }
            // Only a tiebreak, not a veto (2026-12-05, bot-vs-bot on 11x11): the rule threw away the first piece of a
            // barrier. At ply 3 the search gave hh6 27,042 of 32,000 looks at 84% and the rule played ve7 at 70%; in the
            // unlimited game it swapped vb9 at 55% for a pawn step at 41%, and that side lost by one step.
            if (alt && mean(alt) >= mean(best) - this.o.passTol) best = alt;
        }
        const t = rootState.turn & 1, op = 1 - t;
        const map = rootState.distMap(t, this.map0);
        const here = map[rootState.pos[t]];
        const bestMean = mean(best);
        const losing = bestMean < 0.1; // original heuristic: when lost, keep racing
        // Short of a near-sure win, the search's wall stands: overriding its wall timing in close games leaned
        // toward winning by less and losing by more (2026-12-01, against the same Strong: 7.7 vs 9.6 steps won).
        const opDist = rootState.dist(op);
        const tmp = (this.gainState = this.gainState || new this.s.constructor());
        const h0 = rootState.H0 ?? H0;
        // His catch (2026-12-05, his 13x13 win dkn8): with unlimited fences every move read 99-100%, so "most steps
        // gained" picked a walk each time. At ply 17 ve13 would have sealed its corridor (what his fences could add
        // to its walk: 55 -> 12 steps, forced-walk race behind 6 -> ahead 47), and it stepped to h13 instead. On the
        // region-gate boards, progress is the balance after the move: routes, what each side's fences can still add,
        // and seal cost. 7x7 and 9x9 with 20 or fewer fences keep the step count.
        // 0.17.59 (his 13x13 game zvr1, moves 37-53: "it absolutely needed to extend my path like i did to it", "it
        // doesn't actually matter if the bot never actually extends my path"): his open region is a promise, not
        // steps, so it no longer counts here. What counts for the mover is what it has done to his route plus what
        // its next fence would add (on an open board no single fence adds a step, but hf3 then ve2 adds 4), against
        // its own route plus what his fences can still add to it.
        // 0.17.62: only from 13x13 (balanceMinCells). Every position he flagged was 13x13 or bigger, and bot-vs-bot
        // against 0.17.57 it won 7 of 20 from his 11x11 starts and 3 of 6 on 9x9 (21 of 58 over all sizes).
        const regionGate = this.o.balanceProgress && rootState.generic && rootState.shape.cells >= this.o.balanceMinCells &&
            (rootState.shape.cells > 81 || (rootState.wallsLeft[0] > 20 && rootState.wallsLeft[1] > 20));
        const balance = st => {
            const o = this.o;
            const mine = Math.min(o.regionRate * Math.max(0, st.regionSize(t) - st.dist(t)), st.wallsLeft[op]);
            const next = st.wallsLeft[t] > 0 ? st.attackability(false)[op].biggest : 0;
            return st.dist(op) + next - st.dist(t) - this.regionWeight(st) * mine +
                o.sealK * (Math.min(this.seal(st, op), st.wallsLeft[t]) - Math.min(this.seal(st, t), st.wallsLeft[op]));
        };
        let base = 0;
        if (regionGate) { tmp.copyFrom(rootState); base = balance(tmp); }
        const gain = ch => {
            tmp.copyFrom(rootState);
            tmp.play(ch.move);
            if (regionGate) return balance(tmp) - base;
            if (ch.move < h0) return here - map[ch.move];
            return tmp.dist(op) - opDist;
        };
        // His rule (2026-12-03): a lost bot never places a fence that does nothing (see _dropEmptyWall).
        const kept = this._dropEmptyWall(root, rootState, best);
        if (kept !== best) return kept;
        if (best.move >= h0 && bestMean < this.o.marginFrom) return best;
        // 18x18 and 19x19 with bigMarginRoom: the search's own score counts the open room, and the gains below don't
        // (o6fm 113: vm12 led the search at 1.2% and this swapped in the step c19 at 0.5%). The search's pick stands.
        if (this.marginRoom) return best;
        const floor = losing ? -Infinity : bestMean - this.o.progressMargin;
        const wallsMayReplace = !losing && bestMean >= this.o.marginFrom;
        let pick = best, pickGain = gain(best);
        for (const ch of root.children) {
            if (ch === best || ch.n === 0 || mean(ch) < floor) continue;
            const isWall = ch.move >= h0;
            if (isWall && !wallsMayReplace) continue;
            const g = gain(ch);
            const better = g > pickGain ||
                (g === pickGain && pick !== best && (pick.move >= h0) === isWall && ch.n > pick.n);
            if (better) { pick = ch; pickGain = g; }
        }
        return pick;
    }

    // If rootState is the position after our last move plus one opponent move, return the
    // matching grandchild id of the last search tree (detached), else -1.
    reuseRoot(rootState) {
        const pool = this.pool;
        if (!pool) return -1;
        let mine;
        const tmp = (this.tmp = this.tmp || new this.s.constructor());
        if (this.ponderState) {
            mine = this.ponderRootId;
            tmp.copyFrom(this.ponderState);
        } else {
            mine = this._expectedChild(null);
        }
        this.ponderState = null;
        if (mine < 0 || pool.nFirst[mine] === 0) return -1;
        if (tmp.winner !== -1 || tmp.turn + 1 !== rootState.turn) return -1;
        const op = tmp.turn & 1;
        let x = -1;
        if (tmp.pos[op] !== rootState.pos[op]) x = rootState.pos[op];
        else if (tmp.generic) {
            const id = rootState.fences.findIndex((f, i) => f === 2 && tmp.fences[i] !== 2);
            if (id >= 0) x = tmp.H0 + id;
        } else {
            const dhLo = tmp.hWallLo ^ rootState.hWallLo;
            const dhHi = tmp.hWallHi ^ rootState.hWallHi;
            const dvLo = tmp.vWallLo ^ rootState.vWallLo;
            const dvHi = tmp.vWallHi ^ rootState.vWallHi;
            if (dhLo !== 0) x = H0 + (31 - Math.clz32(dhLo & -dhLo));
            else if (dhHi !== 0) x = H0 + 32 + (31 - Math.clz32(dhHi & -dhHi));
            else if (dvLo !== 0) x = V0 + (31 - Math.clz32(dvLo & -dvLo));
            else if (dvHi !== 0) x = V0 + 32 + (31 - Math.clz32(dvHi & -dvHi));
        }
        const mFirst = pool.nFirst[mine], mEnd = mFirst + pool.nLen[mine];
        let g = -1;
        for (let i = mFirst; i < mEnd; i++) {
            if (pool.nMove[i] === x) { g = i; break; }
        }
        if (g < 0 || pool.nFlags[g] !== FLAG_NORMAL) return -1;
        tmp.play(x);
        if (!sameState(tmp, rootState)) return -1;
        pool.nMove[g] = 255;
        if (pool.nodeCount > (pool.cap >> 1) && pool.nodeCount > 65536) {
            return this._compactSubtree(pool, g);
        }
        return g;
    }

    // Estimated finish margin from the side to move, in steps.
    estimatedMargin(s, dm, dop) {
        const t = s.turn & 1;
        const dw = Math.min(s.wallsLeft[t], 10) - Math.min(s.wallsLeft[t ^ 1], 10);
        return dop - dm + this.o.tempo + this.scoreWallW * dw;
    }

    // Win chance of a freshly reached node. Exact nodes stop expanding, but still have a score.
    leafValue(pool, nodeId, s, mover = (s.turn & 1) ^ 1) {
        const score = pool.score;
        if (s.winner !== -1) {
            pool.nFlags[nodeId] = FLAG_TERMINAL;
            if (score) score.exact[nodeId] = s.dist(s.winner ^ 1);
            return 1;
        }
        if (!s.generic && s.wallsLeft[0] === 0 && s.wallsLeft[1] === 0) {
            const tab = this.raceTable(s);
            if (tab) {
                const ex = 1 - tab.valueToMove(s);
                pool.nFlags[nodeId] = 2 + Math.round(ex * 2);
                if (score) {
                    const t = s.turn & 1;
                    score.exact[nodeId] = -this.estimatedMargin(s, s.dist(t), s.dist(t ^ 1));
                }
                return ex;
            }
        }
        // Learned evaluation (neteval.js): P(side to move wins), so flip it to the player who just moved.
        // netMix blends it with the hand-made race evaluation (1 = net only). Net first: evaluate() plays on s.
        const net = this.o.net;
        if (net) {
            let vn;
            if (score) {
                const d = this.netDists, t = s.turn & 1;
                d[0] = NaN;
                vn = net.value(s, d);
                if (t !== mover) vn = 1 - vn;
                // Custom nets can supply just a win chance.
                this.leafMargin = (t === mover ? 1 : -1) * (Number.isNaN(d[0])
                    ? this.estimatedMargin(s, s.dist(t), s.dist(t ^ 1))
                    : this.estimatedMargin(s, d[0], d[1]));
            } else {
                vn = net.value(s);
                if ((s.turn & 1) !== mover) vn = 1 - vn;
            }
            const mix = this.o.netMix;
            return mix >= 1 ? vn : mix * vn + (1 - mix) * this.evaluate(s, false, mover);
        }
        return this.evaluate(s, score !== null, mover);
    }

    firstMove(st) {
        const t = st.turn & 1;
        const n = st.pawnMoves(this.pawnBuf);
        const fwd = st.pos[t] + (t === st.rules.topPawn ? 9 : -9);
        const bestD = st.cellDists(t, this.pawnBuf, n, this.distBuf, 1);
        for (let i = 0; i < n; i++) if (this.pawnBuf[i] === fwd && this.distBuf[i] === bestD) return fwd;
        return -1;
    }

    expand(pool, nodeId, s) {
        const t = s.turn & 1, op = t ^ 1;
        const pb = this.pawnBuf;
        const np = s.pawnMoves(pb);

        // A pawn move that wins now is the only move worth considering, except below the root when
        // scoring finish margin on multi-goal boards with plentiful fences (the winner may fence first to win by more).
        const wins = s.rules.wins, pawnBit = 1 << t;
        for (let i = 0; i < np; i++) {
            const c = pb[i];
            if (wins[c] & pawnBit) {
                const pocketMargin = this.o.pocketMargin > 0 && s.generic && s.shape.cells < this.o.bigMinCells && this.o.scoreWeight > 0 &&
                    s.wallsLeft[t] > 0 && s.turn > this.searchRootTurn &&
                    (s.rules.goals[0].length > 1 || s.rules.goals[1].length > 1) &&
                    Math.min(s.wallsLeft[0], s.wallsLeft[1]) > this.o.pocketMinFences && this.pocketNear(s) > 0;
                if (!pocketMargin) {
                    const first = this._allocChildren(pool, nodeId, 1);
                    pool.nMove[first] = c;
                    pool.nPrior[first] = 1;
                    return;
                }
                break;
            }
        }

        if (s.generic) { this.expandAny(pool, nodeId, s, np); return; }

        const cb = this.childBuf;
        let nc = 0;
        if (this.o.policy > 0 || s.rules.custom || s.wallsLeft[op] > 0 || s.wallsLeft[t] === 0) {
            // All pawn moves. (With no walls on either side, pruning to shortest steps can
            // throw away the only winning move, so keep them all; the solver usually decides first.)
            for (let i = 0; i < np; i++) cb[nc++] = pb[i];
        } else {
            // Original heuristic: opponent has no walls, so only shortest-path pawn moves.
            const bestD = s.cellDists(t, pb, np, this.distBuf, 1);
            for (let i = 0; i < np; i++) if (this.distBuf[i] === bestD) cb[nc++] = pb[i];
        }

        if (s.wallsLeft[t] > 0) {
            const m4 = this.m4;
            let mhLo = 0, mhHi = 0, mvLo = 0, mvHi = 0;
            if (s.wallsLeft[op] > 0 || this.o.wallSet === "union") {
                s.probableWallMasks(m4);
                mhLo = m4[0]; mhHi = m4[1]; mvLo = m4[2]; mvHi = m4[3];
            }
            if (s.wallsLeft[op] === 0 || this.o.wallSet === "union") {
                this.markPathBlockingWallMasks(s, op, m4);
                mhLo |= m4[0]; mhHi |= m4[1]; mvLo |= m4[2]; mvHi |= m4[3];
            }

            if (np === 0) {
                // A pawn blocked by the other pawn may still have a legal fence elsewhere.
                mhLo = s.hOkLo; mhHi = s.hOkHi; mvLo = s.vOkLo; mvHi = s.vOkHi;
            }

            // Compute all 128 two-point contact bits in parallel (~30 bitwise ops total).
            const t4 = this.t4;
            s.touchesTwoMasks(t4);
            const needHLo = mhLo & t4[0], needHHi = mhHi & t4[1];
            const needVLo = mvLo & t4[2], needVHi = mvHi & t4[3];

            if ((needHLo | needHHi | needVLo | needVHi) === 0) {
                // Fast path: no candidate wall touches two points, so all are legal without path checks.
                let x = mhLo;
                while (x !== 0) { cb[nc++] = H0 + (31 - Math.clz32(x & -x)); x &= x - 1; }
                x = mhHi;
                while (x !== 0) { cb[nc++] = H0 + 32 + (31 - Math.clz32(x & -x)); x &= x - 1; }
                x = mvLo;
                while (x !== 0) { cb[nc++] = V0 + (31 - Math.clz32(x & -x)); x &= x - 1; }
                x = mvHi;
                while (x !== 0) { cb[nc++] = V0 + 32 + (31 - Math.clz32(x & -x)); x &= x - 1; }
            } else {
                // Witness-path filter: only walls cutting pawn p's witness path can disconnect p.
                s.pathCutMasks(0, this.cut0);
                s.pathCutMasks(1, this.cut1);
                const chk0HLo = needHLo & this.cut0[0], chk1HLo = needHLo & this.cut1[0], testHLo = chk0HLo | chk1HLo;
                const chk0HHi = needHHi & this.cut0[1], chk1HHi = needHHi & this.cut1[1], testHHi = chk0HHi | chk1HHi;
                const chk0VLo = needVLo & this.cut0[2], chk1VLo = needVLo & this.cut1[2], testVLo = chk0VLo | chk1VLo;
                const chk0VHi = needVHi & this.cut0[3], chk1VHi = needVHi & this.cut1[3], testVHi = chk0VHi | chk1VHi;

                let x = mhLo;
                while (x !== 0) {
                    const bit = x & -x;
                    const k = 31 - Math.clz32(bit);
                    x &= x - 1;
                    if ((testHLo & bit) === 0 || s.canPlaceHChecked(k, (chk0HLo & bit) !== 0, (chk1HLo & bit) !== 0)) cb[nc++] = H0 + k;
                }
                x = mhHi;
                while (x !== 0) {
                    const bit = x & -x;
                    const k = 32 + (31 - Math.clz32(bit));
                    x &= x - 1;
                    if ((testHHi & bit) === 0 || s.canPlaceHChecked(k, (chk0HHi & bit) !== 0, (chk1HHi & bit) !== 0)) cb[nc++] = H0 + k;
                }
                x = mvLo;
                while (x !== 0) {
                    const bit = x & -x;
                    const k = 31 - Math.clz32(bit);
                    x &= x - 1;
                    if ((testVLo & bit) === 0 || s.canPlaceVChecked(k, (chk0VLo & bit) !== 0, (chk1VLo & bit) !== 0)) cb[nc++] = V0 + k;
                }
                x = mvHi;
                while (x !== 0) {
                    const bit = x & -x;
                    const k = 32 + (31 - Math.clz32(bit));
                    x &= x - 1;
                    if ((testVHi & bit) === 0 || s.canPlaceVChecked(k, (chk0VHi & bit) !== 0, (chk1VHi & bit) !== 0)) cb[nc++] = V0 + k;
                }
            }
        }

        if (nc === 0) return;
        const first = this._allocChildren(pool, nodeId, nc);
        const nMove = pool.nMove;
        for (let i = 0; i < nc; i++) nMove[first + i] = cb[i];
        if (this.o.policy > 0) this.setMovePriors(s, pool, first, nc);
    }

    expandAny(pool, nodeId, s, np) {
        const t = s.toMove, op = t ^ 1, moves = this.childBuf, priors = this.anyPriors;
        const map = s.distanceMap(t), here = map[s.pos[t]], there = s.dist(op);
        let count = np, sum = 0;
        // On single-goal routes, a quiet fence can shore up the only way through.
        const weight = attackWeight(Math.min(s.wallsLeft[0], s.wallsLeft[1]));
        const narrow = weight > 0 && (s.rules.goals[0].length === 1 || s.rules.goals[1].length === 1);
        const priorSlope = narrow ? 1.6 - 0.65 * weight : 1.6;
        for (let i = 0; i < np; i++) {
            moves[i] = this.pawnBuf[i];
            priors[i] = this.movePrior(here - map[moves[i]], 0, priorSlope);
            sum += priors[i];
        }
        if (s.wallsLeft[t] > 0) {
            const prune = this.o.pruneWalls !== false && s.H0 > 81 && np > 0;
            // Fable 5.2 (2026-12-04): on big boards also keep fences beside each side's route after its worst single
            // block. The attack numbers are cached from this node's leaf score, so this costs about two route searches.
            let keep = null;
            if (prune && this.o.blockKeep) {
                const att = s.attackability(true);
                keep = s.markBlockRoutes([att[0].fence, att[1].fence]);
            }
            // Fable 5.2 (2026-12-05): box fences sit off both routes, so the pruned list never had them.
            if (prune && (this.sealKeep || this.boxKeep)) {
                const cells = s.shape.cells;
                const buf = this.keepBuf && this.keepBuf.length === cells ? this.keepBuf : (this.keepBuf = new Uint8Array(cells));
                if (keep) buf.set(keep); else buf.fill(0);
                keep = buf;
                if (this.sealKeep) {
                    for (let i = 0; i < cells; i++) keep[i] |= this.sealKeep[i];
                    // One move deep the root's marks are stale: after vm9 (4sz9 move 17) only his tube after hn9 held hr11.
                    if (s.turn - this.searchRootTurn === 1) {
                        s.tubeCost(t, this.o.sealRaceLambda, keep);
                        this._markTubesAfterAttacks(s, t, keep);
                    }
                }
                if (this.boxKeep) for (let i = 0; i < cells; i++) keep[i] |= this.boxKeep[i];
            }
            const candidates = s.wallCandidates(prune, keep), distances = this.fenceDists;
            const cost = s.wallsLeft[t] > 20 ? 1 : this.o.wallWeight;
            let allCuts = null;
            if (this.o.pathCut) {
                allCuts = this.allCuts && this.allCuts.length === s.fences.length ? this.allCuts : (this.allCuts = new Uint8Array(s.fences.length));
                allCuts.fill(0);
                s.markAllPaths(op, allCuts);
            }
            // His lesson (2026-12-04, 11x11 game 4cid): a fence that cuts the route the other side would fall back on
            // after its best single block makes that block deadly (hj7 raised ve7 from +2 to +14). It adds no steps
            // now, so the prior gave it almost nothing and the search never saw it coming.
            let backup = null, block = -1;
            if (this.o.backupCut && s.turn - this.searchRootTurn <= this.o.backupDepth) {
                block = s.attackability(true)[op].fence;
                if (block >= 0) {
                    backup = this.backupBuf && this.backupBuf.length === s.fences.length ? this.backupBuf : (this.backupBuf = new Uint8Array(s.fences.length));
                    backup.fill(0);
                    s.markBackupPaths(op, block, backup);
                }
            }
            let ownSide = null, opSide = null, opPath = null;
            const pocketP = this.o.pocketPrior > 0 && s.shape.cells < this.o.bigMinCells &&
                (s.rules.goals[0].length > 1 || s.rules.goals[1].length > 1) &&
                Math.min(s.wallsLeft[0], s.wallsLeft[1]) > this.o.pocketMinFences ? this.o.pocketPrior * this.pocketNear(s) : 0;
            if (pocketP > 0) {
                const nf = s.fences.length;
                ownSide = this.ownSideBuf && this.ownSideBuf.length === nf ? this.ownSideBuf : (this.ownSideBuf = new Uint8Array(nf));
                opSide = this.opSideBuf && this.opSideBuf.length === nf ? this.opSideBuf : (this.opSideBuf = new Uint8Array(nf));
                opPath = this.opPathBuf && this.opPathBuf.length === nf ? this.opPathBuf : (this.opPathBuf = new Uint8Array(nf));
                ownSide.fill(0); opSide.fill(0); opPath.fill(0);
                s.tubeCost(t, this.o.sealRaceLambda, null, ownSide, null);
                s.tubeCost(op, this.o.sealRaceLambda, null, opSide, opPath);
            }
            for (const id of candidates) {
                if (!s.fenceDistances(id, distances)) continue;
                let delta = distances[op] - there - (distances[t] - here);
                // His catch (2026-12-04, 11x11 center, game 4cid): his hj7 cut one of the bot's two equal routes, so it
                // added no steps and got almost no prior; his next fence (ve7) cut the other and took its route from
                // 11 to 25. A fence on the other side's route that leaves its length the same still cuts a path.
                if (allCuts && distances[op] === there && (allCuts[id] & (1 << op))) delta += this.o.pathCut;
                if (backup && id !== block && distances[op] === there && (backup[id] & (1 << op))) delta += this.o.backupCut;
                if (pocketP > 0) delta += pocketP * (0.5 * (ownSide[id] - opSide[id]) + 0.5 * opPath[id]);
                moves[count] = s.H0 + id;
                priors[count] = this.movePrior(delta, cost, priorSlope);
                sum += priors[count++];
            }
        }
        if (count === 0) return;
        const first = this._allocChildren(pool, nodeId, count);
        for (let i = 0; i < count; i++) {
            pool.nMove[first + i] = moves[i];
            pool.nPrior[first + i] = priors[i] / sum;
        }
    }

    // Parry prior (Fable 5.2, 2026-12-05). y = the other side's best single block against the side to move, by a full
    // scan of the fences on its route, net of what y costs the blocker. If y nets blockParryMin steps or more, each fence x
    // of the mover gets prior credit blockParry x (y's gain now - y's gain once x is down). That gain is 0 when x takes
    // y's slot or makes y illegal. Runs once per node, when it reaches blockParryVisits visits.
    blockParryPriors(pool, node, s) {
        this.blockParried.add(node);
        const t = s.toMove, op = t ^ 1, first = pool.nFirst[node], end = first + pool.nLen[node];
        const c = this.parryScratch || (this.parryScratch = s.clone());
        c.copyFrom(s);
        c.layout = null;
        const d = this.parryD || (this.parryD = [0, 0]), here = c.dist(t), there = c.dist(op);
        c.markPaths();
        let pY = -1, pG = 0;
        for (let y = 0; y < c.fences.length; y++) {
            if (c.fences[y] || !(c.cut[y] & (1 << t)) || !c.fenceDistances(y, d)) continue;
            const g = d[t] - here - (d[op] - there);
            if (g > pG) { pG = g; pY = y; }
        }
        if (pY < 0 || pG < this.o.blockParryMin) return;
        const cf = c.shape.conflicts, H0 = c.H0, cells = c.shape.cells;
        // Same prior formula as expandAny, so the credit is capped the way Fable's test copy capped it.
        const weight = attackWeight(Math.min(c.wallsLeft[0], c.wallsLeft[1]));
        const slope = weight > 0 && (c.rules.goals[0].length === 1 || c.rules.goals[1].length === 1) ? 1.6 - 0.65 * weight : 1.6;
        const cost = c.wallsLeft[t] > 20 ? 1 : this.o.wallWeight;
        const buf = this.parryBuf && this.parryBuf.length === cells ? this.parryBuf : (this.parryBuf = new Int16Array(cells));
        let sum = 0;
        for (let i = first; i < end; i++) {
            const move = pool.nMove[i], id = move - H0;
            if (move >= H0 && id !== pY && c.fenceDistances(id, d)) {
                let after = 0;
                if (cf[id * 3] !== pY && cf[id * 3 + 1] !== pY && cf[id * 3 + 2] !== pY) {
                    const bx = c.closeFence(id), by = c.closeFence(pY);
                    const dT = c.buildDistanceMap(t, buf)[c.pos[t]], dO = c.buildDistanceMap(op, buf)[c.pos[op]];
                    c.restoreFence(pY, by); c.restoreFence(id, bx);
                    if (dT !== 32767 && dO !== 32767) after = Math.max(0, dT - d[t]);
                }
                if (after < pG) {
                    const delta = d[op] - there - (d[t] - here);
                    pool.nPrior[i] *= this.movePrior(delta + this.o.blockParry * (pG - after), cost, slope) / this.movePrior(delta, cost, slope);
                }
            }
            sum += pool.nPrior[i];
        }
        if (sum > 0) for (let i = first; i < end; i++) pool.nPrior[i] /= sum;
    }

    // Sealing hint (his forced-walk idea, 2026-12-05): his ha7/ve4 (9qmm), hi7 (qsji), hg7 (65vv) changed no route,
    // so they got almost no visits, yet each cut his own region by 60-90 squares. Each of the mover's fences gets prior
    // credit regionPrior x (exposure it takes off its own region - exposure it takes off the other side's), exposure as
    // in regionBalance. Runs once per node, at regionPriorVisits visits.
    regionPriors(pool, node, s) {
        this.regionPrimed.add(node);
        const o = this.o, t = s.toMove, op = t ^ 1, first = pool.nFirst[node], end = first + pool.nLen[node];
        const c = this.regionScratch || (this.regionScratch = s.clone());
        c.copyFrom(s);
        c.layout = null;
        const cells = c.shape.cells, H0 = c.H0;
        const buf = this.regionBuf && this.regionBuf.length === cells ? this.regionBuf : (this.regionBuf = new Int16Array(cells));
        const ex = (p, w) => Math.min(o.regionRate * Math.max(0, c.regionSize(p) - c.buildDistanceMap(p, buf)[c.pos[p]]), w);
        const mine0 = ex(t, s.wallsLeft[op]), theirs0 = ex(op, s.wallsLeft[t] - 1);
        const cost = c.wallsLeft[t] > 20 ? 1 : o.wallWeight;
        let sum = 0;
        for (let i = first; i < end; i++) {
            const move = pool.nMove[i];
            if (move >= H0) {
                const id = move - H0, before = c.closeFence(id);
                const gain = (mine0 - ex(t, s.wallsLeft[op])) - (theirs0 - ex(op, s.wallsLeft[t] - 1));
                c.restoreFence(id, before);
                if (gain !== 0) pool.nPrior[i] *= this.movePrior(o.regionPrior * gain, 0) / this.movePrior(0, 0);
            }
            sum += pool.nPrior[i];
        }
        if (sum > 0) for (let i = first; i < end; i++) pool.nPrior[i] /= sum;
    }

    regionWeight(s) {
        return s.shape.cells >= this.o.bigMinCells ? this.o.bigRegionK : this.o.regionK;
    }

    // On 18x18 and 19x19 seal cost only counts during the opening wall race, while a side's region is still most of
    // the board (Fable 5.2, 12/5: in o6fm it jumped between 1 and 9 from move 40 to 141 while the bot's region barely
    // moved, up to 8 steps of noise in every leaf). After that the box takes over.
    seal(s, p, region = -1) {
        const big = s.shape.cells >= this.o.bigMinCells;
        if (big && (region < 0 ? s.regionSize(p) : region) <= this.o.sealShare * s.shape.cells) return 0;
        return s.sealCost(p, big ? this.o.sealMinCut : 0);
    }

    // The box for each side at the search root (State.boxCut), or none. boxKeep marks the squares on both sides of
    // every box edge, so the pruned fence list keeps the fences that close them.
    setBoxes(root) {
        this.boxes = null;
        this.boxKeep = null;
        if (!root) return;
        const o = this.o, cells = root.shape.cells;
        const rate = Math.round(100 * this.regionWeight(root) * (o.boxRate > 0 ? o.boxRate : o.regionRate)), price = Math.round(100 * o.boxPrice);
        this.boxes = [root.boxCut(0, rate, price), root.boxCut(1, rate, price)];
        const keep = new Uint8Array(cells), cols = root.shape.cols;
        for (const box of this.boxes) {
            if (!box) continue;
            for (let i = 0; i < box.n; i++) {
                const v = box.cell[i], k = box.bit[i];
                keep[v] = 1;
                keep[k === 1 ? v - cols : k === 2 ? v + cols : k === 4 ? v - 1 : v + 1] = 1;
            }
        }
        this.boxKeep = keep;
    }

    // A fence that seals or narrows the mover's own pocket (shrinking its region or tube) is not empty even when
    // losing: it caps how many extra steps the winner can force before finishing.
    closesOwnPocket(s, move) {
        if (!s.generic || move < s.H0) return false;
        const t = s.turn & 1;
        if (!(s.shape.cells > 81 || (s.wallsLeft[0] > 20 && s.wallsLeft[1] > 20))) return false;
        const tmp = (this.pocketTmp = this.pocketTmp || new s.constructor());
        tmp.copyFrom(s);
        tmp.play(move);
        if (tmp.regionSize(t) < s.regionSize(t)) return true;
        if (s.rules.goals[t].length > 1) {
            const lam = this.o.sealRaceLambda;
            const before = s.tubeCost(t, lam), after = tmp.tubeCost(t, lam);
            if (before && after && after.edges < before.edges) return true;
        }
        return false;
    }

    // A fence that closes an open edge of the mover's own box is not empty, even when it changes no route
    // (o6fm 119: vm19 vm17 vm15 vm13 sealed a 48-square room with both routes unchanged).
    closesOwnBox(s, move) {
        const box = this.marginRoom && this.boxes ? this.boxes[s.turn & 1] : null, h0 = s.H0 ?? H0;
        if (!box || move < h0) return false;
        const before = this.boxOpen(s, box), tmp = (this.boxTmp = this.boxTmp || new this.s.constructor());
        tmp.copyFrom(s);
        tmp.play(move);
        return this.boxOpen(tmp, box) < before;
    }

    boxOpen(s, box) {
        let n = 0;
        for (let i = 0; i < box.n; i++) if (s.open[box.cell[i]] & box.bit[i]) n++;
        return n;
    }

    // Fable 5.2 (2026-12-05), his o6fm catch "it didn't try to box itself in too much": a fence earns prior credit for
    // each edge of the mover's box it closes (boxPrice steps each), minus each edge of his box, since closing his box
    // finishes his seal for him (qm9c va11). Runs once per node, at boxPriorVisits visits.
    boxPriors(pool, node, s) {
        this.boxPrimed.add(node);
        const o = this.o, t = s.toMove, mine = this.boxes[t], theirs = this.boxes[t ^ 1];
        const c = this.boxScratch || (this.boxScratch = s.clone());
        c.copyFrom(s);
        c.layout = null;
        const m0 = mine ? this.boxOpen(c, mine) : 0, h0 = theirs ? this.boxOpen(c, theirs) : 0;
        if (m0 === 0 && h0 === 0) return;
        const first = pool.nFirst[node], end = first + pool.nLen[node], H0 = c.H0, unit = this.movePrior(0, 0);
        let sum = 0;
        for (let i = first; i < end; i++) {
            const move = pool.nMove[i];
            if (move >= H0) {
                const id = move - H0, before = c.closeFence(id);
                const closed = (m0 - (mine ? this.boxOpen(c, mine) : 0)) - (h0 - (theirs ? this.boxOpen(c, theirs) : 0));
                c.restoreFence(id, before);
                if (closed !== 0) pool.nPrior[i] *= this.movePrior(o.boxPrior * o.boxPrice * closed, 0) / unit;
            }
            sum += pool.nPrior[i];
        }
        if (sum > 0) for (let i = first; i < end; i++) pool.nPrior[i] /= sum;
    }

    movePrior(delta, cost, slope = 1.6) {
        return Math.exp(Math.max(-5, Math.min(5, slope * (delta - cost))));
    }

    parryPriors(s, pool, node, ancestor) {
        // A quiet counterthreat found two plies ago may still work after this exchange.
        // Keep only still-legal fences. Pawn destinations depend on where the pawns stand now.
        const counts = this.anyPriors;
        counts.fill(0, 0, s.numMoves);
        for (let i = pool.nFirst[ancestor], end = i + pool.nLen[ancestor]; i < end; i++) {
            if (pool.nMove[i] >= s.H0) counts[pool.nMove[i]] = pool.nN[i];
        }
        const first = pool.nFirst[node], end = first + pool.nLen[node];
        let total = 0;
        for (let i = first; i < end; i++) total += counts[pool.nMove[i]];
        if (total < 8) return;
        const mix = 2 / 3;
        for (let i = first; i < end; i++) pool.nPrior[i] = (1 - mix) * pool.nPrior[i] + mix * counts[pool.nMove[i]] / total;
    }

    // A one-step gain is a pawn tempo. A wall must earn its tempo and use up
    // a reserve. Keep a nonzero prior even on quiet walls that set up a later trap.
    // Same numbers as playing each move and measuring both paths, but cheaper (2026-12-01, for phones
    // without a JIT, where those path searches were 30% of the time): dist() ignores pawns, so a pawn move only
    // changes our own distance, read off one distance map; and a wall that cuts no shortest path of a pawn
    // leaves that pawn's distance as it is.
    setMovePriors(s, pool, first, count) {
        const t = s.turn & 1, op = t ^ 1;
        const dT = s.dist(t), dOp = s.dist(op);
        const margin = dOp - dT;
        const child = this.after;
        const map = this.priorMap, cutT = this.cutT, cutOp = this.cutOp;
        let haveMap = false, haveCuts = false;
        let sum = 0;
        for (let i = first; i < first + count; i++) {
            const move = pool.nMove[i];
            let newT = dT, newOp = dOp;
            if (move < H0) {
                if (!haveMap) { s.distMap(t, map); haveMap = true; }
                newT = map[move];
            } else {
                if (!haveCuts) {
                    this.markPathBlockingWallMasks(s, t, cutT);
                    this.markPathBlockingWallMasks(s, op, cutOp);
                    haveCuts = true;
                }
                const k = move < V0 ? move - H0 : move - V0;
                const w = (move < V0 ? 0 : 2) + (k >> 5), bit = 1 << (k & 31);
                const hitsT = (cutT[w] & bit) !== 0, hitsOp = (cutOp[w] & bit) !== 0;
                if (hitsT || hitsOp) {
                    child.copyFrom(s);
                    child.play(move);
                    if (hitsT) newT = child.dist(t);
                    if (hitsOp) newOp = child.dist(op);
                }
            }
            const delta = newOp - newT - margin;
            const cost = move >= H0 ? this.o.wallWeight : 0;
            const weight = this.movePrior(delta, cost);
            sum += weight;
            pool.nPrior[i] = weight;
        }
        for (let i = first; i < first + count; i++) pool.nPrior[i] /= sum;
    }

    // Computes 64-bit masks [mhLo, mhHi, mvLo, mvHi] of free walls cutting any shortest path
    // of pawn p, plus walls beside p (the original's getValidNextWallsDisturbPathOf).
    // Uses shortest-path DAG traversal from pos[p] instead of a full distFrom BFS.
    markPathBlockingWallMasks(s, p, out4) {
        let goalMap = this.map1, off = 0;
        const hl = s.hWallLo, hh = s.hWallHi, vl = s.vWallLo, vh = s.vWallHi, g0 = s.goal[0], gen = this.dmGen;
        const slot = hashWalls32(hl, hh, vl, vh, g0) & DM_MASK;
        if (dmGen[slot] === gen && dmGoal[slot] === g0 && dmK0[slot] === hl && dmK1[slot] === hh && dmK2[slot] === vl && dmK3[slot] === vh) {
            off = slot * 81;
            const bit = 1 << p;
            goalMap = p === 0 ? dmMap0 : dmMap1;
            if ((dmState[slot] & bit) === 0) { s.distMapAt(p, goalMap, off); dmState[slot] |= bit; }
        } else if (this.o.net) {
            // With the net, evaluate() never runs, so nothing else fills this cache: claim the slot here
            // (Neon review, 2026-12-01). Only timing changes; the maps are the same.
            dmGen[slot] = gen; dmGoal[slot] = g0; dmK0[slot] = hl; dmK1[slot] = hh; dmK2[slot] = vl; dmK3[slot] = vh;
            off = slot * 81;
            goalMap = p === 0 ? dmMap0 : dmMap1;
            s.distMapAt(p, goalMap, off);
            dmState[slot] = 1 << p;
        } else {
            s.distMap(p, goalMap);
        }

        const start = s.pos[p];
        let mhLo = BESIDE_H_LO[start], mhHi = BESIDE_H_HI[start];
        let mvLo = BESIDE_V_LO[start], mvHi = BESIDE_V_HI[start];

        const dStart = goalMap[off + start];
        if (dStart > 0 && dStart < 99) {
            const open = s.open, q = this.queue, vis = this.dagVis;
            let st = ++this.dagStamp;
            if (st === 0xffffffff) { vis.fill(0); st = this.dagStamp = 1; }
            let head = 0, tail = 0;
            q[tail++] = start;
            vis[start] = st;
            while (head < tail) {
                const x = q[head++];
                const nextD = goalMap[off + x] - 1;
                if (nextD < 0) continue;
                const o = open[x];
                if ((o & DOWN) && goalMap[off + x + 9] === nextD) {
                    mhLo |= EDGE_DOWN_H_LO[x]; mhHi |= EDGE_DOWN_H_HI[x];
                    const y = x + 9;
                    if (vis[y] !== st) { vis[y] = st; q[tail++] = y; }
                }
                if ((o & UP) && goalMap[off + x - 9] === nextD) {
                    const y = x - 9;
                    mhLo |= EDGE_DOWN_H_LO[y]; mhHi |= EDGE_DOWN_H_HI[y];
                    if (vis[y] !== st) { vis[y] = st; q[tail++] = y; }
                }
                if ((o & RIGHT) && goalMap[off + x + 1] === nextD) {
                    mvLo |= EDGE_RIGHT_V_LO[x]; mvHi |= EDGE_RIGHT_V_HI[x];
                    const y = x + 1;
                    if (vis[y] !== st) { vis[y] = st; q[tail++] = y; }
                }
                if ((o & LEFT) && goalMap[off + x - 1] === nextD) {
                    const y = x - 1;
                    mvLo |= EDGE_RIGHT_V_LO[y]; mvHi |= EDGE_RIGHT_V_HI[y];
                    if (vis[y] !== st) { vis[y] = st; q[tail++] = y; }
                }
            }
        }
        out4[0] = mhLo & s.hOkLo;
        out4[1] = mhHi & s.hOkHi;
        out4[2] = mvLo & s.vOkLo;
        out4[3] = mvHi & s.vOkHi;
    }

    // Value in [0, 1] for the player who just moved (the one not to move in s).
    // s is scratch and gets changed.
    evaluate(s, wantMargin = false, mover = (s.turn & 1) ^ 1) {
        if (s.generic) return this.evaluateAny(s, wantMargin, mover);
        const o = this.o;
        const rand = this.rand;
        const pb = this.pawnBuf, db = this.distBuf;

        // Pollution-free 2-hit direct-mapped wall-layout distMap cache:
        // one-off leaf layouts record in seenHash without evicting populated cache slots;
        // on a second encounter, the layout is promoted and its maps are computed lazily.
        const hl = s.hWallLo, hh = s.hWallHi, vl = s.vWallLo, vh = s.vWallHi;
        const g0 = s.goal[0], gen = this.dmGen;
        const h = hashWalls32(hl, hh, vl, vh, g0);
        const slot = h & DM_MASK;
        let cachedSlot = -1, cacheOff = 0, cacheState = 0;
        if (dmGen[slot] === gen && dmGoal[slot] === g0 && dmK0[slot] === hl && dmK1[slot] === hh && dmK2[slot] === vl && dmK3[slot] === vh) {
            cachedSlot = slot;
            cacheOff = slot * 81;
            cacheState = dmState[slot];
        } else {
            const sIdx = h & SEEN_MASK;
            const sh = (h ^ Math.imul(gen, 0x9e3779b1 | 0)) | 0;
            if (seenHash[sIdx] === sh) {
                dmGen[slot] = gen; dmGoal[slot] = g0; dmK0[slot] = hl; dmK1[slot] = hh; dmK2[slot] = vl; dmK3[slot] = vh;
                dmState[slot] = 0;
                cachedSlot = slot;
                cacheOff = slot * 81;
                cacheState = 0;
            } else {
                seenHash[sIdx] = sh;
            }
        }

        let knownD0 = -1, knownD1 = -1;
        let flag = false;
        const plies = o.rolloutPlies;

        for (let ply = 0; ply < plies; ply++) {
            const t = s.turn & 1;
            const r = rand();
            if (r < 0.7 || (o.policy > 0 && s.wallsLeft[t] === 0)) {
                flag = false;
                const np = s.pawnMoves(pb);
                if (np === 0) break;
                let pick;
                if (cachedSlot >= 0) {
                    let map;
                    if (t === 0) {
                        map = dmMap0;
                        if ((cacheState & 1) === 0) { s.distMapAt(0, map, cacheOff); cacheState |= 1; dmState[cachedSlot] = cacheState; }
                    } else {
                        map = dmMap1;
                        if ((cacheState & 2) === 0) { s.distMapAt(1, map, cacheOff); cacheState |= 2; dmState[cachedSlot] = cacheState; }
                    }
                    let best = 99, cnt = 0;
                    pick = pb[0];
                    for (let i = 0; i < np; i++) {
                        const d = map[cacheOff + pb[i]];
                        if (d < best) { best = d; cnt = 1; pick = pb[i]; }
                        else if (d === best) { cnt++; if (rand() * cnt < 1) pick = pb[i]; }
                    }
                } else {
                    s.cellDists(t, pb, np, db, 2);
                    let best = 100, cnt = 0;
                    pick = pb[0];
                    for (let i = 0; i < np; i++) {
                        const d = db[i];
                        if (d < best) { best = d; cnt = 1; pick = pb[i]; }
                        else if (d === best) { cnt++; if (rand() * cnt < 1) pick = pb[i]; }
                    }
                    if (t === 0) knownD0 = best; else knownD1 = best;
                }
                s.movePawn(pick);
            } else if (!flag && s.wallsLeft[t] > 0) {
                const m = this.pickProbableWall(s);
                if (m >= 0) {
                    s.play(m);
                    cachedSlot = -1;
                    knownD0 = -1; knownD1 = -1;
                } else {
                    flag = true; ply--; // no wall found: this ply still has to be played
                }
            } else {
                flag = false;
                const np = s.pawnMoves(pb);
                if (np === 0) break;
                let pick;
                if (cachedSlot >= 0) {
                    let map;
                    if (t === 0) {
                        map = dmMap0;
                        if ((cacheState & 1) === 0) { s.distMapAt(0, map, cacheOff); cacheState |= 1; dmState[cachedSlot] = cacheState; }
                    } else {
                        map = dmMap1;
                        if ((cacheState & 2) === 0) { s.distMapAt(1, map, cacheOff); cacheState |= 2; dmState[cachedSlot] = cacheState; }
                    }
                    let best = -1, cnt = 0;
                    pick = pb[0];
                    for (let i = 0; i < np; i++) {
                        const d = map[cacheOff + pb[i]];
                        if (d > best) { best = d; cnt = 1; pick = pb[i]; }
                        else if (d === best) { cnt++; if (rand() * cnt < 1) pick = pb[i]; }
                    }
                } else {
                    s.cellDists(t, pb, np, db, 0);
                    let best = -1, cnt = 0;
                    pick = pb[0];
                    for (let i = 0; i < np; i++) {
                        const d = db[i];
                        if (d > best) { best = d; cnt = 1; pick = pb[i]; }
                        else if (d === best) { cnt++; if (rand() * cnt < 1) pick = pb[i]; }
                    }
                    if (t === 0) knownD0 = best; else knownD1 = best;
                }
                s.movePawn(pick);
            }
            if (s.winner !== -1) {
                if (wantMargin) this.leafMargin = (s.winner === mover ? 1 : -1) * s.dist(s.winner ^ 1);
                return s.winner === mover ? 1 : 0;
            }
        }

        let d0, d1;
        if (cachedSlot >= 0) {
            if ((cacheState & 1) !== 0) d0 = dmMap0[cacheOff + s.pos[0]];
            else d0 = s.dist(0);
            if ((cacheState & 2) !== 0) d1 = dmMap1[cacheOff + s.pos[1]];
            else d1 = s.dist(1);
        } else {
            d0 = knownD0 >= 0 ? knownD0 : s.dist(0);
            d1 = knownD1 >= 0 ? knownD1 : s.dist(1);
        }
        return this.evaluateRace(s, wantMargin, mover, d0, d1);
    }

    evaluateAny(s, wantMargin, mover) {
        const attack = this.reserveBalance(s);
        // Look ahead through close encounters so jumps and immediate goal moves count.
        const pb = this.pawnBuf;
        for (let ply = 0; ply < this.o.rolloutPlies; ply++) {
            const t = s.toMove, n = s.pawnMoves(pb);
            if (!n) break;
            const map = s.distanceMap(t);
            let pick = pb[0], ties = 1;
            for (let i = 1; i < n; i++) {
                const d = map[pb[i]];
                if (d < map[pick]) { pick = pb[i]; ties = 1; }
                else if (d === map[pick] && this.rand() * ++ties < 1) pick = pb[i];
            }
            s.movePawn(pick);
            if (s.winner !== -1) {
                if (wantMargin) this.leafMargin = (s.winner === mover ? 1 : -1) * s.dist(s.winner ^ 1);
                return s.winner === mover ? 1 : 0;
            }
        }
        return this.evaluateRace(s, wantMargin, mover, s.dist(0), s.dist(1), attack);
    }

    reserveBalance(s) {
        this.leafSwing = 0;
        this.leafLocked = false;
        const w0 = s.wallsLeft[0], w1 = s.wallsLeft[1], max = Math.max(w0, w1);
        if (max === 0) return null;
        const high = attackWeight(max);
        const both = attackWeight(Math.min(w0, w1)), one = high - both;
        const [a0, a1] = s.attackability(true);
        // "It formed a barrier around myself and the goal." Even our own fences can shield his route.
        // A fence in hand is worth what it can still add: nothing once his route is sealed, with no
        // single fence that lengthens it and no open ground to build a wall in.
        const perFence = this.o.wallWeight, open = a => a.count > 0 || a.setups > 0;
        this.leafLocked = this.o.lockedRace > 0 && s.shape.cells >= this.o.bigMinCells && !open(a0) && !open(a1);
        // 18x18 and 19x19 with bigAttackTerms 0: the open room along each route (regionBalance, with the box) is the
        // one measure of what the other side's fences can still do. The terms below count it a second time and know
        // nothing about a box, so at o6fm move 119 the four fences that sealed the bot's open room (vm19 vm17 vm15
        // vm13: region 144 -> 96, route unchanged) read the same 2% as walking.
        if (this.o.bigAttackTerms === 0 && this.o.regionK > 0 && s.shape.cells >= this.o.bigMinCells) return this.regionBalance(s, w0, w1, open(a0), open(a1));
        const spare = SPARE_FENCE * (Math.min(open(a1) ? w0 : 0, 10) - Math.min(open(a0) ? w1 : 0, 10));
        const direct = both > 0 ? both * (attackPressure(a1, w0) - attackPressure(a0, w1)) : 0;
        const available = one > 0 ? one * (availableFenceSteps(a1, w0, perFence) -
            availableFenceSteps(a0, w1, perFence)) : 0;
        const potential = (1 - high) * POTENTIAL_PRICE * (fencePotential(a1, w0) - fencePotential(a0, w1));
        return direct + available + (1 - one) * spare + potential + this.regionBalance(s, w0, w1, open(a0), open(a1));
    }

    // His forced-walk idea (2026-12-05): with fences to spare, an open region is a liability and a sealed one is safe.
    // regionSize counts the squares a pawn could ever be forced through; past its route, each one is worth regionRate
    // steps to the other side, capped by the fences it holds. In his unlimited games he sealed first in every win
    // (9qmm ply 10: his region 121 -> 34, the bot's stayed 91), and the bot still read itself at 37-43%.
    // Boards over 81 cells, or both sides over 20 fences: 7x7 and 9x9 with 20 or fewer stay as they were.
    // 18x18 and 19x19 (Fable 5.2, 12/5, his o6fm win), two more rules. A side that no fence can lengthen now (no
    // single block, no setup: open0/open1 false) has no exposure. From move 90 the bot was credited 9 steps for his
    // spare room while nothing could add a step to him, and it read 18-26% while 8 steps behind. And a side with a box
    // (State.boxCut at the root) is exposed at most what is left once the box is closed, plus boxPrice per box edge
    // still open, so a half-built box counts piece by piece instead of only when its last fence lands.
    // Side p's region (State.regionSize) and tube (State.tubeCost: fences, steps) for the leaf. Both depend only on
    // the fences down and p's square, so after the other side's pawn moves, and in transpositions, they are read from
    // a small table instead of searched again (15x15 seeded-1 with 18 fences: these searches were 49% of the time).
    // Entries are checked against the fence hash and the square; the table starts over for each new map.
    sideSlot(s, p) {
        const SIZE = 8192;
        let c = this.sideTable;
        if (!c || c.rules !== s.rules) {
            c = this.sideTable = {rules: s.rules, hash: new Int32Array(SIZE), tag: new Int32Array(SIZE).fill(-1),
                region: new Int32Array(SIZE), tube: new Uint8Array(SIZE), fences: new Float32Array(SIZE),
                steps: new Int32Array(SIZE), out: [{fences: 0, steps: 0}, {fences: 0, steps: 0}]};
        }
        const tag = s.pos[p] * 2 + p, h = s.hash | 0;
        let i = Math.imul(h ^ Math.imul(tag + 1, 0x85ebca6b), 0x9e3779b1);
        i = (i ^ (i >>> 16)) & (SIZE - 1);
        if (c.tag[i] !== tag || c.hash[i] !== h) {
            c.tag[i] = tag; c.hash[i] = h; c.region[i] = -1; c.tube[i] = 0;
        }
        return i;
    }

    // How near a pocket seal is, 0 to 1: 1 while the cheaper side's tube (State.tubeCost) needs at most pocketTubeMax - 2
    // fences to seal, fading to 0 at pocketTubeMax. The seal race models a race a few fences long; on 11x11 with 100
    // fences (7.5 at the start) it replaced the region and seal terms and the bot won 13/40 against today's (12/8).
    pocketNear(s) {
        const max = this.o.pocketTubeMax;
        if (!(max > 0)) return 1;
        const t0 = this.tubeOf(s, 0), f0 = t0 ? t0.fences : 0;
        const t1 = this.tubeOf(s, 1), f1 = t1 ? t1.fences : 0;
        return Math.max(0, Math.min(1, (max - Math.min(f0, f1)) / 2));
    }

    regionOf(s, p) {
        const i = this.sideSlot(s, p), c = this.sideTable;
        if (c.region[i] < 0) c.region[i] = s.regionSize(p);
        return c.region[i];
    }

    tubeOf(s, p) {
        const i = this.sideSlot(s, p), c = this.sideTable;
        if (!c.tube[i]) {
            const t = s.tubeCost(p, this.o.sealRaceLambda);
            c.tube[i] = t ? 1 : 2;
            if (t) { c.fences[i] = t.fences; c.steps[i] = t.steps; }
        }
        if (c.tube[i] === 2) return null;
        const r = c.out[p];
        r.fences = c.fences[i]; r.steps = c.steps[i];
        return r;
    }

    regionBalance(s, w0, w1, open0 = true, open1 = true) {
        const o = this.o;
        if (!(o.regionK > 0 || o.sealK > 0) || !(s.shape.cells > 81 || (w0 > 20 && w1 > 20))) return 0;
        const big = s.shape.cells >= o.bigMinCells;
        const r0 = this.regionOf(s, 0), r1 = this.regionOf(s, 1);
        const multi = !big && (s.rules.goals[0].length > 1 || s.rules.goals[1].length > 1);
        let g = multi && o.pocketRace > 0 ? Math.max(0, Math.min(1, (Math.min(w0, w1) - o.pocketMinFences) / 10)) : 0;
        if (g > 0) g *= this.pocketNear(s);
        if (g > 0) {
            const d0 = s.dist(0), d1 = s.dist(1);
            const e0 = Math.min(o.regionRate * Math.max(0, r0 - d0), w1);
            const e1 = Math.min(o.regionRate * Math.max(0, r1 - d1), w0);
            const t0 = this.tubeOf(s, 0), t1 = this.tubeOf(s, 1);
            const s0 = t0 ? Math.min(t0.fences, e0) : e0;
            const s1 = t1 ? Math.min(t1.fences, e1) : e1;
            let v = 0;
            if (g < 1) {
                const base = (o.regionK > 0 ? this.regionWeight(s) * (e1 - e0) : 0) +
                    (o.sealK > 0 ? o.sealK * (Math.min(this.seal(s, 1, r1), w0) - Math.min(this.seal(s, 0, r0), w1)) : 0);
                v += (1 - g) * base;
            }
            const det0 = t0 ? Math.max(0, t0.steps - d0) : 0;
            const det1 = t1 ? Math.max(0, t1.steps - d1) : 0;
            const lead0 = s1 - s0 + ((s.turn & 1) === 0 ? 0.5 : -0.5);
            const c0 = s0 > w0 ? e0 : s0 + det0 + o.pocketRate * Math.max(0, -lead0);
            const c1 = s1 > w1 ? e1 : s1 + det1 + o.pocketRate * Math.max(0, lead0);
            const p0 = Math.min(e0, c0), p1 = Math.min(e1, c1);
            v += g * o.pocketK * (p1 - p0);
            this.leafSwing = (1 - g) * (e0 + e1) + g * (p0 + p1);
            return v;
        }
        let v = 0;
        if (o.regionK > 0) {
            const weight = this.regionWeight(s);
            const ex = (p, region, w, open) => {
                if (big && !open) return 0;
                const spare = Math.max(0, region - s.dist(p));
                let e = o.regionRate * spare;
                const box = big && this.boxes ? this.boxes[p] : null;
                if (box && !box.inA[s.pos[p]]) {
                    const left = this.boxOpen(s, box);
                    // The room counts the lesser of what he can make of it (boxRate a square) and what closing it costs
                    // (boxPrice an open edge), so each fence that closes two edges takes 2 x boxPrice off at once.
                    if (left > 0) e = o.boxRate > 0 ? o.regionRate * Math.max(0, spare - box.size) + Math.min(o.boxRate * box.size, o.boxPrice * left / weight)
                        : Math.min(e, o.regionRate * Math.max(0, spare - box.size) + o.boxPrice * left / weight);
                }
                return Math.min(e, w);
            };
            let e0 = ex(0, r0, w1, open0), e1 = ex(1, r1, w0, open1);
            // The seal race (his center games mfme and 4sz9; Astra, 12/5): an open room is worth at most what it costs
            // its owner to wall its route off (tube fences plus the extra steps of the tube's route), so each fence
            // that cuts his sealing cost hands him that much, and each one that cuts mine is worth as much.
            const g = big && o.sealRace > 0 ? Math.max(0, Math.min(1, (Math.min(w0, w1) - o.sealRaceMinFences) / 20)) : 0;
            if (g > 0 && (e0 > 0 || e1 > 0)) {
                const t0 = this._sealCost(s, 0), t1 = this._sealCost(s, 1);
                if (o.sealRace === 4 && t0 && t1) {
                    // sealRace 4, the race as a cost in steps (12/5): a side pays the fences it still needs to seal (each
                    // a turn not walked), plus sealRaceRate steps for each turn the other side is sealed first and free to
                    // build a maze in its room. Linear, so every fence of the lead counts. Mode 3's curve flattened past a
                    // 5-fence lead: in a bot-vs-bot game it read 99% at move 65 while 1.5 fences from sealed, never closed
                    // them, and lost by 58.
                    const lead0 = t1.seal - t0.seal + ((s.turn & 1) === 0 ? 0.5 : -0.5);
                    const c0 = t0.seal > w0 ? e0 : t0.seal + o.sealRaceRate * Math.max(0, -lead0);
                    const c1 = t1.seal > w1 ? e1 : t1.seal + o.sealRaceRate * Math.max(0, lead0);
                    e0 = (1 - g) * e0 + g * Math.min(e0, c0);
                    e1 = (1 - g) * e1 + g * Math.min(e1, c1);
                } else if (o.sealRace >= 2 && t0 && t1) {
                    // sealRace 2, the race: whoever seals first spends its free moves wrecking the other's half-built
                    // seal (4sz9: he finished at 6.5 fences while the bot sat at 10.5). Lead in fences, half a fence to
                    // the side to move, over a scale that shrinks as both get close to sealed.
                    // sealRace 3: the tube walls every opening along a route, but he only had to cut his big room off.
                    // In 4sz9 his box went 11.5 -> 7 fences with the bot's hp8 (move 21) and 1 by move 33 (vq3, region
                    // 181 -> 48), while his tube still read 6.5.
                    const f0 = t0.seal, f1 = t1.seal;
                    const lead0 = f1 - f0 + ((s.turn & 1) === 0 ? 0.5 : -0.5);
                    const k = Math.max(1, o.sealRaceShare * (f0 + f1));
                    e0 *= 1 - g + g * Math.min(1, 2 / (1 + Math.exp(lead0 / k)));
                    e1 *= 1 - g + g * Math.min(1, 2 / (1 + Math.exp(-lead0 / k)));
                } else {
                    const sealed = (p, e, w, t) => {
                        if (!t || t.fences > w || e <= 0) return e;
                        return e - g * Math.max(0, e - (t.fences + Math.max(0, t.steps - s.dist(p))));
                    };
                    e0 = sealed(0, e0, w0, t0); e1 = sealed(1, e1, w1, t1);
                }
            }
            v += weight * (e1 - e0);
            // How far the race can still swing: what each side's fences can still add to the other's walk.
            this.leafSwing = e0 + e1;
        }
        // Seal race: the side nearer to closing its corridor seals first; only counts while the other side has
        // fences to make an open region expensive.
        if (o.sealK > 0) v += o.sealK * (Math.min(this.seal(s, 1, r1), w0) - Math.min(this.seal(s, 0, r0), w1));
        return v;
    }

    evaluateRace(s, wantMargin, mover, d0, d1, attack = null) {
        const o = this.o, t = s.turn & 1;
        const diff = (t === 0 ? d1 - d0 : d0 - d1) + (s.generic ? s.extra[t] - s.extra[t ^ 1] : 0);
        if (wantMargin) {
            let margin = this.estimatedMargin(s, t === 0 ? d0 : d1, t === 0 ? d1 : d0);
            if (this.marginRoom && attack !== null) margin += t === 0 ? attack : -attack;
            this.leafMargin = t === mover ? margin : -margin;
        }
        let v;
        if (s.wallsLeft[0] === 0 && s.wallsLeft[1] === 0) {
            v = (diff >= -80 && diff <= 80)
                ? this.raceLut[diff + 80]
                : 1 / (1 + Math.exp(-o.raceScale * (diff + o.tempo)));
        } else if (attack !== null && this.leafLocked) {
            // Nothing either side holds can lengthen a route: a pure race, as if nobody had fences left. The smooth
            // curve below is for races fences can still swing; on it 8 steps behind read 1.6%, never 0 (his ask, 12/5:
            // "why does it even think it has any chance at all?", o6fm move 143).
            v = 1 / (1 + Math.exp(-o.raceScale * (diff + o.tempo + (t === 0 ? attack : -attack))));
        } else if (attack !== null) {
            // A lead counts for less while the race can still swing a lot (19x19 with ~90 fences each). Without
            // this the side a few steps behind reads 0%, sees every move as equal and stops fighting (12/5).
            // Only on big boards (swingMinCells): 13x13 and up since 0.17.60. Bot-vs-bot on 13x13 and 15x15 said the flat
            // curve sealed later and lost (0.17.53, 0.17.56), but against him the steep one lost 3 games in a row (dkn8, a941, esnw).
            const k = o.swingScale > 0 && s.shape.cells >= o.swingMinCells ? o.evalScale * o.swingScale / (o.swingScale + this.leafSwing) : o.evalScale;
            v = 1 / (1 + Math.exp(-k * (diff + o.tempo + (t === 0 ? attack : -attack))));
        } else {
            const dw = Math.min(s.wallsLeft[t], 10) - Math.min(s.wallsLeft[t ^ 1], 10);  // odds games can go past 10
            v = (diff >= -80 && diff <= 80 && dw >= -10 && dw <= 10)
                ? this.evalLut[(diff + 80) * 21 + dw + 10]
                : 1 / (1 + Math.exp(-o.evalScale * (diff + o.tempo + o.wallWeight * dw)));
        }
        return t === mover ? v : 1 - v;
    }

    // Random legal wall from the original's probable set, or -1.
    pickProbableWall(s) {
        const m4 = this.m4;
        s.probableWallMasks(m4);
        const w0 = m4[0], w1 = m4[1], w2 = m4[2], w3 = m4[3];
        const c0 = popcnt32(w0), c1 = popcnt32(w1), c2 = popcnt32(w2), c3 = popcnt32(w3);
        let n = c0 + c1 + c2 + c3;
        if (n === 0) return -1;

        const rand = this.rand;
        // Fast path (hits on the first try >99.8% of the time without materializing buf).
        const i = (rand() * n) | 0;
        const c01 = c0 + c1, c012 = c01 + c2;
        let m;
        if (i < c0) m = H0 + nthBit32(w0, i);
        else if (i < c01) m = H0 + 32 + nthBit32(w1, i - c0);
        else if (i < c012) m = V0 + nthBit32(w2, i - c01);
        else m = V0 + 32 + nthBit32(w3, i - c012);

        if (m < V0) {
            const slot = m - H0;
            if (!s.hTouchesTwoSlot(slot) || s.canPlaceHChecked(slot, true, true)) return m;
        } else {
            const slot = m - V0;
            if (!s.vTouchesTwoSlot(slot) || s.canPlaceVChecked(slot, true, true)) return m;
        }

        // Rare retry path: fill buf in ascending order, swap-remove i, and continue identically.
        const buf = this.buf;
        let k = 0, x = w0;
        while (x !== 0) { buf[k++] = H0 + (31 - Math.clz32(x & -x)); x &= x - 1; }
        x = w1;
        while (x !== 0) { buf[k++] = H0 + 32 + (31 - Math.clz32(x & -x)); x &= x - 1; }
        x = w2;
        while (x !== 0) { buf[k++] = V0 + (31 - Math.clz32(x & -x)); x &= x - 1; }
        x = w3;
        while (x !== 0) { buf[k++] = V0 + 32 + (31 - Math.clz32(x & -x)); x &= x - 1; }
        buf[i] = buf[--n];
        while (n > 0) {
            const j = (rand() * n) | 0;
            const mj = buf[j];
            if (mj < V0) {
                const slot = mj - H0;
                if (!s.hTouchesTwoSlot(slot) || s.canPlaceHChecked(slot, true, true)) return mj;
            } else {
                const slot = mj - V0;
                if (!s.vTouchesTwoSlot(slot) || s.canPlaceVChecked(slot, true, true)) return mj;
            }
            buf[j] = buf[--n];
        }
        return -1;
    }
}

const api = { Bot, DEFAULTS, robustChoice };
root.QBot = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;

})(typeof self !== "undefined" ? self : globalThis);
