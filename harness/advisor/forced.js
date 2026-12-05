"use strict";
// His idea (2026-12-05 ~2:30 AM): "how many squares can each player be forced to travel", and the bot should keep its
// own number small. Forced(p) = p's route after the other side keeps dropping its best single fence until no fence adds
// a step or it runs out (greedy, so a lower bound on the true worst case). Pawns stay put.
// For each of his decisive moves (surprise.js list), compare his move with the move the bot expected him to play:
// does his move leave a better (bot forced - his forced) balance?
//   node harness/advisor/forced.js <surprise output file>
const fs = require("fs"), L = require("./t-lib.js"), {B} = L;
const forced = (s, p, cap = 60) => L.greedy(s, p, Math.min(cap, s.wallsLeft[p ^ 1])).U.at(-1);
const lines = fs.readFileSync(process.argv[2], "utf8").split("\n").filter(l => / his ply \d+ /.test(l));
let better = 0, worse = 0, same = 0;
for (const line of lines) {
    const [, id, ply, mine, pick] = line.match(/^(\w+) his ply (\d+) (\S+):.*expects (\S+)\)/);
    const g = L.loadId(id), s0 = B.state(g.positions[Number(ply) - 1]);
    const me = s0.toMove, bot = me ^ 1;
    const score = name => {
        const s = s0.clone(), m = B.parse(s, name);
        if (!s.canPlay(m)) return null;
        s.play(m);
        const fb = forced(s, bot), fm = forced(s, me);
        return {fb, fm, rb: s.dist(bot), rm: s.dist(me), bal: fb - fm};
    };
    const a = score(mine), b = mine === pick ? a : score(pick), before = {fb: forced(s0, bot), fm: forced(s0, me)};
    if (!a || !b) { console.log(`${id} ${ply}: could not parse ${mine}/${pick}`); continue; }
    const tag = a.bal > b.bal ? "HIS BETTER" : a.bal < b.bal ? "his worse" : "same";
    if (mine !== pick) { if (a.bal > b.bal) better++; else if (a.bal < b.bal) worse++; else same++; }
    console.log(`${id} ply ${ply}: before bot ${before.fb} / him ${before.fm}. his ${mine}: bot forced ${a.fb} (route ${a.rb}), him ${a.fm} (route ${a.rm}), balance ${a.bal}` +
        (mine === pick ? "  [bot expected it]" : ` | expected ${pick}: bot ${b.fb}, him ${b.fm}, balance ${b.bal}  ${tag}`));
}
console.log(`where the bot expected another move: his move better on the balance ${better}, worse ${worse}, same ${same}`);
