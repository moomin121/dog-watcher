#!/bin/zsh
# Browser smoke test for 雾隐青山 (themes/mist-mountains): opens the real page over file://
# with agent-browser and asserts the painted result and the weather stages.
# Synthetic input events are untrusted and never start the weather, so rain is typed with real keys.
# Waits live in the shell on purpose: requestAnimationFrame is throttled while `eval` is waiting.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
AB=${AGENT_BROWSER:-/opt/homebrew/bin/agent-browser}
PAGE="file://$ROOT/themes/mist-mountains/index.html"
WORK="$(mktemp -d /tmp/mist-smoke.XXXXXX)"
RUN_KEY=writing-skin:mist-mountains:run:v1
SETTINGS_KEY=writing-skin:mist-mountains:settings:v1
SIDEBAR_KEY=writing-skin:mist-mountains:sidebar
PAGES_KEY=writing-skin:mist-mountains-pages:v1
ALL_KEYS="['$RUN_KEY', '$SETTINGS_KEY', '$SIDEBAR_KEY', '$PAGES_KEY']"
SETTINGS='{"stageVersion":2,"thresholds":[500,750,1000,1500],"motion":true,"sound":false,"creatures":false,"volume":0}'

js() { "$AB" eval "$1" 2>/dev/null | tail -1 | sed -e 's/^"//' -e 's/"$//' -e 's/\\"/"/g'; }
fails=0
check() {  # check <label> <expected> <actual>
  if [ "$2" = "$3" ]; then echo "  ok   $1"; else echo "  FAIL $1: expected [$2], got [$3]"; fails=$((fails + 1)); fi
}
# wait_until <seconds> <js expression that ends in true/false>
wait_until() {
  local limit=$1 expr=$2 i
  for i in {1..$((limit * 4))}; do
    if [ "$(js "$expr")" = "true" ]; then return 0; fi
    sleep 0.25
  done
  return 1
}
set_stage() {  # set_stage <word count>
  js "localStorage.setItem('$SETTINGS_KEY', '$SETTINGS'); localStorage.setItem('$SIDEBAR_KEY', '{\"w\":255,\"collapsed\":false}'); localStorage.setItem('$RUN_KEY', JSON.stringify({count: $1})); 'ok'" >/dev/null
  "$AB" reload >/dev/null 2>&1
  sleep 1.5
}

"$AB" close --all >/dev/null 2>&1
"$AB" set viewport 1440 900 >/dev/null 2>&1
"$AB" open "$PAGE" >/dev/null 2>&1
sleep 1.5
js "$ALL_KEYS.forEach(k => localStorage.removeItem(k)); 'ok'" >/dev/null
set_stage 0

echo "mist-mountains browser smoke"
check "page id" "mist-mountains" "$(js "document.body.dataset.pageId")"
check "title" "雾隐青山 · 动态码字主题" "$(js "document.title")"
check "active navigation item" "雾隐青山" "$(js "document.querySelector('.site-nav-item.active').textContent")"
check "wallpaper loaded" "1672" "$(js "new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth); i.onerror = () => r(0); i.src = 'assets/mist-mountains.webp'; })")"
check "ink body text" "rgb(28, 51, 77)" "$(js "getComputedStyle(document.querySelector('.body-input')).color")"
check "light color scheme" "light" "$(js "getComputedStyle(document.documentElement).colorScheme")"
check "icons not inverted" "none" "$(js "getComputedStyle(document.querySelector('.toolbar .ic')).filter")"
sidebar_alpha=$(js "(() => { const c = document.createElement('canvas').getContext('2d'); const p = getComputedStyle(document.querySelector('.sidebar')).backgroundColor; c.fillStyle = p; c.fillRect(0, 0, 1, 1); return c.getImageData(0, 0, 1, 1).data[3] / 255; })()")
if python3 -c "import sys; sys.exit(0 if 0 < $sidebar_alpha < .6 else 1)"; then echo "  ok   sidebar is see-through (alpha $sidebar_alpha)"; else echo "  FAIL sidebar alpha $sidebar_alpha"; fails=$((fails + 1)); fi
check "stats panel readable" "rgb(28, 51, 77)" "$(js "getComputedStyle(document.querySelector('.stat-rows b')).color")"

# Stage 0 is rain only: nothing painted above the editor until the rain starts.
# Over file:// the canvas is tainted by local images, so pixels cannot be read back.
# The scene reports instead: is the weather canvas on screen, and how many inked mist sprites has it drawn?
canvas_on() { js "!document.getElementById('weatherCanvas').hidden"; }
check "stage is rain" "0" "$(js "MistWeatherProbe().level")"
check "weather canvas stays hidden before any words" "false" "$(canvas_on)"

