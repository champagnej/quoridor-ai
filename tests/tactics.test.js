"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const {loadReferee} = require("../harness/map-start.js");
const {prove} = require("../harness/find-puzzles.js");
const Any = require("../src/js/engine-any.js");
const Analysis = require("../src/js/analysis.js");
const Tactics = require("../src/js/tactics.js");
const puzzles = require("../src/data/puzzles.json");
const {Game} = loadReferee(path.resolve(__dirname, "../src/js"));

function legalMoves(game) {
    const rows = game.size, cols = game.width;
    const count = rows * cols + 2 * (rows - 1) * (cols - 1);
    return Array.from({length: count}, (_, i) => Any.toOriginalMove(i, rows, cols))
        .filter(move => Tactics.checkMove(game, move, move) === "correct");
}

test("tactics distinguishes the answer, a legal losing move, and an illegal move", () => {
    const puzzle = puzzles.find(p => p.move[1] || p.move[2]);
    const game = Tactics.restore(puzzle, Game);
    const other = legalMoves(game).find(move => JSON.stringify(move) !== JSON.stringify(puzzle.move));
    assert.equal(Tactics.checkMove(game, structuredClone(puzzle.move), puzzle.move), "correct");
    assert.equal(Tactics.checkMove(game, other, puzzle.move), "wrong");
    const {row, col} = game.pawnOfTurn.position;
    assert.equal(Tactics.checkMove(game, [[row, col], null, null], puzzle.move), "illegal");
});

test("daily tactics stays the same across time zones and changes at UTC midnight", () => {
    const day = Tactics.dailyPuzzle(puzzles, new Date("2026-12-05T00:00:00Z"));
    assert.equal(day, Tactics.dailyPuzzle(puzzles, new Date("2026-12-04T18:00:00-06:00")));
    assert.equal(day, Tactics.dailyPuzzle(puzzles, new Date("2026-12-06T08:59:59+09:00")));
    assert.notEqual(day, Tactics.dailyPuzzle(puzzles, new Date("2026-12-06T00:00:00Z")));
});

test("every shipped puzzle has the advertised legal alternatives and a legal line to the mover's goal", () => {
    assert.ok(puzzles.length >= 200);
    assert.equal(new Set(puzzles.map(p => p.id)).size, puzzles.length);
    for (const puzzle of puzzles) {
        const game = Tactics.restore(puzzle, Game);
        const mover = game.pawnIndexOfTurn;
        assert.equal(puzzle.side, mover === 0 ? "White" : "Black", puzzle.id);
        assert.equal(legalMoves(game).length, puzzle.losingMoves + 1, puzzle.id);
        assert.deepEqual(puzzle.move, puzzle.line[0], puzzle.id);
        for (const move of puzzle.line) {
            assert.equal(game.winner, null, puzzle.id);
            assert.equal(game.doMove(move, true), true, puzzle.id);
        }
        assert.equal(game.winner?.index, mover, puzzle.id);
    }
});

test("proof rejects two winning moves, and the shipped puzzles prove again", () => {
    const map = {size: 5, bottom: [1, 1], top: [0, 1]};
    const game = new Game(true, false, {human: 0, bot: 0}, map);
    assert.equal(prove(Any.State.fromOriginal(game), 500, 3).proven, false);

    // The shipped puzzles prove again with the round 2 prover: the same key move and the same refuted moves.
    const {Prover} = require("../src/js/prover.js");
    let confirmed = 0;
    for (const puzzle of puzzles.slice(0, 6)) {
        const state = Any.State.fromOriginal(Tactics.restore(puzzle, Game));
        const result = new Prover(state, {ms: 3000}).unique(7);
        if (!result) continue;
        confirmed++;
        assert.deepEqual(Any.toOriginalMove(result.move, puzzle.board.rows, puzzle.board.cols), puzzle.move, puzzle.id);
        assert.equal(result.losses.length, puzzle.losingMoves, puzzle.id);
    }
    assert.ok(confirmed >= 3, `only ${confirmed} of 6 puzzles proved again`);
});

