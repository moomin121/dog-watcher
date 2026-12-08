const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { countWords } = require('../themes/coastal-road/stats.js');
const { parseSettings, validThresholds, stageFor, editEffect, WeatherPace, creaturePose, CREATURES, CREATURE_AREA_SCALE,
  LIGHTNING_STAGES, PHASES, phaseFor } =
  require('../themes/bamboo-rain/weather-model.js');

const settings = parseSettings({});
assert.deepEqual(settings.thresholds, [500, 1000, 1500]);
for (const [count, stage] of [[0, 0], [100, 0], [499, 0], [500, 1],
  [999, 1], [1000, 2], [1499, 2], [1500, 3], [7200, 3]]) {
  assert.equal(stageFor(count, settings.thresholds), stage);
}
for (const values of [[0, 2, 3], [1, 1, 2], [1, 3, 2], [1, 2, 3.5], [1, 2], [1, 2, 1000001]]) {
  assert.equal(validThresholds(values), false);
  assert.deepEqual(parseSettings({ thresholds: values }).thresholds, settings.thresholds);
}
assert.equal(validThresholds([650, 1200, 1700]), true);
const fromVersionOne = parseSettings({ thresholds: [160, 650, 1200, 1700], sound: false });
assert.deepEqual(fromVersionOne.thresholds, [650, 1200, 1700]);
assert.equal(fromVersionOne.sound, false);

const edit = (before, after, type) => editEffect(before, after, type, countWords);
assert.equal(edit('雾', '雾里竹林', 'insertCompositionText').added, 3);
assert.equal(edit('One', 'One two', 'insertText').added, 1);
assert.equal(edit('', '　！', 'insertText').added, 0);
for (const type of ['insertFromPaste', 'insertFromDrop', 'historyRedo', 'insertReplacementText']) {
  assert.deepEqual(edit('', '竹林深处', type), { added: 0, deleted: 0, removed: 0 });
}
assert.deepEqual(edit('竹林', '', 'deleteContentBackward'), { added: 0, deleted: 2, removed: 2 });
assert.deepEqual(edit('rain', 'rai', 'deleteContentBackward'), { added: 0, deleted: 1, removed: 0 });
assert.deepEqual(edit('竹，', '竹', 'deleteContentBackward'), { added: 0, deleted: 1, removed: 0 });
assert.deepEqual(edit('竹林山间', '雨', 'insertText'), { added: 0, deleted: 3, removed: 3 });
assert.equal(edit('竹雨', '', 'deleteByCut').removed, 2);
assert.equal(edit('竹雨', '', 'historyUndo').deleted, 0);

const pace = new WeatherPace();
assert.equal(pace.at(0).strength, 0);
pace.record(10, 1, 1);
assert.ok(pace.at(10).strength > 0);
const gentle = pace.at(10).strength;
for (let i = 1; i <= 24; i++) pace.record(10 + 240 * i, 1, 1);
assert.ok(pace.at(6000).strength > gentle);
pace.record(6100, -1, 1500);
assert.equal(pace.at(6100).direction, -1);
assert.ok(pace.at(6100).strength < 1);
assert.ok(pace.at(10100).strength < pace.at(9100).strength);
assert.equal(pace.at(11100).strength, 0);
pace.record(11200, 1, 1);
assert.equal(pace.at(11200).direction, 1);
assert.equal(pace.at(11200).strength, gentle);

assert.deepEqual(CREATURES, ['dragon', 'phoenix', 'koi']);
assert.equal(CREATURE_AREA_SCALE, 50);
assert.ok(creaturePose('dragon', .65, 1).x > .5);
assert.ok(creaturePose('koi', .65, 1).x < .5);
assert.equal(creaturePose('phoenix', .5, 0).visible, 0);
assert.equal(creaturePose('dragon', 1, 1).visible, 0);
assert.equal(creaturePose('dragon', 0, 1).opening, 0);
assert.ok(creaturePose('dragon', .6, 1).opening > .98);
assert.ok(creaturePose('dragon', .9, 1).opening < .16);

assert.deepEqual([...LIGHTNING_STAGES], [2, 3]);
// Stage 1 plays phases b then c; each later stage adds exactly one phase.
assert.deepEqual([...PHASES], ['rain', 'mist', 'rainbow', 'creatures']);
assert.deepEqual([0, 1, 2, 3, 9].map(phaseFor), ['rain', 'mist', 'rainbow', 'creatures', 'creatures']);

const dir = path.resolve(__dirname, '../themes/bamboo-rain');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
for (const [, ref] of html.matchAll(/(?:src|href)="([^"?#]+)/g)) {
  assert.ok(fs.statSync(path.join(dir, ref)).isFile(), 'Missing local theme resource: ' + ref);
}
for (const asset of ['forest-clear.webp', 'bamboo-canopy.webp', 'giant-dragon.webp', 'giant-phoenix.webp', 'giant-koi.webp', 'mist-reference.png']) {
  assert.ok(fs.statSync(path.join(dir, 'assets', asset)).isFile());
}
assert.doesNotMatch(html, /type="module"/);
// Script order matters: the scene needs the model and the sprite generator, the loop needs all three.
const order = ['weather-model.js', 'cloud-volume.js', 'scene.js', 'sidebar-mist.js', 'weather.js']
  .map(name => html.indexOf('src="' + name));
assert.ok(order.every(index => index >= 0) && order.every((index, i) => i === 0 || index > order[i - 1]),
  'theme scripts missing or out of order');
assert.match(html, /<canvas class="sidebar-mist" aria-hidden="true"><\/canvas>/);
const css = fs.readFileSync(path.join(dir, 'theme.css'), 'utf8');
const sidebarRule = css.match(/\.app \.sidebar \{[^}]*\}/)[0];
const tint = sidebarRule.match(/linear-gradient\(180deg, rgba\(\d+, \d+, \d+, (\.\d+)\)/);
assert.ok(tint && Number(tint[1]) <= .5, 'sidebar tint must stay below half opacity');
assert.match(sidebarRule, /backdrop-filter: blur\(/);
assert.match(css, /\.sidebar-mist \{[^}]*pointer-events: none/);
console.log('PASS bamboo: thresholds, counted edits, reverse weather, idle fade, phases, resources, translucent sidebar');
