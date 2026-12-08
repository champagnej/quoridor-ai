"use strict";
/*
* His mistake split (rating plan R5, vision step 1): every costly move he made in his saved games, sorted into
* "should have caught it" (a quick search already saw it) and "hard to see" (only the deep search found it), by theme.
* The same split was the most useful output of his chess project (Chess_Tracker/mistake_scan.py: 66% / 34%).
*
* It reuses game review as is (src/js/analysis.js): the quick pass (QUICK_SEARCHES, about a Novice bot's budget) and
* the deep pass (DEEP_SEARCHES) with the same moveLoss grading the app shows, including the 1.0.9 check that gives the
* suggested move the same search as the played one. Proofs come from prover.js and the exact waiting-game tables.
*
*   node harness/mistake-split.js                 analyze games not yet cached (3 processes), then report
*   node harness/mistake-split.js --report        report only, from the cache
*   node harness/mistake-split.js --jobs 2 --max-cells 121 --games <dir> --guests id1,id2
*
* Cache: results/mistake-split/games/<id>.json (one per game; delete one to redo it). Report: docs/mistake-split.md.
* Rows: results/mistake-split/mistakes.jsonl (every graded move of his that lost 10+ points, for puzzles and a trainer).
*/
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const {fork} = require("child_process");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "src/js");
const A = require("../src/js/analysis.js");
const OUT = path.join(ROOT, "results/mistake-split");
const CACHE = path.join(OUT, "games");
const ROWS = path.join(OUT, "mistakes.jsonl");
const DOC = path.join(ROOT, "docs/mistake-split.md");
const SITE = "https://champagnej.github.io/quoridor-ai/";

// His browsers on the live site (guest ids): two Windows PCs and his iPhone. The other guests are testers.
const HIS_GUESTS = ["21ce7ce2", "b4ed7ad4", "5885ac6b"];
// The review's own grades, in points of win chance lost by the mover (analysis.js): ?! 10, ? 20, ?? 35.
const INACCURACY = 10, MISTAKE = 20, BLUNDER = 35;
// "Should have caught it": the quick pass already graded the move at least this bad.
const QUICK_GAP = INACCURACY;
// A game is decided once his chance is outside these bounds. Moves there don't count, unless the move threw a won game.
const DECIDED = 0.05;
const OPENING_MOVES = 6, PROVE_FENCES = 8, PROVE_MS = 1500;
const LEVELS = {2500: "Novice", 7500: "Average", 20000: "Good", 60000: "Strong", expert: "Expert", perfect: "Perfect"};

const arg = (name, fallback) => {
    const i = process.argv.indexOf(name);
    return i >= 0 ? process.argv[i + 1] : fallback;
};
const GAMES = path.resolve(arg("--games", path.join(ROOT, "../quoridor-walk/games/remote")));