test("orient puts every puzzle's solver at the bottom heading up, preserving moves and refutations", () => {
    let flippedBlack = 0, unflippedBlack = 0, flippedWhite = 0, unflippedWhite = 0;
    for (const puzzle of puzzles) {
        const oriented = Tactics.orient(puzzle);
        if (puzzle.side === "Black") oriented.flipped ? flippedBlack++ : unflippedBlack++;
        else oriented.flipped ? flippedWhite++ : unflippedWhite++;
        assert.equal(Tactics.needsFlip(oriented), false, puzzle.id);

        const game = Tactics.restore(oriented, Game);
        const mover = game.pawnIndexOfTurn;
        assert.equal(puzzle.side, mover === 0 ? "White" : "Black", puzzle.id);
        assert.equal(game.pawnOfTurn.isHumanSide, true, puzzle.id);
        assert.equal(game.pawnOfTurn.goalRow, 0, puzzle.id);
        assert.equal(legalMoves(game).length, puzzle.losingMoves + 1, puzzle.id);
        assert.equal(Tactics.checkMove(game, oriented.move, oriented.move), "correct", puzzle.id);

        for (const [wrong, reply] of oriented.refutes || []) {
            assert.equal(Tactics.checkMove(game, wrong, oriented.move), "wrong", puzzle.id);
            const branch = Game.clone(game);
            assert.equal(branch.doMove(wrong, true), true, puzzle.id);
            assert.equal(branch.doMove(reply, true), true, puzzle.id);
        }

        for (const move of oriented.line) {
            assert.equal(game.winner, null, puzzle.id);
            assert.equal(game.doMove(move, true), true, puzzle.id);
        }
        assert.equal(game.winner?.index, mover, puzzle.id);
        assert.equal(game.winner?.position.row, 0, puzzle.id);
    }
    assert.ok(flippedBlack > 0 && unflippedBlack > 0 && flippedWhite > 0 && unflippedWhite > 0);
});

test("stepText counts solver moves to match Win in N", () => {
    const win8 = puzzles.find(p => p.id === "selfplay-9x9-20155:43");
    assert.ok(win8);
    const oriented = Tactics.orient(win8);
    assert.equal(oriented.flipped, true);
    assert.equal(Tactics.stepText(oriented, 0, Analysis.notation), "Move 0 of 8");
    assert.equal(Tactics.stepText(oriented, 1, Analysis.notation), "Move 1 of 8 · Black e6");
    assert.equal(Tactics.stepText(oriented, 2, Analysis.notation), "Move 1 of 8 · White e4");
    assert.equal(Tactics.stepText(oriented, 3, Analysis.notation), "Move 2 of 8 · Black f6");
    assert.equal(Tactics.stepText(oriented, 15, Analysis.notation), "Move 8 of 8 · Black i9");
});

test("analysisRecord replays a flipped Black tactic from the solver's side with played moves", () => {
    const puzzle = puzzles.find(p => p.id === "selfplay-9x9-20155:43");
    const oriented = Tactics.orient(puzzle);
    const startRecord = Tactics.analysisRecord(puzzle, 0);
    assert.equal(startRecord.type, "tactics");
    assert.equal(startRecord.moves.length, 0);
    const startPositions = Analysis.replay(startRecord, Game);
    assert.equal(startPositions.length, 1);
    assert.equal(startPositions[0].pawnIndexOfTurn, 1);
    assert.equal(startPositions[0].pawnOfTurn.isHumanSide, true);
    assert.equal(startPositions[0].pawnOfTurn.goalRow, 0);

    const midRecord = Tactics.analysisRecord(puzzle, 3);
    const midPositions = Analysis.replay(midRecord, Game);
    const moves = Analysis.sideMoves(midRecord, midPositions);
    assert.equal(midPositions.length, 4);
    assert.deepEqual(moves.map(m => m.by), ["human", "bot", "human"]);
    const direct = Tactics.restore(oriented, Game);
    for (const move of oriented.line.slice(0, 3)) direct.doMove(move, true);
    assert.deepEqual(midPositions[3].board.pawns.map(p => [p.position.row, p.position.col]),
        direct.board.pawns.map(p => [p.position.row, p.position.col]));
});

