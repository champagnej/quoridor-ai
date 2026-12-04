#!/bin/bash
# Lost under 3%: fences count for nothing and an empty fence gives way to a useful one or a step (his rule, 12/03).
cd "$(dirname "$0")/.." && mkdir -p log/score-walls
export K_NEW=39 K_OLD=39 HUMAN_MS=3400
BASE='{"timeMs":900,"coldTimeMs":1500,"ponderMs":10000,"ponderMaxIters":100000,"earlyStop":1,"minVisits":32000,"maxTimeMs":5000,"marginPlay":1,"openingMoves":3,"scoreWeight":0.2,"scoreScale":4'
NEWE="$BASE,\"scoreLostBelow\":0.03,\"noEmptyWallsBelow\":0.03}"; OLDE="$BASE,\"scoreWallWeight\":1.8}"
for i in 0 1 2 3; do OLD="$OLDE" NEW="$NEWE" node harness/phone-match.js . $((7000 + i*25)) 25 log/score-walls/lost3e-std-$((7000 + i*25)).jsonl > /dev/null 2>&1 & done
for i in 0 1; do OLD="$OLDE" NEW="$NEWE" NEW_FENCES=5 OLD_FENCES=100 node harness/phone-match.js . $((7100 + i*25)) 25 log/score-walls/lost3e-five-$((7100 + i*25)).jsonl > /dev/null 2>&1 & done
wait
fl() { cat "$@" | node -e 'const L=require("fs").readFileSync(0,"utf8").trim().split("\n").map(JSON.parse).filter(g=>g.newWalls!==undefined);console.log("  new side fences left at the end: avg",(L.reduce((a,g)=>a+g.newWalls,0)/L.length).toFixed(2))'; }
echo "== standard"; node harness/score-summary.js log/score-walls/lost3e-std-*.jsonl
echo "== five (control: fivectl above)"; node harness/score-summary.js log/score-walls/lost3e-five-*.jsonl; fl log/score-walls/lost3e-five-*.jsonl
