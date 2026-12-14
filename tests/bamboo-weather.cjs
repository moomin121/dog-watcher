const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { countWords } = require('../themes/coastal-road/stats.js');
const { parseSettings, validThresholds, stageFor, editEffect, WeatherPace, creaturePose, flightMilestones, CREATURES, Vortex, sizeLimit, PREVIEW_LIMITS } =
  require('../themes/bamboo-rain/weather-model.js');

const settings = parseSettings({});
assert.deepEqual(settings.thresholds, [20, 50, 100, 150]);
for (const [count, stage] of [[0, 0], [19, 0], [20, 1], [49, 1],
  [50, 2], [99, 2], [100, 3], [149, 3], [150, 4], [7200, 4]]) {
  assert.equal(stageFor(count, settings.thresholds), stage);
}
for (const values of [[0, 2, 3], [1, 1, 2], [1, 3, 2], [1, 2, 3.5], [1, 2], [1, 2, 1000001]]) {
  assert.equal(validThresholds(values), false);
  assert.deepEqual(parseSettings({ thresholds: values }).thresholds, settings.thresholds);
}
assert.equal(validThresholds([650, 925, 1200, 1700]), true);
const fromVersionOne = parseSettings({ thresholds: [160, 650, 1200, 1700], sound: false });
assert.deepEqual(fromVersionOne.thresholds, [650, 925, 1200, 1700]);
assert.equal(fromVersionOne.sound, false);
assert.deepEqual(parseSettings({thresholds: [500,1000,1500]}).thresholds, [500, 750, 1000, 1500]);
assert.deepEqual(parseSettings({stageVersion: 2, thresholds: [500,750,1000,1500]}).thresholds, [500,750,1000,1500]);
assert.deepEqual(parseSettings(fromVersionOne), fromVersionOne);
assert.deepEqual(parseSettings({thresholds: [2,3,4]}).thresholds, [2,3,4,5]);
assert.equal(validThresholds([1,2,2,3]), false);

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

assert.deepEqual(CREATURES, ['dragon', 'phoenix', 'koi', 'crane', 'qilin', 'horse', 'deer']);
assert.equal(settings.flightInterval, 50);
assert.equal(parseSettings({flightInterval: 0}).flightInterval, 50);
assert.equal(parseSettings({flightInterval: 2.5}).flightInterval, 50);
assert.equal(parseSettings({flightInterval: 25}).flightInterval, 25);
assert.deepEqual([149, 150, 199, 200, 249, 250, 400].map(n => flightMilestones(n, settings)),
  [0, 0, 0, 1, 1, 2, 5]);
const custom = parseSettings({stageVersion: 2, thresholds: [5, 8, 12, 18], flightInterval: 7});
assert.deepEqual([18, 24, 25, 32, 31].map(n => flightMilestones(n, custom)), [0, 0, 1, 2, 1]);
assert.equal(settings.flightDuration, 6);
assert.equal(parseSettings({flightDuration: 10}).flightDuration, 6);
assert.equal(parseSettings({flightDuration: 10, flightDurationVersion: 1}).flightDuration, 10);
assert.equal(parseSettings({flightDuration: 16}).flightDuration, 16);
assert.equal(parseSettings({flightDuration: 28}).flightDuration, 18);
assert.equal(parseSettings({flightDuration: 1}).flightDuration, 3);
assert.equal(sizeLimit(50, settings.thresholds), 0);
assert.equal(sizeLimit(100, settings.thresholds), .64);
assert.equal(sizeLimit(150, settings.thresholds), .88);

