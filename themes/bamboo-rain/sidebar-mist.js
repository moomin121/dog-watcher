/* Water mist drifting up the left sidebar of the bamboo-rain theme.
 * A low-resolution noise field is rendered each frame and stretched over the translucent panel. */
(() => {
  'use strict';
  const clamp = x => Math.max(0, Math.min(1, x));
  const smooth = v => { const t = clamp(v); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => a + (b - a) * t;
  const WIDTH = 72;

  function noiseTable(seed) {
    const grid = new Float32Array(128 * 128);
    let state = seed;
    for (let i = 0; i < grid.length; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      grid[i] = state / 4294967296;
    }
    return (x, y) => {
      const a = Math.floor(x), b = Math.floor(y);
      const u = smooth(x - a), v = smooth(y - b);
      const g = (c, r) => grid[(r & 127) * 128 + (c & 127)];
      return mix(mix(g(a, b), g(a + 1, b), u), mix(g(a, b + 1), g(a + 1, b + 1), u), v);
    };
  }

  class SidebarMist {
    constructor(host) {
      this.host = host;
      this.canvas = host && host.querySelector('.sidebar-mist');
      this.ctx = this.canvas && this.canvas.getContext('2d');
      this.noise = noiseTable(40719);
      this.intensity = 0;
      this.rows = 0;
    }

    level() { return this.intensity; }

    render(intensity, time) {
      this.intensity = intensity;
      const { ctx, canvas, host } = this;
      if (!ctx) return;
      const rect = host.getBoundingClientRect();
      if (!rect.width || document.body.classList.contains('sidebar-collapsed')) return;
      if (intensity < .004) {
        if (this.rows) ctx.clearRect(0, 0, canvas.width, canvas.height);
        this.rows = 0;
        return;
      }
      const rows = Math.max(48, Math.round(WIDTH * rect.height / rect.width));
      if (canvas.width !== WIDTH || canvas.height !== rows) {
        canvas.width = WIDTH;
        canvas.height = rows;
        this.image = ctx.createImageData(WIDTH, rows);
      }
      this.rows = rows;
      const data = this.image.data;
      const flow = time * .05;
      for (let y = 0; y < rows; y++) {
        const v = y / rows;
        // Mist thickens toward the ground and toward the rain side of the panel.
        const shape = mix(.5, 1, smooth(v * 1.3));
        for (let x = 0; x < WIDTH; x++) {
          const u = x / WIDTH;
          const n = .55 * this.noise(u * 3.2 + flow * .7, v * 6.5 - flow * 2.1)
            + .30 * this.noise(u * 7.4 - flow, v * 13 - flow * 3.4)
            + .15 * this.noise(u * 15 + flow * 1.6, v * 26 - flow * 5.2);
          const wisps = smooth((n - .34) / .40);
          const side = .62 + .38 * smooth(u * 1.6);
          const alpha = intensity * wisps * shape * side * .46;
          const i = (y * WIDTH + x) * 4;
          data[i] = 214;
          data[i + 1] = 234;
          data[i + 2] = 231;
          data[i + 3] = Math.round(alpha * 255);
        }
      }
      ctx.putImageData(this.image, 0, 0);
    }
  }

  window.BambooSidebarMist = SidebarMist;
})();
