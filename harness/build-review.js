"use strict";

// Builds review/index.html with 40 sample puzzles drawn using the app's own board markup and style.css.
// Puts the 12/6 reference example (selfplay-9x9-6060:19, re-checked with sensible defender replies) first,
// followed by 39 diverse puzzles from src/data/puzzles-fences.json.
//   node harness/build-review.js [--in src/data/puzzles-fences.json] [--out review/index.html]
const fs = require("node:fs");
const path = require("node:path");
const {parseArgs} = require("node:util");

const dir = path.resolve(__dirname, "../src/js");
const Any = require(path.join(dir, "engine-any.js"));
const Classic = require(path.join(dir, "engine.js"));
const Analysis = require(path.join(dir, "analysis.js"));
const Tactics = require(path.join(dir, "tactics.js"));
// These two helpers lived in the branch's tactics.js. The app keeps the live file, so the harness defines them itself.
Tactics.sameMove = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
Tactics.hasFencesInHand = puzzle => (puzzle?.position?.left?.[0] || 0) + (puzzle?.position?.left?.[1] || 0) > 0;
const {Prover, playOut, movesToWin} = require(path.join(dir, "prover.js"));
const Simple = require(path.join(dir, "simple-solvers.js"));
const {Bot} = require(path.join(dir, "bot.js"));
const {Net} = require(path.join(dir, "neteval.js"));
const {Game} = require("./map-start.js").loadReferee(dir);
const vm = require("node:vm");
globalThis.self = globalThis;
require(path.join(dir, "net-weights.js"));

const workerSrc = fs.readFileSync(path.join(dir, "worker.js"), "utf8");
const LEVELS = vm.compileFunction(workerSrc + "\nreturn LEVELS;", ["importScripts", "onmessage"])(() => {});

function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function seeded(seed) {
    let x = (seed >>> 0) || 1;
    return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
}

function goalEdge(puzzle) {
    const game = Tactics.restore(puzzle, Game);
    const pawn = game.pawnOfTurn;
    const rows = puzzle.board.rows, cols = puzzle.board.cols;
    const goals = pawn.goals ?? Array.from({length: cols}, (_, c) => [pawn.goalRow, c]);
    if (goals.every(([r]) => r === 0)) return "top edge";
    if (goals.every(([r]) => r === rows - 1)) return "bottom edge";
    if (goals.every(([, c]) => c === 0)) return "left edge";
    if (goals.every(([, c]) => c === cols - 1)) return "right edge";
    return "highlighted goal squares";
}

// Re-check the 12/6 reference puzzle selfplay-9x9-6060:19 with sensible defender tie-breaking,
// simple solvers, and real bot levels so Jason can compare it side-by-side against the new set.
function buildReferencePuzzle() {
    const round2 = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../src/data/puzzles.json"), "utf8"));
    const orig = round2.find(p => p.id === "selfplay-9x9-6060:19");
    if (!orig) return null;
    const game = Tactics.restore(orig, Game);
    const state = Any.State.fromOriginal(game);
    const res = new Prover(state, {ms: 5000}).unique(7);
    const full = res ? playOut(state, state.toMove, res) : null;
    const line = full ? full.map(c => Any.toOriginalMove(c, 9, 9)) : orig.line;
    const simpleEval = Simple.evaluate(game, orig.move, {seed: 20261206});

    // Grade first move across real bot levels (5 seeds each)
    const net = new Net(globalThis.QNetWeights);
    const levels = {};
    for (const [name, key] of [["Novice", 2500], ["Average", 7500], ["Good", 20000], ["Strong", 60000], ["Expert", "expert"]]) {
        let solved = 0;
        for (let s = 1; s <= 5; s++) {
            const b = new Bot({...LEVELS[key], rand: seeded(s * 1009 + 6060), net});
            const mv = b.chooseMove(Classic.State.fromOriginal(game));
            const mvOrig = mv < 0 ? null : Classic.toOriginalMove(mv, 9, 9);
            if (mvOrig && Tactics.sameMove(mvOrig, orig.move)) solved++;
        }
        levels[name] = solved;
    }

    return {
        ...orig,
        line,
        plies: line.length,
        winIn: movesToWin(line.length, true),
        forcedMoves: 1,
        verification: "proven",
        fools: simpleEval.fools,
        levels,
        botLevel: "Novice",
        referenceNote: "12/6 reference baseline (re-checked with sensible defender replies). Greedy and Novice (5/5) find vc5, and ply 2 has two equal winning walks (e5, g5), so it does not pass the new strict filter and is shown here as the comparison anchor."
    };
}