const vortex = new Vortex();
const advance = (seconds, changes = {}) => {
  for (let i = 0; i < seconds * 30; i++) {
    vortex.advance(1 / 30, { level: 4, limit: PREVIEW_LIMITS[6], delivered: .002, typing: true, ...changes });
  }
};
advance(25, { level: 1, limit: 0 });
advance(2, { delivered: 0 });
assert.equal(vortex.seed, 0, 'Old mist must not pre-fill the vortex');
advance(3);
assert.ok(vortex.seed > 0 && vortex.seed < 1);
assert.equal(vortex.size, 0);
advance(6);
assert.ok(vortex.size > .04 && vortex.size < .10);
assert.equal(vortex.readyToFlash, false);
const held = vortex.size;
advance(6, { typing: false });
assert.equal(vortex.size, held);
advance(11);
assert.equal(vortex.readyToFlash, true);
assert.equal(vortex.sunny, 0);
assert.equal(vortex.readyToFly, false);
vortex.sinceFlash = 0;
advance(2);
assert.equal(vortex.sunny, 0);
advance(3);
assert.ok(vortex.sunny > 0);
assert.equal(vortex.readyToFly, false);
advance(6);
assert.equal(vortex.readyToFly, true);
advance(6, { level: 1, limit: 0, delivered: 0, typing: false });
assert.equal(vortex.size, 0);
assert.equal(vortex.seed, 0);
assert.equal(vortex.sinceFlash, null);
assert.ok(vortex.sunny < .01);
const turns = new Vortex();
turns.seed = 1;
turns.size = .68;
turns.reverse(.15);
const bothDirections = { level: 3, limit: .8, delivered: .002, typing: false };
for (let i = 0; i < 15; i++) turns.advance(1 / 30, bothDirections);
assert.ok(turns.size < .68 && turns.angularSpeed < 0);
const reversedAngle = turns.angle;
for (let i = 0; i < 15; i++) turns.advance(1 / 30, bothDirections);
assert.ok(turns.angle < reversedAngle);
const idleSize = turns.size;
for (let i = 0; i < 60; i++) turns.advance(1 / 30, bothDirections);
assert.equal(turns.size, idleSize);
assert.ok(turns.angularSpeed > 0);
for (let i = 0; i < 30; i++) turns.advance(1 / 30, { ...bothDirections, typing: true, rate: 220 });
assert.ok(turns.size > idleSize && turns.angularSpeed > Math.PI / 12);

for (const kind of CREATURES) {
  const pose = p => creaturePose(kind, p, 1);
  assert.equal(pose(0).visible, 0);
  assert.equal(pose(1).visible, 0);
  assert.ok(pose(.5).visible > .95);
  assert.ok((pose(.8).x - pose(.2).x) * pose(.5).direction > 0);
  const pages = kind === 'dragon' || kind === 'phoenix' ? 5 : 3;
  const file = {dragon: 'giant-dragon', phoenix: 'giant-phoenix', koi: 'giant-kun'}[kind] || kind;
  for (let i = 0; i < pages; i++) {
    assert.ok(fs.statSync(path.resolve(__dirname, '../themes/bamboo-rain/assets/flight', file + '-' + i + '.webp')).size > 0);
  }
}
assert.ok(creaturePose('dragon', .65, 1).x > .5);
assert.ok(creaturePose('koi', .8, 1).x - creaturePose('koi', .2, 1).x > .60);
assert.ok(Math.abs(creaturePose('koi', .2, 1).arc - creaturePose('koi', .7, 1).arc) > .10);
assert.notEqual(creaturePose('koi', .2, 1).bank, creaturePose('koi', .5, 1).bank);
assert.equal(creaturePose('phoenix', .5, 0).visible, 0);
assert.equal(creaturePose('dragon', 1, 1).visible, 0);
assert.ok(creaturePose('dragon', 0, 1).visible < .2);
assert.ok(creaturePose('dragon', .39, 1).visible > .98);
assert.ok(creaturePose('dragon', .74, 1).visible > .98);
assert.ok(creaturePose('dragon', .6, 1).opening > .98);
assert.ok(creaturePose('dragon', .98, 1).opening < .16);

