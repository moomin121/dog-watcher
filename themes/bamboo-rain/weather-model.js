(function (root) {
  'use strict';

  const DEFAULTS = Object.freeze({
    thresholds: Object.freeze([20, 50, 100, 150]),
    motion: true, sound: true, creatures: true, volume: 25, flightDuration: 6, flightDurationVersion: 1, flightInterval: 50
  });
  const NAMES = ['竹林雨声', '水雾升起', '凝成小漩涡', '七彩祥云', '吉祥兽'];
  const CREATURES = ['dragon', 'phoenix', 'koi', 'crane', 'qilin', 'horse', 'deer'];
  const PREVIEW_LIMITS = [0, 0, 0, .36, .55, .77, .96];
  const FLASH_SIZE = .26;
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
    // Older settings stored the 10-second default even before touching the slider.
    const duration = saved?.flightDuration;
    if (Number.isFinite(duration) && (duration !== 10 || saved.flightDurationVersion === 1)) {
      settings.flightDuration = clamp(Math.round(duration), 3, 18);
    }
    if (Number.isSafeInteger(saved?.flightInterval) && saved.flightInterval > 0 && saved.flightInterval <= 1000000) {
      settings.flightInterval = saved.flightInterval;
    }
    return settings;
  }

  function flightMilestones(count, settings) {
    const beyond = Math.max(0, count - settings.thresholds[3]);
    return Math.floor(beyond / settings.flightInterval);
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

  function sizeLimit(count, thresholds) {
    const [, seed, color, beasts] = thresholds;
    if (count < color) return .64 * clamp((count - seed) / (color - seed));
    if (count < beasts) return .64 + .24 * (count - color) / (beasts - color);
    return .88 + .12 * clamp((count - beasts) / 450);
  }

  const mixPeriod = rate => 24 - 8 * smooth((rate - 120) / 120);

  // Keep mist in flight, the first tiny swirl, and its growth as distinct steps.
  // Only newly arriving mist can enlarge an established vortex.
  class Vortex {
    constructor() {
      this.seed = 0;
      this.angle = 0;
      this.angularSpeed = Math.PI / 45;
      this.retreat = 0;
      this.reverseFor = 0;
      this.size = 0;
      this.supply = 0;
      this.sinceFlash = null;
      this.sunny = 0;
    }

    reverse(amount) {
      if (this.seed === 0) return;
      this.retreat = Math.min(this.size, this.retreat + amount);
      this.reverseFor = .95;
      this.supply = 0;
    }

    advance(dt, { level, limit, delivered, typing, rate = 0 }) {
      this.reverseFor = Math.max(0, this.reverseFor - dt);
      const shrinking = this.size > limit || this.retreat > 0;
      const reversing = shrinking || this.reverseFor > 0 || (level < 2 && this.seed > 0);
      // Keep one physical phase even when switching direction or pausing.
      const period = reversing ? -24 : typing ? mixPeriod(rate) : 90;
      this.angularSpeed = approach(this.angularSpeed, 2 * Math.PI / period, dt, .28);
      this.angle += this.angularSpeed * dt;

      if (level < 2) {
        this.seed = Math.max(0, this.seed - dt / 3.2);
        this.supply = 0;
      } else if (!reversing && (delivered > 0 || this.seed > 0)) {
        this.seed = Math.min(1, this.seed + dt / 6.4);
      }

      if (shrinking) {
        const shrink = Math.min(this.size, Math.max(this.size - limit, this.retreat), dt * .24);
        this.size -= shrink;
        this.retreat = Math.max(0, this.retreat - shrink);
        this.supply = 0;
      } else if (this.seed === 1 && !reversing) {
        // Short pauses between keystrokes may keep a little incoming vapour.
        this.supply = Math.min(.075, limit - this.size, this.supply + delivered);
        if (typing) {
          const speed = .021 + .027 * smooth(this.size / .12);
          const growth = Math.min(this.supply, dt * speed);
          this.size += growth;
          this.supply -= growth;
        }
      }
      if (limit < FLASH_SIZE) this.sinceFlash = null;
      else if (this.sinceFlash !== null) this.sinceFlash += dt;
      const color = level >= 3 && this.size >= .60 && this.sinceFlash >= 3;
      this.sunny = approach(this.sunny, Number(color), dt, color ? 2.6 : 1.15);
    }

    get readyToFlash() {
      return this.size >= FLASH_SIZE && this.seed === 1;
    }

    get readyToFly() {
      return this.size >= .84 && this.sunny >= .85 && this.sinceFlash >= 7;
    }
  }

  function creaturePose(kind, progress, opacity) {
    const dragon = kind === 'dragon';
    const kun = kind === 'koi';
    const direction = ['dragon', 'koi', 'qilin'].includes(kind) ? 1 : -1;
    const travel = .75 * progress + .25 * smooth(progress);
    const distance = dragon ? .68 : kun ? 1.03 : .94;
    const x = .5 + direction * (travel - .5) * distance;
    const reveal = smooth(progress / .33) * smooth((1 - progress) / .26) * opacity;
    const arch = Math.sin(progress * Math.PI);
    return {
      x, direction, visible: reveal,
      opening: smooth(progress / .29) * smooth((1 - progress) / .32) * opacity,
      arc: dragon ? .17 - .22 * arch + .11 * smooth((progress - .58) / .34)
        : kun ? .16 - .21 * arch - .08 * Math.sin(progress * Math.PI * 2)
          : .10 - .14 * arch + .035 * Math.sin(progress * Math.PI * 2),
      bank: kun ? -.12 * Math.cos(progress * Math.PI * 2) * arch : 0,
      scale: .90 + .10 * arch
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

  const api = { NAMES, CREATURES, PREVIEW_LIMITS, Vortex, FLASH_SIZE, sizeLimit, creaturePose, flightMilestones, parseSettings, validThresholds, stageFor, editEffect, WeatherPace, clamp, smooth, approach };
  if (typeof module !== 'undefined') module.exports = api;
  else root.BambooWeatherModel = api;
})(globalThis);