// Render the app's exact table markup for a puzzle position.
function renderBoardHtml(puzzle, idx) {
    const {rows, cols} = puzzle.board;
    const game = Tactics.restore(puzzle, Game);
    const pawns = game.board.pawns;
    const humanLight = pawns[0].isHumanSide;
    const lastRow = (rows - 1) * 2, lastCol = (cols - 1) * 2;
    const barrierSet = new Set((puzzle.position.barriers || []).map(([r, c]) => `${r},${c}`));
    const goalBottom = new Set((puzzle.position.goals?.bottom || []).map(([r, c]) => `${r},${c}`));
    const goalTop = new Set((puzzle.position.goals?.top || []).map(([r, c]) => `${r},${c}`));
    const fixedH = new Set(), fixedV = new Set(), wallH = new Set(), wallV = new Set();
    for (const [t, r, c] of (puzzle.position.fixed || [])) (t === "h" ? fixedH : fixedV).add(`${r},${c}`);
    for (const [t, r, c] of (puzzle.position.fences || [])) (t === "h" ? wallH : wallV).add(`${r},${c}`);

    const pawnAt = new Map();
    pawns.forEach((p, i) => pawnAt.set(`${p.position.row},${p.position.col}`, i));

    let html = `<table class="review_board ${humanLight ? "human_light" : "human_dark"}" data-idx="${idx}" style="--board-rows:${rows};--board-cols:${cols}"><tbody>`;
    for (let r = 0; r <= lastRow; r++) {
        html += `<tr class="${r % 2 ? "between_rows" : "row"}">`;
        for (let c = 0; c <= lastCol; c++) {
            const cls = [c % 2 ? "between_cols" : "col"];
            if (r < lastRow && c < lastCol && r % 2 !== c % 2) cls.push("wall_slot");
            let inner = "";
            if (r % 2 === 0 && c % 2 === 0) {
                const rr = r >> 1, cc = c >> 1, k = `${rr},${cc}`;
                if (barrierSet.has(k)) cls.push("barrier");
                if (goalBottom.has(k)) cls.push("goal_bottom");
                if (goalTop.has(k)) cls.push("goal_top");
                if (pawnAt.has(k)) inner += `<div class="pawn pawn${pawnAt.get(k)}"></div>`;
            } else if (r % 2 === 1 && c % 2 === 0) {
                const rr = (r - 1) >> 1, cc = c >> 1, k = `${rr},${cc}`;
                if (fixedH.has(k)) inner += `<div class="horizontal_wall map_fence"></div>`;
                else if (wallH.has(k)) inner += `<div class="horizontal_wall"></div>`;
            } else if (r % 2 === 0 && c % 2 === 1) {
                const rr = r >> 1, cc = (c - 1) >> 1, k = `${rr},${cc}`;
                if (fixedV.has(k)) inner += `<div class="vertical_wall map_fence"></div>`;
                else if (wallV.has(k)) inner += `<div class="vertical_wall"></div>`;
            }
            html += `<td class="${cls.join(" ")}">${inner}</td>`;
        }
        html += "</tr>";
    }
    html += "</tbody></table>";
    return html;
}

// Pick 39 diverse puzzles from the full set (real games, 9x9, 7x7, small boards, fence + pawn, all depths & levels).
function selectSample(puzzles, count = 39) {
    if (puzzles.length <= count) return [...puzzles];
    const picked = [];
    const used = new Set();
    const take = (list, limit) => {
        let n = 0;
        for (const p of list) {
            if (n >= limit || picked.length >= count) break;
            if (used.has(p.id)) continue;
            used.add(p.id);
            picked.push(p);
            n++;
        }
    };
    // 1. Real games first (up to 10)
    take(puzzles.filter(p => p.source.kind === "game"), 10);
    // 2. Strong / Expert / Expert+ 9x9 fence puzzles
    take(puzzles.filter(p => p.board.rows === 9 && p.move[0] === null && ["Strong", "Expert", "Expert+"].includes(p.botLevel)), 8);
    // 3. Good 9x9 fence puzzles
    take(puzzles.filter(p => p.board.rows === 9 && p.move[0] === null && p.botLevel === "Good"), 6);
    // 4. 7x7 and 6x6 fence puzzles
    take(puzzles.filter(p => (p.board.rows === 7 || p.board.rows === 6) && p.move[0] === null), 6);
    // 5. Proven small-board (5x5/5x6/6x5) fence puzzles
    take(puzzles.filter(p => p.verification === "proven" && p.move[0] === null), 6);
    // 6. Pawn answers when fences are available (mix of boards & levels)
    take(puzzles.filter(p => p.move[0] !== null && ["Good", "Strong", "Expert", "Expert+"].includes(p.botLevel)), 6);
    // 7. Depth 3 & 4 puzzles to showcase multi-move depth
    take(puzzles.filter(p => p.forcedMoves >= 3), 4);
    // 8. Fill remaining slots prioritizing Good+ and variety
    take(puzzles.filter(p => p.botLevel !== "Average"), count);
    take(puzzles, count);
    return picked;
}

