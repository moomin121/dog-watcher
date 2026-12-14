(() => {
  'use strict';
  const { NAMES, CREATURES, flightMilestones, validThresholds, parseSettings, stageFor, editEffect, WeatherPace, Vortex, PREVIEW_LIMITS, FLASH_SIZE, sizeLimit, smooth, approach } =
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
  const savedRun = read(RUN_KEY);
  const storedCount = savedRun?.count;
  let count = Number.isSafeInteger(storedCount) && storedCount > 0 ? storedCount : 0;
  const pace = new WeatherPace();
  const previewPace = new WeatherPace();
  const canvas = $('weatherCanvas');
  const scene = new window.BambooScene(canvas);
  const sound = new window.BambooAudio();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const dialog = $('themeDialog');
  const motion = () => settings.motion && !reduced.matches;
  const thresholds = settings.thresholds.map((_, i) => $('milestone' + (i + 1)));
  const switches = { weatherMotion: 'motion', weatherSound: 'sound', creatureSound: 'creatures' };

  const TYPING_GRACE_MS = 540;
  const PREVIEW_WRITING_SECONDS = 64;
  let preview = null, previewStarted = 0, lastTyped = -Infinity, mistInput = false;
  let actualStage = stageFor(count, settings.thresholds);
  let level = actualStage, time = 0, frameId = 0, last = null;
  let strength = 0, direction = 1;
  let cloud = 0, vortex = new Vortex(), beforePreview = null;
  let nextStrike = 0, strike = null, pendingThunder = null;
  let pendingFlights = 0, previewFlight = false;
  if (savedRun?.flightThreshold === settings.thresholds[3] && savedRun.flightInterval === settings.flightInterval
      && Number.isSafeInteger(savedRun.pendingFlights) && savedRun.pendingFlights > 0) {
    pendingFlights = Math.min(savedRun.pendingFlights, flightMilestones(count, settings));
  }
  let flight = null, creatureBag = [], lastCreature = null, slowFrames = 0;
  // Resume only growth earned by actual arrivals, never infer a full bank from count.
  if (level >= 2 && Number.isFinite(savedRun?.size)) {
    vortex.angle = Number.isFinite(savedRun.angle) ? savedRun.angle : 0;
    vortex.size = Math.max(0, Math.min(savedRun.size, sizeLimit(count, settings.thresholds)));
    vortex.seed = vortex.size > 0 ? 1 : Math.min(1, Math.max(0, Number(savedRun.seed) || 0));
    if (vortex.size >= FLASH_SIZE && Number.isFinite(savedRun.sinceFlash)) {
      vortex.sinceFlash = savedRun.sinceFlash;
      nextStrike = 12;
      if (level >= 3) vortex.sunny = Math.min(1, Math.max(0, Number(savedRun.sunny) || 0));
    }
  }

  function saveRun() {
    const active = beforePreview?.vortex ?? vortex;
    save(RUN_KEY, {
      count, angle: active.angle, size: active.size, seed: active.seed, sinceFlash: active.sinceFlash, sunny: active.sunny,
      pendingFlights, flightThreshold: settings.thresholds[3], flightInterval: settings.flightInterval
    });
  }

  function nextCreature() {
    if (!creatureBag.length) {
      creatureBag = [...CREATURES];
      for (let i = creatureBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [creatureBag[i], creatureBag[j]] = [creatureBag[j], creatureBag[i]];
      }
      if (creatureBag.length > 1 && creatureBag[creatureBag.length - 1] === lastCreature) {
        [creatureBag[0], creatureBag[creatureBag.length - 1]] = [creatureBag[creatureBag.length - 1], creatureBag[0]];
      }
    }
    lastCreature = creatureBag.pop();
    return lastCreature;
  }

  function progress() {
    const active = beforePreview?.vortex ?? vortex;
    let label = actualStage ? '水雾升起' : '竹林雨声';
    if (actualStage >= 2) {
      if (active.seed > 0) label = '凝成小漩涡';
      if (active.size > .01) label = '漩涡渐大';
      if (active.sinceFlash !== null) label = '闪电';
      if (active.sunny > .01) label = '七彩祥云';
      if (actualStage === 4 && active.readyToFly) label = '吉祥兽';
    }
    if (!motion()) label = NAMES[actualStage];
    const next = settings.thresholds[actualStage];
    const untilFlight = settings.flightInterval - (count - settings.thresholds[3]) % settings.flightInterval;
    const remaining = next ? ' · 再写 ' + (next - count).toLocaleString('zh-CN') + ' 字解锁' + NAMES[actualStage + 1]
      : ' · 距下一只吉祥兽 ' + untilFlight.toLocaleString('zh-CN') + ' 字';
    $('runProgress').textContent = '本轮 ' + count.toLocaleString('zh-CN') + ' 字 · ' + label + remaining;
  }

  function cloudLimit() {
    return preview === null ? sizeLimit(count, settings.thresholds) : PREVIEW_LIMITS[preview];
  }

  function selectStage(target) {
    level = target;
    if (level < 4 && flight) flight.departing = true;
  }

  function resetSky() {
    vortex = new Vortex();
    scene.resetMist();
    previewFlight = false;
    nextStrike = 0;
    pendingThunder = strike = flight = null;
    cloud = 0;
  }

  function schedule() {
    if (!frameId && !document.hidden) frameId = requestAnimationFrame(tick);
  }

  function resetWeather() {
    pace.reset();
    previewPace.reset();
    lastTyped = -Infinity;
    mistInput = false;
    strength = 0;
    direction = 1;
    scene.clear();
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
    const previewTyping = moving && preview !== null && time - previewStarted < PREVIEW_WRITING_SECONDS;
    const typing = previewTyping || now - lastTyped <= TYPING_GRACE_MS;
    const demonstration = previewTyping && activity.strength === 0;
    const desired = demonstration ? .58 : activity.strength;
    direction = approach(direction, demonstration ? 1 : activity.direction, dt, .23);
    strength = approach(strength, desired, dt, desired > strength ? .31 : .29);
    if (desired === 0 && strength < .004) strength = 0;

    const emitMist = level >= 1 && (previewTyping || mistInput);
    mistInput = false;
    const limit = cloudLimit();
    if (moving) {
      const delivered = scene.advanceMist(time, emitMist ? Math.max(.23, desired) : 0, level >= 2, vortex.angle);
      vortex.advance(dt, { level, limit, delivered, typing, rate: activity.rate });
    }

    if (!moving) {
      scene.clear();
      strike = null;
      pendingThunder = null;
      flight = null;
    } else {
      cloud = approach(cloud, Number(level >= 1), dt, level >= 1 ? 1.35 : .85);
      if (cloud && cloud < .006 && level === 0) {
        cloud = 0;
        scene.resetMist();
      }
      if (limit < FLASH_SIZE || (preview !== null && preview < 4)) {
        pendingThunder = strike = null;
        nextStrike = 0;
      } else if (vortex.readyToFlash && time >= nextStrike) {
        const firstStrike = vortex.sinceFlash === null;
        const near = firstStrike || Math.random() < .45;
        const side = firstStrike ? .40 + Math.random() * .20 : .26 + Math.random() * .51;
        strike = {
          start: time, seed: Math.floor(Math.random() * 2147483647),
          side
        };
        const delay = near ? .7 + Math.random() * .7 : 3 + Math.random() * 2.5;
        pendingThunder = { time: time + delay, side: .18 + .64 * side, near };
        if (firstStrike) vortex.sinceFlash = 0;
        nextStrike = time + 16 + Math.random() * 10;
      }
      if (pendingThunder && time >= pendingThunder.time) {
        sound.cue('thunder', settings, pendingThunder.side, pendingThunder.near);
        pendingThunder = null;
      }
      if (strike && time - strike.start >= .93) strike = null;

      const flightDue = preview === null ? pendingFlights > 0 : previewFlight;
      if (level === 4 && !flight && flightDue && vortex.readyToFly) {
        if (preview === null) {
          pendingFlights--;
          saveRun();
        } else {
          previewFlight = false;
        }
        flight = { kind: nextCreature(), progress: 0, opacity: 1, called: false };
      }
      if (flight) {
        flight.progress += dt / settings.flightDuration;
        if (flight.departing) flight.opacity = approach(flight.opacity, 0, dt, .23);
        if (flight.progress >= .22 && !flight.called && !flight.departing) {
          flight.called = true;
          sound.cue(flight.kind, settings);
        }
        if (flight.progress >= 1 || flight.opacity < .015) {
          flight = null;
        }
      }
    }

    const size = moving ? vortex.size : limit;
    const sunny = moving ? vortex.sunny : Number(level >= 3);
    const condensation = moving ? smooth(vortex.seed) : Number(level >= 2);
    const gathered = condensation * (.36 + .64 * smooth(size / .85));
    const frame = {
      strength, direction, size, strike, flight, time, dt, still: !moving,
      cloud: moving ? cloud : Number(level >= 1), sunny, vortexAngle: vortex.angle, gathered
    };
    canvas.hidden = !scene.ctx || (!level && !strength && !cloud && !flight);
    if (dialog.open && Math.floor(time) !== Math.floor(time - dt)) progress();
    canvas.dataset.stage = String(level);
    canvas.dataset.direction = direction < -.03 ? 'up' : direction > .03 ? 'down' : 'turning';

    const beforeDraw = performance.now();
    if (!canvas.hidden) scene.draw(frame);
    else scene.clear();
    slowFrames = performance.now() - beforeDraw > 22 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
    if (slowFrames >= 8) scene.quality = .66;
    sound.update(settings, frame);
    const animating = moving && (level >= 1 || cloud > .005 || flight || scene.particles.length > 0);
    if (animating || strength > 0 || desired > 0) schedule();
    else last = null;
  }

  function stopPreview(reopen = true) {
    if (preview === null) return;
    preview = null;
    $('stopPreview').hidden = true;
    previewPace.reset();
    lastTyped = -Infinity;
    mistInput = false;
    strength = 0;
    sound.stopEvents();
    resetSky();
    if (beforePreview) {
      ({ vortex, cloud } = beforePreview);
      const { time: pausedAt, ...mist } = beforePreview.mistState;
      for (const plume of mist.mist) plume.born += time - pausedAt;
      mist.nextMistAt += time - pausedAt;
      Object.assign(scene, mist);
      beforePreview = null;
    }
    selectStage(actualStage);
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
    if (deleted) {
      lastTyped = -Infinity;
      mistInput = false;
    } else if (added || addsMotion) {
      lastTyped = now;
      mistInput = true;
    }
    (preview === null ? pace : previewPace).record(now, deleted ? -1 : 1, deleted || added);
    const nextCount = Math.max(0, count + added - removed);
    if (preview === null && nextCount !== count) {
      // Count boundary crossings, not keystrokes. Multiple IME commits may
      // earn more than one pass, which play one at a time after the sky is ready.
      const crossed = flightMilestones(nextCount, settings) - flightMilestones(count, settings);
      pendingFlights = motion() ? Math.max(0, pendingFlights + crossed) : 0;
      if (nextCount < count) {
        const [, seed, color] = settings.thresholds;
        vortex.reverse((count - nextCount) * Math.min(.012, .64 / (color - seed)));
      }
      count = nextCount;
      const stage = stageFor(count, settings.thresholds);
      if (stage !== actualStage) {
        selectStage(stage);
        actualStage = stage;
      }
      saveRun();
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
      if (key === 'creatures' || key === 'sound') clearSample();
      if (key === 'motion') {
        if (!settings.motion) {
          pendingFlights = 0;
          saveRun();
        }
        selectStage(level);
        flight = null;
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

  const durationControl = $('flightDuration');
  durationControl.value = settings.flightDuration;
  function showDuration() {
    $('flightDurationValue').value = settings.flightDuration + ' 秒';
  }
  showDuration();
  durationControl.addEventListener('input', () => {
    settings.flightDuration = Number(durationControl.value);
    showDuration();
    save(SETTINGS_KEY, settings);
  });

  const intervalControl = $('flightInterval');
  intervalControl.value = settings.flightInterval;
  thresholds.forEach((input, i) => { input.value = settings.thresholds[i]; });
  $('thresholdForm').addEventListener('submit', event => {
    event.preventDefault();
    const values = thresholds.map(input => input.valueAsNumber);
    const feedback = $('thresholdMessage');
    if (!validThresholds(values)) {
      feedback.textContent = '请输入四个从小到大排列的正整数字数。';
      return;
    }
    const interval = intervalControl.valueAsNumber;
    if (settings.thresholds[3] !== values[3] || settings.flightInterval !== interval) {
      // Rebase on the current count without playing past intervals retroactively.
      pendingFlights = 0;
    }
    settings.flightInterval = interval;
    settings.thresholds = values;
    saveRun();
    save(SETTINGS_KEY, settings);
    const target = stageFor(count, values);
    if (preview === null && target !== actualStage) {
      selectStage(target);
    }
    actualStage = target;
    progress();
    feedback.textContent = '已保存。解锁后每写 ' + interval + ' 字，随机出现一只吉祥兽。';
    schedule();
  });

  $('restartRun').addEventListener('click', () => {
    count = 0;
    pendingFlights = 0;
    actualStage = 0;
    resetSky();
    beforePreview = null;
    preview = null;
    $('stopPreview').hidden = true;
    saveRun();
    resetWeather();
    sound.stopEvents();
    selectStage(0);
    progress();
    $('thresholdMessage').textContent = '已重开本轮，正文仍在编辑器中。';
    schedule();
  });

  $('startPreview').addEventListener('click', () => {
    beforePreview ??= {
      vortex, cloud,
      mistState: { mist: scene.mist, mistIndex: scene.mistIndex, nextMistAt: scene.nextMistAt, time }
    };
    preview = Number($('previewStage').value);
    previewStarted = time;
    lastTyped = -Infinity;
    mistInput = false;
    resetSky();
    previewPace.reset();
    strength = 0;
    sound.stopEvents();
    sound.unlock(settings);
    scene.clear();
    previewFlight = preview === 6;
    selectStage([0, 1, 2, 2, 2, 3, 4][preview]);
    dialog.close();
    $('stopPreview').hidden = false;
    $('stopPreview').focus();
    schedule();
  });

  let auditionSequence = 0;
  function clearSample() {
    auditionSequence++;
    sound.stopAudition();
    $('soundFeedback').textContent = '';
  }
  dialog.addEventListener('close', clearSample);
  $('testCreature').addEventListener('click', async () => {
    const sequence = ++auditionSequence;
    const feedback = $('soundFeedback');
    if (!settings.sound || !settings.creatures || !settings.volume) {
      feedback.textContent = '请开启声音和神兽音效，并调高音量。';
      return;
    }
    const choice = $('creatureSample').selectedOptions[0];
    const unlocked = await sound.unlock(settings);
    if (sequence !== auditionSequence || !dialog.open) return;
    feedback.textContent = unlocked && sound.audition(choice.value, settings)
      ? '正在试听' + choice.textContent + '。' : '请再次点击试听。';
    setTimeout(() => {
      if (sequence === auditionSequence) feedback.textContent = '';
    }, 3500);
  });
  $('testThunder').addEventListener('click', async () => {
    const feedback = $('soundFeedback');
    const sequence = ++auditionSequence;
    if (!settings.sound || settings.volume === 0) {
      feedback.textContent = '请打开声音并调高音量。';
      return;
    }
    sound.stopAudition();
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
    saveRun();
    nextStrike = vortex.sinceFlash === null ? time : time + 6;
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
    flight = null;
    schedule();
  });
  for (const type of ['pointerdown', 'click', 'keydown']) {
    document.addEventListener(type, event => {
      if (event.isTrusted && settings.sound && sound.ctx?.state !== 'running') {
        sound.unlock(settings).then(running => { if (running) schedule(); });
      }
    }, { passive: true });
  }

  $('themeButton').addEventListener('click', progress);
  progress();
  schedule();
  window.BambooWeather = { commit };
})();
