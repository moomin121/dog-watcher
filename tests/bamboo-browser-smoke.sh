#!/bin/zsh
# Browser smoke test for the bamboo-rain weather phases.
# Drives the real page through agent-browser and polls tests/bamboo-browser-probe.js until it passes.
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd)
AB=${AGENT_BROWSER:-/opt/homebrew/bin/agent-browser}
URL="file://$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe="/"))' "$ROOT/themes/bamboo-rain/index.html")"
OUT=/tmp/bamboo-browser-smoke.png

$AB set viewport 1440 900 >/dev/null
$AB open "$URL" >/dev/null
$AB eval "localStorage.removeItem('writing-skin:bamboo-rain:run:v1'); localStorage.removeItem('writing-skin:bamboo-rain:settings:v1'); 'reset'" >/dev/null
$AB reload >/dev/null
sleep 3
armed=$($AB eval "$(cat "$ROOT/tests/bamboo-browser-probe.js")" 2>&1 | tail -1)
echo "$armed"
case "$armed" in *armed*) ;; *) echo "FAIL: probe not armed"; exit 1;; esac

code=1
for attempt in {1..150}; do
  result=$($AB eval "__bambooTest.tick()" 2>&1 | tr "\n" " ")
  case "$result" in
    *PASS*) echo "$result"; code=0; break ;;
    *wait*) ;;
    *) echo "FAIL at attempt $attempt: $result"; break ;;
  esac
  sleep 1
done
[ $code -eq 0 ] || echo "FAIL: timed out, last result: $result"
$AB screenshot "$OUT" >/dev/null 2>&1
exit $code