test("tactics progress extends quoridorTactics without losing existing results or deleting attempts", () => {
    const legacy = JSON.stringify({current: "p1", daily: true, results: {p1: "solved"}});
    const progress = Tactics.loadProgress(legacy);
    assert.deepEqual(progress, {current: "p1", daily: true, results: {p1: "solved"}, attempts: []});

    const a1 = Tactics.makeAttempt({puzzle: "p2", solved: true, ms: 4200, app: "1.0.14", time: "2026-12-07T10:00:00.000Z"});
    const a2 = Tactics.makeAttempt({puzzle: "p2", solved: true, wrongMoves: ["e5"], ms: 9100, app: "1.0.14", time: "2026-12-07T10:01:00.000Z"});
    Tactics.recordAttempt(progress, a1);
    Tactics.recordAttempt(progress, a2);
    assert.equal(progress.attempts.length, 2);
    assert.equal(progress.results.p1, "solved");

    const reloaded = Tactics.loadProgress(JSON.stringify(progress));
    assert.deepEqual(reloaded.attempts, [a1, a2]);

    const a3 = Tactics.makeAttempt({puzzle: "p3", solved: false, usedHint: true, ms: 6000, app: "1.0.14", time: "2026-12-07T09:59:00.000Z"});
    const merged = Tactics.mergeAttempts(reloaded.attempts, [a2, a3]);
    assert.deepEqual(merged.map(a => a.puzzle), ["p3", "p2", "p2"]);
});

test("attempt clock pauses while the tab is hidden", () => {
    let t = 1000, isHidden = false;
    const clock = Tactics.createClock({now: () => t, hidden: () => isHidden});
    t = 4500;
    isHidden = true;
    clock.pause();
    t = 24500; // 20s hidden
    assert.equal(clock.ms(), 3500);
    isHidden = false;
    clock.resume();
    t = 27000; // 2.5s visible
    clock.pause();
    assert.equal(clock.ms(), 6000);

    // Starting while already hidden counts 0 until visible and resumed.
    let bgTime = 0, bgHidden = true;
    const bgClock = Tactics.createClock({now: () => bgTime, hidden: () => bgHidden});
    bgTime = 10000;
    assert.equal(bgClock.ms(), 0);
    bgHidden = false;
    bgClock.resume();
    bgTime = 13200;
    assert.equal(bgClock.ms(), 3200);
});

test("attempts classify firstTry, wrongMoves, hint, Analyze, summaryText, and export JSON", () => {
    const clean = Tactics.makeAttempt({puzzle: "p1", solved: true, ms: 8400, app: "1.0.14", time: "2026-12-07T10:00:00.000Z"});
    const retried = Tactics.makeAttempt({puzzle: "p2", solved: true, wrongMoves: ["e5", "hd4"], ms: 19600, app: "1.0.14", time: "2026-12-07T10:01:00.000Z"});
    const analyzed = Tactics.makeAttempt({puzzle: "p3", solved: true, usedAnalyze: true, ms: 14000, app: "1.0.14", time: "2026-12-07T10:02:00.000Z"});
    const revealed = Tactics.makeAttempt({puzzle: "p4", solved: false, usedHint: true, ms: 5000, app: "1.0.14", time: "2026-12-07T10:03:00.000Z"});

    assert.equal(clean.firstTry, true);
    assert.equal(retried.firstTry, false);
    assert.deepEqual(retried.wrongMoves, ["e5", "hd4"]);
    assert.equal(analyzed.firstTry, false);
    assert.equal(analyzed.usedAnalyze, true);
    assert.equal(revealed.firstTry, false);
    assert.equal(revealed.usedHint, true);

    assert.equal(Tactics.summaryText([]), "");
    assert.equal(Tactics.summaryText([revealed]), "0 solved · 1 missed");
    assert.equal(Tactics.summaryText([clean, retried, analyzed, revealed]), "1 solved · 3 missed · avg 14s");
    assert.equal(Tactics.formatDuration(400), "<1s");
    assert.equal(Tactics.formatDuration(65000), "1m 5s");

    const exported = Tactics.exportResults([clean, revealed], "1.0.14", new Date("2026-12-07T12:00:00.000Z"));
    assert.equal(exported.app, "1.0.14");
    assert.equal(exported.exported, "2026-12-07T12:00:00.000Z");
    assert.deepEqual(exported.summary, {total: 2, solved: 1, missed: 1, avgMs: 8400});
    assert.equal(exported.attempts.length, 2);
});

