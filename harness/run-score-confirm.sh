#!/bin/bash
# Confirmation on fresh openings (12/03): weight 0.1 again and 0.2, standard board and unlimited fences.
cd "$(dirname "$0")/.." && mkdir -p log/score-confirm
export K_NEW=39 K_OLD=39 HUMAN_MS=3400
EXPERT='{"timeMs":900,"coldTimeMs":1500,"ponderMs":10000,"ponderMaxIters":100000,"earlyStop":1,"minVisits":32000,"maxTimeMs":5000,"marginPlay":1,"openingMoves":3}'
S1="${EXPERT%\}},\"scoreWeight\":0.1,\"scoreScale\":4}"
S2="${EXPERT%\}},\"scoreWeight\":0.2,\"scoreScale\":4}"
run() { OLD="$EXPERT" NEW="$2" NEW_FENCES=$3 OLD_FENCES=$3 node harness/phone-match.js . $4 $5 log/score-confirm/$1-$4.jsonl > /dev/null 2>&1 & }
for i in 0 1 2 3; do run w10 "$S1" 10 $((6000 + i*25)) 25; done
for i in 0 1 2 3; do run w20 "$S2" 10 $((6000 + i*25)) 25; done
for i in 0 1; do run w10-unl "$S1" 100 $((6200 + i*25)) 25; done
for i in 0 1; do run w20-unl "$S2" 100 $((6200 + i*25)) 25; done
wait
for k in w10 w20 w10-unl w20-unl; do echo "== $k"; node harness/score-summary.js log/score-confirm/$k-*.jsonl; done