const dir = path.resolve(__dirname, '../themes/bamboo-rain');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
for (const [, ref] of html.matchAll(/(?:src|href)="([^"?#]+)/g)) {
  assert.ok(fs.statSync(path.join(dir, ref)).isFile(), 'Missing local theme resource: ' + ref);
}
for (const asset of ['forest-clear.webp', 'bamboo-canopy.webp', 'giant-dragon.gif', 'giant-phoenix.gif', 'giant-kun.gif', 'crane.gif', 'qilin.gif', 'horse.gif', 'deer.gif', 'mist-reference.png', 'cumulus-reference.png']) {
  assert.ok(fs.statSync(path.join(dir, 'assets', asset)).isFile());
}
const scene = fs.readFileSync(path.join(dir, 'scene.js'), 'utf8');
const weather = fs.readFileSync(path.join(dir, 'weather.js'), 'utf8');
const css = fs.readFileSync(path.join(dir, 'theme.css'), 'utf8');
assert.match(weather, /flight.progress \+= dt \/ settings.flightDuration/);
assert.match(html, /id="flightDuration"/);
assert.match(html, /value="6">吉祥兽/);
assert.match(html, /id="flightInterval"[^>]*value="50"/);
assert.doesNotMatch(weather, /time >= nextFlight/);
for (const kind of CREATURES) assert.ok(html.includes('value="' + kind + '"'));
assert.match(weather, /creatureBag/);
assert.doesNotMatch(scene, /spiralTextures|VORTEX_LAYERS/);
assert.match(css, /\.tool-group \.publish[^}]*width: 102px/);
assert.match(scene, /density: mix\(\.18, \.35, wind\(\)\)/);

assert.match(scene, /mix\(\.025, \.46, size\)/);
assert.match(scene, /const width = radiusX \* \(\.70 \+ near \* \.12\)/);
// At 12 lobes, the worst near-equator projected chord is 2r·sin(15°).
// Both lobe diameters stay larger than that chord in the x and y projections.
assert.ok(.70 > 2 * .81 * Math.sin(Math.PI / 12));
assert.ok(.91 > 2 * .81 * Math.sin(Math.PI / 12));

// Check the bottom origin and the last part of an actual plume's path.
global.window = { BambooWeatherModel: require('../themes/bamboo-rain/weather-model.js') };
require('../themes/bamboo-rain/audio.js');
// Capture the notes and envelopes without requiring a speaker or a browser.
const sound = new window.BambooAudio();
const calls = new Set();
for (const kind of CREATURES) {
  const parts = [];
  for (const method of ['tone', 'voice', 'rumble']) {
    sound[method] = (output, ...args) => parts.push([method, ...args]);
  }
  assert.equal(sound.creatureCall(kind, null), true);
  assert.ok(parts.length, kind + ' needs a sound');
  calls.add(JSON.stringify(parts));
}
assert.equal(calls.size, CREATURES.length, 'Every creature needs a distinct sound');
assert.equal(sound.creatureCall('unknown', null), false);
// An initialized audio graph must keep both rain sources silent in dry weather.
const parameter = () => ({ value: 0, setTargetAtTime(value) { this.value = value; } });
const loop = () => ({ gain: { gain: parameter() }, filter: { frequency: parameter() } });
const rainAudio = new window.BambooAudio();
Object.assign(rainAudio, { ctx: { currentTime: 0 }, master: { gain: parameter() },
  rain: loop(), patter: loop(), reverse: loop(), air: loop(), beastGain: { gain: parameter() } });