test("tactics backup chunks under the server limit and is accepted by the existing POST /api/games API", async () => {
    const {pathToFileURL} = require("node:url");
    const {onRequest} = await import(pathToFileURL(path.resolve(__dirname, "../server/functions/api/[[route]].js")).href);
    const guest = "0123456789abcdef01234567";
    const attempts = Array.from({length: 6}, (_, i) => Tactics.makeAttempt({
        puzzle: `p${i}`, solved: i % 2 === 0, wrongMoves: i % 2 ? ["e5"] : [],
        ms: (i + 1) * 3000, app: "1.0.14", time: `2026-12-07T10:0${i}:00.000Z`
    }));

    // Small maxBytes verifies chunking never drops attempts.
    const chunked = Tactics.backupRecords(attempts, {guest, player: "jason", app: "1.0.14", seq: 100, maxBytes: 550});
    assert.ok(chunked.length >= 2);
    assert.equal(chunked[0].id, "tactics-backup");
    assert.equal(chunked[1].id, "tactics-backup-2");
    assert.deepEqual(chunked.flatMap(r => r.attempts), attempts);

    // Feed real backup payload into the unmodified Cloudflare Pages Function POST /api/games handler.
    const rows = new Map();
    const DB = {
        prepare(sql) {
            return {
                args: [],
                bind(...args) { this.args = args; return this; },
                async first() {
                    if (sql.includes("SELECT seq FROM games")) {
                        const row = rows.get(`${this.args[0]}:${this.args[1]}`);
                        return row ? {seq: row.seq} : null;
                    }
                    if (sql.includes("COUNT(*)")) return {n: rows.size};
                    return null;
                },
                async all() {
                    const guestId = this.args[0];
                    const results = [...rows.values()].filter(r => r.guest === guestId)
                        .sort((a, b) => b.id.localeCompare(a.id)).map(r => ({body: r.body}));
                    return {results};
                },
                async run() {
                    if (sql.startsWith("INSERT INTO games")) {
                        const [seq, app, level, result, plies, body, received, g, id] = this.args;
                        rows.set(`${g}:${id}`, {seq, app, level, result, plies, body, received, guest: g, id});
                    } else if (sql.startsWith("UPDATE games")) {
                        const [seq, app, level, result, plies, body, received, g, id] = this.args;
                        rows.set(`${g}:${id}`, {seq, app, level, result, plies, body, received, guest: g, id});
                    }
                    return {success: true};
                }
            };
        }
    };

    const records = Tactics.backupRecords(attempts, {guest, player: "jason", app: "1.0.14", seq: 200});
    assert.equal(records.length, 1);
    const postRes = await onRequest({
        request: new Request("https://quoridor-games.pages.dev/api/games", {
            method: "POST",
            headers: {"Content-Type": "application/json", Origin: "https://champagnej.github.io"},
            body: JSON.stringify(records[0])
        }),
        env: {DB}
    });
    assert.equal(postRes.status, 200);
    assert.deepEqual(await postRes.json(), {ok: true});

    const getRes = await onRequest({
        request: new Request(`https://quoridor-games.pages.dev/api/games?guest=${guest}`, {
            method: "GET",
            headers: {Origin: "https://champagnej.github.io"}
        }),
        env: {DB}
    });
    assert.equal(getRes.status, 200);
    const fetched = await getRes.json();
    assert.equal(fetched.games.length, 1);
    assert.equal(fetched.games[0].kind, "tactics");
    assert.deepEqual(fetched.games[0].attempts, attempts);
});

