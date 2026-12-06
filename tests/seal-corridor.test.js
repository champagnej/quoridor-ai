"use strict";
// His 13x13 win (dkn8, 2026-12-05, unlimited fences): the bot read 100% from ply 13 on and kept walking, while he fenced
// its route from 18 to 36 and then sealed his own side. At ply 17 one fence (ve13) seals the bot's corridor: what his
// fences can still add to its walk drops from 55 steps to 12 (forced-walk race: behind 6 -> ahead 47). The bot stepped to
// h13 instead. His words: "i'm almost positive ve13 is the best move in that position", "even at ply 19, it should've
// played ve13". Ply 17 is positions[16] (bot to move); at ply 19 the bot is on h13, so vg13 seals the same corridor.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Any = require("../src/js/engine-any.js");
const { Bot } = require("../src/js/bot.js");
const { replay } = require("../src/js/analysis.js");
const { loadReferee } = require("../harness/map-start.js");
const record = require("../harness/map-set/positions/13-center-dkn8-he-won.json");
globalThis.self = globalThis;
const { Game } = loadReferee(path.resolve(__dirname, "../src/js"));

function seededBot(opts) {
    let seed = 20261205;
    const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    return new Bot({ scoreWeight: 0.2, maxIters: 1024, timeMs: Infinity, openingMoves: 0, rand, ...opts });
}

const positions = replay(record, Game).map(game => Any.State.fromOriginal(game));

for (const ply of [16, 18]) {
    test(`his 13x13 win (dkn8): at ply ${ply + 1} the bot seals its corridor instead of walking`, () => {
        const state = positions[ply];
        assert.equal(state.toMove, 0);
        assert.equal(state.regionSize(0), 165);  // the bot's side is still wide open
        const move = seededBot().chooseMove(state.clone());
        assert.ok(move >= state.H0, "a fence, not a step");
        const next = state.clone();
        next.play(move);
        assert.ok(next.regionSize(0) <= 60, `region after the move: ${next.regionSize(0)} (ve13 leaves 51)`);
    });
}

// His 13x13 game zvr1 (2026-12-05, the bot won but he says it got lucky): from his move 37 to 53 the bot walked every
// move while he walked to his sealing spot and boxed himself in (region 131 -> 27). His words: "it absolutely needed to
// extend my path like i did to it", "a fence that would specifically increase my path length", "it needs to prioritize
// extending my path before i can box myself in". On that open board no single fence adds a step, so each test asks for
// a fence that, with the bot's best next fence, adds 2 or more steps to his route, or raises his seal cost. Move 25
// (d12) is his too. His 53 (positions[52]) is left out: after his seal the bot reads 59%, and this rule only ranks
// near-sure moves.
const zvr1 = replay(require("../harness/map-set/positions/13-center-zvr1-bot-won.json"), Game).map(game => Any.State.fromOriginal(game));

function extendsHim(state, move) {
    const after = state.clone();
    after.play(move);
    const route = state.dist(1);
    if (after.dist(1) > route || after.sealCost(1) > state.sealCost(1)) return true;
    for (let k = after.H0; k < after.numMoves; k++) {
        if (!after.canPlay(k)) continue;
        const next = after.clone();
        next.turn++;  // the bot's next fence, as if he passed
        next.play(k);
        if (next.dist(1) >= route + 2) return true;
    }
    return false;
}

for (const ply of [24, 36, 38, 40, 42, 44, 46, 48, 50]) {
    test(`his 13x13 game zvr1: at his move ${ply + 1} the bot fences to extend his path instead of walking`, () => {
        const state = zvr1[ply];
        assert.equal(state.toMove, 0);
        const move = seededBot().chooseMove(state.clone());
        assert.ok(move >= state.H0, "a fence, not a step");
        assert.ok(extendsHim(state, move), "the fence sets up no longer path for him and leaves his seal cost");
    });
}

