(() => {
  'use strict';
  const { clamp, smooth, creaturePose, CREATURE_AREA_SCALE } = window.BambooWeatherModel;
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

  function mistTexture() {
    const canvas = surface(390, 152);
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(canvas.width, canvas.height);
    const noise = field(318);
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        const u = x / canvas.width, v = y / canvas.height;
        const n = noise(u * 9, v * 3.5);
        const d = Math.hypot((u - .5) * 2, (v - .5) * 2.2);
        const light = clamp(.12 + n * .91 - v * .22);
        const i = (y * canvas.width + x) * 4;
        image.data[i] = mix(184, 255, light);
        image.data[i + 1] = mix(204, 255, light);
        image.data[i + 2] = mix(222, 255, light);
        image.data[i + 3] = 245 * smooth((1.10 - d) * 1.73) * smooth((n - .13) * 2.7);
      }
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
  }

  const cloudColors = ['#ff9bb3', '#ffbf93', '#ffe597', '#b0efbb', '#9deaf1', '#b0bdff', '#dfaaff'];

  function tintCloud(image, color, opacity, cached) {
    const width = Math.min(image.naturalWidth || image.width, 640);
    const height = Math.round(width * (image.naturalHeight || image.height) / (image.naturalWidth || image.width));
    const buffer = cached ?? surface(width, height);
    const ctx = buffer.getContext('2d');
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0, buffer.width, buffer.height);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.globalAlpha = opacity;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, buffer.width, buffer.height);
    return buffer;
  }

  function referenceCloud(image) {
    // The attachment also contains a faint white frame outside the cloud itself.
    const width = 517;
    const height = 320;
    const canvas = surface(width, height);
    canvas.getContext('2d').drawImage(image, 29, 12, width, height, 0, 0, width, height);
    return canvas;
  }

  function mistFrames(source) {
    const frameCount = 17;
    const strips = 36;
    const width = source.width, height = source.height;
    const pad = Math.ceil(height * .31);
    return Array.from({ length: frameCount }, (_, frameIndex) => {
      const amount = frameIndex / (frameCount - 1);
      const frame = surface(width, height + pad * 2);
      const ctx = frame.getContext('2d');
      const bend = u => {
        const tail = smooth((u - .33) / .67);
        const curl = Math.sin(tail * TAU * .73 + amount * 2.5);
        return height * amount * (curl * .20 * tail - tail * .055);
      };
      for (let i = 0; i < strips; i++) {
        const from = Math.round(i * width / strips);
        const to = Math.round((i + 1) * width / strips);
        const stripWidth = to - from;
        const left = from / width;
        const right = to / width;
        const center = (left + right) / 2;
        const tail = smooth((center - .32) / .68);
        const billow = Math.sin(center * TAU + amount * 3.1) * .105 * amount;
        const thickness = height * (1 + billow - amount * tail * .59);
        // Each column owns whole pixels, so neighboring strips do not double the cloud's alpha.
        ctx.setTransform(1, (bend(right) - bend(left)) / stripWidth, 0, 1,
          from, frame.height / 2 + bend(left));
        ctx.drawImage(source, from, 0, stripWidth, height, 0, -thickness / 2, stripWidth, thickness);
      }
      return frame;
    });
  }

  function cumulusSprites(image) {
    const width = 440;
    const height = Math.round(width * image.naturalHeight / image.naturalWidth);
    const base = surface(width, height);
    const ctx = base.getContext('2d');
    ctx.drawImage(image, 0, 0, width, height);
    // Use the source alpha as optical thickness. Offset a copy toward the
    // shadow side so the upper-left lobes stay lit and the wisps stay translucent.
    const shade = tintCloud(base, '#a9c4e8', 1);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.globalAlpha = .34;
    ctx.drawImage(shade, width * .045, height * .14);
    const underside = ctx.createLinearGradient(0, height * .18, 0, height * .90);
    underside.addColorStop(0, 'rgba(169,196,232,0)');
    underside.addColorStop(1, 'rgba(169,196,232,.40)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = underside;
    ctx.fillRect(0, 0, width, height);
    return { white: base, colors: cloudColors.map(color => tintCloud(base, color, .40)) };
  }

  function spiralTextures() {
    const size = 544;
    const white = surface(size, size);
    const colored = surface(size, size);
    const whiteContext = white.getContext('2d');
    const colorContext = colored.getContext('2d');
    const whitePixels = whiteContext.createImageData(size, size);
    const colorPixels = colorContext.createImageData(size, size);
    const noise = field(15079);
    const palette = cloudColors.map(color => [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16)));
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x * 2 / size - 1;
        const v = y * 2 / size - 1;
        const radius = Math.hypot(u, v);
        if (radius > 1 || radius < .10) continue;

        const angle = Math.atan2(v, u);
        const texture = noise(u * 8.3 + 12, v * 8.3 + 12);
        const wisps = noise(u * 19.3 + 9, v * 19.3 + 9);
        const phase = angle - radius * 8.1 + (texture - .5) * 1.34;
        const main = (.5 + .5 * Math.cos(phase)) ** 2.2;
        const inner = (.5 + .5 * Math.cos(phase + 2.38)) ** 3.1;
        const strands = Math.max(main, inner * .69);
        const fade = smooth((radius - .12) / .16) * smooth((1 - radius) / .25);
        const volume = smooth((texture * .78 + wisps * .22 - .11) / .67);
        const opacity = clamp(fade * strands * volume * 1.55);
        const litSide = noise(u * 8.3 + 11.77, v * 8.3 + 11.66);
        const ridgeLight = clamp(.50 + (texture - litSide) * 2.8);
        const light = mix(186, 253, clamp(volume * .63 + ridgeLight * .47));
        const hue = fraction(angle / TAU + radius * .32) * palette.length;
        const index = Math.floor(hue);
        const offset = (y * size + x) * 4;
        for (let c = 0; c < 3; c++) {
          const whiteChannel = clamp(light + c * 4, 0, 255);
          const pigment = mix(palette[index][c], palette[(index + 1) % palette.length][c], smooth(hue - index));
          whitePixels.data[offset + c] = whiteChannel;
          const illuminatedPigment = pigment * mix(.77, 1.03, ridgeLight);
          colorPixels.data[offset + c] = mix(whiteChannel, illuminatedPigment, mix(.58, .87, volume));
        }
        whitePixels.data[offset + 3] = colorPixels.data[offset + 3] = opacity * 255;
      }
    }
    whiteContext.putImageData(whitePixels, 0, 0);
    colorContext.putImageData(colorPixels, 0, 0);
    return { white, colored };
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
    // The golden dragon is a sprite sheet built by tools/build-dragon-sheet.py: 22 frames of a
    // 150 ms loop laid out row by row. It faces left like the other art and is mirrored in flight.
    dragon: {
      file: 'dragon-sheet.webp', sheet: { frames: 22, columns: 6, rows: 4, ms: 150 },
      referenceAspect: 526 / 800, focus: [.34, .30], glide: .018, scale: .44, lift: .14
    },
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
      const spriteFiles = {
        ...Object.fromEntries(Object.entries(creatureArt).map(([kind, {file}]) => [kind, file])),
        mist: 'mist-reference.png', cumulus: 'cumulus-reference.png'
      };
      for (const [key, filename] of Object.entries(spriteFiles)) {
        const image = new Image();
        image.addEventListener('load', () => {
          this.assets[key] = image;
          if (key === 'cumulus') this.cumulus = cumulusSprites(image);
          if (key === 'mist' || key === 'cumulus') window.dispatchEvent(new Event('resize'));
        }, { once: true });
        image.src = 'assets/' + filename;
      }
      const wind = random(73691);
      this.streams = Array.from({ length: 16 }, (_, i) => ({
        edge: ['left', 'bottom', 'right', 'bottom'][i % 4],
        near: i % 8 >= 4,
        hugEdge: i % 4 === 3,
        duration: mix(11, 17, wind()),
        delay: i < 4 ? i * .16 : mix(1.8, 11, wind()),
        phase: wind() * TAU,
        lane: wind(),
        span: mix(.23, .44, wind()),
        loft: mix(.72, 1.25, wind()),
        density: mix(.36, .75, wind())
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
        ctx.strokeStyle = 'rgba(64, 108, 164, ' + opacity + ')';
        ctx.lineWidth = plane.width;
        ctx.beginPath();
        ctx.moveTo(p.x - dx, p.y - dy);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
    }

    cloudTextures() {
      if (this.whiteMists && (this.paintedMist || !this.assets.mist)) return;
      this.paintedMist = Boolean(this.assets.mist);
      const source = this.paintedMist ? referenceCloud(this.assets.mist) : mistTexture();
      this.whiteMists = mistFrames(source);
      this.mistShadows = [];
      this.colorMists = [];
    }

    mistShadow(index) {
      // Mist stays white. A soft blue-grey copy drawn just below gives it an underside,
      // the way white clouds are read against a bright sky.
      return this.mistShadows[index] ??= tintCloud(this.whiteMists[index], '#a6c2e8', .46);
    }

    puff(ctx, x, y, width, height, opacity, { colorMix = 0, hue = 0, tilt = 0, morph = 0, flip = false } = {}) {
      if (opacity <= .003) return;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(tilt);
      if (flip) ctx.scale(-1, 1);
      const frameIndex = Math.round(clamp(morph) * (this.whiteMists.length - 1));
      const frame = this.whiteMists[frameIndex];
      // Include the extra height reserved for the curling tail without flattening the original cloud.
      const borderedHeight = height * 1.62;
      if (colorMix < .99) {
        const body = opacity * (1 - colorMix * .57);
        ctx.globalAlpha = Math.min(1, body * .40);
        ctx.drawImage(this.mistShadow(frameIndex), -width / 2, -borderedHeight / 2 + height * .07, width, borderedHeight);
        ctx.globalAlpha = Math.min(1, body * 1.3);
        ctx.drawImage(frame, -width / 2, -borderedHeight / 2, width, borderedHeight);
      }
      if (colorMix > .005) {
        ctx.globalAlpha = opacity * colorMix * .70;
        let tinted = this.colorMists[hue];
        if (tinted?.frame !== frame) {
          tinted = { frame, surface: tintCloud(frame, cloudColors[hue], .36, tinted?.surface) };
          this.colorMists[hue] = tinted;
        }
        ctx.drawImage(tinted.surface, -width / 2, -borderedHeight / 2, width, borderedHeight);
      }
      ctx.restore();
    }

    gatheredCloud(age) {
      const delivered = this.streams.reduce((total, stream) =>
        total + stream.density * streamArrival((age - stream.delay) / stream.duration), 0);
      // Several overlapping plumes can fill the visible vortex. Later plumes replenish it.
      return clamp(delivered / (this.streamDensity * .53));
    }

    incomingClouds(ctx, { cloud, size, cloudAge, time, condensation }, foreground = false) {
      const { w, h, top, sky } = this;
      const center = (this.frameLeft + this.frameRight) / 2;
      const horizon = h - top;
      const limit = this.quality < 1 ? 12 : this.streams.length;
      for (const stream of this.streams.slice(0, limit)) {
        if (stream.near !== foreground) continue;
        const age = cloudAge - stream.delay;
        if (age < 0) continue;
        const t = fraction(age / stream.duration);
        const envelope = smooth(t / .19) * (1 - streamArrival(t));
        const depth = mix(.67, 1.13, smooth(t / .85));
        const scale = depth * (foreground ? 1.13 : .90);
        const span = w * stream.span * mix(.80, 1.08, size) * scale;
        const height = Math.min(sky * stream.loft * 1.04 * scale, span * .59);
        const edgeMargin = span * .54;
        const laneX = w * (stream.hugEdge ? mix(.08, .92, stream.lane) : mix(.20, .80, stream.lane));
        const laneY = top + horizon * mix(.17, .79, stream.lane);
        const nearLeft = stream.lane < .5;
        const sideX = nearLeft ? w * .13 : w * .87;
        const targetX = center + (stream.lane - .5) * w * .21;
        const targetY = top + sky * mix(.26, .66, stream.lane);

        let startX, startY, handleX, handleY, approachX, approachY;
        if (stream.edge === 'bottom') {
          startX = laneX;
          startY = h + height * .63;
          handleX = stream.hugEdge ? sideX : laneX;
          handleY = top + horizon * .67;
          approachX = sideX;
          approachY = top + sky * (stream.hugEdge ? .37 : .60);
        } else {
          const left = stream.edge === 'left';
          startX = left ? -edgeMargin : w + edgeMargin;
          startY = laneY;
          handleX = left ? w * .25 : w * .75;
          handleY = laneY - horizon * .29;
          approachX = targetX + (left ? -.20 : .20) * w;
          approachY = top + sky * .32;
        }
        const x = curve(startX, handleX, approachX, targetX, t);
        const y = curve(startY, handleY, approachY, targetY, t) + sky * .07 * wave(time, .62, stream.phase);
        const overhead = 1 - smooth((y - top - sky * .88) / (horizon * .38));
        const nearCenter = 1 - smooth(Math.abs(x - center) / (w * .44));
        const underCanopy = smooth((y + height * .23 - top - sky * .73) / (sky * .56));
        const readability = 1 - .68 * nearCenter * underCanopy;
        const opacity = stream.density * envelope * cloud * mix(.50, 1, condensation) * mix(.37, .91, overhead)
          * (foreground ? .70 : .82) * readability * 2.5;
        const turn = wave(time, .48, stream.phase);
        const morph = clamp(.10 + .84 * smooth((t - .16) / .82) + turn * .08);
        const tilt = .16 * turn + (stream.edge === 'bottom' ? .06 : -.04) * morph;
        const flip = stream.edge === 'left' || (stream.edge !== 'right' && nearLeft);
        const spread = mix(.89, 1.22, morph);
        this.puff(ctx, x, y, span * spread * mix(1.19, 1, condensation), height * mix(.52, 1, condensation) * mix(1.08, .83, morph), opacity, { morph, tilt, flip });
        if (foreground && opacity > .04) {
          // A thinner wisp peels off the trailing side of the nearer bank.
          const offset = (flip ? -1 : 1) * span * .15;
          this.puff(ctx, x + offset + turn * span * .055, y + height * .30, span * .76, height * .48,
            opacity * .25, { morph: morph * .63 + .35, tilt: tilt + .06, flip });
        }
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
        const y = top + sky * (near ? .30 + .099 * wobble + depth * frame.size * .13 : .10 + .072 * wobble);
        const height = sky * ((near ? .89 : .84) + .20 * Math.sin(phase) + frame.size * depth * .19);
        const span = Math.max(spacing * 1.66, height * (near ? 1.78 : 1.98));
        const distance = Math.abs(x / w - pose.x);
        const gap = pose.opening * (1 - smooth(distance / (w < 760 ? .32 : .25)));
        const localCloud = pose.visible * (1 - smooth((distance - .14) / .29));
        const opacity = buildup * (near ? .57 : .70) * localCloud * (1 - gap * (near ? .82 : .30));
        this.puff(ctx, x, y, span, height, opacity, {
          morph: .055 + (near ? .12 : .19) * (.5 + .5 * wobble),
          tilt: .10 * drift + (near ? .055 : -.065) * Math.sin(phase),
          colorMix: frame.sunny * (near ? .28 : .42), hue: (i * 3 + (near ? 2 : 0)) % cloudColors.length,
          flip: i % 2 === 0
        });
      }
    }

    vortex(ctx, { sunny, size, cloudAge, time, gathered }, density) {
      if (density < .006) return;
      this.spiral ??= spiralTextures();
      const { w, sky, top } = this;
      const centerX = (this.frameLeft + this.frameRight) / 2;
      const centerY = top + sky * .48;
      const growth = .62 * smooth((cloudAge - 6) / 45) + size * .38;
      const spread = mix(.64, 1, Math.sqrt(gathered));
      const radiusX = Math.min(w * mix(.24, .45, growth), 692) * spread;
      const radiusY = sky * mix(.53, .69, growth) * spread;
      glow(ctx, centerX, centerY, radiusX,
        'rgba(224, 239, 255, ' + density * .10 + ')', radiusY / radiusX);

      // Distant lobes sit above the eye. The nearer half of the orbit passes in front below.
      const lobes = [];
      for (let i = 0; i < 12; i++) {
        const angle = time * .13 + i * TAU / 12;
        const depth = Math.sin(angle);
        const orbit = .72 + .09 * Math.cos(i * 2.4);
        lobes.push({ i, angle, depth, x: centerX + Math.cos(angle) * radiusX * orbit,
          y: centerY + depth * radiusY * orbit * .71 });
      }
      lobes.sort((a, b) => a.depth - b.depth);
      const paintLobe = ({ i, angle, depth, x, y }) => {
        const near = (depth + 1) / 2;
        const scale = .72 + near * .46;
        const hue = (i * 3) % cloudColors.length;
        const opacity = density * (.52 + .35 * near);
        const height = radiusY * (.91 + .37 * near);
        const width = Math.min(radiusX * .50 * scale, height * (1.95 + .31 * Math.sin(i)));
        if (!this.cumulus) {
          this.puff(ctx, x, y, width, height, opacity, { colorMix: sunny, hue });
          return;
        }
        const breath = 1 + .043 * Math.sin(angle * 2 + i);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(.09 * Math.cos(angle));
        ctx.scale(i % 2 ? breath : -breath, 1 / breath);
        ctx.globalAlpha = opacity;
        ctx.drawImage(this.cumulus.white, -width / 2, -height / 2, width, height);
        if (sunny > .005) {
          ctx.globalAlpha = opacity * sunny * .80;
          ctx.drawImage(this.cumulus.colors[hue], -width / 2, -height / 2, width, height);
        }
        ctx.restore();
      };
      for (const lobe of lobes) if (lobe.depth < 0) paintLobe(lobe);

      // Rotate in the cloud's own plane before projecting it into the shallow sky.
      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.scale(1, radiusY / radiusX);
      ctx.rotate(time * .22 + .31);
      const diameter = radiusX * 2;
      if (sunny < .995) {
        ctx.globalAlpha = density * (1 - sunny * .94);
        ctx.drawImage(this.spiral.white, -radiusX, -radiusX, diameter, diameter);
      }
      if (sunny > .005) {
        ctx.globalAlpha = density * sunny;
        ctx.drawImage(this.spiral.colored, -radiusX, -radiusX, diameter, diameter);
      }
      ctx.restore();
      for (const lobe of lobes) if (lobe.depth >= 0) paintLobe(lobe);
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
        'rgba(96, 138, 226, ' + halo * .42 * cloud + ')', Math.max(.30, sky / 400));
      ctx.globalCompositeOperation = 'screen';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowColor = '#4f86e0';
      ctx.shadowBlur = 16;
      ctx.lineWidth = w < 720 ? 6 : 9;
      ctx.strokeStyle = 'rgba(46, 96, 206, ' + peak * .72 + ')';
      ctx.stroke(main);
      ctx.shadowBlur = 7;
      ctx.lineWidth = w < 720 ? 2.2 : 3;
      ctx.strokeStyle = 'rgba(255, 255, 255, ' + (peak * .8 + halo * .3) + ')';
      ctx.stroke(main);
      for (const [branch, width] of branches) {
        ctx.lineWidth = width * 2;
        ctx.strokeStyle = 'rgba(70, 118, 214, ' + (peak * .62 + halo * .22) + ')';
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
        // The front row thins and sinks where the creature passes, so its head is not painted over.
        const open = 1 - smooth((distance - .07) / .22);
        return {
          x, y: sky * (.68 + .14 * wave(time, .48, phase) + open * pose.opening * .30),
          span: Math.max(spacing * 2.52, sky * 2.22),
          height: sky * (.53 + .13 * wave(time, .53, phase - .8)),
          opacity: pose.visible * cover * .66,
          open,
          morph: .10 + .20 * (.5 + .5 * wave(time, .43, phase)),
          flip: i % 2 === 0
        };
      });
    }

    foregroundCreatureClouds(ctx, clouds, sunny) {
      for (const [index, cloud] of clouds.entries()) {
        const { x, y, span, height, opacity, morph, flip, open } = cloud;
        this.puff(ctx, x, this.top + y, span, height, opacity * (1 - .8 * open), {
          morph, flip, colorMix: sunny * .22, hue: (index + 3) % cloudColors.length
        });
      }
    }

    creature(ctx, flight, pose, time, clouds) {
      if (!pose?.visible) return;
      const image = this.assets[flight.kind];
      if (!image) return;
      const { w, top, sky, frameLeft, frameRight } = this;
      const { referenceAspect, focus, glide, scale = 1, lift = 0, sheet } = creatureArt[flight.kind];
      const baseWidth = Math.min(360, (frameRight - frameLeft) * .64, sky * .78 / referenceAspect);
      const aspect = sheet ? sheet.rows / sheet.columns * image.naturalWidth / image.naturalHeight
        : image.naturalHeight / image.naturalWidth;
      // Match fifty times the previous projected area even when a new sprite has a different aspect ratio.
      const span = baseWidth * Math.sqrt(CREATURE_AREA_SCALE * referenceAspect / aspect) * scale;
      const height = span * aspect;
      let source;
      if (sheet) {
        const frame = Math.floor((time - flight.start) * 1000 / sheet.ms) % sheet.frames;
        const width = image.naturalWidth / sheet.columns, rows = image.naturalHeight / sheet.rows;
        // Step one pixel inside the tile so filtering never samples the neighbouring frame.
        source = [frame % sheet.columns * width + 1, Math.floor(frame / sheet.columns) * rows + 1, width - 2, rows - 2];
      }
      const x = w * pose.x;
      const y = sky * (lift + .43 + .066 * wave(time, .53, 1.5) + .09 * (flight.progress - .5));
      const rows = Math.ceil(sky * 1.50);
      if (this.peekLayer?.width !== w || this.peekLayer.height !== rows) this.peekLayer = surface(w, rows);
      const layer = this.peekLayer.getContext('2d');
      layer.clearRect(0, 0, w, rows);

      layer.save();
      layer.translate(x, y);
      layer.scale(-pose.direction, 1);
      layer.rotate(glide * wave(time, .79, .3));
      layer.globalAlpha = pose.visible * .79;
      layer.drawImage(image, ...(source ?? []), -span * focus[0], -height * focus[1], span, height);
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
        this.puff(layer, x, y, span, height, 1, { morph, flip });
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
      if (frame.cloud >= .006) {
        this.cloudTextures();
        this.incomingClouds(ctx, frame);
        const coverage = frame.cloud * frame.gathered;
        const flight = frame.flight;
        const pose = flight && creaturePose(flight.kind, flight.progress, flight.opacity);
        const visible = pose?.visible ?? 0;
        let volumeReady = false;
        const thickness = this.sky * (1.05 + .29 * frame.size);
        if (coverage > .006) {
          this.volume ??= new window.BambooVolumeCloud();
          const center = (this.frameLeft + this.frameRight) / (2 * w);
          const flash = frame.strike ? Math.exp(-5.8 * (frame.time - frame.strike.start)) : 0;
          volumeReady = this.volume.render(w, thickness, {
            ...frame, center, coverage, growth: frame.size,
            opening: [pose?.x ?? center, pose?.opening ?? 0, (pose?.opening ?? 0) * frame.sunny, -(pose?.direction ?? 1)],
            flash: [.18 + .64 * (frame.strike?.side ?? .5), .32, .05, flash]
          }, this.quality);
          if (volumeReady) this.volume.draw(ctx, w, top, thickness, false, .78);
          this.vortex(ctx, frame, coverage);
        }
        if (pose?.visible > .003) {
          this.creatureCloudBank(ctx, frame, coverage, false, pose);
          const clouds = this.creatureClouds(pose, frame.time);
          this.creature(ctx, flight, pose, frame.time, clouds);
          this.creatureCloudBank(ctx, frame, coverage, true, pose);
          this.foregroundCreatureClouds(ctx, clouds, frame.sunny);
        }
        // The near veil lifts while a creature passes so its body stays in view.
        if (volumeReady) this.volume.draw(ctx, w, top, thickness, true, .46 - .24 * visible);
        this.incomingClouds(ctx, frame, true);
      }
      this.lightning(ctx, frame.strike, frame.time, frame.cloud);
      if (!frame.still) this.weather(ctx, frame);
      ctx.restore();
    }
  }

  window.BambooScene = Scene;
})();