test("GameRecorder.backupTactics honors sharing and mergeTactics keeps local attempts", () => {
    const fs = require("node:fs");
    const vm = require("node:vm");
    const storage = new Map();
    const sent = [];
    const ctx = vm.createContext({
        navigator: {userAgent: "test"},
        location: {protocol: "https:", origin: "https://champagnej.github.io", pathname: "/quoridor-ai/"},
        crypto: require("node:crypto").webcrypto,
        localStorage: {
            getItem: k => storage.has(k) ? storage.get(k) : null,
            setItem: (k, v) => storage.set(k, String(v)),
            removeItem: k => storage.delete(k)
        },
        fetch: (url, opts) => {
            sent.push({url, body: opts?.body ? JSON.parse(opts.body) : null});
            return Promise.resolve({ok: true, json: async () => ({ok: true})});
        }
    });
    const src = path.resolve(__dirname, "../src/js");
    vm.runInContext(fs.readFileSync(path.join(src, "tactics.js"), "utf8"), ctx);
    vm.runInContext(fs.readFileSync(path.join(src, "recorder.js"), "utf8"), ctx);
    ctx.self = ctx;
    const {GameRecorder, QTactics} = vm.runInContext("({GameRecorder, QTactics})", ctx);

    const a1 = QTactics.makeAttempt({puzzle: "p1", solved: true, ms: 5000, app: "1.0.14", time: "2026-12-07T10:00:00.000Z"});
    const a2 = QTactics.makeAttempt({puzzle: "p2", solved: false, usedHint: true, ms: 7000, app: "1.0.14", time: "2026-12-07T10:05:00.000Z"});
    storage.set(QTactics.STORAGE_KEY, JSON.stringify({current: "p1", daily: false, results: {p1: "solved"}, attempts: [a1]}));

    const rec = Object.assign(Object.create(GameRecorder.prototype), {upload: true, base: "https://quoridor-games.pages.dev/api/"});
    GameRecorder.setSharing(false);
    rec.backupTactics();
    assert.equal(sent.length, 0);

    GameRecorder.setSharing(true);
    rec.backupTactics();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, "https://quoridor-games.pages.dev/api/games");
    assert.equal(sent[0].body.kind, "tactics");
    assert.match(sent[0].body.id, /^tactics-backup-[a-z0-9]+$/);
    assert.equal(sent[0].body.attempts.length, 1);

    GameRecorder.mergeTactics([a1, a2]);
    const saved = QTactics.loadProgress(storage.get(QTactics.STORAGE_KEY));
    assert.equal(saved.attempts.length, 2);
    assert.deepEqual(Array.from(saved.attempts, a => a.puzzle), ["p1", "p2"]);
});

test("tactics rating: first tries only, estimates labelled by win length, stored rating wins", () => {
    const T = require("../src/js/tactics.js");
    const puzzles = [{id: "a", winIn: 5, difficulty: 1}, {id: "b", winIn: 5, difficulty: 1}];
    assert.equal(T.puzzleRating(puzzles[0]), 1200);
    assert.ok(T.puzzleRating({winIn: 8}) > T.puzzleRating({winIn: 4}));
    assert.ok(T.puzzleRating({line: new Array(21)}) > 1200);
    assert.equal(T.puzzleRating({winIn: 5, rating: 1550}), 1550);
    const player = list => T.replayRatings(list, puzzles).player;
    const win = {puzzle: "a", firstTry: true, time: "2026-01-01"}, miss = {puzzle: "a", firstTry: false, time: "2026-01-02"};
    assert.equal(player([]), 1200);
    assert.equal(player([win]), 1216);
    assert.equal(player([miss]), 1184);
    // The earliest try counts, whatever order two devices' logs were stored in.
    assert.equal(player([miss, win]), 1216);
    // A removed puzzle still counts: against its stored rating, else 1200.
    assert.equal(player([{puzzle: "gone", firstTry: true}]), 1216);
    assert.ok(player([{puzzle: "gone", firstTry: true, pr: 1600}]) > 1216);
});