# A draft typed here is saved under this theme's own key.
"$AB" focus "#bodyInput" >/dev/null 2>&1
"$AB" keyboard type "雾锁千山" >/dev/null 2>&1
wait_until 4 "MistWeatherProbe().rain > 0"
rain=$(js "MistWeatherProbe().rain")
if [ "${rain:-0}" -gt 0 ]; then echo "  ok   typing starts the rain ($rain drops)"; else echo "  FAIL no rain while typing"; fails=$((fails + 1)); fi
wait_until 4 "!!localStorage.getItem('$PAGES_KEY')"
check "draft saved under its own key" "true" "$(js "!!localStorage.getItem('$PAGES_KEY')")"
check "bamboo draft untouched" "false" "$(js "!!localStorage.getItem('writing-skin:bamboo-rain-pages:v1')")"
"$AB" reload >/dev/null 2>&1
sleep 1.5
check "draft restored (with the shared first-line indent)" "雾锁千山" "$(js "document.getElementById('bodyInput').value.trim()")"

# Mist stage: plumes rise into the sky band.
set_stage 600
check "mist stage reached" "1" "$(js "MistWeatherProbe().level")"
if wait_until 30 "(() => { const c = document.getElementById('weatherCanvas'); return !c.hidden && MistWeatherProbe().cloud > .9; })()"; then echo "  ok   mist clouds appear (stage 1)"; else echo "  FAIL no mist clouds"; fails=$((fails + 1)); fi
check "weather canvas is on screen" "true" "$(canvas_on)"
if wait_until 30 "MistWeatherProbe().plumes > 0"; then echo "  ok   rising mist is drawn ($(js "MistWeatherProbe().plumes") mist sprites)"; else echo "  FAIL no mist sprite drawn"; fails=$((fails + 1)); fi

# Rainbow stage.
set_stage 1100
check "rainbow stage reached" "3" "$(js "MistWeatherProbe().level")"
if wait_until 40 "MistWeatherProbe().sunny > .9"; then echo "  ok   clouds take on rainbow light (stage 3)"; else echo "  FAIL rainbow light never arrives"; fails=$((fails + 1)); fi
"$AB" screenshot "$WORK/stage3.png" >/dev/null 2>&1

# Creature stage: a creature passes through the clouds.
set_stage 1600
check "creature stage reached" "4" "$(js "MistWeatherProbe().level")"
if wait_until 45 "MistWeatherProbe().flight !== null"; then
  echo "  ok   creature flight started ($(js "MistWeatherProbe().flight"))"
else
  echo "  FAIL no creature flight"; fails=$((fails + 1))
fi
check "chapter kicker kept its new name" "MISTY MOUNTAINS" "$(js "document.querySelector('.chapter-kicker').lastElementChild.textContent")"
check "animated dragon sheet loaded" "4800x2104" "$(js "new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth + 'x' + i.naturalHeight); i.onerror = () => r('error'); i.src = 'assets/dragon-sheet.webp'; })")"

# Settings dialog uses the light palette too.
js "document.getElementById('themeButton').click(); 'ok'" >/dev/null
check "settings dialog title" "雾隐青山" "$(js "document.getElementById('themeTitle').textContent")"
dialog_bg=$(js "getComputedStyle(document.getElementById('themeDialog')).backgroundColor")
if python3 -c "import re,sys; r,g,b=map(int,re.findall(r'\d+','$dialog_bg')[:3]); sys.exit(0 if min(r,g,b)>200 else 1)"; then echo "  ok   settings dialog is pale ($dialog_bg)"; else echo "  FAIL settings dialog background $dialog_bg"; fails=$((fails + 1)); fi
js "document.getElementById('closeTheme').click(); 'ok'" >/dev/null

# Narrow window: nothing sticks out of the page.
"$AB" set viewport 640 800 >/dev/null 2>&1
sleep 1
check "no horizontal overflow on a narrow window" "true" "$(js "document.querySelector('.app').getBoundingClientRect().right <= innerWidth + 1")"
"$AB" set viewport 1440 900 >/dev/null 2>&1

# Leave the browser profile clean.
js "$ALL_KEYS.forEach(k => localStorage.removeItem(k)); 'ok'" >/dev/null
"$AB" close --all >/dev/null 2>&1
if [ $fails -eq 0 ]; then
  echo "PASS mist-mountains browser smoke (screenshots in $WORK)"
  exit 0
fi
echo "FAIL mist-mountains browser smoke: $fails check(s) failed (screenshots in $WORK)"
exit 1
