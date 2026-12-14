const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// 雾隐青山 is a copy of 竹雨生祥 re-painted for a pale blue mountain painting.
// These checks pin what makes it its own theme: its own wallpaper, a light palette,
// separate local storage, and no leftovers from the forest it was copied from.
const dir = path.resolve(__dirname, '../themes/mist-mountains');
const read = name => fs.readFileSync(path.join(dir, name), 'utf8');
const html = read('index.html');
const css = read('theme.css');
const scripts = ['app.js', 'audio.js', 'scene.js', 'volume-cloud.js', 'weather-model.js', 'weather.js'];
for (const name of scripts) assert.ok(!/type="module"/.test(html) && read(name).length > 0, `missing script: ${name}`);

// Every local file the page links to must exist next to it (file:// has no server fallback).
for (const [, ref] of html.matchAll(/(?:src|href)="([^"?#]+)/g)) {
  if (/^https?:/.test(ref) || /shared\//.test(ref)) continue;
  assert.ok(fs.statSync(path.join(dir, ref)).isFile(), 'Missing local theme resource: ' + ref);
}
for (const name of ['app.js', 'scene.js', 'weather.js', 'weather-model.js', 'volume-cloud.js', 'audio.js']) {
  for (const [, ref] of read(name).matchAll(/['"]assets\/([^'"]+)['"]/g)) {
    assert.ok(fs.statSync(path.join(dir, 'assets', ref)).isFile(), `missing asset ${ref} referenced by ${name}`);
  }
}

assert.match(html, /<body data-page-id="mist-mountains">/);
assert.match(html, /<title>雾隐青山 · 动态码字主题<\/title>/);
assert.match(html, /value="雾隐青山" spellcheck="false"/);
assert.match(html, /<h2 id="themeTitle">雾隐青山<\/h2>/);
assert.match(html, /<option value="0">雾山雨声<\/option>/);
assert.doesNotMatch(html, /file:\/\/|\/Users\//, 'theme must not embed absolute paths');

// Wallpaper: the pasted painting, stored locally in a web-friendly size.
assert.match(css, /url\("assets\/mist-mountains\.webp"\)/);
const wallpaper = fs.statSync(path.join(dir, 'assets/mist-mountains.webp'));
assert.ok(wallpaper.size > 40000 && wallpaper.size < 400000, 'wallpaper size out of range');

// Light palette: ink text on pale mist. Dark forest values must not survive the copy.
assert.match(css, /color-scheme: light/);
const variable = name => css.match(new RegExp(`--${name}: ([^;]+);`))[1];
assert.equal(variable('text'), '#1c334d');
assert.equal(variable('primary'), '#2f6fb5');
assert.match(css, /\.app \.ic \{ opacity: \.72; \}/);
assert.doesNotMatch(css, /invert\(1\)/);
const sidebar = css.match(/\.app \.sidebar \{[^}]*background: rgba\((\d+), (\d+), (\d+), (\.\d+)\)/);
assert.ok(sidebar, 'sidebar background missing');
assert.ok(Number(sidebar[4]) < .6, 'sidebar must stay see-through');
assert.ok(Number(sidebar[1]) > 200, 'sidebar tint must be pale');
const textShadow = css.match(/\.chapter-kicker[^{]*\{[^}]*text-shadow: ([^;]+);/)[1];
assert.doesNotMatch(textShadow, /#0|rgba\(0|rgba\(9|rgba\(16/, 'text shadow must be a light halo, not the dark forest shadow');
assert.doesNotMatch(css, /forest-clear|bamboo-canopy/);
for (const name of ['forest-clear.webp', 'bamboo-canopy.webp', 'forest.png']) {
  assert.ok(!fs.existsSync(path.join(dir, 'assets', name)), `forest asset must not be copied: ${name}`);
}

// The weather is repainted for a pale sky: darker rain, bluer lightning.
// Mist and clouds stay white; they are given a light blue-grey underside so white still reads.
const scene = read('scene.js');
assert.match(scene, /ctx\.strokeStyle = 'rgba\(64, 108, 164, ' \+ opacity \+ '\)'/);
assert.doesNotMatch(scene, /'rgba\(199, 229, 234, '/);
assert.match(scene, /const frame = this\.whiteMists\[frameIndex\];/);
assert.match(scene, /ctx\.drawImage\(this\.mistShadow\(frameIndex\), -width \/ 2, -borderedHeight \/ 2 \+ height \* \.07, width, borderedHeight\);/);
assert.match(scene, /tintCloud\(this\.whiteMists\[index\], '#a6c2e8', \.46\)/);
assert.doesNotMatch(scene, /inkMist|inkMists|drawBamboo|foregroundBamboo/);
const cloud = read('volume-cloud.js');
assert.match(cloud, /vec3 base = mix\(vec3\(0\.76, 0\.84, 0\.93\), vec3\(1\.0, 1\.0, 1\.0\), light\)/);
assert.match(cloud, /float light = clamp\(daylight \* 0\.60 \+ silverLining \+ 0\.36, 0\.0, 1\.0\);/);
// A pale sky shows every blur, so the ray-marched bank is rendered at a higher resolution than the forest theme.
assert.match(cloud, /const scale = quality < 1 \? \.40 : \.64;/);
assert.match(cloud, /const pixels = Math\.min\(960, /);
assert.doesNotMatch(cloud, /vec3\(0\.32, 0\.40, 0\.48\)/, 'cloud shadows must not fall back to the dark slate of the forest theme');
// The noise is scaled to the wide, shallow sky so the bank grows round lobes instead of horizontal streaks.
assert.match(cloud, /vec3 q = vec3\(flow\.x \* clamp\(uShape\.x \* 0\.58, 2\.6, 6\.4\), p\.y \* 3\.1, flow\.y \* 2\.4\) - wind;/);
// Rainbow light is a pale tint on the sunlit fringe only; colouring the shaded body reads as dirt.
assert.match(cloud, /vec3 pastel = 0\.84 \+ 0\.16 \* cos\(arc \* 2\.5 \+ vec3\(0\.0, 2\.094, 4\.189\)\);/);
assert.match(cloud, /uWeather\.z \* fringe \* 0\.72 \* sunlit\);/);

// The golden dragon is the user's animated GIF, packed by tools/build-dragon-sheet.py.
const dragon = read('scene.js');
assert.match(dragon, /dragon: \{\s*file: 'dragon-sheet\.webp', sheet: \{ frames: 22, columns: 6, rows: 4, ms: 150 \}/);
assert.match(dragon, /Math\.floor\(\(time - flight\.start\) \* 1000 \/ sheet\.ms\) % sheet\.frames/);
assert.match(dragon, /layer\.drawImage\(image, \.\.\.\(source \?\? \[\]\), -span \* focus\[0\]/);
assert.doesNotMatch(dragon, /giant-dragon\.webp/);
const sheetSize = fs.statSync(path.join(dir, 'assets/dragon-sheet.webp')).size;
assert.ok(sheetSize > 5e5 && sheetSize < 3e6, 'dragon sheet size out of range');
const build = read('tools/build-dragon-sheet.py');
assert.match(build, /FORWARD = list\(range\(0, 45, 4\)\)/);       // snout never reaches the source edge
assert.match(build, /CROP_LEFT = 140/);                              // removes the burned-in AI badge
assert.match(build, /Image\.FLIP_LEFT_RIGHT/);                      // faces left, mirrored in flight

// Drafts, progress and settings are stored apart from the bamboo theme.
const sources = scripts.map(read).join('\n');
assert.doesNotMatch(sources, /writing-skin:bamboo-rain/);
for (const key of ['mist-mountains-pages:v1', 'mist-mountains:settings:v1', 'mist-mountains:run:v1', 'mist-mountains:sidebar']) {
  assert.ok(sources.includes('writing-skin:' + key), 'missing storage key: ' + key);
}
const model = require('../themes/mist-mountains/weather-model.js');
assert.deepEqual([...model.NAMES], ['雾山雨声', '水雾升起', '白云漩涡', '七彩祥云', '雷鸣神兽']);
assert.deepEqual([...model.CREATURES], ['dragon', 'phoenix', 'koi']);
assert.match(read('weather.js'), /window\.MistWeatherProbe = \(\) =>/);

// Navigation lists the theme once, under the writing themes.
const nav = require('../shared/site-nav.js');
const items = nav.folders.flatMap(folder => folder.items);
assert.deepEqual(items.filter(item => item.id === 'mist-mountains').map(item => item.title), ['雾隐青山']);
console.log('PASS mist-mountains: own wallpaper, light palette, white clouds and mist, animated golden dragon, separate storage, navigation');
