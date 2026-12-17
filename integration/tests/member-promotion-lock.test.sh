#!/usr/bin/env bash
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# A detached child outlives the command that starts it.
flock -n -o "$tmp/promotion.lock" bash -c 'sleep 15 </dev/null >/dev/null 2>&1 & echo $! > "$1"' _ "$tmp/child"
pid=$(cat "$tmp/child")
kill -0 "$pid"
flock -n "$tmp/promotion.lock" true
# A competing invocation is refused while a legitimate promotion owns the lock.
flock -n -o "$tmp/promotion.lock" bash -c 'touch "$1"; sleep 2' _ "$tmp/ready" &
holder=$!
for i in {1..20}; do [[ -f "$tmp/ready" ]] && break; sleep .1; done
test -f "$tmp/ready"
rc=0
flock -n -E 75 -o "$tmp/promotion.lock" true || rc=$?
[[ "$rc" == 75 ]]
wait "$holder"
flock -n -o "$tmp/promotion.lock" true
kill "$pid" 2>/dev/null || :
echo 'PASS detached children cannot retain promotion lock; contention defers; subsequent acquisition succeeds'
