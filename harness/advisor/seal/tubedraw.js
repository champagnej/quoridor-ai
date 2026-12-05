// Draw a game at a ply with each side's tube (State.tubeCost marks): o = bot's tube, t = his, x = both; * = goal.
// node tubedraw.js <game id> <ply...>
const path = require("path"), fs = require("fs"), R = p => require(path.resolve(p));
const Any = R("src/js/engine-any.js"), A = R("src/js/analysis.js"), {loadReferee} = R("harness/map-start.js");
globalThis.self = globalThis; const {Game} = loadReferee(path.resolve("src/js"));
const dir = "C:/Users/jasonnew/projects/quoridor-ai-ui/games/remote/";
const r = require(dir + fs.readdirSync(dir).filter(f => f.startsWith("2026") && f.includes(process.argv[2])).pop());
const pos = A.replay(r, Game), bot = r.humanFirst ? 1 : 0, L = "abcdefghijklmnopqrs";
for (const ply of process.argv.slice(3).map(Number)) {
    const s = Any.State.fromOriginal(pos[ply]), {rows, cols} = s.shape;
    const mb = new Uint8Array(s.shape.cells), mh = new Uint8Array(s.shape.cells);
    const tb = s.tubeCost(bot, 3, mb), th = s.tubeCost(1 - bot, 3, mh);
    console.log(`ply ${ply} (next: ${r.moves[ply] ? r.moves[ply].by + " " + A.notation(r.moves[ply].move, rows) : "-"}): bot route ${s.dist(bot)} tube ${tb && tb.fences}f/${tb && tb.steps}s | his route ${s.dist(1 - bot)} tube ${th && th.fences}f/${th && th.steps}s | fences ${s.wallsLeft[bot]}/${s.wallsLeft[1 - bot]}`);
    const out = [];
    for (let rr = 0; rr < rows; rr++) {
        let line = String(rows - rr).padStart(2) + " ", under = "   ";
        for (let c = 0; c < cols; c++) {
            const cell = rr * cols + c;
            const ch = s.pos[bot] === cell ? "B" : s.pos[1 - bot] === cell ? "H" : s.isGoal(0, cell) ? "*" : mb[cell] && mh[cell] ? "x" : mb[cell] ? "o" : mh[cell] ? "t" : ".";
            line += ch + (c < cols - 1 ? (s.open[cell] & 8 ? " " : "|") : "");
            under += (rr < rows - 1 ? (s.open[cell] & 2 ? " " : "-") : " ") + " ";
        }
        out.push(line); if (rr < rows - 1) out.push(under);
    }
    out.push("   " + L.slice(0, cols).split("").join(" "));
    console.log(out.join("\n"));
}
