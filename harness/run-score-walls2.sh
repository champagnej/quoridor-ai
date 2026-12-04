#!/bin/bash
# More standard games for the clearly-behind fence rule (12/03): the first 199 came out 86 wins, 43%.
cd "$(dirname "$0")/.." && mkdir -p log/score-walls
export K_NEW=39 K_OLD=39 HUMAN_MS=3400
BASE='{"timeMs":900,"coldTimeMs":1500,"ponderMs":10000,"ponderMaxIters":100000,"earlyStop":1,"minVisits":32000,"maxTimeMs":5000,"marginPlay":1,"openingMoves":3,"scoreWeight":0.2,"scoreScale":4'
for i in 0 1 2 3; do OLD="$BASE,\"scoreWallWeight\":1.8}" NEW="$BASE}" node harness/phone-match.js . $((7300 + i*25)) 25 log/score-walls/standard2-$((7300 + i*25)).jsonl > /dev/null 2>&1 & done
wait
node harness/score-summary.js log/score-walls/standard2-*.jsonl
echo "== all standard"; node harness/score-summary.js log/score-walls/standard-7*.jsonl log/score-walls/standard2-*.jsonl