test("tactics rating: the puzzle moves opposite to the player, more for an upset, and retries move neither", () => {
    const T = require("../src/js/tactics.js");
    const hard = {id: "hard", rating: 1600}, easy = {id: "easy", rating: 800};
    const tried = (puzzle, firstTry, time = "2026-01-01") => ({puzzle, firstTry, time});
    for (const [puzzle, solved] of [[hard, true], [hard, false], [easy, true], [easy, false]]) {
        const r = T.replayRatings([tried(puzzle.id, solved)], [hard, easy]);
        assert.equal(r.player - 1200, puzzle.rating - r.puzzle(puzzle));
        assert.equal(r.player > 1200, solved);
    }
    const gain = puzzle => T.replayRatings([tried(puzzle.id, true)], [hard, easy]).player - 1200;
    assert.ok(gain(hard) > gain(easy));
    const once = T.replayRatings([tried("hard", true)], [hard]);
    const retried = T.replayRatings([tried("hard", true), tried("hard", false, "2026-01-02")], [hard]);
    assert.equal(retried.player, once.player);
    assert.equal(retried.puzzle(hard), once.puzzle(hard));
    // An open attempt (no time yet) is the newest one.
    assert.equal(T.replayRatings([tried("hard", true), {puzzle: "easy", firstTry: false}], [hard, easy]).last.puzzle, "easy");
});

test("tactics rating: a miss from 1.0.19 or earlier moves the player but not the puzzle", () => {
    const T = require("../src/js/tactics.js");
    const p = {id: "a", rating: 1200};
    const replay = (firstTry, app) => T.replayRatings([{puzzle: "a", firstTry, app, time: "2026-01-01"}], [p]);
    for (const app of ["1.0.17", "1.0.19"]) {
        assert.equal(replay(false, app).player, 1184);
        assert.equal(replay(false, app).puzzle(p), 1200);
        assert.equal(replay(true, app).puzzle(p), 1184);
    }
    for (const app of ["1.0.20", "1.0.100", "1.1.0"]) assert.equal(replay(false, app).puzzle(p), 1216);
    // A later retry on a new version does not move it either.
    const retried = T.replayRatings([{puzzle: "a", firstTry: false, app: "1.0.19", time: "1"},
        {puzzle: "a", firstTry: false, app: "1.0.20", time: "2"}], [p]);
    assert.equal(retried.puzzle(p), 1200);
});

test("tactics picker: untried puzzles closest to the player's rating, then misses and oldest", () => {
    const T = require("../src/js/tactics.js");
    const set = [800, 1190, 1210, 1500].map(rating => ({id: "r" + rating, rating}));
    const progress = (extra = {}) => ({results: {}, attempts: [], ...extra});
    const pick = (p, current, random = () => 0) => T.pickPuzzle(set, p, current, random).id;
    // Near ties are chosen at random.
    assert.equal(pick(progress()), "r1190");
    assert.equal(pick(progress(), null, () => 0.99), "r1210");
    // Tried puzzles, including ones from before the log, are left out.
    const tried = (id, solved, time) => ({puzzle: id, solved, firstTry: solved, wrongMoves: [], time});
    assert.equal(pick(progress({results: {r1190: "solved"}, attempts: [tried("r1210", true, "1")]})), "r1500");
    // All tried: a miss first, then the longest unseen.
    const all = [tried("r800", true, "3"), tried("r1190", true, "2"), tried("r1210", true, "1"), tried("r1500", false, "4")];
    assert.equal(pick(progress({attempts: all})), "r1500");
    assert.equal(pick(progress({attempts: all}), "r1500"), "r1210");
    // A swapped puzzle set starts untried, whatever the old log holds.
    assert.equal(T.pickPuzzle([{id: "new", forcedMoves: 3}], progress({attempts: all})).id, "new");
});

