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
      const { strength, direction, flight } = frame;
      const falling = Math.max(0, direction);
      const rising = Math.max(0, -direction);
      const recorded = this.recordedRain;
      const fallback = !recorded && !this.loadingRain ? 1 : 0;
      if (recorded) {
        const intensity = strength ** .70;
        target(recorded.gain.gain, .36 + intensity * (falling * 1.14 + rising * .32), .20);
        target(recorded.filter.frequency, 3400 + strength * (6100 - rising * 1400), .24);
      }
      target(this.rain.gain.gain, fallback * (.12 + strength ** .85 * falling * .49));
      target(this.rain.filter.frequency, 610 + strength * 1840);
      target(this.patter.gain.gain, fallback * strength ** 1.6 * falling * .24);
      target(this.reverse.gain.gain, fallback * strength * rising * .34);
      target(this.reverse.filter.frequency, 310 + strength * 550);
      const pose = flight && creaturePose(flight.kind, flight.progress, flight.opacity);
      const distance = pose?.visible ?? 0;
      target(this.beastGain.gain, settings.creatures ? distance ** .82 * .72 : 0, .08);
      if (this.pan && pose) target(this.pan.pan, (pose.x - .5) * 1.65, .09);
      target(this.air.filter.frequency, (flight?.kind === 'phoenix' ? 1250 : 600) + distance * 570);
      target(this.air.gain.gain, flight?.kind === 'phoenix'
        ? .1 + .33 * (.5 + .5 * Math.sin(flight.progress * 54)) ** 4 : .30);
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
        case 'dragon':
          if (!settings.creatures) return false;
          this.rumble(this.beastGain, 690, 2.9, .46);
          this.tone(this.beastGain, [89, 49, 2.7, .34, 'sawtooth', .02, 1.55]);
          this.tone(this.beastGain, [137, 79, 2.24, .25, 'triangle', .10, 1.39]);
          this.tone(this.beastGain, [58, 37, 2.05, .12, 'sine', .78, 1.11]);
          break;
        case 'phoenix':
          if (!settings.creatures) return false;
          this.tone(this.beastGain, [590, 620, 1.45, .36, 'sine', 0, 2.03]);
          this.tone(this.beastGain, [916, 545, 1.07, .17, 'triangle', .36, 1.25]);
          this.tone(this.beastGain, [1380, 768, .87, .11, 'sine', .54, 1.16]);
          break;
        case 'koi':
          if (!settings.creatures) return false;
          this.rumble(this.beastGain, 470, 3.4, .26);
          this.rumble(this.beastGain, 1150, 1.4, .12, false, .54);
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
