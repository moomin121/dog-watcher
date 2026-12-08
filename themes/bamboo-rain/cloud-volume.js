/* Volumetric cloud sprites for the bamboo-rain theme.
 * A cloud is modelled as a union of spheres in 3D and projected to a height field. The field is
 * softened, given billow texture, then lit with surface normals and horizon-mapped self shadows.
 * The silhouette frays into fibres so the rim follows the reference cloud image. */
(() => {
  'use strict';
  const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
  const smooth = v => { const t = clamp(v); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => a + (b - a) * t;
  const fraction = x => x - Math.floor(x);

  function random(seed) {
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function noiseTable(seed) {
    const grid = new Float32Array(128 * 128);
    const rng = random(seed);
    for (let i = 0; i < grid.length; i++) grid[i] = rng();
    return (x, y) => {
      const a = Math.floor(x), b = Math.floor(y);
      const u = smooth(x - a), v = smooth(y - b);
      const g = (c, r) => grid[(r & 127) * 128 + (c & 127)];
      return mix(mix(g(a, b), g(a + 1, b), u), mix(g(a, b + 1), g(a + 1, b + 1), u), v);
    };
  }

  function hsl(h, s, l) {
    const channel = n => {
      const k = (n + h * 12) % 12;
      return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    return [channel(0), channel(8), channel(4)];
  }

  // Separable box blur over a float field.
  function blurField(values, width, height, radius) {
    const window = radius * 2 + 1;
    const pass = (source, target, stride, line, count, lines) => {
      for (let l = 0; l < lines; l++) {
        const base = l * line;
        let sum = 0;
        for (let k = -radius; k <= radius; k++) sum += source[base + clamp(k, 0, count - 1) * stride];
        for (let i = 0; i < count; i++) {
          target[base + i * stride] = sum / window;
          sum += source[base + clamp(i + radius + 1, 0, count - 1) * stride]
            - source[base + clamp(i - radius, 0, count - 1) * stride];
        }
      }
    };
    const middle = new Float32Array(values.length), out = new Float32Array(values.length);
    pass(values, middle, 1, width, width, height);
    pass(middle, out, width, 1, height, width);
    return out;
  }

  const FLOOR = -1.35;
  const LIGHT = (() => {
    const v = [-.36, -.58, .80], length = Math.hypot(...v);
    return v.map(x => x / length);
  })();
  const SHADOW = [.40, .48, .62], LIT = [1, .99, .97], HAZE = [.58, .68, .79];

  // Sphere layout of one cloud: a heavy core, an arch of lobes with sub-lobes, a crown and a fringe.
  function puffsFor(width, height, seed, lobes) {
    const rng = random(seed);
    const radius = height * .27;
    const centerY = height * .60;
    const puffs = [];
    const add = (x, y, z, r) => puffs.push({ x, y, z, r, sx: rng() * 40, sy: rng() * 40 });
    for (const u of [.34, .5, .66]) {
      add(width * (u + (rng() - .5) * .06), centerY + (rng() - .5) * radius * .2, (rng() - .5) * .4,
        radius * (.90 + rng() * .2));
    }
    for (let i = 0; i < lobes; i++) {
      const u = lobes > 1 ? i / (lobes - 1) : .5;
      const arch = Math.sin(u * Math.PI);
      const x = width * mix(.12, .88, u) + (rng() - .5) * width * .035;
      const y = centerY + radius * (.18 - .55 * arch) + (rng() - .5) * radius * .22;
      const r = radius * (.36 + .30 * arch + rng() * .12);
      add(x, y, (rng() - .5) * .9, r);
      // Sub-lobes ride in front of and above their parent so the face reads as billows.
      add(x + (rng() - .5) * r * 1.1, y - r * (.25 + rng() * .35), r * (.45 + rng() * .4),
        r * (.45 + rng() * .3));
      if (rng() < .6) add(x + (rng() - .5) * r * 1.4, y + (rng() - .3) * r * .5, (rng() - .5) * .9,
        r * (.38 + rng() * .3));
    }
    for (let i = 0; i < Math.max(4, lobes); i++) {
      add(width * mix(.2, .8, rng()), centerY - radius * (.70 + rng() * .30), .2 + rng() * .8,
        radius * (.22 + rng() * .16));
    }
    for (let i = 0; i < 22; i++) {
      add(width * (rng() < .5 ? mix(.04, .25, rng()) : mix(.75, .96, rng())),
        centerY + radius * (-.45 + rng() * 1.05), (rng() - .5) * 1.3, radius * (.10 + rng() * .13));
    }
    return { puffs, radius, centerY };
  }

  function buildCloud({ seed = 1, size = 560, lobes = 10, hueOffset = 0, raggedness = .13 } = {}) {
    const width = size, height = Math.round(size * .62);
    const { puffs, radius, centerY } = puffsFor(width, height, seed, lobes);
    const rim = noiseTable(seed * 7 + 13);
    const crumble = noiseTable(seed * 3 + 101);
    const billow = noiseTable(seed * 11 + 57);
    const front = new Float32Array(width * height).fill(FLOOR);
    const back = new Float32Array(width * height).fill(-FLOOR);

    for (const puff of puffs) {
      const reach = puff.r * (1 + raggedness * 1.6) + 2;
      const x0 = Math.max(0, Math.floor(puff.x - reach)), x1 = Math.min(width - 1, Math.ceil(puff.x + reach));
      const y0 = Math.max(0, Math.floor(puff.y - reach)), y1 = Math.min(height - 1, Math.ceil(puff.y + reach));
      const inner = puff.r * .72;
      for (let y = y0; y <= y1; y++) {
        const dy = y + .5 - puff.y;
        for (let x = x0; x <= x1; x++) {
          const dx = x + .5 - puff.x;
          const distance = Math.hypot(dx, dy);
          let edge = puff.r;
          if (distance > inner) {
            // Fibrous rim: the silhouette breathes with the noise so it frays like the reference.
            const angle = Math.atan2(dy, dx);
            const cos = Math.cos(angle), sin = Math.sin(angle);
            const fiber = .55 * rim(cos * 2.4 + puff.sx, sin * 2.4 + puff.sy)
              + .45 * rim(cos * 7.5 + puff.sy, sin * 7.5 + puff.sx);
            edge *= 1 + raggedness * ((fiber - .5) * 2.6);
            if (distance >= edge) continue;
          }
          const half = Math.sqrt(Math.max(0, edge * edge - distance * distance)) / edge;
          const i = y * width + x;
          const near = puff.z + half, far = puff.z - half;
          if (near > front[i]) front[i] = near;
          if (far < back[i]) back[i] = far;
        }
      }
    }

    const softFront = blurField(front, width, height, Math.round(size * .014));
    const softBack = blurField(back, width, height, Math.round(size * .014));
    const white = new ImageData(width, height), colored = new ImageData(width, height);
    const haze = new ImageData(width, height);
    const zScale = radius * .95;
    const step = radius * .19;
    const march = Math.round(-LIGHT[0] / LIGHT[2] * step), lift = Math.round(-LIGHT[1] / LIGHT[2] * step);
    const at = (x, y) => softFront[clamp(y, 0, height - 1) * width + clamp(x, 0, width - 1)];

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        const thickness = softFront[i] - softBack[i];
        if (thickness <= 0) continue;
        const body = smooth(thickness / .5);
        const relief = (billow(x * .038, y * .038) - .5) * .34 * body;
        const slopeX = (at(x + 1, y) - at(x - 1, y)) * .5 / zScale + relief * .6;
        const slopeY = (at(x, y + 1) - at(x, y - 1)) * .5 / zScale + relief * .6;
        const nx = clamp(-slopeX, -3.5, 3.5), ny = clamp(-slopeY, -3.5, 3.5);
        const inverse = 1 / Math.hypot(nx, ny, 1);
        const diffuse = Math.max(0, (nx * LIGHT[0] + ny * LIGHT[1] + LIGHT[2]) * inverse);
        let shadow = 1;
        for (let s = 1; s <= 6; s++) {
          const t = s * step;
          const clearance = softFront[i] + relief + t / zScale - at(x + march * s, y + lift * s);
          shadow = Math.min(shadow, smooth((clearance + .05) / .26));
        }
        const belly = smooth((y + .5 - (centerY - radius * .15)) / (radius * 1.15));
        const thin = 1 - smooth(thickness / .5);
        let light = smooth((diffuse * mix(.45, 1, shadow) + thin * .12 - .12) / .62);
        light *= mix(1, .62, belly * .8);
        // Thin rims scatter light forward, so the silhouette glows instead of outlining the cloud.
        light = mix(light, .93, thin * .5);
        light = clamp(light);
        const depth = 1 - smooth((softFront[i] + .8) / 1.6);
        // Edges crumble into fibres instead of ending in a clean vector outline.
        const grain = mix(1, smooth((crumble(x * .07, y * .07) * .62 + crumble(x * .19 + 9, y * .19) * .38 - .26) / .36),
          thin * thin * 1.25);
        const alpha = smooth(thickness / .06) * (.55 + .45 * smooth(thickness / .45)) * grain;
        const offset = i * 4;
        for (let c = 0; c < 3; c++) {
          const base = mix(SHADOW[c], LIT[c], light);
          white.data[offset + c] = Math.round(mix(HAZE[c], base, 1 - depth * .34) * 255);
          haze.data[offset + c] = Math.round(mix(HAZE[c], base * .90, .40) * 255);
        }
        const hue = fraction(x / width * 1.1 + y / height * .30 + hueOffset);
        const saturation = .64 * smooth((light - .34) / .40) * (1 - smooth((light - .86) / .14) * .75)
          * (1 - belly * .25);
        const pigment = hsl(hue, 1, .72);
        for (let c = 0; c < 3; c++) {
          colored.data[offset + c] = Math.round(255 * clamp(
            mix(white.data[offset + c] / 255, pigment[c] * (.45 + .62 * light), saturation)));
        }
        white.data[offset + 3] = colored.data[offset + 3] = haze.data[offset + 3] = Math.round(alpha * 255);
      }
    }
    const paint = image => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').putImageData(image, 0, 0);
      return canvas;
    };
    return { white: paint(white), colored: paint(colored), haze: paint(haze), width, height };
  }

  function buildSet(count = 6) {
    return Array.from({ length: count }, (_, i) => buildCloud({
      seed: 9176 + i * 613, lobes: 9 + (i * 2) % 5, hueOffset: i * .37, raggedness: .11 + (i % 3) * .025
    }));
  }

  window.BambooCloudVolume = { buildSet, buildCloud, LIGHT, smooth };
})();