function setLowPriority(pid = 0) {
    try { os.setPriority(pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed: run as is */ }
}

const recordMap = record => record.map && record.map.map ? record.map.map : null;
function boardOf(record) {
    const map = recordMap(record), size = map ? map.size || 9 : 9, width = map ? map.width || size : 9;
    return {name: map ? String(map.name || "Map") : "Standard", size, width, cells: size * width};
}

// Which saved games are his: his guest ids, bot games only, at least two of his moves.
function hisGames(guests) {
    return fs.readdirSync(GAMES).filter(f => f.endsWith(".json")).map(file => {
        const record = JSON.parse(fs.readFileSync(path.join(GAMES, file), "utf8"));
        return {file, record};
    }).filter(({record}) => guests.some(g => String(record.guest || "").startsWith(g))
        && (!record.type || record.type === "bot") && !/HeadlessChrome/.test(record.ua || "")
        && record.moves.filter(m => m.by === "human").length >= 2);
}

// ---- One game (runs in a child process) ----

function analyzeGame(file, out) {
    const {Game} = require("./map-start.js").loadReferee(SRC);
    const self = {};
    vm.runInNewContext(fs.readFileSync(path.join(SRC, "net-weights.js"), "utf8"), {self});
    const Any = require("../src/js/engine-any.js"), W = require("../src/js/waiting.js");
    const {Prover, movesToWin} = require("../src/js/prover.js");
    const record = JSON.parse(fs.readFileSync(path.join(GAMES, file), "utf8"));
    const t0 = Date.now();
    const positions = A.replay(record, Game);
    if (!positions[0].engineCompatible) {
        fs.writeFileSync(out, JSON.stringify({file, id: record.id, skipped: "board not supported by analysis"}));
        return;
    }
    const moves = A.sideMoves(record, positions);
    const slim = r => ({c: r.humanChance, best: r.bestMove, solved: !!r.solved, loss: r.moveLoss,
        top: (r.lines || []).slice(0, 3).map(l => ({m: l.moves[0], c: l.humanChance, share: l.share}))});
    const passes = {};
    for (const [name, searches] of [["quick", A.QUICK_SEARCHES], ["deep", A.DEEP_SEARCHES]]) {
        const results = [];
        A.analyze(positions, searches, self.QNetWeights, r => { results[r.ply] = slim(r); }, true, moves);
        passes[name] = results;
    }
    // The board at each ply, from his side: fences left, route lengths, locked (no fence changes either route).
    const you = positions[0].board.pawns.findIndex(p => p.isHumanSide);
    const plies = positions.map(game => {
        const s = Any.State.fromOriginal(game);
        if (game.winner !== null) return {over: true};
        return {fences: [s.wallsLeft[you], s.wallsLeft[1 - you]], dist: [s.dist(you), s.dist(1 - you)],
            locked: W.isLocked(s)};
    });
    // Proofs for the positions around each of his costly moves, late in the game (few fences, like proveLate).
    const prove = game => {
        if (game.winner !== null) return {humanWins: game.winner.isHumanSide, moves: 0};
        if (game.board.pawns.length !== 2) return null;
        const s = Any.State.fromOriginal(game);
        if (s.extra[0] || s.extra[1] || s.wallsLeft[0] + s.wallsLeft[1] > PROVE_FENCES) return null;
        const v = new Prover(s, {ms: PROVE_MS}).verdict(7);
        return v ? {humanWins: game.board.pawns[v.winner].isHumanSide, moves: movesToWin(v.plies, v.winner === s.toMove)}
            : null;
    };
    const proofs = {};
    moves.forEach((m, i) => {
        if (m.by !== "human" || !((passes.deep[i]?.loss ?? 0) >= INACCURACY)) return;
        proofs[i] = {before: prove(positions[i]), after: prove(positions[i + 1])};
    });
    fs.writeFileSync(out, JSON.stringify({file, id: record.id, ms: Date.now() - t0, quickSearches: A.QUICK_SEARCHES,
        deepSearches: A.DEEP_SEARCHES, size: positions[0].size, plies, quick: passes.quick, deep: passes.deep, proofs}));
}

// ---- The pool ----

async function runAll(games, jobs) {
    fs.mkdirSync(CACHE, {recursive: true});
    const maxCells = Number(arg("--max-cells", Infinity));
    const todo = games.filter(({record}) => !fs.existsSync(path.join(CACHE, record.id + ".json"))
        && boardOf(record).cells <= maxCells)
        .sort((a, b) => boardOf(a.record).cells ** 1.5 * a.record.moves.length - boardOf(b.record).cells ** 1.5 * b.record.moves.length);
    console.log(`${games.length} games of his, ${todo.length} to analyze, ${jobs} at a time`);
    let next = 0, done = 0;
    const one = () => new Promise(resolve => {
        if (next >= todo.length) return resolve(false);
        const {file, record} = todo[next++], b = boardOf(record), t0 = Date.now();
        const out = path.join(CACHE, record.id + ".json");
        const child = fork(__filename, ["--worker", file, out + ".tmp", "--games", GAMES], {stdio: "inherit"});
        setLowPriority(child.pid);
        child.on("exit", code => {
            if (code === 0 && fs.existsSync(out + ".tmp")) fs.renameSync(out + ".tmp", out);
            done++;
            console.log(`[${done}/${todo.length}] ${record.id.slice(-4)} ${b.name} ${b.width}x${b.size} ` +
                `${record.moves.length} plies: ${code === 0 ? ((Date.now() - t0) / 1000).toFixed(0) + " s" : "FAILED " + code}`);
            resolve(true);
        });
    });
    await Promise.all(Array.from({length: jobs}, async () => { while (await one()); }));
}

// ---- The report ----

const lostPoints = (before, after) => Math.max(0, (before - after) * 100);
const kind = move => !move ? null : move[0] ? "pawn" : "fence";

function theme(p, hisMove) {
    if (p.locked) return "waiting game";
    if (p.fences[0] === 0 || p.fences[1] === 0) return "race";
    if (hisMove < OPENING_MOVES) return "opening";
    if (p.fences[0] > 10 && p.fences[1] > 10) return "sealing";
    return "fence fight";
}

async function rows(games) {
    const out = [], stats = {games: 0, skippedBoards: 0, uncached: 0, moves: 0, graded: 0, decided: 0, ungraded: 0, counted: {}};
    for (const {file, record} of games) {
        const cache = path.join(CACHE, record.id + ".json");
        if (!fs.existsSync(cache)) { stats.uncached++; continue; }
        const g = JSON.parse(fs.readFileSync(cache, "utf8"));
        if (g.skipped) { stats.skippedBoards++; continue; }
        stats.games++;
        const b = boardOf(record), level = LEVELS[record.level] || record.levelName || String(record.level);
        const start = record.fences ? record.fences.human : recordMap(record)?.walls?.bottom ?? 10;
        const finalChance = g.deep[g.deep.length - 1]?.c;
        const result = record.result === "human" || record.result === "bot" ? record.result
            : finalChance === undefined ? "unknown" : finalChance >= 0.5 ? "human (by final eval)" : "bot (by final eval)";
        const code = A.linkCode(record);
        let packed = null;
        let his = 0;
        for (let i = 0; i < record.moves.length; i++) {
            const m = record.moves[i];
            if (m.by !== "human") continue;
            const hisMove = his++;
            stats.moves++;
            const deep = g.deep[i], quick = g.quick[i], p = g.plies[i];
            if (!deep || deep.loss === undefined || !p || p.over) { stats.ungraded++; continue; }
            stats.graded++;
            const before = deep.c, after = g.deep[i + 1]?.c;
            const threw = before >= 0.5 && after !== undefined && after < 0.5;
            if ((before <= DECIDED || before >= 1 - DECIDED) && !threw) { stats.decided++; continue; }
            const t = theme(p, hisMove);
            stats.counted[t] = (stats.counted[t] || 0) + 1;
            if (deep.loss < INACCURACY) continue;
            const quickLoss = quick?.loss ?? (quick && g.quick[i + 1] ? lostPoints(quick.c, g.quick[i + 1].c) : 0);
            const proof = g.proofs[i] || {};
            const proven = proof.before && proof.after && proof.before.humanWins && !proof.after.humanWins ? "threw a proven win"
                : deep.solved ? "exact before the move" : proof.before || proof.after ? "one side proven" : null;
            packed ??= await A.packGame(record);
            out.push({game: record.id, code, file, ply: i, hisMove: hisMove + 1, link: `${SITE}#g=${packed}&ply=${i}`,
                played: A.notation(m.move, g.size), playedKind: kind(m.move),
                best: deep.best ? A.notation(deep.best, g.size) : null, bestKind: kind(deep.best),
                quickBest: quick?.best ? A.notation(quick.best, g.size) : null,
                loss: +deep.loss.toFixed(1), quickLoss: +quickLoss.toFixed(1),
                grade: deep.loss >= BLUNDER ? "??" : deep.loss >= MISTAKE ? "?" : "?!",
                // A position the engine solves exactly reads the same at any budget, so the quick test says nothing there.
                verdict: deep.solved && quick?.solved ? "solved exactly" : quickLoss >= QUICK_GAP ? "should have caught it" : "hard to see",
                chanceBefore: +before.toFixed(3), chanceAfter: after === undefined ? null : +after.toFixed(3),
                proven, proofBefore: proof.before || null, proofAfter: proof.after || null,
                theme: t, fencesLeft: p.fences, routes: p.dist, locked: p.locked,
                board: b.name, size: `${b.width}x${b.size}`, startFences: start >= 100 ? "unlimited" : start,
                level, bot: record.bot || null, result, resigned: !!record.resigned});
        }
    }
    return {rows: out, stats};
}

const THEMES = ["opening", "fence fight", "sealing", "race", "waiting game"];
const pct = (a, b) => b ? Math.round(100 * a / b) + "%" : "-";
function splitTable(list, key, keys, counted = null) {
    const rate = counted ? " Moves counted | Mistakes per 100 moves |" : "", dash = counted ? "---|---|" : "";
    const lines = [`| ${key} | Should have caught it | Hard to see | Caught share | Win % lost, caught | Win % lost, hard | Solved exactly |${rate}`,
        "|---|---|---|---|---|---|---|" + dash];
    const sum = l => Math.round(l.reduce((s, r) => s + r.loss, 0));
    const add = (name, l, n) => {
        const c = l.filter(r => r.verdict === "should have caught it"), h = l.filter(r => r.verdict === "hard to see");
        const x = l.filter(r => r.verdict === "solved exactly");
        lines.push(`| ${name} | ${c.length} | ${h.length} | ${pct(c.length, c.length + h.length)} | ${sum(c)} | ${sum(h)} | ${x.length} (${sum(x)}) |` +
            (counted ? ` ${n} | ${n ? (100 * l.length / n).toFixed(1) : "-"} |` : ""));
    };
    for (const k of keys) add(k, list.filter(r => r[key === "Theme" ? "theme" : key === "Board" ? "boardKey" : "level"] === k), counted?.[k] || 0);
    add("**All**", list, counted ? Object.values(counted).reduce((a, b) => a + b, 0) : 0);
    return lines.join("\n");
}

async function report(games) {
    const {rows: all, stats} = await rows(games);
    fs.mkdirSync(OUT, {recursive: true});
    fs.writeFileSync(ROWS, all.map(r => JSON.stringify(r)).join("\n") + (all.length ? "\n" : ""));
    const list = all.filter(r => r.loss >= MISTAKE).map(r => ({...r,
        boardKey: r.board === "Standard" ? `Standard 9x9, ${r.startFences} fences` : /^Control the center/.test(r.board)
            ? `Center ${r.size}, ${r.startFences === "unlimited" ? "unlimited" : r.startFences + " fences"}` : `Other maps`}));
    const boards = [...new Set(list.map(r => r.boardKey))].sort();
    const levels = [...new Set(list.map(r => r.level))].sort();
    const caught = list.filter(r => r.verdict === "should have caught it").length;
    const hard = list.filter(r => r.verdict === "hard to see").length, exact = list.length - caught - hard;
    const strict = list.filter(r => r.verdict !== "solved exactly" && r.quickLoss >= MISTAKE).length;
    const proven = list.filter(r => r.proven === "threw a proven win" || r.proven === "exact before the move");
    const top = [...list].sort((a, b) => b.loss - a.loss).slice(0, 10);
    const inacc = all.filter(r => r.loss < MISTAKE), inaccCaught = inacc.filter(r => r.verdict === "should have caught it").length;
    const kinds = l => `${l.filter(r => r.playedKind === "fence").length} fences, ${l.filter(r => r.playedKind === "pawn").length} pawn moves`;
    const doc = `# His mistake split: should have caught it, or hard to see

Generated by \`node harness/mistake-split.js\` on ${new Date().toISOString().slice(0, 10)}. Rating plan step R5 (vision step 1).
Every number below comes from the script. The per-move rows are in \`results/mistake-split/mistakes.jsonl\`.

## How it works

- **His games:** ${stats.games} saved games from his three browsers (guest ids ${HIS_GUESTS.join(", ")}), all against the bot.
  ${stats.uncached ? `${stats.uncached} more of his games are not analyzed yet (big boards, still in the queue). ` : ""}${stats.skippedBoards ? `${stats.skippedBoards} used a board the analysis can't score. ` : ""}Testers' games are left out.
- **The grader is game review itself** (\`src/js/analysis.js\`). Each of his moves gets the review's loss: the drop in his
  win chance against the best move, with the best move given the same search (the 1.0.9 check).
- **A mistake** is a move the deep pass (${A.DEEP_SEARCHES} searches a position) grades at ${MISTAKE}+ points lost, the review's "?" and "??".
- **Should have caught it:** the quick pass (${A.QUICK_SEARCHES} searches, a bit under a Novice bot's ${2500}) already graded the
  move ${QUICK_GAP}+ points worse than its own best. A short look was enough to see it.
- **Hard to see:** the quick pass rated the move within ${QUICK_GAP} points of its best. Only the deep pass found the problem.
- **Decided games:** moves made when his chance was already under ${DECIDED * 100}% or over ${100 - DECIDED * 100}% don't count. A move that
  threw a won game (from 50%+ to under 50%) still counts. Aborted games are judged by the final eval.
- **Themes,** one per move, the first rule that fits:
  1. Waiting game: no legal fence changes either route (the exact waiting-game tables apply).
  2. Race: either side has no fences left.
  3. Opening: one of his first ${OPENING_MOVES} moves.
  4. Sealing: both sides still hold more than 10 fences (unlimited-fence and many-fence games).
  5. Fence fight: everything else, so both sides still have fences.

Of his ${stats.moves} moves, ${stats.graded} got a grade from both passes. ${stats.decided} came after the game was decided.

## The split

${list.length} mistakes. ${exact} of them came in positions the engine solves exactly (waiting games, pure races), where a quick
and a deep search see the same thing, so they sit in their own column.
Of the other ${caught + hard}, he should have caught ${caught} (${pct(caught, caught + hard)}) and ${hard} (${pct(hard, caught + hard)}) were hard to see.
For comparison, his chess split was 66% caught and 34% hard.
With a stricter bar (the quick pass must grade it ${MISTAKE}+ points too), ${strict} (${pct(strict, caught + hard)}) count as caught.
The inaccuracies (${INACCURACY} to ${MISTAKE} points, ${inacc.length} moves) split ${inaccCaught} caught and ${inacc.filter(r => r.verdict === "hard to see").length} hard.

### By theme

${splitTable(list, "Theme", THEMES, stats.counted)}

### By board

${splitTable(list, "Board", boards)}

### By bot level

${splitTable(list, "Level", levels)}

### Fence or pawn move

Caught: ${kinds(list.filter(r => r.verdict === "should have caught it"))}.
Hard: ${kinds(list.filter(r => r.verdict === "hard to see"))}.

### Proven

${proven.length} of the ${list.length} mistakes are proven, not just searched.
${list.filter(r => r.proven === "threw a proven win").length} threw a proven win (prover.js proved a win before the move and a loss after it).
${list.filter(r => r.proven === "exact before the move").length} were in positions the exact tables solved.

## The 10 costliest mistakes

Each link opens the game at the position before his move, on any device.

| # | Game, his move | Board | Theme | Played | Better | Lost | Quick pass saw | Verdict |
|---|---|---|---|---|---|---|---|---|
${top.map((r, k) => `| ${k + 1} | [${r.code}, move ${r.hisMove}](${r.link}) | ${r.board} ${r.size} | ${r.theme} | ${r.played} | ${r.best} | ${r.loss} | ${r.quickLoss} (picked ${r.quickBest}) | ${r.verdict}${r.proven ? ", " + r.proven : ""} |`).join("\n")}
`;
    // The hand-written part (from "## What it means" on) survives a rerun.
    const old = fs.existsSync(DOC) ? fs.readFileSync(DOC, "utf8") : "", at = old.indexOf("\n## What it means");
    fs.writeFileSync(DOC, doc + (at >= 0 ? old.slice(at) : ""));
    console.log(doc);
}

async function main() {
    if (process.argv[2] === "--worker") {
        setLowPriority();
        analyzeGame(process.argv[3], process.argv[4]);
        return;
    }
    setLowPriority();
    const guests = arg("--guests", HIS_GUESTS.join(",")).split(",");
    const games = hisGames(guests);
    if (!process.argv.includes("--report")) await runAll(games, Math.min(3, Number(arg("--jobs", 3))));
    await report(games);
}

if (require.main === module) main().catch(error => { console.error(error); process.exit(1); });
module.exports = {theme, hisGames};
