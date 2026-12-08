(() => {
  'use strict';
  const { clamp, smooth, creaturePose, CREATURE_AREA_SCALE } = window.BambooWeatherModel;
  const { buildCloud } = window.BambooCloudVolume;
  const SPRITES = 6;
  const TAU = Math.PI * 2;
  const mix = (a, b, t) => a + (b - a) * t;
  const wave = (time, speed, phase) => Math.sin(time * speed + phase);
  const fraction = x => x - Math.floor(x);

  function random(seed) {
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function surface(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  function field(seed) {
    const grid = Float32Array.from({ length: 64 * 64 }, random(seed));
    function sample(x, y) {
      const a = Math.floor(x), b = Math.floor(y);
      const u = smooth(x - a), v = smooth(y - b);
      const get = (col, row) => grid[(row & 63) * 64 + (col & 63)];
      return mix(mix(get(a, b), get(a + 1, b), u), mix(get(a, b + 1), get(a + 1, b + 1), u), v);
    }
    return (x, y) => .49 * sample(x, y) + .26 * sample(x * 2, y * 2)
      + .15 * sample(x * 4, y * 4) + .10 * sample(x * 8, y * 8);
  }

  // A tall, translucent breath of mist. Unlike the cloud sprites it has no body and never casts shadow.
  function mistTexture() {
    const size = 256;
    const canvas = surface(size, size);
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(size, size);
    const noise = field(318), streaks = field(921);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size * 2 - 1, v = y / size * 2 - 1;
        const d = Math.hypot(u, v);
        const body = noise(u * 4.2 + 3, v * 1.5 + 1);
        const fiber = streaks(u * 13 + 9, v * 2.6 + 4);
        const i = (y * size + x) * 4;
        image.data[i] = 208;
        image.data[i + 1] = 230;
        image.data[i + 2] = 228;
        image.data[i + 3] = 235 * smooth((1 - d) * 1.45) * smooth((body * .58 + fiber * .42 - .36) * 2.8);
      }
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
  }

  function foregroundBamboo(image, mask) {
    const canvas = surface(mask.naturalWidth, mask.naturalHeight);
    const ctx = canvas.getContext('2d');
    const { width, height } = canvas;
    ctx.drawImage(image, 0, 0, width, height);
    ctx.fillStyle = 'rgba(6, 23, 22, .30)';
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(mask, 0, 0);
    return canvas;
  }

  function curve(start, first, second, end, t) {
    const remaining = 1 - t;
    return start * remaining ** 3 + 3 * first * t * remaining ** 2
      + 3 * second * remaining * t ** 2 + end * t ** 3;
  }

  function glow(ctx, x, y, radius, color, squeeze) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, squeeze);
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, '#0000');
    ctx.fillStyle = gradient;
    ctx.fillRect(-radius, -radius, 2 * radius, 2 * radius);
    ctx.restore();
  }

  // Build the lightning path only once. A widening, branching channel stays fixed as its light fades.
  function makeBolt(seed, side, width, height, top) {
    const rng = random(seed);
    const x = width * mix(.18, .82, side);
    const end = x + width * (.13 - side * .26);
    const depth = height * mix(.70, .91, rng());
    const segments = 13;
    const nodes = Array.from({ length: segments + 1 }, (_, i) => {
      const u = i / segments;
      return [mix(x, end, u) + (i === 0 ? 0 : (rng() - .5) * height * .27),
        top - 5 + depth * u + rng() * height * .045];
    });
    const trace = points => {
      const path = new Path2D();
      path.moveTo(...points[0]);
      for (const point of points.slice(1)) path.lineTo(...point);
      return path;
    };
    const branches = [3, 5, 7, 9, 10].map((start, i) => {
      const [sx, sy] = nodes[start];
      const step = Math.min((width * .09) * mix(.55, 1.27, rng()), height * .95);
      const sign = i % 2 ? 1 : -1;
      const points = [[sx, sy]];
      for (let j = 1; j < 7; j++) {
        points.push([sx + sign * step * j / 6 + (rng() - .5) * step * .37,
          Math.min(top + height, sy + step * j / 10 + rng() * height * .055)]);
      }
      return [trace(points), mix(.35, .83, rng())];
    });
    return { main: trace(nodes), branches, x };
  }

  const rainPlanes = [
    { speed: 260, width: .54, length: 16, opacity: .20 },
    { speed: 460, width: .65, length: 24, opacity: .26 },
    { speed: 660, width: .78, length: 32, opacity: .30 }
  ];

  const creatureArt = {
    dragon: {file: 'giant-dragon.webp', referenceAspect: 342 / 1024, focus: [.16, .42], glide: .042},
    phoenix: {file: 'giant-phoenix.webp', referenceAspect: .5, focus: [.23, .32], glide: .060},
    koi: {file: 'giant-koi.webp', referenceAspect: .5, focus: [.15, .51], glide: .033}
  };

  // The last part of each rising plume's path feeds the rotating cloud overhead.
  const streamArrival = progress => smooth((progress - .72) / .26);

  class Scene {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.editor = document.querySelector('.editor');
      this.main = document.querySelector('.main');
      this.particles = [];
      this.rng = random(81462);
      this.spawn = 0;
      this.quality = 1;
      this.assets = {};
      const spriteFiles = Object.fromEntries(Object.entries(creatureArt).map(([kind, { file }]) => [kind, file]));
      spriteFiles.forest = 'forest-clear.webp';
      spriteFiles.canopy = 'bamboo-canopy.webp';
      for (const [key, filename] of Object.entries(spriteFiles)) {
        const image = new Image();
        image.addEventListener('load', () => {
          this.assets[key] = image;
          if (this.assets.forest && this.assets.canopy && !this.bamboo) {
            this.bamboo = foregroundBamboo(this.assets.forest, this.assets.canopy);
            window.dispatchEvent(new Event('resize'));
          }
        }, { once: true });
        image.src = 'assets/' + filename;
      }
      this.sprites = [];
      this.flash = 0;
      const wind = random(73691);
      // Rising mist columns: each one lifts from the rain, bends toward the sky band and feeds the cloud overhead.
      this.streams = Array.from({ length: 14 }, (_, i) => ({
        near: i % 3 === 0,
        lane: fraction(i * .618 + .07),
        duration: mix(6.5, 9.5, wind()),
        delay: i < 5 ? i * .5 : mix(2.5, 9, wind()),
        phase: wind() * TAU,
        span: mix(.055, .105, wind()),
        density: mix(.45, .9, wind())
      }));
      this.streamDensity = this.streams.reduce((total, stream) => total + stream.density, 0);
    }

    clear() {
      this.particles.length = 0;
      this.spawn = 0;
      if (this.ctx && this.w) this.ctx.clearRect(0, 0, this.w, this.h);
    }

    measure() {
      const w = innerWidth, h = innerHeight;
      const scale = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(1450000 / (w * h)));
      const width = Math.round(w * scale), height = Math.round(h * scale);
      if (this.canvas.width !== width || this.canvas.height !== height) {
        this.canvas.width = width;
        this.canvas.height = height;
      }
      this.ctx.setTransform(width / w, 0, 0, height / h, 0, 0);
      this.w = w;
      this.h = h;
      const editor = this.editor.getBoundingClientRect();
      this.top = this.main.getBoundingClientRect().top;
      this.frameLeft = editor.left;
      this.frameRight = editor.right;
      this.sky = Math.max(48, editor.top - this.top);
    }

    weather(ctx, { strength, direction, dt, time }) {
      const { w, h, rng, particles, top } = this;
      const target = Math.sqrt(strength);
      const wind = .095 + strength * .11 + .047 * wave(time, .61, 1.7) + .025 * wave(time, 1.7, 0);
      const fall = direction * (.56 + .44 * Math.abs(direction));
      const spawnRate = (57 + 265 * strength ** 1.23) * clamp(w / 1010, .51, 1.38) * this.quality;
      this.spawn += strength > .003 ? dt * spawnRate : 0;
      for (; this.spawn >= 1 && particles.length < 310 * this.quality; this.spawn--) {
        const selector = rng();
        const plane = rainPlanes[selector < .58 ? 0 : selector < .91 ? 1 : 2];
        const entry = rng();
        const startAtSide = entry < .10;
        // Far rain can already be falling in the clearing when writing starts.
        const scattered = plane === rainPlanes[0] && entry >= .10 && entry < .56;
        particles.push({
          x: startAtSide ? (direction >= 0 ? -18 : w + 18) : mix(-w * .12, w * 1.10, rng()),
          y: startAtSide || scattered ? mix(top, h, rng()) : direction < 0 ? h + rng() * 55 : top - rng() * 74,
          rate: mix(.67, 1.38, rng()),
          shade: mix(.55, 1.03, rng()),
          plane
        });
      }
      this.spawn = Math.min(this.spawn, 3);
      const centerY = top + this.sky + (h - top - this.sky) * .40;
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i], plane = p.plane;
        const speed = plane.speed * p.rate * mix(.76, 1.19, target);
        p.y += dt * speed * fall;
        p.x += dt * speed * (wind * fall + .025 * wave(time, 1.15, p.rate * 9));
        if (p.y > h + 82 || p.y < top - 110 || p.x < -w * .22 || p.x > w * 1.26 || strength < .003) {
          particles.splice(i, 1);
          continue;
        }

        // Sparse, nearly transparent far rain still crosses the whole view.
        // Near rain gains contrast toward all edges with no editor-shaped cutoff.
        const open = smooth(clamp(Math.hypot((p.x - w * .54) / (w * .49), (p.y - centerY) / (h * .56))));
        const emphasis = mix(plane === rainPlanes[2] ? .23 : .42, 1, open);
        const length = plane.length * p.rate * mix(.64, 1.31, target) * mix(.48, 1, Math.abs(fall));
        const dy = Math.sign(fall) * length;
        const dx = dy * wind;
        const opacity = plane.opacity * p.shade * target * emphasis;
        ctx.strokeStyle = 'rgba(199, 229, 234, ' + opacity + ')';
        ctx.lineWidth = plane.width;
        ctx.beginPath();
        ctx.moveTo(p.x - dx, p.y - dy);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
    }

    cloudTextures() {
      // Volumetric sprites cost about 80 ms each, so build at most one per frame.
      if (this.sprites.length < SPRITES) {
        const i = this.sprites.length;
        this.sprites.push(buildCloud({
          seed: 9176 + i * 613, lobes: 9 + i * 2 % 5, hueOffset: i * .37, raggedness: .11 + i % 3 * .025
        }));
      }
    }

    // Draw one volumetric cloud. `span` is its width; haze blends toward the distant bank tint.
    puff(ctx, x, y, span, opacity, { colorMix = 0, haze = 0, tilt = 0, morph = 0, flip = false, stretch = 1 } = {}) {
      if (opacity <= .003 || !this.sprites.length) return;
      const sprite = this.sprites[Math.round(clamp(morph) * (this.sprites.length - 1))];
      const height = span * sprite.height / sprite.width * stretch;
      const box = [-span / 2, -height / 2, span, height];
      let flash = 0;
      if (this.flash) {
        flash = this.flash.amount * (1 - smooth((Math.abs(x - this.flash.x) - this.w * .15) / (this.w * .55)));
      }
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(tilt);
      if (flip) ctx.scale(-1, 1);
      if (haze < .99) {
        ctx.globalAlpha = opacity * (1 - haze);
        ctx.drawImage(sprite.white, ...box);
      }
      if (haze > .003) {
        ctx.globalAlpha = opacity * haze;
        ctx.drawImage(sprite.haze, ...box);
      }
      if (colorMix > .003) {
        ctx.globalAlpha = opacity * colorMix * .92;
        ctx.drawImage(sprite.colored, ...box);
      }
      if (flash > .003) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = opacity * flash * .6;
        ctx.drawImage(sprite.white, ...box);
      }
      ctx.restore();
    }

    gatheredCloud(age) {
      const delivered = this.streams.reduce((total, stream) =>
        total + stream.density * streamArrival((age - stream.delay) / stream.duration), 0);
      // Several overlapping plumes can fill the visible vortex. Later plumes replenish it.
      return clamp(delivered / (this.streamDensity * .53));
    }

    // Phase b: rain turns into mist that climbs from the ground. Near the top each column condenses.
    risingMist(ctx, { cloud, cloudAge, time }, foreground = false) {
      const { w, h, top, sky } = this;
      const center = (this.frameLeft + this.frameRight) / 2;
      const limit = this.quality < 1 ? 9 : this.streams.length;
      for (const stream of this.streams.slice(0, limit)) {
        if (stream.near !== foreground) continue;
        const age = cloudAge - stream.delay;
        if (age < 0) continue;
        const t = fraction(age / stream.duration);
        const fade = smooth(t / .22) * (1 - streamArrival(t));
        if (fade <= .003) continue;
        const rise = smooth(t);
        const sway = Math.sin(time * .8 + stream.phase);
        const x = mix(w * stream.lane, center + (stream.lane - .5) * w * .5, rise * .7) + sway * w * .028 * rise;
        const y = mix(h + sky * .5 + (stream.lane - .5) * h * .3, top + sky * .42, rise);
        const scale = foreground ? 1.3 : .9;
        const span = w * stream.span * mix(1, 1.9, rise) * scale;
        // Keep the reading area clear: mist thins over the paper and thickens inside the sky band.
        const readability = mix(.55, 1, smooth((top + sky * 1.5 - y) / (sky * 1.3)))
          * mix(.55, 1, smooth(Math.abs(x - center) / (w * .34)));
        const opacity = cloud * stream.density * fade * (foreground ? .66 : .50) * readability;
        const wisp = this.wisp ??= mistTexture();
        const column = span * 1.5;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(sway * .07);
        ctx.globalAlpha = opacity;
        // Two overlapping breaths form one column that is taller than it is wide.
        for (let k = 0; k < 2; k++) ctx.drawImage(wisp, -span / 2, k * column * .42 - column * .71, span, column);
        ctx.restore();
        const condense = smooth((t - .55) / .3) * (1 - smooth((t - .93) / .07));
        this.puff(ctx, x, y - sky * .06, span * 1.15 * mix(.6, 1, condense), opacity * 1.3 * condense, {
          morph: stream.lane, haze: .45, tilt: sway * .1, flip: stream.lane < .5
        });
      }
    }

    // Phase c: a hazy distant bank behind the whirl, so the sky band reads as one deep layer.
    cloudBank(ctx, { sunny, time }, coverage) {
      if (coverage < .004) return;
      const { w, sky, top } = this;
      const span = sky * 2.2;
      const spacing = span * .38;
      const count = Math.ceil(w / spacing) + 2;
      const drift = time * 6;
      const travel = count * spacing;
      for (let i = 0; i < count; i++) {
        const seed = i * .37 % 1;
        const phase = i * 2.37;
        const x = ((i * spacing + drift * .6 + travel * 10) % travel) - spacing * .5;
        const wobble = wave(time, .19, phase);
        const buildup = smooth(coverage * 1.3 - seed * .18);
        this.puff(ctx, x, top + sky * (.02 + .05 * wobble), span * mix(.9, 1.14, seed), buildup * .44, {
          morph: seed, haze: .72, flip: i % 2 === 0, tilt: .05 * Math.sin(phase),
          colorMix: sunny * .4, stretch: .92
        });
      }
    }

    creatureCloudBank(ctx, frame, coverage, near, pose) {
      const { w, top, sky } = this;
      const count = Math.max(3, Math.ceil(w / (sky * (near ? 1.16 : 1.02))) + 1);
      const spacing = w / (count - 1);
      const movement = near ? .22 : .13;
      const center = (this.frameLeft + this.frameRight) / 2;
      for (let i = 0; i < count; i++) {
        const phase = i * 2.37 + (near ? 2.2 : 0);
        const at = i / (count - 1);
        const wobble = wave(frame.time, movement, phase);
        const drift = wave(frame.time, movement * .62, phase + 1.7);
        const x = i * spacing + spacing * ((near ? -.16 : .10) + drift * .28);
        const depth = smooth(1 - Math.abs(x - center) / (w * .48));
        const buildup = smooth(coverage * 1.36 - (1 - Math.abs(2 * at - 1)) * .24);
        const y = top + sky * (near ? .24 + .08 * wobble + depth * frame.size * .11 : .08 + .07 * wobble);
        const height = sky * ((near ? .89 : .84) + .20 * Math.sin(phase) + frame.size * depth * .19);
        const span = Math.max(spacing * 1.66, height * (near ? 1.78 : 1.98));
        const distance = Math.abs(x / w - pose.x);
        const gap = pose.opening * (1 - smooth(distance / (w < 760 ? .32 : .18)));
        const localCloud = pose.visible * (1 - smooth((distance - .14) / .29));
        const opacity = buildup * (near ? .57 : .70) * localCloud * (1 - gap * (near ? .66 : .23));
        this.puff(ctx, x, y, span, opacity, {
          morph: .055 + (near ? .12 : .19) * (.5 + .5 * wobble),
          tilt: .10 * drift + (near ? .055 : -.065) * Math.sin(phase),
          colorMix: frame.sunny * (near ? .28 : .42),
          flip: i % 2 === 0
        });
      }
    }

    drawBamboo(ctx, opacity) {
      if (!this.bamboo) return;
      const { w, h, bamboo } = this;
      const scale = Math.max(w / bamboo.width, h / bamboo.height);
      ctx.save();
      ctx.globalAlpha = opacity;
      // Match the fixed wallpaper's right-centered cover fit.
      ctx.drawImage(bamboo, w - bamboo.width * scale, (h - bamboo.height * scale) / 2,
        bamboo.width * scale, bamboo.height * scale);
      ctx.restore();
    }

    // Phases c and d: the cloud overhead swirls as one body, grows, and later takes on rainbow light.
    // Lobes orbit a flattened ellipse, so the whole layer is seen to turn like a disc tilted toward the viewer.
    vortex(ctx, { sunny, size, cloudAge, time, gathered }, density) {
      if (density < .006 || !this.sprites.length) return;
      const { w, sky, top } = this;
      const centerX = (this.frameLeft + this.frameRight) / 2;
      const centerY = top + sky * .08;
      const growth = .62 * smooth((cloudAge - 6) / 45) + size * .38;
      const spread = mix(.6, 1, Math.sqrt(gathered));
      const radiusX = Math.min(w * .52, sky * 3.6) * mix(.5, 1, growth) * spread;
      const radiusY = radiusX * .16;
      const turn = time * .5;
      glow(ctx, centerX, centerY, radiusX * 1.1,
        'rgba(224, 239, 255, ' + density * .18 + ')', radiusY * 3.2 / (radiusX * 1.1));

      const lobes = [];
      for (let i = 0; i < 12; i++) {
        const angle = turn + i * TAU / 12;
        lobes.push({ angle, depth: Math.sin(angle), core: false, index: i });
      }
      for (let i = 0; i < 4; i++) {
        const angle = turn * 1.25 + i * TAU / 4 + .6;
        lobes.push({ angle, depth: Math.sin(angle), core: true, index: i + 12 });
      }
      lobes.sort((a, b) => a.depth - b.depth);
      for (const lobe of lobes) {
        const reach = lobe.core ? radiusX * .34 : radiusX;
        const x = centerX + Math.cos(lobe.angle) * reach;
        const y = centerY + lobe.depth * radiusY * (lobe.core ? .5 : 1) + sky * .015 * wave(time, .7, lobe.index);
        const scale = (lobe.core ? 1.45 : .74) * (.78 + .26 * lobe.depth);
        const opacity = density * (lobe.core ? .84 : .56 + .36 * lobe.depth);
        this.puff(ctx, x, y, radiusX * scale, opacity, {
          morph: fraction(lobe.index * .27 + turn * .02), haze: lobe.core ? 0 : .30 * (1 - lobe.depth) * .5,
          tilt: .22 * Math.cos(lobe.angle) * (lobe.core ? .5 : 1), flip: lobe.index % 2 === 0,
          colorMix: sunny * (lobe.core ? .95 : .7 + .3 * lobe.depth), stretch: lobe.core ? 1.02 : .82
        });
      }
    }

    lightning(ctx, strike, time, cloud) {
      if (!strike) return;
      const elapsed = time - strike.start;
      const peak = Math.exp(-elapsed * 5.8);
      const halo = Math.exp(-elapsed * 2.8);
      const { w, top, sky } = this;
      const key = [w, top, sky].join(':');
      if (strike.key !== key) {
        strike.key = key;
        strike.bolt = makeBolt(strike.seed, strike.side, w, sky * 1.07, top);
      }
      const { main, branches, x } = strike.bolt;
      ctx.save();
      glow(ctx, x, top + sky * .40, Math.min(w * .53, 740),
        'rgba(171, 195, 255, ' + halo * .48 * cloud + ')', Math.max(.30, sky / 400));
      ctx.globalCompositeOperation = 'screen';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowColor = '#8cb4ff';
      ctx.shadowBlur = 16;
      ctx.lineWidth = w < 720 ? 6 : 9;
      ctx.strokeStyle = 'rgba(109, 152, 255, ' + peak * .66 + ')';
      ctx.stroke(main);
      ctx.shadowBlur = 7;
      ctx.lineWidth = w < 720 ? 2.2 : 3;
      ctx.strokeStyle = 'rgba(242, 247, 255, ' + (peak * .7 + halo * .28) + ')';
      ctx.stroke(main);
      for (const [branch, width] of branches) {
        ctx.lineWidth = width * 2;
        ctx.strokeStyle = 'rgba(195, 216, 255, ' + (peak * .59 + halo * .21) + ')';
        ctx.stroke(branch);
      }
      ctx.restore();
    }

    creatureClouds(pose, time) {
      const { w, sky } = this;
      const intervals = Math.max(3, Math.ceil(w / (sky * 1.18)));
      const spacing = w / intervals;
      return Array.from({ length: intervals + 1 }, (_, i) => {
        const phase = i * 2.43;
        const x = spacing * i + spacing * .14 * wave(time, .41, phase);
        const distance = Math.abs(x / w - pose.x);
        const cover = 1 - smooth((distance - .24) / .31);
        return {
          x, y: sky * (.58 + .12 * wave(time, .48, phase)),
          span: Math.max(spacing * 2.3, sky * 1.95),
          height: sky * (.53 + .13 * wave(time, .53, phase - .8)),
          opacity: pose.visible * cover * .66,
          morph: .10 + .20 * (.5 + .5 * wave(time, .43, phase)),
          flip: i % 2 === 0
        };
      });
    }

    foregroundCreatureClouds(ctx, clouds, sunny) {
      for (const [index, cloud] of clouds.entries()) {
        const { x, y, span, opacity, morph, flip } = cloud;
        this.puff(ctx, x, this.top + y, span, opacity, { morph, flip, colorMix: sunny * .22 });
      }
    }

    creature(ctx, flight, pose, time, clouds) {
      if (!pose?.visible) return;
      const image = this.assets[flight.kind];
      if (!image) return;
      const { w, top, sky, frameLeft, frameRight } = this;
      const { referenceAspect, focus, glide } = creatureArt[flight.kind];
      const baseWidth = Math.min(360, (frameRight - frameLeft) * .64, sky * .78 / referenceAspect);
      const aspect = image.naturalHeight / image.naturalWidth;
      // Match fifty times the previous projected area even when a new sprite has a different aspect ratio.
      const span = baseWidth * Math.sqrt(CREATURE_AREA_SCALE * referenceAspect / aspect);
      const height = span * aspect;
      const x = w * pose.x;
      const y = sky * (.43 + .066 * wave(time, .53, 1.5) + .09 * (flight.progress - .5));
      const rows = Math.ceil(sky * 1.50);
      if (this.peekLayer?.width !== w || this.peekLayer.height !== rows) this.peekLayer = surface(w, rows);
      const layer = this.peekLayer.getContext('2d');
      layer.clearRect(0, 0, w, rows);

      layer.save();
      layer.translate(x, y);
      layer.scale(-pose.direction, 1);
      layer.rotate(glide * wave(time, .79, .3));
      layer.globalAlpha = pose.visible * .79;
      layer.drawImage(image, -span * focus[0], -height * focus[1], span, height);
      layer.restore();

      const distanceFade = layer.createLinearGradient(x - w * .60, 0, x + w * .60, 0);
      distanceFade.addColorStop(0, 'rgba(0,0,0,.13)');
      distanceFade.addColorStop(.42, '#000');
      distanceFade.addColorStop(.58, '#000');
      distanceFade.addColorStop(1, 'rgba(0,0,0,.13)');
      layer.save();
      layer.globalCompositeOperation = 'destination-in';
      layer.fillStyle = distanceFade;
      layer.fillRect(0, 0, w, rows);
      layer.globalCompositeOperation = 'destination-out';
      const cloudBase = new Path2D();
      const first = clouds[0];
      cloudBase.moveTo(0, rows);
      cloudBase.lineTo(0, first.y + first.height * .09);
      for (const [index, cloud] of clouds.entries()) {
        const { x, y, span, height, morph, flip } = cloud;
        this.puff(layer, x, y, span, 1, { morph, flip });
        const next = clouds[index + 1];
        if (next) cloudBase.quadraticCurveTo(x, y + height * .09,
          (x + next.x) / 2, (y + next.y) / 2 + (height + next.height) * .06);
        else cloudBase.quadraticCurveTo(x, y + height * .09, w, y + height * .09);
      }
      // Continue the dense cloud cores below their visible rims so the creature stays behind the bank.
      cloudBase.lineTo(w, rows);
      cloudBase.closePath();
      layer.fillStyle = '#000';
      layer.fill(cloudBase);
      layer.restore();
      ctx.drawImage(this.peekLayer, 0, top);
    }

    draw(frame) {
      if (!this.ctx) return;
      this.measure();
      const { ctx, w, h, top } = this;
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, top, w, h - top);
      ctx.clip();
      // A stroke lights the nearby clouds from its own side of the sky.
      this.flash = frame.strike ? {
        amount: Math.exp(-(frame.time - frame.strike.start) * 4.2), x: w * mix(.18, .82, frame.strike.side)
      } : 0;
      if (frame.cloud >= .006) {
        this.cloudTextures();
        this.risingMist(ctx, frame);
        const coverage = frame.cloud * frame.gathered;
        this.cloudBank(ctx, frame, coverage);
        this.vortex(ctx, frame, coverage);
        const flight = frame.flight;
        const pose = flight && creaturePose(flight.kind, flight.progress, flight.opacity);
        const visible = pose?.visible ?? 0;
        if (visible > .003) {
          this.creatureCloudBank(ctx, frame, coverage, false, pose);
          const clouds = this.creatureClouds(pose, frame.time);
          this.creature(ctx, flight, pose, frame.time, clouds);
          this.creatureCloudBank(ctx, frame, coverage, true, pose);
          this.foregroundCreatureClouds(ctx, clouds, frame.sunny);
        }
        this.risingMist(ctx, frame, true);
        this.drawBamboo(ctx, Math.max(coverage, frame.cloud * .65) * (w < 760 ? .83 : 1));
      }
      this.lightning(ctx, frame.strike, frame.time, frame.cloud);
      if (!frame.still) this.weather(ctx, frame);
      ctx.restore();
    }
  }

  window.BambooScene = Scene;
})();
