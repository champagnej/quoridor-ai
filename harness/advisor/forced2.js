"use strict";
// His idea, second try (2026-12-05): "how many squares can each player be forced to travel". The first try (forced.js)
// only let the other side add its best single fence each time, so it stopped as soon as no single fence added a step,
// which misses zigzags (the first fence of a pair adds nothing alone). Here each step is the best of:
//   - one fence: its gain;
//   - two fences: the best pair (first fence on or beside the route, then the best single block after it).
// It keeps going until nothing adds a step or the other side is out of fences (cap). Pawns stay put.
// Reports, per side: forced walk (route after all of it) and tempo net = best over the trajectory of
// (steps added - fences spent), the race value his "steps per fence" idea is about.
//   node harness/advisor/forced2.js <surprise output file> [cap]
const fs = require("fs"), L = require("./t-lib.js"), {B} = L;
const cap = Number(process.argv[3] || 30);
function bestPair(s, p) {
    const d = [0, 0], o = p ^ 1, d0 = s.dist(p);
    s.markPaths();
    let best = null;
    const firsts = [];
    for (let id = 0; id < s.fences.length; id++) {
        if (s.fences[id] || !(s.cut[id] & (1 << p)) || !s.fenceDistances(id, d)) continue;
        firsts.push(id);
    }
    // Also fences one square off the route: their anchor touches a route cell.
    for (const x of firsts) {
        const t = s.clone(); L.place(t, o, x);
        const b = L.bestBlock(t, p);
        const gain = (b.id < 0 ? t.dist(p) : b.dist) - d0;
        if (!best || gain > best.gain) best = {gain, ids: b.id < 0 ? [x] : [x, b.id]};
    }
    return best;
}
function forced(s0, p) {
    const s = s0.clone(), o = p ^ 1, U = [s.dist(p)];
    let spent = 0, net = 0;
    const budget = Math.min(cap, s.wallsLeft[o]);
    while (spent < budget) {
        const one = L.bestBlock(s, p), g1 = one.id < 0 ? 0 : one.dist - s.dist(p);
        let ids = one.id < 0 ? [] : [one.id], gain = g1;
        if (spent + 2 <= budget) {
            const two = bestPair(s, p);
            if (two && two.ids.length === 2 && two.gain / 2 > g1) { ids = two.ids; gain = two.gain; }
        }
        if (gain <= 0) break;
        for (const id of ids) L.place(s, o, id);
        spent += ids.length;
        U.push(s.dist(p));
        net = Math.max(net, U.at(-1) - U[0] - spent);
    }
    return {walk: U.at(-1), net, spent};
}
const lines = fs.readFileSync(process.argv[2], "utf8").split("\n").filter(l => / his ply \d+ /.test(l));
const tally = {walk: [0, 0, 0], net: [0, 0, 0]};
for (const line of lines) {
    const [, id, ply, mine, pick] = line.match(/^(\w+) his ply (\d+) (\S+):.*expects (\S+)\)/);
    if (mine === pick) continue;
    const g = L.loadId(id), s0 = B.state(g.positions[Number(ply) - 1]);
    const me = s0.toMove, bot = me ^ 1;
    const score = name => {
        const s = s0.clone(), m = B.parse(s, name);
        if (!s.canPlay(m)) return null;
        s.play(m);
        const fb = forced(s, bot), fm = forced(s, me);
        // His side of the race: the bot's exposure minus his own, plus the route lead.
        return {fb, fm, walkBal: fb.walk - fm.walk, netBal: (s.dist(bot) + fb.net) - (s.dist(me) + fm.net)};
    };
    const a = score(mine), b = score(pick);
    if (!a || !b) continue;
    const cmp = (x, y) => (x > y ? 0 : x < y ? 1 : 2);
    tally.walk[cmp(a.walkBal, b.walkBal)]++;
    tally.net[cmp(a.netBal, b.netBal)]++;
    console.log(`${id} ply ${ply}: his ${mine} walk ${a.fb.walk}/${a.fm.walk} net ${a.fb.net}/${a.fm.net} race ${a.netBal} | expected ${pick} walk ${b.fb.walk}/${b.fm.walk} net ${b.fb.net}/${b.fm.net} race ${b.netBal}` +
        `  walk: ${["HIS BETTER", "his worse", "same"][cmp(a.walkBal, b.walkBal)]}, race: ${["HIS BETTER", "his worse", "same"][cmp(a.netBal, b.netBal)]}`);
}
console.log(`his move vs the expected one (better / worse / same). Forced walk balance: ${tally.walk.join(" / ")}. Race with tempo: ${tally.net.join(" / ")}`);
