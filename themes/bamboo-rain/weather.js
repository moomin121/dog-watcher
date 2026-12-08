(() => {
  'use strict';
  const { NAMES, CREATURES, LIGHTNING_STAGES, validThresholds, parseSettings, stageFor, editEffect, WeatherPace, clamp, approach } =
    window.BambooWeatherModel;
  const { countWords } = window.MeadowStats;
  const $ = id => document.getElementById(id);
  const SETTINGS_KEY = 'writing-skin:bamboo-rain:settings:v1';
  const RUN_KEY = 'writing-skin:bamboo-rain:run:v1';
  const read = key => {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  };
  const save = (key, data) => {
    try { localStorage.setItem(key, JSON.stringify(data)); } catch {}
  };
  const settings = parseSettings(read(SETTINGS_KEY));
  const storedCount = read(RUN_KEY)?.count;
  let count = Number.isSafeInteger(storedCount) && storedCount > 0 ? storedCount : 0;
  const pace = new WeatherPace();
  const previewPace = new WeatherPace();
  const canvas = $('weatherCanvas');
  const scene = new window.BambooScene(canvas);
  const mist = new window.BambooSidebarMist(document.querySelector('.sidebar'));
  const lightning = () => LIGHTNING_STAGES.includes(level);
  const sound = new window.BambooAudio();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const dialog = $('themeDialog');
  const motion = () => settings.motion && !reduced.matches;
  const thresholds = settings.thresholds.map((_, i) => $('milestone' + (i + 1)));
  const switches = { weatherMotion: 'motion', weatherSound: 'sound', creatureSound: 'creatures' };

  let preview = null;
  let actualStage = stageFor(count, settings.thresholds);
  let level = actualStage, cloudSince = -32, time = 0, frameId = 0, last = null;
  let strength = 0, direction = 1;
  let cloud = Number(level >= 1), sunny = Number(level >= 2), size = cloudSize();
  let nextStrike = lightning() ? 2.5 : 8, strike = null, lastStrikeAt = -Infinity, pendingThunder = null, firstStrike = level === 2;
  let nextFlight = 6, flight = null, creatureIndex = 0, openingPasses = 0, slowFrames = 0;

  function progress() {
    const label = actualStage ? NAMES[actualStage] : '竹林';
    const next = settings.thresholds[actualStage];
    const remaining = next ? ' · 再写 ' + (next - count).toLocaleString('zh-CN') + ' 字解锁' + NAMES[actualStage + 1] : '';
    $('runProgress').textContent = '本轮 ' + count.toLocaleString('zh-CN') + ' 字 · ' + label + remaining;
  }

  function cloudSize() {
    if (preview !== null) return .65;
    const [start, , final] = settings.thresholds;
    return clamp((count - start) / (final - start + 450));
  }

  function selectStage(target, { opening = false, retreating = false } = {}) {
    if (target && (preview !== null || level === 0) && cloud < .006) cloudSince = opening ? time : time - 32;
    level = target;
    strike = null;
    pendingThunder = null;
    if (retreating && flight) flight.departing = true;
    else flight = null;
    openingPasses = opening && level === 3 ? CREATURES.length : 0;
    creatureIndex = 0;
    nextFlight = Math.max(time + (openingPasses ? 2.4 : 8), cloudSince + 8);
    firstStrike = lightning();
    nextStrike = time + (opening ? 2.2 : 6);
  }

  function schedule() {
    if (!frameId && !document.hidden) frameId = requestAnimationFrame(tick);
  }

  function resetWeather() {
    pace.reset();
    previewPace.reset();
    strength = 0;
    direction = 1;
    scene.clear();
  }

  function steady() {
    cloud = Number(level >= 1);
    sunny = Number(level >= 2);
    size = cloudSize();
    cloudSince = time - 32;
  }

  function tick(now) {
    frameId = 0;
    if (document.hidden) return;
    if (last !== null && now - last < 1000 / 30 - .6) {
      schedule();
      return;
    }
    const interval = last === null ? 34 : now - last;
    last = now;
    const dt = Math.min(.075, interval / 1000);
    const moving = motion();
    if (moving) time += dt;
    const activity = (preview === null ? pace : previewPace).at(now);
    const demonstration = preview !== null && activity.strength === 0;
    const desired = demonstration ? .58 : activity.strength;
    direction = approach(direction, demonstration ? 1 : activity.direction, dt, .23);
    strength = approach(strength, desired, dt, desired > strength ? .31 : .29);
    if (desired === 0 && strength < .004) strength = 0;

    if (!moving) steady();
    const cloudAge = time - cloudSince;
    const gathered = scene.gatheredCloud(cloudAge);

    if (!moving) {
      scene.clear();
      strike = null;
      pendingThunder = null;
      flight = null;
    } else {
      cloud = approach(cloud, Number(level >= 1), dt, level >= 1 ? 1.35 : .85);
      if (cloud < .006 && level === 0) cloud = 0;
      // In a fresh stage preview the white clouds visibly gather before they take on color.
      sunny = approach(sunny, Number(level >= 2 && gathered >= .12), dt, level >= 2 ? 2.1 : .58);
      if (sunny < .006 && level < 2) sunny = 0;
      size = approach(size, cloudSize(), dt, 1.15);
      if (lightning() && time >= nextStrike && gathered >= .22 && sunny >= .35) {
        const near = firstStrike || Math.random() < .45;
        const side = firstStrike ? .40 + Math.random() * .20 : .26 + Math.random() * .51;
        lastStrikeAt = time;
        strike = {
          start: time, seed: Math.floor(Math.random() * 2147483647),
          side
        };
        const delay = near ? .7 + Math.random() * .7 : 3 + Math.random() * 2.5;
        pendingThunder = { time: time + delay, side: .18 + .64 * side, near };
        firstStrike = false;
        nextStrike = time + 20 + Math.random() * 12;
      }
      if (pendingThunder && time >= pendingThunder.time) {
        sound.cue('thunder', settings, pendingThunder.side, pendingThunder.near);
        pendingThunder = null;
      }
      if (strike && time - strike.start >= .86) strike = null;

      if (level === 3 && !flight && time >= nextFlight && gathered >= .28) {
        const kind = CREATURES[creatureIndex];
        const duration = kind === 'dragon' ? 12 : 10.5;
        flight = { kind, start: time, progress: 0, opacity: 1, duration, called: false };
        // Lightning announces each creature as it breaks out of the cloud.
        nextStrike = Math.min(nextStrike, time + 1.1);
        creatureIndex = (creatureIndex + 1) % CREATURES.length;
        openingPasses = Math.max(0, openingPasses - 1);
        nextFlight = time + duration + (openingPasses ? 1.7 : 24);
      }
      if (flight) {
        flight.progress = (time - flight.start) / flight.duration;
        if (flight.departing) flight.opacity = approach(flight.opacity, 0, dt, .23);
        if (flight.progress >= .43 && !flight.called && !flight.departing) {
          flight.called = true;
          sound.cue(flight.kind, settings);
        }
        if (flight.progress >= 1 || flight.opacity < .015) flight = null;
      }
    }

    const frame = {
      strength, direction, size, strike, flight, time, dt, still: !moving,
      cloud, sunny, cloudAge, gathered
    };
    canvas.hidden = !scene.ctx || (!level && !strength && !cloud && !flight);
    canvas.dataset.stage = String(level);
    canvas.dataset.direction = direction < -.03 ? 'up' : direction > .03 ? 'down' : 'turning';

    const beforeDraw = performance.now();
    if (!canvas.hidden) scene.draw(frame);
    else scene.clear();
    slowFrames = performance.now() - beforeDraw > 22 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
    if (slowFrames >= 8) scene.quality = .66;
    sound.update(settings, frame);
    // Mist only exists once the rain has raised it (phase b onward), so phase a stays clear.
    mist.render(cloud, time);
    const animating = moving && (level >= 1 || cloud > .005 || flight || scene.particles.length > 0);
    if (animating || strength > 0 || desired > 0) schedule();
    else last = null;
  }

  function stopPreview(reopen = true) {
    if (preview === null) return;
    preview = null;
    $('stopPreview').hidden = true;
    previewPace.reset();
    strength = 0;
    sound.stopEvents();
    selectStage(actualStage);
    steady();
    scene.clear();
    schedule();
    if (reopen && !dialog.open) dialog.showModal();
  }

  function commit(before, after, inputType, now, trusted, data) {
    if (!trusted) return;
    const { added, deleted, removed } = editEffect(before, after, inputType, countWords);
    const addsMotion = /^(insertText|insertCompositionText|insertFromComposition)$/.test(inputType)
      && before !== after && typeof data === 'string' && /[\p{L}\p{N}]/u.test(data);
    if (!added && !deleted && !addsMotion) return;
    (preview === null ? pace : previewPace).record(now, deleted ? -1 : 1, deleted || added);
    const nextCount = Math.max(0, count + added - removed);
    if (preview === null && nextCount !== count) {
      count = nextCount;
      save(RUN_KEY, { count });
      const stage = stageFor(count, settings.thresholds);
      if (stage !== actualStage) {
        selectStage(stage, { opening: stage > actualStage, retreating: stage < actualStage });
        actualStage = stage;
      }
      progress();
    }
    schedule();
  }

  for (const [id, key] of Object.entries(switches)) {
    const button = $(id);
    button.checked = settings[key];
    button.addEventListener('change', () => {
      settings[key] = button.checked;
      save(SETTINGS_KEY, settings);
      if (key === 'sound' && !settings.sound) sound.stop();
      if (key === 'sound' && settings.sound) sound.unlock(settings);
      if (key === 'motion') {
        selectStage(level);
        steady();
      }
      schedule();
    });
  }

  function changeVolume() {
    $('weatherVolumeValue').value = settings.volume + '%';
  }
  $('weatherVolume').value = settings.volume;
  $('weatherVolume').addEventListener('input', event => {
    settings.volume = Number(event.target.value);
    changeVolume();
    save(SETTINGS_KEY, settings);
    schedule();
  });
  changeVolume();

  thresholds.forEach((input, i) => { input.value = settings.thresholds[i]; });
  $('thresholdForm').addEventListener('submit', event => {
    event.preventDefault();
    const values = thresholds.map(input => input.valueAsNumber);
    const feedback = $('thresholdMessage');
    if (!validThresholds(values)) {
      feedback.textContent = '请输入三个从小到大排列的正整数字数。';
      return;
    }
    settings.thresholds = values;
    save(SETTINGS_KEY, settings);
    const target = stageFor(count, values);
    if (preview === null && target !== actualStage) {
      selectStage(target, { opening: target > actualStage, retreating: target < actualStage });
    }
    actualStage = target;
    progress();
    feedback.textContent = '字数门槛已保存。';
    schedule();
  });

  $('restartRun').addEventListener('click', () => {
    count = 0;
    actualStage = 0;
    save(RUN_KEY, { count });
    resetWeather();
    sound.stopEvents();
    selectStage(0);
    steady();
    progress();
    $('thresholdMessage').textContent = '已重开本轮，正文仍在编辑器中。';
    schedule();
  });

  $('startPreview').addEventListener('click', () => {
    preview = Number($('previewStage').value);
    previewPace.reset();
    strength = 0;
    sound.stopEvents();
    sound.unlock(settings);
    cloud = 0;
    sunny = 0;
    scene.clear();
    selectStage(preview, { opening: true });
    dialog.close();
    $('stopPreview').hidden = false;
    $('stopPreview').focus();
    schedule();
  });

  let auditionSequence = 0;
  $('testThunder').addEventListener('click', async () => {
    const feedback = $('soundFeedback');
    const sequence = ++auditionSequence;
    if (!settings.sound || settings.volume === 0) {
      feedback.textContent = '请打开声音并调高音量。';
      return;
    }
    let timer;
    const unlocked = await Promise.race([
      sound.unlock(settings).then(async running => {
        if (running) await sound.thunderReady;
        return running;
      }),
      new Promise(resolve => { timer = setTimeout(() => resolve(false), 1600); })
    ]);
    clearTimeout(timer);
    if (sequence !== auditionSequence || !dialog.open) return;
    feedback.textContent = unlocked && sound.cue('thunder', settings)
      ? '正在试听雷声。' : '浏览器暂未启用声音，请再次点击试听。';
  });

  $('stopPreview').addEventListener('click', () => stopPreview());
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && preview !== null) {
      event.preventDefault();
      stopPreview();
    }
  });

  function suspend() {
    cancelAnimationFrame(frameId);
    frameId = 0;
    last = null;
    resetWeather();
    sound.pause();
    flight = null;
    strike = null;
    pendingThunder = null;
    openingPasses = 0;
    nextFlight = time + 6;
    firstStrike = lightning();
    nextStrike = time + 13;
  }
  function resume() {
    sound.resume(settings);
    schedule();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) suspend();
    else resume();
  });
  window.addEventListener('pagehide', suspend);
  window.addEventListener('pageshow', resume);
  window.addEventListener('resize', schedule);
  $('editorScroll').addEventListener('scroll', schedule, { passive: true });
  const observer = new ResizeObserver(schedule);
  observer.observe(document.querySelector('.paper'));
  observer.observe(document.querySelector('.editor'));
  reduced.addEventListener('change', () => {
    selectStage(level);
    steady();
    schedule();
  });
  for (const type of ['pointerdown', 'click', 'keydown']) {
    document.addEventListener(type, event => {
      if (event.isTrusted && settings.sound && sound.ctx?.state !== 'running') {
        sound.unlock(settings).then(running => { if (running) schedule(); });
      }
    }, { passive: true });
  }

  progress();
  schedule();
  window.BambooWeather = { commit };
  // Assertion probe for the browser smoke test.
  window.BambooWeatherProbe = () => ({
    level, cloud, sunny, size, time, cloudAge: cloudAge(), gathered: scene.gatheredCloud(cloudAge()),
    sprites: scene.sprites.length, strike: Boolean(strike), flight: flight ? flight.kind : null,
    flightProgress: flight ? flight.progress : null, sinceStrike: time - lastStrikeAt,
    mist: mist.level(), phase: window.BambooWeatherModel.phaseFor(level)
  });
  function cloudAge() { return time - cloudSince; }
})();
