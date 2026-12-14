(() => {
  'use strict';

  const vertex = `#version 300 es
    void main() {
      vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
      gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
    }
  `;

  const fragment = `#version 300 es
    precision highp float;
    precision mediump sampler3D;
    uniform sampler3D uNoise;
    uniform vec2 uResolution;
    uniform vec2 uShape;
    uniform vec3 uWeather;
    uniform vec4 uOpening;
    uniform vec4 uFlash;
    uniform float uTime;
    uniform int uSteps;
    out vec4 color;

    float noise(vec3 p) { return texture(uNoise, p / 32.0).r; }

    float cloudDensity(vec3 p) {
      float relativeX = p.x - uShape.y;
      float centerBand = exp(-relativeX * relativeX * 6.0);
      // The rotating current curves the clouds near the center of the wider bank.
      vec2 spiral = vec2(relativeX * 2.8, p.z);
      float radius = length(spiral);
      float turn = centerBand * (0.84 / (0.78 + radius) + uTime * 0.065);
      mat2 curl = mat2(cos(turn), -sin(turn), sin(turn), cos(turn));
      vec2 flow = mix(vec2(p.x * 3.6, p.z), curl * spiral + vec2(uShape.y * 3.6, 0.0), centerBand * 0.77);
      vec3 wind = vec3(uTime * 0.056, -uTime * 0.014, uTime * 0.039);
      // Rounder lobes: a wide, shallow sky would otherwise smear the noise into horizontal streaks.
      vec3 q = vec3(flow.x * clamp(uShape.x * 0.58, 2.6, 6.4), p.y * 3.1, flow.y * 2.4) - wind;
      float shape = noise(q);
      float detail = noise(q * 2.15 + vec3(5.2, 3.6, 8.4) + wind * 0.65);
      float wisps = noise(q * 4.3 + vec3(3.7, 6.2, 1.3));
      float nearBank = smoothstep(-0.32, 0.32, p.z);
      float lobes = noise(vec3(flow.x * 2.35 + 3.1, 7.3 - wind.y, flow.y * 1.6 + 12.0) - wind);
      float billow = smoothstep(0.27, 0.72, lobes);
      float loft = mix(0.47, 0.34 + billow * 0.43, nearBank) + uWeather.y * 0.091;
      loft += centerBand * uWeather.y * 0.085;
      float bottom = loft + (shape - 0.49) * 0.37 + (detail - 0.5) * 0.16;
      float edge = smoothstep(-0.05, 0.16, bottom - p.y);
      float cap = 1.0 - smoothstep(0.64, 1.04, abs(p.z));
      float body = shape * 0.70 + detail * 0.21 + wisps * 0.09;
      float density = edge * cap * smoothstep(mix(0.20, 0.36, nearBank), mix(0.68, 0.67, nearBank), body);
      // The outer banks establish first and merge across the center as clouds gather.
      float middle = 1.0 - smoothstep(0.10, 0.48, abs(p.x - 0.5));
      density *= 1.0 - middle * (1.0 - smoothstep(0.17, 0.81, uWeather.x)) * 0.70;
      // Displaced density makes the opening's contour belong to the cloud itself.
      float slit = length(vec2((p.x - uOpening.x) / mix(0.12, 0.28, uOpening.y),
        (p.y - (0.43 + p.z * 0.07)) / 0.24 + (detail - 0.5) * 0.94));
      density *= 1.0 - uOpening.y * 0.93 * (1.0 - smoothstep(0.14, 1.30, slit)) * mix(0.45, 1.0, nearBank);
      // A nearer lobe crosses the animal's trailing body as the cloud opens.
      float veilX = uOpening.x + uOpening.w * 0.136;
      float veil = length(vec2((p.x - veilX) / 0.25,
        (p.y - 0.68) / 0.22 + (detail - 0.5) * 0.72));
      density += uOpening.y * nearBank * cap * (1.0 - smoothstep(0.35, 1.16, veil))
        * smoothstep(0.23, 0.71, body) * 1.45;
      float eye = length(vec2(relativeX * 6.6, p.z + (shape - 0.49) * 0.7));
      float aboveEye = smoothstep(0.10, 0.42, p.y);
      density *= 1.0 - 0.53 * aboveEye * (1.0 - smoothstep(0.23, 1.08, eye));
      // Leave a shallow eye through the front bank to show the rear spiral.
      float aperture = length(vec2((p.x - uShape.y) / 0.25, (p.y - 0.40) / 0.24));
      density *= mix(1.0, 0.38 + 0.62 * smoothstep(0.28, 1.0, aperture), nearBank);
      return density;
    }

    void main() {
      float stride = uResolution.y + 2.0;
      float row = mod(gl_FragCoord.y, stride);
      if (row >= uResolution.y) {
        color = vec4(0.0);
        return;
      }
      bool nearBank = gl_FragCoord.y >= stride;
      vec2 uv = vec2(gl_FragCoord.x, row) / uResolution;
      uv.y = 1.0 - uv.y;
      float stepSize = 0.94 / float(uSteps);
      vec3 radiance = vec3(0.0);
      float transmission = 1.0;
      vec3 sun = normalize(vec3(-0.62, -0.52, 0.58));
      for (int i = 0; i < 14; i++) {
        if (i >= uSteps) break;
        float z = (nearBank ? 0.91 : -0.03) - (float(i) + 0.5) * stepSize;
        float perspective = 1.0 - z * 0.16;
        vec3 p = vec3((uv.x - 0.5) * perspective + 0.5, uv.y * perspective - z * 0.10, z);
        float density = cloudDensity(p);
        if (density < 0.005) continue;
        float lightward = cloudDensity(p + sun * 0.09);
        float shade = lightward * 0.66 + cloudDensity(p + sun * 0.25) * 0.63;
        float daylight = exp(-shade * 2.25);
        float silverLining = clamp((density - lightward) * 2.7, 0.0, 0.60);
        float light = clamp(daylight * 0.60 + silverLining + 0.36, 0.0, 1.0);
        // White clouds: the shaded parts keep only a light blue-grey, as on a bright sky.
        vec3 base = mix(vec3(0.76, 0.84, 0.93), vec3(1.0, 1.0, 1.0), light);
        base = mix(base, vec3(0.82, 0.89, 0.97), nearBank ? 0.0 : 0.30);
        float fringe = (1.0 - smoothstep(0.20, 0.62, density)) * smoothstep(0.22, 0.80, daylight);
        float arc = (p.x - uShape.y) * 5.5 + p.y * 1.4 + p.z * 0.24;
        vec3 pastel = 0.84 + 0.16 * cos(arc * 2.5 + vec3(0.0, 2.094, 4.189));
        // Colour only the sunlit fringe; tinted shadow reads as dirt on a pale sky.
        float sunlit = 0.25 + 0.75 * smoothstep(0.55, 1.0, light);
        base = mix(base, pastel * 0.52 + base * 0.48, uWeather.z * fringe * 0.72 * sunlit);
        float openingLight = exp(-9.0 * abs(p.x - uOpening.x) - 4.0 * abs(p.y - 0.46));
        base += vec3(0.30, 0.19, 0.09) * openingLight * uOpening.z * (0.38 + daylight * 0.62);
        vec3 fromFlash = (p - uFlash.xyz) * vec3(5.3, 3.6, 1.35);
        base += vec3(0.50, 0.61, 0.70) * exp(-dot(fromFlash, fromFlash)) * uFlash.w
          * (0.45 + daylight * 0.55);
        float alpha = 1.0 - exp(-density * stepSize * (nearBank ? 5.7 : 3.1) * uWeather.x);
        alpha *= 1.0 - smoothstep(0.81, 0.99, uv.y);
        radiance += base * alpha * transmission;
        transmission *= 1.0 - alpha;
        if (transmission < 0.025) break;
      }
      color = vec4(min(radiance, vec3(1.0 - transmission)), 1.0 - transmission);
    }
  `;

  function noiseVolume() {
    const size = 32;
    const values = new Uint8Array(size ** 3);
    let seed = 14749;
    for (let i = 0; i < values.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      values[i] = seed >>> 24;
    }
    return values;
  }

  class VolumeCloud {
    constructor() {
      this.canvas = document.createElement('canvas');
      const gl = this.canvas.getContext('webgl2', {
        alpha: true, premultipliedAlpha: true, antialias: false, depth: false,
        preserveDrawingBuffer: true
      });
      if (!gl) return;
      const program = gl.createProgram();
      const shaders = [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].map(([type, source]) => {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
        return shader;
      });
      gl.linkProgram(program);
      for (const shader of shaders) gl.deleteShader(shader);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program);
        return;
      }
      gl.useProgram(program);
      this.uniforms = Object.fromEntries(['Resolution', 'Shape', 'Weather', 'Opening', 'Flash', 'Time', 'Steps']
        .map(name => [name, gl.getUniformLocation(program, 'u' + name)]));
      gl.bindTexture(gl.TEXTURE_3D, gl.createTexture());
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, 32, 32, 32, 0, gl.RED, gl.UNSIGNED_BYTE, noiseVolume());
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      this.gl = gl;
      this.nextFrame = -Infinity;
      this.canvas.addEventListener('webglcontextlost', () => { this.gl = null; });
    }

    render(width, height, frame, quality) {
      const { gl, canvas, uniforms } = this;
      if (!gl || gl.isContextLost()) return false;
      const scale = quality < 1 ? .40 : .64;
      const pixels = Math.min(960, Math.ceil(width * scale));
      const rows = Math.max(24, Math.ceil(height * scale));
      const packedHeight = rows * 2 + 2;
      const resized = pixels !== canvas.width || packedHeight !== canvas.height;
      if (resized) {
        canvas.width = pixels;
        canvas.height = packedHeight;
      }
      const flashing = frame.flash[3] > .006 || this.flashing;
      if (!resized && !frame.still && !flashing && frame.time < this.nextFrame) return true;
      this.nextFrame = Math.max(this.nextFrame + 1 / 24, frame.time);
      this.flashing = frame.flash[3] > .006;
      gl.viewport(0, 0, pixels, packedHeight);
      gl.uniform2f(uniforms.Resolution, pixels, rows);
      gl.uniform2f(uniforms.Shape, width / height, frame.center);
      gl.uniform3f(uniforms.Weather, frame.coverage, frame.growth, frame.sunny);
      gl.uniform4fv(uniforms.Opening, frame.opening);
      gl.uniform4fv(uniforms.Flash, frame.flash);
      gl.uniform1f(uniforms.Time, frame.time);
      gl.uniform1i(uniforms.Steps, quality < 1 ? 8 : 12);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return true;
    }

    draw(ctx, width, top, height, near, opacity) {
      const { canvas } = this;
      const rows = (canvas.height - 2) / 2;
      ctx.save();
      ctx.globalAlpha = opacity;
      ctx.drawImage(canvas, 0, near ? 0 : rows + 2, canvas.width, rows, 0, top, width, height);
      ctx.restore();
    }
  }

  window.BambooVolumeCloud = VolumeCloud;
})();
