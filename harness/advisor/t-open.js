// Test build: Expert with open ground counted as exposure in the leaf score (subclass only, nothing in src/ changes).
//   const {OpenBot} = require("./t-open.js");  new OpenBot({openY: 2})
// openCount below is a second, rougher measure kept for t-att.js: the side exits of the squares on each route.
const {Bot} = process.env.HIST ? require("./t-hist.js") : require("../../src/js/bot.js");
function routeMarks(s, p, mark, stamp) {
    const map = s.distanceMap(p), {delta} = s.shape, cells = [];
    let a = s.pos[p];
    if (map[a] === 32767) return cells;
    while (map[a] > 0) {
        cells.push(a); mark[a] |= stamp;
        let moved = false;
        for (let d = 0; d < 4 && !moved; d++) {
            const b = a + delta[d];
            if ((s.open[a] & (1 << d)) && map[b] === map[a] - 1) { a = b; moved = true; }
        }
        if (!moved) break;
    }
    return cells;
}
function openCount(s, out = [0, 0]) {
    const {delta} = s.shape, mark = s.openMark || (s.openMark = new Uint8Array(s.shape.cells));
    mark.fill(0);
    const routes = [routeMarks(s, 0, mark, 1), routeMarks(s, 1, mark, 2)];
    for (let p = 0; p < 2; p++) {
        const map = s.distanceMap(p);
        let total = 0;
        for (let i = 0; i < routes[p].length; i++) {
            const a = routes[p][i];
            if (mark[a] === 3) continue;                       // shared with the other side's route
            const prev = i > 0 ? routes[p][i - 1] : -1, next = i + 1 < routes[p].length ? routes[p][i + 1] : -2;
            for (let d = 0; d < 4; d++) {
                const b = a + delta[d];
                if ((s.open[a] & (1 << d)) && b !== prev && b !== next && map[b] !== 0) total++;
            }
        }
        out[p] = total;
    }
    return out;
}
// The engine already counts "open bands" for each route (pathAttack with setups: stretches of the route with room to
// build a wall across). Below 21 fences the leaf score ignores them: its fence-potential term only counts steps a
// single fence can add now, so a route across open ground scores as safe. OpenBot's term counts open ground too:
//   potential of a route = min(max(steps one fence adds now, openY x open bands), 2 x the other side's fences)
// It replaces the shipped potential term (price openPrice, default the shipped 0.3). openCells: boards over this size.
class OpenBot extends Bot {
    reserveBalance(s) {
        const base = super.reserveBalance(s), Y = this.o.openY || 0;
        if (base === null || !Y || s.shape.cells <= (this.o.openCells ?? 0)) return base;
        const w0 = s.wallsLeft[0], w1 = s.wallsLeft[1], high = Math.min(1, Math.max(0, Math.max(w0, w1) - 20) / 10);
        if (high >= 1) return base;
        const [a0, a1] = s.attackability(true), price = this.o.openPrice ?? 0.3;
        const bands = (a, p) => Math.round((a.openness || 0) * s.dist(p));
        const oldP = (a, w) => w > 0 ? Math.min(a.steps, 2 * w) : 0;
        const newP = (a, p, w) => w > 0 ? Math.min(Math.max(a.steps, Y * bands(a, p)), 2 * w) : 0;
        return base - (1 - high) * 0.3 * (oldP(a1, w0) - oldP(a0, w1)) + (1 - high) * price * (newP(a1, 1, w0) - newP(a0, 0, w1));
    }
    preferProgress(info, rootState, choice) { this.rootKids = info.children; return super.preferProgress(info, rootState, choice); }
}
module.exports = {OpenBot, openCount, Bot};
if (require.main === module) {
    // node harness/advisor/t-open.js <game id> <plies>     prints the open count of each side
    const L = require("./t-lib.js"), [id, plies] = process.argv.slice(2), g = L.loadId(id);
    for (const ply of plies.split(",").map(Number)) {
        const s = L.B.state(g.positions[ply]), n = openCount(s), m = g.record.moves[ply - 1];
        console.log(`${id} pos ${ply}${m ? " after " + L.B.A.notation(m.move, g.rows) : ""}: routes bot ${s.dist(g.bot)} him ${s.dist(g.human)}; open count bot ${n[g.bot]}, him ${n[g.human]}`);
    }
}
