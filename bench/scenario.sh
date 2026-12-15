#!/bin/bash
# bench/scenario.sh <bots> <mode> <map> <size> <time> <name>
node bench/bots.mjs $1 $2 $3 $4 $5 9000 > /tmp/bots.log 2>&1 &
BP=$!
sleep 1.5
CODE=$(grep -m1 CODE /tmp/bots.log | cut -d' ' -f2)
echo "scenario $6: $1 bots + you, $2 $3 $4 $5 (lobby $CODE)"
node bench/client-bench.cjs $CODE 12 /tmp/$6
kill $BP; sleep 1