function formatLine(puzzle) {
    const rows = puzzle.board.rows;
    const forcedPlies = Math.min(puzzle.line.length, 2 * (puzzle.forcedMoves || 1) - 1);
    return puzzle.line.map((m, i) => {
        const text = Analysis.notation(m, rows);
        const cls = i < forcedPlies ? (i % 2 === 0 ? "mv_forced" : "mv_reply") : "mv_rest";
        return `<span class="${cls}" data-ply="${i + 1}">${esc(text)}</span>`;
    }).join(" ");
}

function buildHtml(refPuzzle, allPuzzles, sample) {
    const list = refPuzzle ? [refPuzzle, ...sample] : sample;
    const countBy = fn => {
        const m = {};
        for (const p of allPuzzles) { const k = fn(p); m[k] = (m[k] || 0) + 1; }
        return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}: ${v}`).join(" · ");
    };
    const cards = list.map((p, idx) => {
        const isRef = idx === 0 && !!p.referenceNote;
        const left = p.position.left;
        const badge = p.verification === "proven" ? "Proven" : `Checked (${((p.checkBudget || 64000) / 1000)}k)`;
        const fools = p.fools?.length ? p.fools.join(", ") : "none";
        const lv = p.levels || {};
        const levelsText = ["Novice", "Average", "Good", "Strong", "Expert"]
            .filter(k => lv[k] !== undefined)
            .map(k => `${k} ${lv[k]}/5`)
            .join(" · ");
        const ansKind = p.move[0] === null ? "Fence" : "Pawn";
        return `
<article class="card review_card${isRef ? " is_ref" : ""}" data-card="${idx}">
  <div class="rc_head">
    <strong>#${idx + 1}${isRef ? " Reference (12/6)" : ""} · ${esc(p.id)}</strong>
    <span class="small">${esc(p.botLevel || "—")} · ${esc(badge)} · ${p.board.rows}×${p.board.cols}</span>
  </div>
  ${p.referenceNote ? `<p class="rc_note">${esc(p.referenceNote)}</p>` : ""}
  <div class="rc_board_wrap">
    ${renderBoardHtml(p, idx)}
  </div>
  <div class="rc_meta">
    <div><b>${esc(p.side)} to move</b> · goal: ${esc(goalEdge(p))} · fences left: White ${left[0]}, Black ${left[1]}</div>
    <div><b>Forced:</b> ${p.forcedMoves || 1} ${(p.forcedMoves || 1) === 1 ? "move" : "moves"} (${ansKind} first) · Win in ${p.winIn ?? "?"} · Source: ${esc(p.source?.kind || "unknown")}</div>
    <div><b>Fools:</b> ${esc(fools)}</div>
    <div><b>Bot solves:</b> ${esc(levelsText)}</div>
  </div>
  <div class="rc_line">
    <div class="rc_controls">
      <button type="button" class="secondary_button rc_prev" data-card="${idx}" disabled>&lsaquo;</button>
      <span class="rc_step" data-step="${idx}">Start (0/${p.line.length})</span>
      <button type="button" class="secondary_button rc_next" data-card="${idx}">&rsaquo;</button>
      <button type="button" class="text_button rc_reset" data-card="${idx}">Reset</button>
    </div>
    <p class="rc_moves">${formatLine(p)}</p>
  </div>
</article>`;
    }).join("\n");

    const clientData = list.map(p => ({
        rows: p.board.rows,
        cols: p.board.cols,
        position: p.position,
        line: p.line,
        notations: p.line.map(m => Analysis.notation(m, p.board.rows))
    }));

    return `<!DOCTYPE html>
<html lang="en" data-theme="black" data-board="walnut" data-accent="honey">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Tactics Review — 40 Fence-in-Hand Puzzles</title>
<link rel="stylesheet" href="../src/style.css">
<style>
  body { margin: 0; padding: 20px 16px 48px; background: var(--bg); color: var(--text); font-family: system-ui, -apple-system, sans-serif; display: block; }
  .review_wrap { max-width: 1240px; margin: 0 auto; }
  .review_intro { margin: 0 0 20px; }
  .review_intro h1 { margin: 0 0 8px; font-size: 22px; }
  .review_intro p { margin: 4px 0; color: var(--muted); font-size: 14px; line-height: 1.5; }
  .review_grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 16px; }
  .review_card { background: var(--surface); border-radius: 14px; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
  .review_card.is_ref { outline: 2px solid var(--accent); }
  .rc_head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; }
  .rc_head .small { color: var(--muted); font-size: 13px; }
  .rc_note { margin: 0; font-size: 13px; color: var(--accent); line-height: 1.4; }
  .rc_board_wrap { display: flex; justify-content: center; }
  .review_board {
    --board-table-side-length: 268px;
    --board-long-side: max(var(--board-rows), var(--board-cols));
    --short-length-number-in-board-table: calc(var(--board-long-side) * (var(--long-short-ratio) + 1) - 1);
    --short-length: calc(var(--board-table-side-length) / var(--short-length-number-in-board-table));
    --long-length: calc(var(--long-short-ratio) * var(--short-length));
    --board-width: calc(var(--board-cols) * (var(--long-length) + var(--short-length)) - var(--short-length));
    --board-height: calc(var(--board-rows) * (var(--long-length) + var(--short-length)) - var(--short-length));
    --wall-gap: calc(var(--short-length) * var(--wall-gap-ratio));
    --wall-length: calc(2 * var(--long-length) + var(--short-length) - 2 * var(--wall-gap));
    --wall-width: calc(var(--short-length) - 2 * var(--wall-gap));
    box-shadow: var(--board-frame);
    margin: 0 auto;
  }
  .rc_meta { font-size: 13px; line-height: 1.45; color: var(--muted); display: grid; gap: 2px; }
  .rc_meta b { color: var(--text); font-weight: 600; }
  .rc_controls { display: flex; align-items: center; gap: 8px; }
  .rc_controls button { min-height: 30px; padding: 4px 10px; font-size: 13px; }
  .rc_step { font-size: 13px; color: var(--muted); min-width: 110px; text-align: center; }
  .rc_moves { margin: 6px 0 0; font-size: 13px; line-height: 1.5; word-spacing: 2px; }
  .mv_forced { color: var(--accent); font-weight: 700; cursor: pointer; }
  .mv_reply { color: var(--text); font-weight: 500; cursor: pointer; }
  .mv_rest { color: var(--muted); cursor: pointer; }
  .mv_active { text-decoration: underline; text-underline-offset: 3px; }
