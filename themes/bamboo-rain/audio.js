(() => {
  'use strict';
  const { creaturePose } = window.BambooWeatherModel;

  class AtmosphereAudio {
    unlock(settings) {
      if (!settings.sound || document.hidden) return Promise.resolve(false);
      if (!this.ctx) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return Promise.resolve(false);
        try {
          this.ctx = new AudioContext();
          this.init();
        } catch {
          this.ctx?.close().catch(() => {});
          this.ctx = null;
          return Promise.resolve(false);
        }
      }
      const context = this.ctx;
      if (context.state === 'running') return Promise.resolve(true);
      return context.resume().then(() => context.state === 'running', () => false);
    }

    init() {
      const { ctx } = this;
      this.master = ctx.createGain();
      this.master.gain.value = 0;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -18;
      limiter.ratio.value = 5;
      this.master.connect(limiter).connect(ctx.destination);
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
      const samples = this.noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

      this.rain = this.loop('lowpass', 1250, this.master);
      this.patter = this.loop('bandpass', 2900, this.master);
      this.reverse = this.loop('bandpass', 460, this.master);
      this.events = ctx.createGain();
      this.events.connect(this.master);
      this.thunderPan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
      this.thunderPan?.connect(this.events);
      this.beastGain = ctx.createGain();
      this.beastGain.gain.value = 0;
      this.pan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
      if (this.pan) this.beastGain.connect(this.pan).connect(this.master);
      else this.beastGain.connect(this.master);
      this.air = this.loop('bandpass', 740, this.beastGain);
      this.air.gain.gain.value = .28;
      this.transients = new Set();
      this.loadRain(ctx);
      this.thunderReady = this.decodeRecording(ctx, window.BambooThunderRecording).then(buffer => {
        if (this.ctx === ctx) this.recordedThunder = buffer;
      }).catch(() => {});
    }

    decodeRecording(ctx, recording) {
      const bytes = Uint8Array.from(atob(recording || ''), char => char.charCodeAt(0));
      return ctx.decodeAudioData(bytes.buffer);
    }

    async loadRain(ctx) {
      this.loadingRain = Boolean(window.BambooRainRecording);
      if (!this.loadingRain) return;
      try {
        const buffer = await this.decodeRecording(ctx, window.BambooRainRecording);
        if (this.ctx === ctx && ctx.state !== 'closed') {
          this.recordedRain = this.loop('lowpass', 10500, this.master, buffer);
          if (this.mix) this.update(...this.mix);
        }
      } catch {
        // Keep the synthesized rain available when decoding is unavailable.
      } finally {
        if (this.ctx === ctx) {
          this.loadingRain = false;
          if (!this.recordedRain && this.mix) this.update(...this.mix);
        }
      }
    }

    loop(type, frequency, output, buffer = this.noise) {
      const { ctx } = this;
      const source = ctx.createBufferSource();
      const filter = ctx.createBiquadFilter(), gain = ctx.createGain();
      source.buffer = buffer;
      source.loop = true;
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = .58;
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(output);
      source.start();
      return { filter, gain };
    }

    update(settings, frame) {
      if (!this.ctx) return;
      this.mix = [settings, frame];
      const t = this.ctx.currentTime;
      const target = (parameter, value, duration = .13) => parameter.setTargetAtTime(value, t, duration);
      const level = settings.sound && !document.hidden ? settings.volume / 100 : 0;
      target(this.master.gain, level, .045);
      const { direction, flight } = frame;
      // Use the same cutoff as the visible rain. The gain envelope fades the
      // loops in and out without leaving an audible rain bed between showers.
      const strength = frame.strength > .003 ? frame.strength : 0;
      const falling = Math.max(0, direction);
      const rising = Math.max(0, -direction);
      const recorded = this.recordedRain;
      const fallback = !recorded && !this.loadingRain ? 1 : 0;
      if (recorded) {
        const intensity = strength ** .70;
        target(recorded.gain.gain, intensity * (.36 + falling * 1.14 + rising * .32), .20);
        target(recorded.filter.frequency, 3400 + strength * (6100 - rising * 1400), .24);
      }
      target(this.rain.gain.gain, fallback * strength ** .85 * (.12 + falling * .49));
      target(this.rain.filter.frequency, 610 + strength * 1840);
      target(this.patter.gain.gain, fallback * strength ** 1.6 * falling * .24);
      target(this.reverse.gain.gain, fallback * strength * rising * .34);
      target(this.reverse.filter.frequency, 310 + strength * 550);
      const pose = flight && creaturePose(flight.kind, flight.progress, flight.opacity);
      const distance = pose?.visible ?? 0;
      target(this.beastGain.gain, settings.creatures ? distance ** .82 * .72 : 0, .08);
      if (this.pan && pose) target(this.pan.pan, (pose.x - .5) * 1.65, .09);
      const winged = flight?.kind === 'phoenix' || flight?.kind === 'crane';
      const windHz = winged ? 1250 : flight?.kind === 'koi' ? 330 : 610;
      target(this.air.filter.frequency, windHz + distance * 480);
      target(this.air.gain.gain, winged
        ? .08 + .23 * (.5 + .5 * Math.sin(flight.progress * 54)) ** 4 : .17);
    }

    track(source) {
      this.transients.add(source);
      source.addEventListener('ended', () => this.transients.delete(source), { once: true });
    }

    tone(output, spec) {
      const { ctx } = this;
      const [frequency, endHz, duration, volume, type = 'sine', delay = 0, bend = 1] = spec;
      const t = ctx.currentTime + delay;
      const oscillator = ctx.createOscillator(), gain = ctx.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, t);
      oscillator.frequency.exponentialRampToValueAtTime(frequency * bend, t + duration * .36);
      oscillator.frequency.exponentialRampToValueAtTime(endHz, t + duration);
      gain.gain.setValueAtTime(.0001, t);
      gain.gain.exponentialRampToValueAtTime(volume, t + duration * .23);
      gain.gain.exponentialRampToValueAtTime(.0001, t + duration);
      oscillator.connect(gain).connect(output);
      this.track(oscillator);
      oscillator.start(t);
      oscillator.stop(t + duration + .03);
    }

    rumble(output, frequency, duration, volume, sharp = false, delay = 0) {
      const { ctx } = this;
      const t = ctx.currentTime + delay;
      const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
      source.buffer = this.noise;
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(frequency, t);
      filter.frequency.exponentialRampToValueAtTime(frequency * .29, t + duration);
      gain.gain.setValueAtTime(.0001, t);
      gain.gain.exponentialRampToValueAtTime(volume, t + (sharp ? .035 : duration * .22));
      gain.gain.exponentialRampToValueAtTime(.0001, t + duration);
      source.connect(filter).connect(gain).connect(output);
      this.track(source);
      source.start(t);
      source.stop(t + duration);
    }

    thunderLayer(output, spec, start) {
      const [cutoff, level, delay, attack, hold, decay] = spec;
      const { ctx } = this;
      const t = start + delay;
      const source = ctx.createBufferSource();
      const lowpass = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      source.buffer = this.noise;
      source.loop = true;
      lowpass.type = 'lowpass';
      lowpass.frequency.setValueAtTime(cutoff, t);
      lowpass.frequency.exponentialRampToValueAtTime(cutoff * .30, t + attack + hold + decay);
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(level, t + attack);
      gain.gain.setValueAtTime(level, t + attack + hold);
      gain.gain.setTargetAtTime(0, t + attack + hold, decay / 4);
      source.connect(lowpass).connect(gain).connect(output);
      this.track(source);
      source.start(t, Math.random() * 3);
      source.stop(t + attack + hold + decay * 1.4);
    }

    cue(kind, settings, position = .5, near = true) {
      if (this.ctx?.state !== 'running' || !settings.sound || document.hidden || settings.volume === 0) return false;
      switch (kind) {
        case 'thunder': {
          const output = this.thunderPan || this.events;
          const start = this.ctx.currentTime;
          this.master.gain.setTargetAtTime(settings.volume / 100, start, .012);
          if (this.thunderPan) {
            this.thunderPan.pan.cancelScheduledValues(start);
            this.thunderPan.pan.setValueAtTime((position - .5) * 1.15, start);
            this.thunderPan.pan.linearRampToValueAtTime(0, start + 3.2);
          }
          if (this.recordedThunder) {
            const source = this.ctx.createBufferSource();
            const distance = this.ctx.createBiquadFilter();
            const gain = this.ctx.createGain();
            source.buffer = this.recordedThunder;
            distance.type = 'lowpass';
            distance.frequency.value = near ? 5200 : 850;
            gain.gain.value = near ? .94 : .68;
            source.connect(distance).connect(gain).connect(output);
            this.track(source);
            source.start(start);
            break;
          }
          const layers = near ? [
            [4500, .86, 0, .016, .06, .39],
            [1370, 1.04, .06, .09, .21, 2.25],
            [720, .77, .37, .16, .30, 2.55],
            [420, .55, .88, .27, .38, 2.9]
          ] : [
            [810, .71, 0, .22, .22, 1.8],
            [530, .81, .26, .35, .45, 2.6],
            [340, .68, .91, .40, .51, 3.05]
          ];
          for (const layer of layers) this.thunderLayer(output, layer, start);
          this.tone(output, near ? [112, 53, 2.4, .29, 'triangle', .09, .82]
            : [82, 47, 3.2, .34, 'triangle', .16, 1.10]);
          break;
        }
        default:
          return settings.creatures && this.creatureCall(kind, this.beastGain);
      }
      return true;
    }

    // Keep a sample independent of the moving flight's position and fade.
    audition(kind, settings) {
      if (!settings.sound || !settings.creatures || !settings.volume || this.ctx?.state !== 'running') return false;
      this.stopAudition();
      this.master.gain.setTargetAtTime(settings.volume / 100, this.ctx.currentTime, .012);
      this.sampleGain = this.ctx.createGain();
      this.sampleGain.gain.value = .72;
      this.sampleGain.connect(this.master);
      return this.creatureCall(kind, this.sampleGain);
    }

    stopAudition() {
      if (!this.sampleGain) return;
      const gain = this.sampleGain;
      gain.gain.setTargetAtTime(0, this.ctx.currentTime, .012);
      setTimeout(() => gain.disconnect(), 100);
      this.sampleGain = null;
    }

    // Pitch points are in seconds and Hz. The changing harmonics give each
    // breath a voiced onset, a sustained middle and a quiet tail.
    voice(output, points, volume, harmonics, vibrato = 0) {
      const { ctx } = this;
      const start = ctx.currentTime;
      const end = points[points.length - 1][0];
      for (const [i, weight] of harmonics.entries()) {
        const source = ctx.createOscillator();
        const gain = ctx.createGain();
        const first = points[0][0];
        const amplitude = volume * weight;
        source.frequency.setValueAtTime(points[0][1] * (i + 1), start + first);
        for (const [time, hz] of points.slice(1)) {
          source.frequency.exponentialRampToValueAtTime(hz * (i + 1), start + time);
        }
        if (vibrato) {
          const modulator = ctx.createOscillator();
          const depth = ctx.createGain();
          modulator.frequency.value = vibrato;
          depth.gain.value = 24;
          modulator.connect(depth).connect(source.detune);
          this.track(modulator);
          modulator.start(start + first);
          modulator.stop(start + end);
        }
        gain.gain.setValueAtTime(0, start + first);
        gain.gain.linearRampToValueAtTime(amplitude, start + first + (end - first) * .16);
        gain.gain.linearRampToValueAtTime(amplitude * .65, start + first + (end - first) * .55);
        gain.gain.exponentialRampToValueAtTime(.0001, start + end);
        source.connect(gain).connect(output);
        this.track(source);
        source.start(start + first);
        source.stop(start + end + .01);
      }
    }

    creatureCall(kind, output) {
      switch (kind) {
        case 'dragon':
          this.rumble(output, 790, 2.9, .53);
          this.voice(output, [[0, 73], [.38, 127], [.9, 102], [1.3, 109], [2.9, 42]],
            .31, [1, .66, .42, .24, .11], 11);
          this.tone(output, [61, 37, 2.2, .16, 'sine', .45, 1.16]);
          break;
        case 'phoenix':
          this.voice(output, [[0, 590], [.21, 985], [.53, 1200], [.8, 1090], [1.56, 645]],
            .23, [1, .23, .055], 6);
          this.tone(output, [990, 786, 1.26, .13, 'sine', .85, 1.30]);
          this.tone(output, [1568, 1318, 1.3, .055, 'sine', 1.14]);
          break;
        case 'koi':
          this.rumble(output, 410, 3.4, .35);
          this.voice(output, [[0, 96], [.8, 182], [1.6, 163], [2.15, 117], [3.4, 75]],
            .31, [1, .34, .10], 1.9);
          this.tone(output, [142, 77, 2.3, .13, 'sine', 1.05, 1.15]);
          break;
        case 'crane':
          this.voice(output, [[0, 664], [.12, 838], [.32, 735], [.78, 605]],
            .16, [1, .62, .25, .12], 9);
          this.voice(output, [[.63, 607], [.83, 746], [1.41, 676], [1.99, 471]],
            .14, [1, .60, .26, .10], 8);
          break;
        case 'qilin':
          // Bronze chimes with inharmonic overtones, followed by a low step.
          for (const [hz, weight] of [[329.6, .20], [492, .10], [821, .067], [1376, .029]]) {
            this.tone(output, [hz, hz * .992, 2.45, weight, 'sine']);
          }
          this.rumble(output, 630, 1.65, .25, true, .38);
          this.tone(output, [493.9, 491, 1.94, .11, 'sine', .72]);
          break;
        case 'horse':
          for (const delay of [0, .12, .29, .62, .74, .91, 1.24, 1.36, 1.53]) {
            this.rumble(output, 1320, .17, .50, true, delay);
            this.tone(output, [158, 71, .15, .22, 'triangle', delay, .7]);
          }
          this.voice(output, [[.31, 368], [.59, 765], [.86, 609], [1.16, 453], [2.16, 257]],
            .15, [1, .48, .23], 12);
          break;
        case 'deer':
          this.voice(output, [[0, 427], [.20, 575], [.52, 506], [1.19, 363]],
            .17, [1, .21, .08], 4.1);
          for (const [hz, delay] of [[1319, .36], [1976, .62], [1568, 1.09]]) {
            this.tone(output, [hz, hz * .997, 1.12, .055, 'sine', delay]);
          }
          break;
        default:
          return false;
      }
      return true;
    }

    pause() {
      this.stop();
      if (this.ctx?.state === 'running') this.ctx.suspend().catch(() => {});
    }

    resume(settings) {
      if (this.ctx && settings.sound && !document.hidden) this.unlock(settings);
    }

    stop() {
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const gains = [this.master, this.rain.gain, this.patter.gain, this.reverse.gain];
      if (this.recordedRain) gains.push(this.recordedRain.gain);
      for (const gain of gains) {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(0, now);
      }
      this.stopEvents();
    }

    stopEvents() {
      if (!this.ctx) return;
      this.stopAudition();
      const now = this.ctx.currentTime;
      this.beastGain.gain.cancelScheduledValues(now);
      this.beastGain.gain.setValueAtTime(0, now);
      for (const source of this.transients) {
        try { source.stop(); } catch {}
      }
      this.transients.clear();
    }
  }
  window.BambooAudio = AtmosphereAudio;
})();
