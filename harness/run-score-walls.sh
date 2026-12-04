#!/bin/bash
# Fence credit dropped only once clearly behind (12/03, after his ∞-vs-5 games). NEW = this bot.js default,
# OLD = the shipped 0.14.2 Expert (scoreWallWeight 1.8). Control = OLD on the handicapped side.
cd "$(dirname "$0")/.." && mkdir -p log/score-walls
export K_NEW=39 K_OLD=39 HUMAN_MS=3400
BASE='{"timeMs":900,"coldTimeMs":1500,"ponderMs":10000,"ponderMaxIters":100000,"earlyStop":1,"minVisits":32000,"maxTimeMs":5000,"marginPlay":1,"openingMoves":3,"scoreWeight":0.2,"scoreScale":4'
NEWE="$BASE}"; OLDE="$BASE,\"scoreWallWeight\":1.8}"
run() { OLD="$OLDE" NEW="$2" NEW_FENCES=$3 OLD_FENCES=$4 node harness/phone-match.js . $5 $6 log/score-walls/$1-$5.jsonl > /dev/null 2>&1 & }
for i in 0 1 2 3; do run standard "$NEWE" 10 10 $((7000 + i*25)) 25; done
for i in 0 1; do run five "$NEWE" 5 100 $((7100 + i*25)) 25; done
for i in 0 1; do run fivectl "$OLDE" 5 100 $((7100 + i*25)) 25; done
for i in 0 1; do run six "$NEWE" 6 10 $((7200 + i*25)) 25; done
for i in 0 1; do run sixctl "$OLDE" 6 10 $((7200 + i*25)) 25; done
wait
for k in standard five fivectl six sixctl; do echo "== $k"; node harness/score-summary.js log/score-walls/$k-7*.jsonl; cat log/score-walls/$k-7*.jsonl | node -e 'const L=require("fs").readFileSync(0,"utf8").trim().split("\n").map(JSON.parse).filter(g=>g.newWalls!==undefined);console.log("  new side fences left at the end: avg",(L.reduce((a,g)=>a+g.newWalls,0)/L.length).toFixed(2))'; done