</style>
</head>
<body>
<main class="review_wrap">
  <header class="review_intro">
    <h1>Tactics Review — 40 Sample Fence-in-Hand Puzzles</h1>
    <p>Showing #1 (12/6 reference example, re-checked with sensible defender replies) plus ${sample.length} samples from the new ${allPuzzles.length}-puzzle labs set (<code>?labs=1</code>).</p>
    <p><b>Full set (${allPuzzles.length}):</b> Boards: ${esc(countBy(p => `${p.board.rows}x${p.board.cols}`))} | Verification: ${esc(countBy(p => p.verification))} | Answer: ${esc(countBy(p => p.move[0] === null ? "fence" : "pawn"))} | Depth: ${esc(countBy(p => `${p.forcedMoves} moves`))} | Bot level: ${esc(countBy(p => p.botLevel))}</p>
    <p>Bold amber moves in each line are the player's forced moves; white moves between them are the defender's best replies. Use &lsaquo; / &rsaquo; or click any move to step through the board.</p>
  </header>
  <section class="review_grid">
${cards}
  </section>
</main>
<script>
"use strict";
const PUZZLES = ${JSON.stringify(clientData)};
const statePly = PUZZLES.map(() => 0);

function renderCard(idx, ply) {
  const p = PUZZLES[idx];
  ply = Math.max(0, Math.min(p.line.length, ply));
  statePly[idx] = ply;
  const table = document.querySelector('table.review_board[data-idx="' + idx + '"]');
  const pawns = p.position.humanFirst
    ? [[...p.position.bottom], [...p.position.top]]
    : [[...p.position.top], [...p.position.bottom]];
  const fixedH = new Set(), fixedV = new Set(), wallH = new Set(), wallV = new Set();
  for (const [t, r, c] of (p.position.fixed || [])) (t === "h" ? fixedH : fixedV).add(r + "," + c);
  for (const [t, r, c] of (p.position.fences || [])) (t === "h" ? wallH : wallV).add(r + "," + c);
  let turn = p.position.turn;
  for (let i = 0; i < ply; i++) {
    const mv = p.line[i];
    if (mv[0]) pawns[turn % 2] = [...mv[0]];
    else if (mv[1]) wallH.add(mv[1][0] + "," + mv[1][1]);
    else if (mv[2]) wallV.add(mv[2][0] + "," + mv[2][1]);
    turn++;
  }
  for (const el of table.querySelectorAll(".pawn, .horizontal_wall, .vertical_wall")) el.remove();
  pawns.forEach(([r, c], i) => {
    const d = document.createElement("div");
    d.className = "pawn pawn" + i;
    table.rows[r * 2].cells[c * 2].appendChild(d);
  });
  const addW = (set, t, perm) => {
    for (const k of set) {
      const [r, c] = k.split(",").map(Number);
      const d = document.createElement("div");
      d.className = (t === "h" ? "horizontal_wall" : "vertical_wall") + (perm ? " map_fence" : "");
      table.rows[r * 2 + (t === "h" ? 1 : 0)].cells[c * 2 + (t === "v" ? 1 : 0)].appendChild(d);
    }
  };
  addW(fixedH, "h", true); addW(fixedV, "v", true);
  addW(wallH, "h", false); addW(wallV, "v", false);

  const card = document.querySelector('[data-card="' + idx + '"]');
  card.querySelector(".rc_prev").disabled = ply === 0;
  card.querySelector(".rc_next").disabled = ply === p.line.length;
  card.querySelector('[data-step="' + idx + '"]').textContent = ply
    ? ply + "/" + p.line.length + " · " + p.notations[ply - 1]
    : "Start (0/" + p.line.length + ")";
  for (const sp of card.querySelectorAll(".rc_moves span")) {
    sp.classList.toggle("mv_active", Number(sp.dataset.ply) === ply);
  }
}