test("tactics picker: a used-up Labs set from 1.0.19 still leaves untried puzzles, and a full set gives a revisit", () => {
    const T = require("../src/js/tactics.js");
    // His state on 2026-12-07: all ten 1.0.19 Labs puzzles tried, seven of them still in the 44-puzzle set.
    const old = Array.from({length: 10}, (_, i) => "old" + i);
    const set = [...old.slice(0, 7), ...Array.from({length: 37}, (_, i) => "new" + i)].map(id => ({id, forcedMoves: 3}));
    const attempts = old.map((id, i) => ({puzzle: id, solved: true, firstTry: true, wrongMoves: [], time: String(i)}));
    const results = Object.fromEntries(old.map(id => [id, "solved"]));
    for (let i = 0; i < 20; i++) {
        const next = T.pickPuzzle(set, {results, attempts}, "old6", Math.random);
        assert.ok(!T.isTried({results, attempts}, next.id), next.id + " was tried");
    }
    // With every puzzle tried, including one solved before the tries log, the picker still returns a puzzle.
    const full = set.slice(0, 3);
    const all = {results: {old0: "solved", old1: "solved", old2: "solved"}, attempts: attempts.slice(1, 3)};
    assert.ok(full.some(p => p.id === T.pickPuzzle(full, all, "old2").id));
});

test("tactics: only a solve or a viewed answer lets the player move on", () => {
    const T = require("../src/js/tactics.js");
    const done = result => T.isDone({results: {a: result}}, "a");
    assert.deepEqual([undefined, "revealed", "seen", "solved"].map(done), [false, false, true, true]);
    // Two of the solver's moves from the missed one, or the whole line when it is shorter.
    const line = length => ({line: Array(length)});
    assert.deepEqual([T.seenPly(line(25)), T.seenPly(line(25), 4), T.seenPly(line(1))], [3, 7, 1]);
});

