(function (root) {
  'use strict';

  const DEFAULTS = Object.freeze({
    thresholds: Object.freeze([500, 750, 1000, 1500]),
    motion: true, sound: true, creatures: true, volume: 25
  });
  const NAMES = ['雾山雨声', '水雾升起', '白云漩涡', '七彩祥云', '雷鸣神兽'];
  const CREATURES = ['dragon', 'phoenix', 'koi'];
  const CREATURE_AREA_SCALE = 50;
  const WINDOW_MS = 8000;
  const HOLD_MS = 3000;
  const FADE_MS = 2000;

  const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
  const smooth = value => {
    const t = clamp(value);
    return t * t * (3 - 2 * t);
  };
  const approach = (value, target, dt, seconds) =>
    value + (target - value) * (1 - Math.exp(-dt / seconds));

  function ascendingThresholds(values, count) {
    return Array.isArray(values) && values.length === count && values.every(
      (value, i) => Number.isSafeInteger(value) && value <= 1000000 && value > (values[i - 1] ?? 0)
    );
  }

  function validThresholds(values) {
    return ascendingThresholds(values, DEFAULTS.thresholds.length);
  }

  function parseSettings(saved) {
    const settings = { ...DEFAULTS, thresholds: [...DEFAULTS.thresholds] };
    settings.stageVersion = 2;
    if (saved?.stageVersion === 2 && validThresholds(saved.thresholds)) {
      settings.thresholds = [...saved.thresholds];
    } else if (saved?.stageVersion !== 2) {
      const old = saved?.thresholds;
      const previous = ascendingThresholds(old, 4) ? old.slice(1) : old;
      if (ascendingThresholds(previous, 3)) {
        const [mist, color, creatures] = previous;
        const cloud = Math.floor((mist + color) / 2);
        // Leave room for the extra stage even when old thresholds were adjacent.
        const first = Math.min(mist, 999997);
        const second = Math.min(Math.max(first + 1, cloud), 999998);
        const third = Math.min(Math.max(second + 1, color), 999999);
        settings.thresholds = [first, second, third, Math.max(third + 1, creatures)];
      }
    }
    for (const key of ['motion', 'sound', 'creatures']) {
      if (typeof saved?.[key] === 'boolean') settings[key] = saved[key];
    }
    if (Number.isFinite(saved?.volume)) settings.volume = clamp(saved.volume, 0, 100);
    return settings;
  }

  function stageFor(count, thresholds) {
    return thresholds.filter(value => count >= value).length;
  }

  function editEffect(before, after, type, countWords) {
    const deletion = /^delete(Content|Word|SoftLine|HardLine|Entire|ByCut)/.test(type);
    const typing = /^(insertText|insertCompositionText|insertFromComposition)$/.test(type);
    if (before === after || !(deletion || typing)) return { added: 0, deleted: 0, removed: 0 };

    const delta = countWords(after) - countWords(before);
    const removed = Math.max(0, -delta);
    return {
      added: typing ? Math.max(0, delta) : 0,
      // A deleted separator still reverses rain even if the word count did not fall.
      deleted: deletion ? Math.max(1, removed) : removed,
      removed
    };
  }

  function creaturePose(kind, progress, opacity) {
    const direction = kind === 'dragon' ? 1 : -1;
    const travel = smooth(progress);
    const x = .5 + direction * (travel - .5) * 1.12;
    return {
      x, direction,
      opening: smooth((progress - .045) / .29) * smooth((.97 - progress) / .31) * opacity,
      visible: smooth((progress - .07) / .24) * smooth((.94 - progress) / .22) * opacity
    };
  }

  class WeatherPace {
    constructor() { this.reset(); }

    reset() {
      this.samples = [];
      this.direction = 1;
      this.last = -Infinity;
    }

    record(time, direction, count) {
      if (direction !== this.direction || time - this.last >= HOLD_MS + FADE_MS) {
        this.samples = [];
      }
      this.direction = direction;
      this.last = time;
      // Prevent single commits (IME or removed selections) spiking the weather.
      if (count) this.samples.push({ time, count: Math.min(12, count) });
    }

    at(time) {
      const idle = time - this.last;
      this.samples = this.samples.filter(sample => time - sample.time < WINDOW_MS);
      const rate = this.samples.reduce((sum, sample) => sum + sample.count, 0) * 60000 / WINDOW_MS;
      const strength = (.14 + .86 * smooth(clamp(rate / 165))) * (1 - smooth((idle - HOLD_MS) / FADE_MS));
      return { strength, direction: this.direction, rate };
    }
  }

  const api = { NAMES, CREATURES, CREATURE_AREA_SCALE, creaturePose, parseSettings, validThresholds, stageFor, editEffect, WeatherPace, clamp, smooth, approach };
  if (typeof module !== 'undefined') module.exports = api;
  else root.BambooWeatherModel = api;
})(globalThis);