test("dkn8 ply 17 still walks with the old progress rule (the test catches the bug)", () => {
    const state = positions[16];
    const move = seededBot({ balanceProgress: 0 }).chooseMove(state.clone());
    assert.ok(move < state.H0, "0.17.57 stepped to h13 here");
});

// His 13x13 game 9bfy (2026-12-05, 0.17.58 won): at his ply 25 the bot played hb10, and his hd12 then added 4 steps
// to its route. His words: "something like vd13 would've been better here", "potentially followed by vd11 if allowed".
// vd13 + vd11 seals the bot's corridor completely (his fences can add 0 steps; forced-walk race +30 vs +24 for hb10),
// but vd13 alone looks worse (+15), so a one-move ranking can't find it. Todo until the bot looks two own fences ahead.
const g9bfy = replay(require("../harness/map-set/positions/13-center-9bfy-bot-won.json"), Game).map(game => Any.State.fromOriginal(game));
test("his 13x13 game 9bfy: at his ply 25 the bot starts the two-fence seal (vd13 or vd11)", {todo: "two-move self-seal"}, () => {
    const state = g9bfy[24];
    const move = seededBot().chooseMove(state.clone());
    const name = Any.State.prototype.moveName ? state.moveName(move) : String(move);
    const after = state.clone();
    after.play(move);
    // Either half of the seal leaves the bot one fence from a corridor his fences can't lengthen.
    let sealedNext = false;
    for (let k = after.H0; k < after.numMoves && !sealedNext; k++) {
        if (!after.canPlay(k)) continue;
        const next = after.clone();
        next.turn++;
        next.play(k);
        if (next.regionSize(0) <= 30) sealedNext = true;
    }
    assert.ok(move >= state.H0 && sealedNext, `played ${name}`);
});

// His 15x15 wins a941 and esnw (2026-12-05, unlimited fences): both times the bot sat on its start square, read
// 99-100% and fenced his side while he built a roof over it and closed the sides (esnw: its route 15 -> 45). His words:
// "I think you lost it on ply 13", "when you played vk7", "you should've maybe considered something like vg12".
// Forced-walk race after the move (cap 40; + = bot ahead): esnw ply 13 vk7 0, vg12 +15, ve12 +15; a941 ply 11 hb11 -15,
// vc12 -1, vf14 +10. With every move at 99.9% the search could not tell them apart, so 0.17.60 flattens the eval on
// 13x13 and up (swingMinCells 169) while the race can still swing a lot.
const { forced } = require("../harness/advisor/forced-lib.js");
const race = state => {
    const bot = forced(state, 0, 40), him = forced(state, 1, 40);
    return (him.route + him.net) - (bot.route + bot.net);
};
for (const [file, ply, played, floor] of [["15-center-esnw-he-won.json", 12, "vk7", 8], ["15-center-a941-he-won.json", 10, "hb11", -8]]) {
    test(`his 15x15 win (${file.slice(10, 14)}): at ply ${ply + 1} the bot guards its start square instead of ${played}`, () => {
        const game = replay(require("../harness/map-set/positions/" + file), Game).map(g => Any.State.fromOriginal(g));
        const state = game[ply];
        assert.equal(state.toMove, 0);
        const move = seededBot({maxIters: 2048}).chooseMove(state.clone());
        const after = state.clone();
        after.play(move);
        const r = race(after);
        assert.ok(r >= floor, `race after the bot's move: ${r} (needs ${floor}+; ${played} in the game)`);
    });
}