test("tactics page: Next and Daily open a puzzle unsolved and keep the tries log", () => {
    const source = require("node:fs").readFileSync(require("node:path").join(__dirname, "../src/js/tactics-page.js"), "utf8");
    assert.match(source, /daily\.onclick = \(\) => this\.pickFresh\(/);
    assert.match(source, /this\.pickFresh\(next\);/);
    const body = source.match(/pickFresh\(puzzle\) \{([\s\S]*?)\r?\n    \}/)[1];
    const page = {progress: {results: {a: "solved", b: "solved"}, attempts: [{puzzle: "a"}]}, pick() {}};
    new Function("puzzle", body).call(page, {id: "a"});
    assert.deepEqual(page.progress, {results: {b: "solved"}, attempts: [{puzzle: "a"}]});
});

test("tactics puzzle links: the id is read back, and ids are unique across both sets", () => {
    const T = require("../src/js/tactics.js");
    const ids = [...require("../src/data/puzzles.json"), ...require("../src/data/puzzles-multi.json")].map(p => p.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ids) assert.equal(T.linkedId("#puzzle=" + id), id);
    assert.equal(T.linkedId("#puzzle=" + encodeURIComponent(ids[0])), ids[0]);
    assert.deepEqual(["", "#game=9qmm", "#puzzle=", "#puzzle=%"].map(T.linkedId), [null, null, null, null]);
});

test("tactics page: a reload of a done puzzle starts it unsolved", () => {
    const source = require("node:fs").readFileSync(require("node:path").join(__dirname, "../src/js/tactics-page.js"), "utf8");
    assert.match(source, /id === this\.progress\.current && !QTactics\.isDone\(this\.progress, id\)/);
});

test("puzzle votes: kept on a try, changeable, newest wins, ratings untouched, and listed per puzzle", () => {
    const T = require("../src/js/tactics.js");
    const {votes, split, PRAISED} = require("../harness/puzzle-votes.js");
    const make = (puzzle, time) => T.makeAttempt({puzzle, solved: true, ms: 1000, time});
    const log = [make("p1", "2026-12-07T10:00:00.000Z"), make("p1", "2026-12-07T11:00:00.000Z")];
    const before = T.replayRatings(log).player;
    const stale = structuredClone(log);
    const at = minute => new Date(`2026-12-07T12:0${minute}:00.000Z`);

    assert.equal(T.setVote(log, "never-tried", "good", at(0)), false);
    assert.equal(T.setVote(log, "p1", "good", at(1)), true);
    assert.equal(T.puzzleVote(log, "p1"), "good");
    T.setVote(log, "p1", "bad", at(2));
    assert.equal(T.puzzleVote(log, "p1"), "bad");
    // An older stored copy of the same tries (another tab, a save link) must not erase the vote, in either order.
    assert.equal(T.puzzleVote(T.mergeAttempts(stale, log), "p1"), "bad");
    assert.equal(T.puzzleVote(T.mergeAttempts(log, stale), "p1"), "bad");
    assert.equal(T.mergeAttempts(stale, log).length, 2);
    assert.equal(T.replayRatings(log).player, before);

    const guest = "g".repeat(20);
    const read = () => votes(T.backupRecords(log, {guest, seq: 1}), [], []);
    const [row] = read();
    assert.deepEqual([row.player, row.puzzle, row.vote, row.outcome, row.seconds, row.playerRating],
        ["gggggggg", "p1", "bad", "first try", 1, 1200]);
    assert.equal(row.when, at(2).toISOString());
    T.setVote(log, "p1", "bad", at(3));  // the same tap again takes it back
    assert.equal(T.puzzleVote(log, "p1"), null);
    assert.equal(read()[0].vote, null);

    // Shown with no tap is a row; never shown is not. A solve after seeing the answer still counts as a miss.
    log.push(T.makeAttempt({puzzle: "p2", solved: false, usedHint: true, ms: 4000, time: "2026-12-07T13:00:00.000Z"}));
    log.push(T.makeAttempt({puzzle: "p3", solved: true, ms: 1000, time: "2026-12-07T13:01:00.000Z"}));
    assert.equal(T.markAsked(log, "p2", at(4)), true);
    assert.equal(T.markAsked(log, "p2", at(5)), false);
    assert.equal(T.mergeAttempts(stale, log).find(a => a.puzzle === "p2").asked, at(4).toISOString());
    assert.deepEqual(read().map(r => [r.puzzle, r.vote, r.outcome]), [["p1", null, "first try"], ["p2", null, "missed"]]);
    T.setVote(log, "p2", "good", at(6));
    assert.deepEqual(split(read()), {solved: {good: 0, bad: 0, none: 1}, missed: {good: 1, bad: 0, none: 0}});

    assert.deepEqual(votes([]).map(r => [r.puzzle, r.vote, r.outcome]).sort(),
        PRAISED.map(id => [id, "good", "missed"]).sort());
    const ids = new Set([...require("../src/data/puzzles.json"), ...require("../src/data/puzzles-multi.json")].map(p => p.id));
    for (const id of PRAISED) assert.ok(ids.has(id), id);
});

test("hardest puzzles count wrong moves until a solve or a give up", () => {
    const {fails} = require("../harness/puzzle-votes.js");
    const t = (puzzle, minute, more) => ({puzzle, time: `2026-12-07T10:0${minute}:00.000Z`, ms: 1, solved: false, wrongMoves: [], ...more});
    const rows = fails([{guest: "a", attempts: [
        t("easy", 1, {wrongMoves: ["e2"]}), t("easy", 2, {solved: true}), t("easy", 3, {wrongMoves: ["e3", "e4"]}),
        t("hard", 4, {wrongMoves: ["a1", "a2", "a3"], usedHint: true})]}]);
    assert.deepEqual(rows, [{puzzle: "hard", players: 1, wrong: 3, solved: 0, gaveUp: 1},
        {puzzle: "easy", players: 1, wrong: 1, solved: 1, gaveUp: 0}]);
});
