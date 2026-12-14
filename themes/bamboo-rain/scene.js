(() => {
  'use strict';
  const { clamp, smooth, creaturePose } = window.BambooWeatherModel;
  const TAU = Math.PI * 2;
  const mix = (a, b, t) => a + (b - a) * t;
  const wave = (time, speed, phase) => Math.sin(time * speed + phase);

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

  function mistTexture(seed = 318) {
    // Cache a soft, uneven column. Sampling its density towards the light
    // gives folds a lit upper lip and a cool, more transparent underside.
    const canvas = surface(208, 224);
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(canvas.width, canvas.height);
    const noise = field(seed);
    const density = new Float32Array(canvas.width * canvas.height);
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        const u = x / canvas.width, v = y / canvas.height;
        const fold = noise(u * 3.6, v * 3.1);
        const eddy = noise(u * 7 + fold * 2, v * 6 - fold);
        const dx = (u - .5 + .29 * (fold - .5) + .07 * Math.sin(v * 8 + seed)) / (.36 - .13 * v);
        const dy = (v - .43 + .21 * (eddy - .5)) / .42;
        const fringe = smooth(6 * Math.min(u, 1 - u, v, 1 - v));
        const i = y * canvas.width + x;
        density[i] = fringe * Math.exp(-1.42 * (dx * dx + dy * dy))
          * (.18 + .82 * smooth((fold * .58 + eddy * .42 - .22) * 2.1));
        const above = density[i - 16 * canvas.width] || 0;
        const light = clamp(.54 + (density[i] - above) * 1.5 - v * .21);
        image.data[i * 4] = mix(158, 252, light);
        image.data[i * 4 + 1] = mix(193, 255, light);
        image.data[i * 4 + 2] = mix(205, 251, light);
        image.data[i * 4 + 3] = density[i] * 248;
      }
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
  }

  const cloudColors = ['#ff9bb3', '#ffbf93', '#ffe597', '#b0efbb', '#9deaf1', '#b0bdff', '#dfaaff'];
  const vortexColors = ['#f584a8', '#ffab74', '#f8d769', '#85db9d', '#6bd3e0', '#8d9af1', '#c18af0'];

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

  // The four RGB references have a baked-in checkerboard. Recover cloud
  // coverage from each cell's luminance once when the texture loads.
  const cloudKeys = [
    { tile: 20, tones: [217, 208], bounds: [5, 38, 252, 172] },
    { tile: 24, tones: [144, 154], bounds: [10, 85, 340, 180] },
    { tile: 20, tones: [89, 102], bounds: [9, 48, 280, 166] },
    { tile: 12, tones: [130, 142], bounds: [16, 2, 205, 303] }
  ];

  function cloudSilhouette(image, { tile, tones, bounds }) {
    const [left, top, width, height] = bounds;
    const canvas = surface(width, height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, -left, -top);
    const pixels = ctx.getImageData(0, 0, width, height);
    const data = pixels.data;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = 4 * (y * width + x);
        const cell = Math.floor((x + left) / tile) + Math.floor((y + top) / tile);
        const background = tones[cell % 2];
        const alpha = clamp((data[i + 1] - background - 5) / (249 - background));
        const feather = smooth(Math.min(x, y, width - x, height - y) / 10);
        data[i] = 213 + 42 * alpha;
        data[i + 1] = 229 + 26 * alpha;
        data[i + 2] = 237 + 18 * alpha;
        data[i + 3] = 255 * alpha * smooth(alpha * 7) * feather;
      }
    }
    ctx.putImageData(pixels, 0, 0);
    return canvas;
  }

  // Precompute atmospheric perspective. A tiny, padded version softens
  // outlines behind writing even in browsers without Canvas filter support.
  function cloudPlanes(source) {
    const soften = (width, blur) => {
      const height = Math.round(width * source.height / source.width);
      const pad = Math.ceil(blur * 2);
      const canvas = surface(width + 2 * pad, height + 2 * pad);
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.filter = 'blur(' + blur + 'px)';
      ctx.drawImage(source, pad, pad, width, height);
      return { canvas, sx: canvas.width / width, sy: canvas.height / height };
    };
    return { near: { canvas: source, sx: 1, sy: 1 }, far: soften(64, .85), text: soften(26, 1.45) };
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
    const shade = tintCloud(base, '#607384', 1);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.globalAlpha = .55;
    ctx.drawImage(shade, width * .045, height * .14);
    const underside = ctx.createLinearGradient(0, height * .18, 0, height * .90);
    underside.addColorStop(0, 'rgba(96,119,139,0)');
    underside.addColorStop(1, 'rgba(96,119,139,.63)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = underside;
    ctx.fillRect(0, 0, width, height);
    return { white: base, colors: vortexColors.map(color => tintCloud(base, color, .66)) };
  }

  function foregroundBamboo(image, mask) {
    const canvas = surface(image.naturalWidth, image.naturalHeight);
    const ctx = canvas.getContext('2d');
    const { width, height } = canvas;
    ctx.drawImage(image, 0, 0, width, height);
    ctx.fillStyle = 'rgba(6, 23, 22, .30)';
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(mask, 0, 0, width, height);
    return canvas;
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
    dragon: { file: 'giant-dragon.gif', focus: [.72, .35], direction: 1, large: true, zoom: 1 },
    phoenix: { file: 'giant-phoenix.gif', focus: [.53, .40], direction: 1, large: true, zoom: 1.13 },
    koi: { file: 'giant-kun.gif', focus: [.67, .44], direction: 1, large: true, zoom: 1 },
    crane: { file: 'crane.gif', focus: [.56, .51], direction: 1, large: false, zoom: 1.55 },
    qilin: { file: 'qilin.gif', focus: [.49, .30], direction: 1, large: false, zoom: 1.23 },
    horse: { file: 'horse.gif', focus: [.48, .255], direction: 1, large: false, zoom: 1.27 },
    deer: { file: 'deer.gif', focus: [.48, .32], direction: 1, large: false, zoom: 1.33 }
  };

  // Match the visible silhouette to the kun, compensating for transparent
  // margins in the individual clips. Both renderers use the same framing.
  function creatureSpan(art, width, sky) {
    return Math.min(width * 1.09, sky * 3.85) * art.zoom;
  }

  // Keep the travel, hover and merge clocks shared by rendering and delivery.
  function mistTiming(plume, time) {
    const age = time - plume.born;
    const riseDuration = plume.duration * .78;
    const hover = mix(1.5, 2.5, plume.lane);
    const pullDuration = mix(4, 7, plume.loft);
    const pull = clamp((age - riseDuration - hover) / pullDuration);
    return { rise: smooth(age / riseDuration), pull };
  }

  class Scene {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.foreground = document.getElementById('weatherForeground');
      this.foregroundContext = this.foreground.getContext('2d');
      this.creatureWindow = document.getElementById('weatherCreature');
      this.creatureImage = this.creatureWindow.querySelector('img');
      this.editor = document.querySelector('.editor');
      this.main = document.querySelector('.main');
      this.paper = this.editor.querySelector('.paper');
      this.particles = [];
      this.rng = random(81462);
      this.spawn = 0;
      this.quality = 1;
      this.assets = {};
      this.risingClouds = [];
      for (const [i, src] of (window.BambooCloudSources || []).entries()) {
        const image = new Image();
        image.onload = () => {
          this.risingClouds[i + 1] = cloudPlanes(cloudSilhouette(image, cloudKeys[i]));
        };
        image.src = src;
      }
      const spriteFiles = {
        mist: 'mist-reference.png', cumulus: 'cumulus-reference.png',
        forest: 'forest-clear.webp', canopy: 'bamboo-canopy.webp'
      };
      for (const [key, filename] of Object.entries(spriteFiles)) {
        const image = new Image();
        image.addEventListener('load', () => {
          this.assets[key] = image;
          if ((key === 'canopy' || key === 'forest') && this.assets.forest && this.assets.canopy) {
            this.bamboo = foregroundBamboo(this.assets.forest, this.assets.canopy);
          }
          if (key === 'cumulus') this.cumulus = cumulusSprites(image);
          if (key === 'mist' || key === 'cumulus' || this.bamboo) window.dispatchEvent(new Event('resize'));
        }, { once: true });
        image.src = 'assets/' + filename;
      }
      this.streams = Scene.mistStreams();
      this.resetMist();
    }

    static mistStreams() {
      const wind = random(73691);
      // Each group contains all five shapes, shifting which ones pass
      // behind the text and which ones cross the nearer side lanes.
      const shapes = [2, 4, 0, 1, 3, 1, 4, 3, 0, 2, 3, 0, 4, 1, 2];
      return shapes.map((shape, i) => {
        const text = i % 3 === 2;
        const near = !text && (i % 6 === 0 || i % 6 === 3);
        return {
          shape, near, side: text ? 0 : (i % 2 ? 1 : -1),
          flip: wind() < .5,
          duration: near ? mix(18, 22, wind()) : mix(22, 26, wind()),
          phase: wind() * TAU,
          lane: wind(),
          span: text ? mix(.103, .140, wind()) : near ? mix(.071, .094, wind()) : mix(.049, .068, wind()),
          loft: mix(.50, .92, wind()),
          density: mix(.18, .35, wind())
        };
      });
    }

    clear() {
      this.particles.length = 0;
      this.hideAnimatedCreature();
      this.flightSheets = null;
      this.spawn = 0;
      if (this.ctx && this.w) this.ctx.clearRect(0, 0, this.w, this.h);
    }

    hideAnimatedCreature() {
      this.creatureWindow.hidden = true;
      this.foreground.hidden = true;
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
      const paper = this.paper.getBoundingClientRect();
      this.textLeft = paper.left;
      this.textRight = paper.right;
      this.textTop = paper.top;
      this.frameLeft = editor.left;
      this.frameRight = editor.right;
      this.sky = Math.max(48, editor.top - this.top + parseFloat(getComputedStyle(this.editor).paddingTop) * .80);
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
      if (this.whiteMists && (this.paintedMist || !this.assets.mist)) return;
      this.paintedMist = Boolean(this.assets.mist);
      const source = this.paintedMist ? referenceCloud(this.assets.mist) : mistTexture();
      this.whiteMists = mistFrames(source);
      this.risingClouds[0] = cloudPlanes(source);
      this.colorMists = [];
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
        ctx.globalAlpha = opacity * (1 - colorMix * .57);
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

    resetMist() {
      this.mist = [];
      this.mistIndex = 0;
      this.nextMistAt = -Infinity;
    }

    advanceMist(time, activity, condensing = false, vortexAngle = 0) {
      if (activity && time >= this.nextMistAt) {
        const stream = this.streams[this.mistIndex++ % this.streams.length];
        this.mist.push({ ...stream, born: time, delivered: 0 });
        this.nextMistAt = time + mix(3.0, 1.8, activity);
      }

      let arriving = 0;
      this.mist = this.mist.filter(plume => {
        const { pull } = mistTiming(plume, time);
        if (pull > 0 && plume.joining === undefined) {
          plume.joining = condensing;
          plume.entryAngle = vortexAngle;
        }
        if (plume.joining && condensing) {
          const delivered = smooth(pull);
          arriving += (delivered - plume.delivered) * plume.density * .50;
          plume.delivered = delivered;
        }
        return pull < 1;
      });
      return arriving;
    }

    risingCloud(ctx, stream, x, y, width, height, opacity, tilt) {
      const planes = this.risingClouds[stream.shape] || this.risingClouds[0];
      const { canvas, sx, sy } = stream.side === 0 ? planes.text : stream.near ? planes.near : planes.far;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(tilt);
      if (stream.flip) ctx.scale(-1, 1);
      ctx.globalAlpha = opacity;
      ctx.drawImage(canvas, -width * sx / 2, -height * sy / 2, width * sx, height * sy);
      ctx.restore();
    }

    vortexGeometry(size) {
      const { w, sky, top } = this;
      const radiusX = Math.min(w * mix(.025, .46, size), 790);
      return {
        x: (this.frameLeft + this.frameRight) / 2,
        y: top + sky * .48,
        radiusX,
        radiusY: Math.min(radiusX * .54, sky * mix(.12, .79, size))
      };
    }

    incomingClouds(ctx, { cloud, time, size = 0, vortexAngle = 0 }, foreground = false) {
      const { w, h, top, sky } = this;
      const eye = this.vortexGeometry(size);
      for (const stream of this.mist) {
        if (stream.near !== foreground || time < stream.born) continue;
        const { rise, pull } = mistTiming(stream, time);
        const { side, phase, shape } = stream;
        const text = side === 0;
        const margin = side < 0 ? this.textLeft - this.frameLeft : this.frameRight - this.textRight;
        const edge = side < 0 ? this.frameLeft : this.frameRight;
        const lane = text ? mix(this.textLeft, this.textRight, .11 + stream.lane * .78)
          : edge - side * margin * mix(.14, .70, stream.lane);
        const sway = wave(time, foreground ? .31 : .21, phase);
        const aspect = [.65, .68, .55, .61, 1.32][shape];
        const merge = smooth(pull);
        const extent = Math.min(w * stream.span, text ? 168 : 124);
        const stretch = stream.joining ? Math.sin(Math.PI * pull) : 0;
        const span = extent * mix(.56, 1, rise) * (1 + stretch * .19);
        const height = Math.min(span * aspect * (.84 + .29 * stream.loft), h * .145) * (1 - stretch * .28);
        const drift = (text ? span * .12 : Math.min(margin * .19, span * .32)) * sway;
        const landing = top + sky * mix(.43, .64, stream.lane);
        const entrySide = side || (stream.lane < .5 ? -1 : 1);
        const entry = (entrySide < 0 ? Math.PI : 0) + .22 * Math.sin(phase);
        const angle = entry + .9 * merge + (vortexAngle - (stream.entryAngle ?? vortexAngle));
        const xAtTop = lane + drift;
        const radius = mix(Math.abs(xAtTop - eye.x), eye.radiusX * .08, merge);
        const yAtTop = landing + 2 * Math.sin(time * 1.3 + phase) * rise;
        const x = stream.joining ? mix(xAtTop, eye.x + radius * Math.cos(angle), merge) : xAtTop;
        const y = mix(h + height * .60, yAtTop, rise)
          + (stream.joining ? (eye.y + eye.radiusY * (1 - merge) * Math.sin(angle) - yAtTop) * merge
            : (-height * 1.12 - yAtTop) * merge);
        const clearance = Math.max(this.textLeft - x, x - this.textRight);
        const besideText = smooth((clearance + span * .28) / (span * .88));
        const inSky = 1 - smooth((y - top - sky * .62) / (sky * .40));
        const visibility = text ? .32 : mix(.26, 1, Math.max(inSky, besideText)) * (foreground ? 1 : .64);
        const fade = stream.joining ? 1 - smooth((pull - .38) / .62) : 1;
        const opacity = cloud * (.17 + stream.density * .48) * mix(.21, 1, rise) * visibility * fade;
        this.risingCloud(ctx, stream, x, y, span, height, opacity, .065 * sway + (stream.joining ? entrySide * merge * .15 : 0));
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
        const gap = pose.opening * (1 - smooth(distance / (w < 760 ? .39 : .21)));
        const localCloud = pose.visible * (1 - smooth((distance - .14) / .29));
        const opacity = buildup * (near ? .57 : .70) * localCloud * (1 - gap * (near ? .90 : .23));
        this.puff(ctx, x, y, span, height, opacity, {
          morph: .055 + (near ? .12 : .19) * (.5 + .5 * wobble),
          tilt: .10 * drift + (near ? .055 : -.065) * Math.sin(phase),
          colorMix: frame.sunny * (near ? .28 : .42), hue: (i * 3 + (near ? 2 : 0)) % cloudColors.length,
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

    paintCumulus(ctx, { x, y, width, height, opacity, angle, index, sunny, hue }) {
      if (opacity < .006) return;
      if (!this.cumulus) {
        this.puff(ctx, x, y, width, height, opacity * .55, { colorMix: sunny, hue });
        return;
      }
      const breath = 1 + .043 * Math.sin(angle * 2 + index);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(.09 * Math.cos(angle));
      ctx.scale(index % 2 ? breath : -breath, 1 / breath);
      ctx.globalAlpha = opacity;
      ctx.drawImage(this.cumulus.white, -width / 2, -height / 2, width, height);
      if (sunny > .005) {
        ctx.globalAlpha = opacity * sunny * .94;
        ctx.drawImage(this.cumulus.colors[hue], -width / 2, -height / 2, width, height);
      }
      ctx.restore();
    }

    vortexLight(size, sunny, time, coverage, pose) {
      const eye = this.vortexGeometry(size);
      const breath = .94 + .06 * Math.sin(TAU * time / 10);
      const shadow = pose ? .23 * pose.visible * (1 - smooth(Math.abs(pose.x - eye.x / this.w) / .26)) : 0;
      // The editor can scroll up into the lit sky. Keep more contrast there.
      const overlap = 1 - smooth(((this.textTop ?? Infinity) - eye.y) / Math.max(eye.radiusY, 1));
      return { ...eye, strength: sunny * coverage * breath * (1 - shadow) * (1 - .24 * overlap) };
    }

    radiateVortexLight(ctx, eye, lobes, angle, sunny) {
      const { x, y, radiusX, radiusY, strength } = eye;
      if (strength < .005) return;
      if (!this.vortexLightCanvas) {
        this.vortexLightCanvas = surface(144, 56);
        this.vortexLightPixels = this.vortexLightCanvas.getContext('2d').createImageData(144, 56);
      }
      const canvas = this.vortexLightCanvas;
      const { width, height } = canvas;
      const pixels = this.vortexLightPixels;
      const data = pixels.data;
      // Sample the openings between cloud lobes once per direction. Light in
      // those gaps falls off more slowly than light behind the denser clouds.
      const rays = Array.from({ length: 112 }, (_, i) => {
        const a = i * TAU / 112 - Math.PI;
        const dx = .56 * Math.cos(a);
        const dy = .45 * Math.sin(a);
        let depth = 0;
        for (const lobe of lobes) {
          const ox = (lobe.x - x) / radiusX;
          const oy = (lobe.y - y) / radiusY;
          depth += Math.exp(-((dx - ox) ** 2 * 20 + (dy - oy) ** 2 * 15)) * (1 + lobe.depth * .45);
        }
        return Math.exp(-2.2 * depth) * (.58 + .42 * Math.sin(a * 11 - angle * 1.6 + Math.sin(a * 4)));
      });
      const reach = mix(.27, .95, sunny);
      for (let row = 0; row < height; row++) {
        const dy = 2 * (row + .5) / height - 1;
        for (let col = 0; col < width; col++) {
          const dx = 2 * (col + .5) / width - 1;
          const r = Math.hypot(dx, dy);
          const a = Math.atan2(dy, dx);
          const sample = (a + Math.PI) / TAU * rays.length;
          const index = Math.floor(sample) % rays.length;
          const opening = mix(rays[index], rays[(index + 1) % rays.length], sample - Math.floor(sample));
          const edge = 1 - smooth((r - reach * .58) / (reach * .42));
          const core = Math.exp(-r * r * 92);
          const beam = smooth(r * 7) * opening * .5 * edge;
          const fringe = smooth((r - .16) * 3) * .48;
          const i = (row * width + col) * 4;
          data[i] = mix(255, 220 + 35 * Math.cos(a * 2 + .3), fringe);
          data[i + 1] = mix(222 + 31 * core, 222 + 30 * Math.cos(a * 2 + 2.39), fringe);
          data[i + 2] = mix(149 + 90 * core, 219 + 36 * Math.cos(a * 2 + 4.49), fringe);
          data[i + 3] = 255 * strength * clamp(.95 * core + .31 * Math.exp(-r * r * 8) * edge + beam);
        }
      }
      canvas.getContext('2d').putImageData(pixels, 0, 0);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(canvas, x - radiusX, y - radiusY * .83, radiusX * 2, radiusY * 1.66);
      ctx.restore();
    }

    vortex(ctx, frame, density, eye) {
      const { sunny, vortexAngle = 0 } = frame;
      if (density < .006) return;
      const { x: centerX, y: centerY, radiusX, radiusY } = eye;
      glow(ctx, centerX, centerY, radiusX,
        'rgba(224, 239, 255, ' + density * .10 + ')', radiusY / radiusX);

      // Distant lobes sit above the eye. The nearer half of the orbit passes in front below.
      const lobes = [];
      for (let i = 0; i < 12; i++) {
        const angle = vortexAngle + i * TAU / 12 + .07 * Math.sin(vortexAngle * 1.12 + i * 2.4);
        const depth = Math.sin(angle);
        const orbit = .72 + .09 * Math.cos(i * 2.4);
        lobes.push({ i, angle, depth, x: centerX + Math.cos(angle) * radiusX * orbit,
          y: centerY + depth * radiusY * orbit * .71 });
      }
      lobes.sort((a, b) => a.depth - b.depth);
      const paintLobe = ({ i, angle, depth, x, y }) => {
        const near = (depth + 1) / 2;
        // Adjacent lobes share a hue so overlapping clouds stay colorful.
        const hue = Math.floor(i * vortexColors.length / 12);
        const spectrum = sunny * smooth((sunny - .10 - .12 * near) / .64);
        const inFrontOfEye = depth >= 0 ? 1 - smooth(Math.abs(x - centerX) / (radiusX * .56)) : 0;
        const opacity = density * (.52 + .35 * near) * (1 - eye.strength * .54 * inFrontOfEye);
        const height = radiusY * (.91 + .37 * near);
        // Diameters exceed each neighboring projected chord, so the lobes
        // merge into one rolling bank at every scale instead of reading as beads.
        const width = radiusX * (.70 + near * .12);
        this.paintCumulus(ctx, { x, y, width, height, opacity, angle, index: i, sunny: spectrum, hue });
      };
      for (const lobe of lobes) if (lobe.depth < 0) paintLobe(lobe);

      this.radiateVortexLight(ctx, eye, lobes, vortexAngle, sunny);

      // The near rim overlaps the distant rim throughout the rotation.
      for (const lobe of lobes) if (lobe.depth >= 0) paintLobe(lobe);
      if (eye.strength > .005) {
        // A little forward scattering softens the front edge of the cloud eye.
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const aspect = eye.radiusY / eye.radiusX;
        glow(ctx, eye.x, eye.y, eye.radiusX * .37,
          'rgba(255, 195, 102, ' + eye.strength * .40 + ')', aspect * 1.27);
        glow(ctx, eye.x, eye.y, eye.radiusX * .145,
          'rgba(255, 249, 214, ' + eye.strength * .75 + ')', aspect * 1.05);
        ctx.restore();
      }
    }

    lightning(ctx, strike, time, cloud) {
      if (!strike) return;
      const elapsed = time - strike.start;
      const reflash = .59 * Math.exp(-Math.abs(elapsed - .27) * 21);
      const peak = Math.max(Math.exp(-elapsed * 7.2), reflash);
      const halo = Math.exp(-elapsed * 3.2);
      const { w, top, sky } = this;
      const height = Math.max(sky * 1.32, Math.min(this.h * .26, 212));
      const key = [w, top, height].join(':');
      if (strike.key !== key) {
        strike.key = key;
        strike.bolt = makeBolt(strike.seed, strike.side, w, height, top);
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
      ctx.lineWidth = w < 720 ? 2.35 : 3.3;
      ctx.strokeStyle = 'rgba(242, 247, 255, ' + Math.min(1, peak * .84 + halo * .22) + ')';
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
          x, y: sky * (.68 + .14 * wave(time, .48, phase)),
          span: Math.max(spacing * 2.52, sky * 2.22),
          height: sky * (.53 + .13 * wave(time, .53, phase - .8)),
          opacity: pose.visible * cover * (.60 - .24 * pose.opening * (1 - smooth(distance / .16))),
          morph: .10 + .20 * (.5 + .5 * wave(time, .43, phase)),
          flip: i % 2 === 0
        };
      });
    }

    foregroundCreatureClouds(ctx, clouds, sunny) {
      for (const [index, cloud] of clouds.entries()) {
        const { x, y, span, height, opacity, morph, flip } = cloud;
        this.puff(ctx, x, this.top + y, span, height, opacity, {
          morph, flip, colorMix: sunny * .22, hue: (index + 3) % cloudColors.length
        });
      }
    }

    animatedCreature(flight, pose, time) {
      const { w, top, sky } = this;
      const { file, focus, direction } = creatureArt[flight.kind];
      const x = w * pose.x;
      const art = creatureArt[flight.kind];
      const y = top + sky * (.39 + .055 * wave(time, .67, 1.5) + pose.arc);
      const opening = mix(.48, 1, pose.opening);
      const width = Math.min(w * (art.large ? .52 : .76), sky * (art.large ? 2.05 : 3.0)) * opening;
      const height = sky * (art.large ? .92 : 1.55) * opening;
      const spriteWidth = creatureSpan(art, w, sky) * pose.scale;
      const spriteHeight = spriteWidth * 9 / 16;
      const flip = direction !== pose.direction;
      const anchorX = flip ? 1 - focus[0] : focus[0];
      if (this.creatureImage.dataset.kind !== flight.kind) {
        this.creatureImage.src = 'assets/' + file;
        this.creatureImage.dataset.kind = flight.kind;
      }
      Object.assign(this.creatureWindow.style, {
        left: x - width / 2 + 'px', top: y - height / 2 + 'px',
        width: width + 'px', height: height + 'px', opacity: String(pose.visible * .89)
      });
      Object.assign(this.creatureImage.style, {
        width: spriteWidth + 'px', height: spriteHeight + 'px',
        transform: 'translate(' + (width / 2 - anchorX * spriteWidth) + 'px, '
          + (height / 2 - focus[1] * spriteHeight) + 'px) scaleX(' + (flip ? -1 : 1) + ')'
      });
      this.creatureWindow.hidden = false;
    }

    // The original GIFs run for four seconds on a browser-owned clock. Read
    // their transparent frames in 5×4 sheets so one pass follows the slider,
    // even when the duration changes halfway through a flight.
    flightSheet(kind, page) {
      if (this.flightSheets?.kind !== kind) this.flightSheets = { kind, pages: new Map() };
      const { pages } = this.flightSheets;
      if (!pages.has(page)) {
        const sheet = new Image();
        sheet.src = 'assets/flight/' + creatureArt[kind].file.replace('.gif', '-' + page + '.webp');
        pages.set(page, sheet);
      }
      return pages.get(page);
    }

    drawFlight(ctx, flight, pose, eye) {
      const { kind, progress } = flight;
      const art = creatureArt[kind];
      const dragon = kind === 'dragon';
      const frames = dragon ? 100 : kind === 'phoenix' ? 97 : 60;
      // The dragon's head leaves the right edge halfway through the source.
      // Hold the rising profile longer, then let the neck glide into the veil.
      const phase = dragon ? progress * (.53 + .47 * progress * progress) : progress;
      const cursor = clamp(phase) * (frames - 1);
      const page = Math.floor(cursor / 20);
      const image = this.flightSheet(kind, page);
      const pages = this.flightSheets.pages;
      if ((page + 1) * 20 < frames) this.flightSheet(kind, page + 1);
      pages.delete(page - 1);
      if (!image.complete || !image.naturalWidth) return image.complete ? 'error' : 'loading';
      const { w, sky, top } = this;
      const span = creatureSpan(art, w, sky) * pose.scale;
      const height = span * 9 / 16;
      const width = Math.ceil(span), rows = Math.ceil(height);
      if (!this.flightBuffer) this.flightBuffer = surface(1, 1);
      const buffer = this.flightBuffer;
      // Render in the source frame's coordinates, independent of display scale.
      const sw = image.naturalWidth / 5, sh = image.naturalHeight / 4;
      if (buffer.width !== sw || buffer.height !== sh) {
        buffer.width = sw;
        buffer.height = sh;
      }
      const layer = buffer.getContext('2d');
      layer.clearRect(0, 0, sw, sh);
      const paint = (index, alpha) => {
        const source = pages.get(Math.floor(index / 20));
        layer.globalAlpha = alpha;
        layer.drawImage(source, (index % 5) * sw, Math.floor(index % 20 / 5) * sh, sw, sh, 0, 0, sw, sh);
      };
      const index = Math.floor(cursor);
      const next = pages.get(Math.floor((index + 1) / 20));
      const blend = next?.naturalWidth && index + 1 < frames ? cursor - index : 0;
      layer.save();
      paint(index, 1 - blend);
      if (blend) {
        layer.globalCompositeOperation = 'lighter';
        paint(index + 1, blend);
      }
      layer.globalAlpha = 1;
      layer.globalCompositeOperation = 'destination-in';
      const feather = (gradient, start, end) => {
        gradient.addColorStop(0, 'transparent');
        gradient.addColorStop(start, '#000');
        gradient.addColorStop(end, '#000');
        gradient.addColorStop(1, 'transparent');
        layer.fillStyle = gradient;
        layer.fillRect(0, 0, sw, sh);
      };
      feather(layer.createLinearGradient(0, 0, sw, 0), dragon ? .42 : .18, dragon ? .85 : .88);
      feather(layer.createLinearGradient(0, 0, 0, sh), .18, art.large ? .67 : .82);
      layer.restore();

      // The head moves forward and dives in the supplied dragon footage.
      // Follow the neck gently while the tail passes under the same cloud.
      const anchorX = dragon ? .69 + .115 * smooth(phase / .72) : art.focus[0];
      // The crane dips between wing beats. Keep the head inside the cloud gap.
      const dip = kind === 'crane' ? .14 * smooth((phase - .50) / .16) * smooth((.93 - phase) / .16) : 0;
      const anchorY = dragon ? .29 + .18 * smooth((phase - .38) / .42) : art.focus[1] + dip;
      const x = w * pose.x, y = sky * ((dragon ? .50 : .43) + pose.arc);
      if (this.peekLayer?.width !== w || this.peekLayer.height !== Math.ceil(sky * 1.26)) {
        this.peekLayer = surface(w, Math.ceil(sky * 1.26));
      }
      const veil = this.peekLayer.getContext('2d');
      veil.clearRect(0, 0, w, this.peekLayer.height);
      veil.save();
      veil.translate(x, y);
      veil.scale(art.direction === pose.direction ? 1 : -1, 1);
      veil.drawImage(buffer, -width * anchorX, -rows * anchorY, width, rows);
      veil.restore();
      veil.save();
      veil.globalCompositeOperation = 'destination-in';
      const gap = veil.createLinearGradient(0, 0, 0, sky * 1.24);
      gap.addColorStop(0, 'transparent');
      gap.addColorStop(.18, '#000');
      gap.addColorStop(art.large ? .41 : .59, '#000');
      gap.addColorStop(art.large ? .76 : 1, 'transparent');
      veil.fillStyle = gap;
      veil.fillRect(0, 0, w, this.peekLayer.height);
      if (eye?.strength > .005) {
        const lightX = eye.x, lightY = eye.y - top;
        const height = this.peekLayer.height;
        const glowRadius = eye.radiusX * .72;
        if (this.flightRim?.width !== w || this.flightRim.height !== height) {
          this.flightRim = surface(w, height);
        }
        const rim = this.flightRim.getContext('2d');
        rim.clearRect(0, 0, w, height);
        rim.save();
        rim.drawImage(this.peekLayer, 0, 0);
        rim.globalCompositeOperation = 'destination-out';
        const dx = x - lightX, dy = y - lightY;
        const shift = Math.max(1, Math.hypot(dx, dy));
        rim.drawImage(this.peekLayer, 4 * dx / shift, 4 * dy / shift);
        rim.globalCompositeOperation = 'source-in';
        const gradient = rim.createRadialGradient(lightX, lightY, 0, lightX, lightY, glowRadius);
        gradient.addColorStop(0, 'rgba(255, 222, 154, ' + eye.strength * .62 + ')');
        gradient.addColorStop(1, 'rgba(255, 222, 154, 0)');
        rim.fillStyle = gradient;
        rim.fillRect(0, 0, w, height);
        rim.restore();
        veil.globalCompositeOperation = 'source-atop';
        veil.drawImage(this.flightRim, 0, 0);
      }
      veil.restore();
      ctx.save();
      ctx.globalAlpha = pose.visible * (art.large ? .91 : 1);
      ctx.drawImage(this.peekLayer, 0, top);
      ctx.restore();
      return 'drawn';
    }

    draw(frame) {
      if (!this.ctx) return;
      this.measure();
      const { ctx, w, h, top } = this;
      const flight = frame.flight;
      const pose = flight && creaturePose(flight.kind, flight.progress, flight.opacity);
      const animated = flight && this.foregroundContext;
      let front = ctx;
      if (animated) {
        this.creatureWindow.hidden = true;
        const { width, height } = this.canvas;
        if (this.foreground.width !== width || this.foreground.height !== height) {
          this.foreground.width = width;
          this.foreground.height = height;
        }
        this.foreground.hidden = false;
        front = this.foregroundContext;
        front.setTransform(width / w, 0, 0, height / h, 0, 0);
      } else {
        this.hideAnimatedCreature();
        this.flightSheets = null;
      }
      for (const layer of animated ? [ctx, front] : [ctx]) {
        layer.clearRect(0, 0, w, h);
      }
      if (frame.cloud >= .006) {
        this.cloudTextures();
        this.incomingClouds(ctx, frame);
        this.incomingClouds(ctx, frame, true);
      }
      // Let rising clouds pass behind the translucent toolbar. Only the
      // canopy, rain and flights stay within the editor's upper boundary.
      for (const layer of animated ? [ctx, front] : [ctx]) {
        layer.save();
        layer.beginPath();
        layer.rect(0, top, w, h - top);
        layer.clip();
      }
      if (frame.cloud >= .006) {
        const coverage = frame.cloud * frame.gathered;
        const eye = this.vortexLight(frame.size, frame.sunny, frame.time, coverage, pose);
        let volumeReady = false;
        const cloudTop = top + this.sky * Math.max(0, .36 - .66 * frame.size);
        const thickness = this.sky * mix(.28, 1.77, frame.size);
        if (coverage > .006) {
          this.volume ??= new window.BambooVolumeCloud();
          const center = eye.x / w;
          const flash = frame.strike ? Math.exp(-5.8 * (frame.time - frame.strike.start)) : 0;
          volumeReady = this.volume.render(w, thickness, {
            ...frame, vortexAngle: frame.vortexAngle ?? 0, center, coverage, growth: frame.size,
            light: [(eye.y - cloudTop) / thickness, eye.radiusX / w, eye.radiusY / thickness, eye.strength],
            opening: [pose?.x ?? center, pose?.opening ?? 0, (pose?.opening ?? 0) * frame.sunny, -(pose?.direction ?? 1)],
            flash: [.18 + .64 * (frame.strike?.side ?? .5), .32, .05, flash]
          }, this.quality);
          if (volumeReady) this.volume.draw(ctx, w, cloudTop, thickness, false, .78);
          this.vortex(ctx, frame, coverage, eye);
        }
        if (pose) {
          this.creatureCloudBank(ctx, frame, coverage, false, pose);
          const clouds = this.creatureClouds(pose, frame.time);
          if (this.drawFlight(ctx, flight, pose, eye) === 'error') {
            this.animatedCreature(flight, pose, frame.time);
          }
          this.creatureCloudBank(front, frame, coverage, true, pose);
          this.foregroundCreatureClouds(front, clouds, frame.sunny);
        }
        if (volumeReady) this.volume.draw(front, w, cloudTop, thickness, true, .46);
        // Narrow cover crops put the branch across the whole opening.
        const foliage = w < 760 ? 1 - .43 * (pose?.opening ?? 0) : 1;
        this.drawBamboo(front, Math.max(coverage, frame.cloud * .96) * foliage);
      }
      this.lightning(front, frame.strike, frame.time, frame.cloud);
      if (!frame.still) this.weather(front, frame);
      if (animated) front.restore();
      ctx.restore();
    }
  }

  window.BambooScene = Scene;
})();