// His 19x19 win o6fm (2026-12-05, bot first, 0.17.60): "it thought i was down when i was pretty clearly winning",
// "main ones being it didn't try to box itself in too much". From move 45 to 52 its seal cost read 1 (his 10): the
// k = 6 corridor was its whole half (185 squares, region 181) with one open edge at s7, so it took ~9 steps of credit
// for a seal that cut nothing off, and had no reason to box itself in. At move 89 it read 65% while he was winning.
const o6fm = replay(require("../harness/map-set/positions/19-center-o6fm-he-won.json"), Game).map(g => Any.State.fromOriginal(g));
test("his 19x19 win o6fm: a corridor as big as the region does not count as a seal", () => {
    const state = o6fm[50];
    assert.equal(state.sealCost(0), 1, "the old measure: one fence from sealed");
    assert.ok(state.sealCost(0, 0.1) >= 5, `with minCut 0.1: ${state.sealCost(0, 0.1)}`);
    assert.equal(state.sealCost(1, 0.1), state.sealCost(1), "his side, already cut down, is unchanged");
});
test("his 19x19 win o6fm: at move 89 the bot no longer reads itself as winning", () => {
    const state = o6fm[88];
    assert.equal(state.toMove, 0);
    const bot = seededBot();
    bot.chooseMove(state.clone());
    assert.ok(bot.lastStats.winRate <= 0.3, `read ${(100 * bot.lastStats.winRate).toFixed(1)}% (0.17.60: 65%)`);
});

test("his 19x19 win o6fm: the box min-cut finds the areas Fable measured", () => {
    // Fable 5.2's closure.js (2026-12-05): he could wall off 47 squares behind 5 edges at move 86 (he played ho6, then
    // hl3), and the bot 100 squares behind 18 edges at move 90. At move 113 the bot's box is the empty room on the
    // right (columns n-s, rows 12-19) where he then built the serpentine hr12, hp12, hn12, hm13, ...
    const his = o6fm[86].boxCut(1, 10, 48), bot = o6fm[90].boxCut(0, 10, 48), room = o6fm[112].boxCut(0, 35, 75);
    assert.deepEqual([his.size, his.n], [47, 5]);
    assert.deepEqual([bot.size, bot.n], [100, 18]);
    assert.deepEqual([room.size, room.n], [48, 14]);
});

test("his 19x19 win o6fm: once nothing can lengthen his route, the bot reads itself lost", () => {
    // From move 94 no single fence or setup lengthens his route (attackability 0), so his spare squares no longer count
    // as steps the bot can force. 0.17.60 read 18-26% here while 8 steps behind and never offered to give up.
    for (const ply of [142, 160]) {
        const bot = seededBot();
        bot.chooseMove(o6fm[ply].clone());
        assert.ok(bot.lastStats.winRate <= 0.05, `move ${ply + 1}: read ${(100 * bot.lastStats.winRate).toFixed(1)}%`);
    }
});

test("his 19x19 win o6fm: dead lost by move 147, it reads about 0% and offers to give up", () => {
    // His ask (12/5): "it should've very clearly realized it was dead lost.. by like ply 146 or so". From move 143 no
    // single fence or setup changes either route. The bot needs 96-97 steps and he needs 87-89, so it can only lose
    // unless he stops walking. 0.17.64 read 2.7% here, the floor of the soft curve meant for races fences can still swing.
    // A locked race now scores as a pure race. Under 1% on 3 moves in a row is the give-up offer.
    for (const ply of [142, 144, 146]) {
        const state = o6fm[ply], [a0, a1] = state.attackability(true);
        assert.equal(state.toMove, 0);
        assert.equal(a0.count + a0.setups + a1.count + a1.setups, 0, `move ${ply + 1}: a fence can still change a route`);
        assert.ok(state.dist(0) - state.dist(1) >= 8);
        const bot = seededBot();
        bot.chooseMove(state.clone());
        assert.ok(bot.lastStats.winRate < 0.001, `move ${ply + 1}: read ${(100 * bot.lastStats.winRate).toFixed(2)}%`);
    }
    const oldBot = seededBot({lockedRace: 0});
    oldBot.chooseMove(o6fm[142].clone());
    assert.ok(oldBot.lastStats.winRate >= 0.01, "the old evaluation must miss the give-up threshold");
});
