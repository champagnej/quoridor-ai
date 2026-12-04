#!/bin/bash
# Full score-utility matches (12/03): 12 node processes at below-normal priority (phone-match sets it).
cd "$(dirname "$0")/.." && mkdir -p log/score-full
export K_NEW=39 K_OLD=39 HUMAN_MS=3400
EXPERT='{"timeMs":900,"coldTimeMs":1500,"ponderMs":10000,"ponderMaxIters":100000,"earlyStop":1,"minVisits":32000,"maxTimeMs":5000,"marginPlay":1,"openingMoves":3}'
SCORE="${EXPERT%\}},\"scoreWeight\":0.1,\"scoreScale\":4}"
run() { # name new old newF oldF first count
  OLD="$EXPERT" NEW="$2" NEW_FENCES=$4 OLD_FENCES=$5 node harness/phone-match.js . $6 $7 log/score-full/$1-$6.jsonl > /dev/null 2>&1 &
}
for i in 0 1 2 3; do run standard "$SCORE" x 10 10 $((5000 + i*25)) 25; done
for i in 0 1 2; do run handicap "$SCORE" x 6 10 $((5100 + i*34)) 34; done
for i in 0 1 2; do run control "$EXPERT" x 6 10 $((5100 + i*34)) 34; done
for i in 0 1; do run unlimited "$SCORE" x 100 100 $((5300 + i*25)) 25; done
wait
for k in standard handicap control unlimited; do echo "== $k"; node harness/score-summary.js log/score-full/$k-*.jsonl; done
