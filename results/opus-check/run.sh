#!/bin/sh
# Opus check of the prover (2026-12-11). Takes the shared test lock per step and releases it right after.
cd /c/Users/jasonnew/projects/quoridor-prover
D=results/opus-check
LOCK=/c/Users/jasonnew/projects/night-briefs/state/test.lock
take() { while ! mkdir "$LOCK" 2>/dev/null; do
    age=$(( $(date +%s) - $(stat -c %Y "$LOCK" 2>/dev/null || date +%s) ))
    if [ "$age" -gt 2700 ]; then echo "stale lock ($age s), removing" >> $D/run.log; rm -rf "$LOCK"; fi
    sleep 5; done; echo "lock taken $(date +%T) for $1" >> $D/run.log; }
give() { rmdir "$LOCK" 2>/dev/null; echo "lock released $(date +%T)" >> $D/run.log; }
step() { name=$1; shift; take $name; echo "== $name start $(date +%T)" >> $D/run.log; "$@" > $D/$name.log 2>&1; echo "== $name exit $? $(date +%T)" >> $D/run.log; give; }
step smoke node harness/prover-crosscheck.js --only 37 --ms 300 --wide 1 --threads 1 --rootMs 5000
step gate-s3 node harness/prover-gate.js --count 5000 --threads 3 --seed 3
step gate-s4-d15 node harness/prover-gate.js --count 3000 --threads 3 --seed 4 --depth 15
step gate-locked-s5 node harness/prover-gate.js --count 3000 --threads 3 --seed 5 --locked
step gate-solved-s7 node harness/prover-gate.js --solved 2000 --seed 7
step regress-new node harness/prover-regress.js --ms 10000 --out $D/regress-new.json
step regress-old node harness/prover-regress.js --ms 10000 --js results/prover-deep/base/src/js --out $D/regress-old.json
node harness/prover-regress.js --compare $D/regress-old.json $D/regress-new.json > $D/regress-compare.log 2>&1
echo "== compare exit $?" >> $D/run.log
step bench-60s node harness/hard-bench.js run --ms 60000 --depth 15 --out $D/bench-60s.json
ONLY=$(node -e "const r=require('./$D/bench-60s.json').results.filter(x=>x.proven).map(x=>x.index);console.log(r.join(','))")
echo "proven indices: $ONLY" >> $D/run.log
step crosscheck node harness/prover-crosscheck.js --only "$ONLY" --ms 1500 --wide 6
step npmtest npm test
echo "ALL DONE $(date +%T)" >> $D/run.log