global.document = { hidden: false };
for (const recorded of [false, true]) {
  rainAudio.recordedRain = recorded ? loop() : null;
  const rainGain = (recorded ? rainAudio.recordedRain : rainAudio.rain).gain.gain;
  for (const [strength, audible] of [[0, false], [.002, false], [.06, true], [.65, true], [0, false]]) {
    rainAudio.update({ sound: true, volume: 25 }, { strength, direction: 1, flight: null });
    assert.equal(rainGain.value > 0, audible);
  }
}
delete global.document;
require('../themes/bamboo-rain/scene.js');
const mist = Object.create(window.BambooScene.prototype);
// Read the actual depth profiles without loading browser assets.
const sequence = window.BambooScene.mistStreams();
const streams = Array.from({ length: 120 }, () => sequence.next().value);
const nearClouds = streams.filter(s => s.near);
const farClouds = streams.filter(s => !s.near && s.side !== 0);
assert.ok(nearClouds.every(s => s.duration >= 18 && s.duration <= 22));
assert.ok(farClouds.every(s => s.duration >= 22 && s.duration <= 26));
assert.equal(streams.filter(s => s.side === 0).length, 30);
const sideClouds = streams.filter(s => s.side !== 0);
assert.ok(sideClouds.slice(1).every((s, i) => s.side !== sideClouds[i].side));
for (const side of [-1, 1]) {
  const bank = sideClouds.filter(s => s.side === side);
  assert.equal(bank.length, 45);
  for (let i = 0; i < bank.length; i += 5) {
    assert.equal(new Set(bank.slice(i, i + 5).map(s => s.shape)).size, 5);
  }
  assert.ok(bank.slice(1).every((s, i) =>
    s.shape !== bank[i].shape && Math.floor(s.lane * 3) !== Math.floor(bank[i].lane * 3)));
  assert.ok(Math.max(...bank.map(s => s.span)) > Math.min(...bank.map(s => s.span)) * 1.45);
}
Object.assign(mist, { w: 1280, h: 820, sky: 136, top: 88, frameLeft: 220, frameRight: 1120, textLeft: 430, textRight: 910 });
mist.resetMist();
mist.mistSequence = [{ ...farClouds[0], duration: 20 }].values();
const positions = [];
const ctx = {};
let arrivals = 0;
mist.risingCloud = (_, stream, x, y, width, height) => positions.push({ y, height });
for (let t = 0; t <= 26; t += .25) {
  const delivered = mist.advanceMist(t, t === 0 ? .8 : 0, false);
  arrivals += delivered;
  mist.incomingClouds(ctx, { time: t, cloud: 1 });
}
assert.ok(positions[0].y >= mist.h);
assert.ok(positions[6].y < positions[0].y);
assert.ok(Math.abs(positions[64].y - positions[66].y) < 5, 'Cloud pauses at the canopy');
assert.ok(positions.at(-1).y + positions.at(-1).height / 2 < 3);
assert.equal(arrivals, 0, 'Vapour that leaves the screen does not feed the vortex');
assert.equal(mist.mist.length, 0);

// Each plume draws once in its depth pass.
function plumeSample(stream, t, condensing = false) {
  mist.mist = [{ ...stream, duration: 20, born: 0, delivered: 0 }];
  const clouds = [];
  mist.risingCloud = (_, profile, x, y, width, height, opacity) => {
    clouds.push({ x, y, width, height, opacity, profile });
  };
  const frame = { time: t, cloud: 1 };
  if (t > 18.2) mist.advanceMist(18.2, 0, condensing);
  const delivered = mist.advanceMist(t, 0, condensing);
  mist.incomingClouds(ctx, frame, false);
  mist.incomingClouds(ctx, frame, true);
  assert.equal(clouds.length, 1);
  return { ...clouds[0], delivered };
}
for (const side of [-1, 1]) {
  const profile = { ...nearClouds.find(s => s.side === side), lane: .28, shape: 1 };
  const start = plumeSample(profile, 0);
  const rising = plumeSample(profile, 10);
  const text = plumeSample(streams.find(s => s.side === 0), 10);
  for (const sample of [start, rising, plumeSample(profile, 19.75)]) {
    assert.ok(side < 0 ? sample.x < mist.textLeft : sample.x > mist.textRight);
  }
  assert.ok(rising.opacity > start.opacity);
  assert.ok(rising.width >= start.width * 1.35 && rising.width < 170);
  assert.ok(text.x > mist.textLeft && text.x < mist.textRight);
  assert.ok(text.opacity < rising.opacity);
  const small = plumeSample({ ...profile, span: .055 }, 16.5);
  const large = plumeSample({ ...profile, span: .102 }, 16.5);
  const tall = plumeSample({ ...profile, span: .102, shape: 4 }, 16.5);
  assert.ok(large.width > small.width && large.opacity < small.opacity);
  assert.ok(tall.height > large.height && tall.opacity < large.opacity);
  const atCanopy = plumeSample(profile, 16.5, true);
  const merging = plumeSample(profile, 22, true);
  assert.equal(merging.x, atCanopy.x, 'Clouds hold their lane when they reach the top');
  assert.ok(merging.y <= atCanopy.y);
  assert.ok(merging.opacity < atCanopy.opacity);
  assert.ok(merging.delivered > 0);
}
assert.doesNotMatch(html, /type="module"/);
console.log('PASS bamboo: thresholds, counted edits, reverse weather, flight intervals, seven creature sounds and local resources');