document.addEventListener("click", e => {
  const prev = e.target.closest(".rc_prev");
  if (prev) return renderCard(Number(prev.dataset.card), statePly[Number(prev.dataset.card)] - 1);
  const next = e.target.closest(".rc_next");
  if (next) return renderCard(Number(next.dataset.card), statePly[Number(next.dataset.card)] + 1);
  const reset = e.target.closest(".rc_reset");
  if (reset) return renderCard(Number(reset.dataset.card), 0);
  const mv = e.target.closest(".rc_moves span[data-ply]");
  if (mv) {
    const card = mv.closest("[data-card]");
    renderCard(Number(card.dataset.card), Number(mv.dataset.ply));
  }
});
</script>
</body>
</html>
`;
}

function main() {
    const {values: args} = parseArgs({options: {
        in: {type: "string", default: path.resolve(__dirname, "../src/data/puzzles-fences.json")},
        out: {type: "string", default: path.resolve(__dirname, "../review/index.html")}
    }});
    const puzzles = JSON.parse(fs.readFileSync(args.in, "utf8"));
    const ref = buildReferencePuzzle();
    const sample = selectSample(puzzles, ref ? 39 : 40);
    const html = buildHtml(ref, puzzles, sample);
    fs.mkdirSync(path.dirname(path.resolve(args.out)), {recursive: true});
    fs.writeFileSync(args.out, html);
    console.log(`Wrote ${args.out} with ${ref ? 1 : 0} reference + ${sample.length} sample puzzles (total ${(ref ? 1 : 0) + sample.length}).`);
}

if (require.main === module) main();
module.exports = {buildReferencePuzzle, selectSample, buildHtml};
