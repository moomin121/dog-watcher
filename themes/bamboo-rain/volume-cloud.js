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
    uniform vec4 uLight;
    uniform float uPhase;
    uniform int uSteps;
    out vec4 color;

    float noise(vec3 p) { return texture(uNoise, p / 32.0).r; }

    float cloudDensity(vec3 p) {
      float relativeX = p.x - uShape.y;
      float centerBand = exp(-relativeX * relativeX * 6.0);
      vec2 spiral = vec2(relativeX * 2.8, p.z);
      float radius = length(spiral);
      // Keep the spatial twist bounded. The phase moves the density through the turn
      // without winding it tighter every revolution.
      float turn = centerBand * (0.84 / (0.78 + radius) + 0.34 * sin(uPhase));
      mat2 curl = mat2(cos(turn), -sin(turn), sin(turn), cos(turn));
      vec2 flow = mix(vec2(p.x * 3.6, p.z), curl * spiral + vec2(uShape.y * 3.6, 0.0), centerBand * 0.77);
      vec3 wind = vec3(sin(uPhase) * 0.54, sin(uPhase * 2.0) * 0.11, cos(uPhase) * 0.48);
      vec3 q = vec3(flow.x * clamp(uShape.x * 0.30, 1.9, 3.7), p.y * 4.2, flow.y * 2.4) - wind;
      float shape = noise(q);
      float detail = noise(q * 2.15 + vec3(5.2, 3.6, 8.4) + wind * 0.65);
      float wisps = noise(q * 4.3 + vec3(3.7, 6.2, 1.3));
      float nearBank = smoothstep(-0.32, 0.32, p.z);
      float lobes = noise(vec3(flow.x * 1.55 + 3.1, 7.3 - wind.y, flow.y * 1.4 + 12.0) - wind);
      float billow = smoothstep(0.27, 0.72, lobes);
      float loft = mix(0.47, 0.34 + billow * 0.43, nearBank) + uWeather.y * 0.091;
      loft += centerBand * uWeather.y * 0.085;
      float bottom = loft + (shape - 0.49) * 0.37 + (detail - 0.5) * 0.16;
      float edge = smoothstep(-0.05, 0.16, bottom - p.y);
      float cap = 1.0 - smoothstep(0.64, 1.04, abs(p.z));
      float body = shape * 0.70 + detail * 0.21 + wisps * 0.09;
      float density = edge * cap * smoothstep(mix(0.20, 0.36, nearBank), mix(0.68, 0.67, nearBank), body);
      float outerRadius = mix(0.027, 0.64, uWeather.y);
      float footprint = 1.0 - smoothstep(outerRadius * 0.72, outerRadius,
        abs(relativeX) + (detail - 0.5) * min(0.08, outerRadius * 0.25));
      density *= footprint;
      if (uOpening.z > 0.001) {
        // Displaced density makes the opening's contour belong to the cloud itself.
        float openingPerspective = 1.0 - p.z * 0.16;
        vec2 openingCenter = vec2(uShape.y, -p.z * 0.10)
          + vec2(uOpening.x - uShape.y, uOpening.y) * openingPerspective;
        float slitWidth = mix(0.28, 0.22, smoothstep(2.0, 3.4, uShape.x));
        float slit = length((p.xy - openingCenter) / vec2(mix(0.10, slitWidth, uOpening.z), 0.20)
          + vec2(0.0, (detail - 0.5) * 0.94));
        density *= 1.0 - uOpening.z * 0.92 * (1.0 - smoothstep(0.12, 1.14, slit));
        // A nearer lobe crosses the animal's trailing body as the cloud opens.
        vec2 veilCenter = openingCenter + vec2(uOpening.w * 0.16, 0.32);
        float veil = length((p.xy - veilCenter) / vec2(0.21, 0.22) + vec2(0.0, (detail - 0.5) * 0.72));
        density += uOpening.z * nearBank * cap * (1.0 - smoothstep(0.35, 1.16, veil))
          * smoothstep(0.23, 0.71, body) * 1.45;
      }
      float eye = length(vec2(relativeX * 6.6, p.z + (shape - 0.49) * 0.7));
      float aboveEye = smoothstep(0.10, 0.42, p.y);
      density *= 1.0 - 0.53 * aboveEye * (1.0 - smoothstep(0.23, 1.08, eye));
      // Leave a shallow eye through the front bank to show the rear spiral.
      float aperture = length(vec2((p.x - uShape.y) / 0.25, (p.y - 0.40) / 0.24));
      density *= mix(1.0, 0.38 + 0.62 * smoothstep(0.28, 1.0, aperture), nearBank);
      vec2 centerLight = vec2((p.x - uShape.y) / max(uLight.y * 0.32, 0.015),
        (p.y - uLight.x) / max(uLight.z * 0.66, 0.08));
      float eyeOpening = 1.0 - smoothstep(0.25, 1.01, length(centerLight));
      density *= 1.0 - uLight.w * eyeOpening * mix(0.28, 0.71, nearBank);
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
        vec3 p = vec3((uv.x - uShape.y) * perspective + uShape.y, uv.y * perspective - z * 0.10, z);
        float density = cloudDensity(p);
        if (density < 0.005) continue;
        vec3 offset = vec3(uShape.y - p.x, uLight.x - p.y, -0.12 - p.z);
        vec3 towardEye = normalize(vec3(offset.x * uShape.x, offset.yz) + vec3(0.0001));
        vec2 radial = offset.xy / max(uLight.yz, vec2(0.01));
        float distanceToEye = length(radial);
        float eyeReach = exp(-distanceToEye * distanceToEye * 2.0 - abs(offset.z) * 0.55);
        vec3 lightDirection = normalize(mix(sun, towardEye, min(0.68, uLight.w * eyeReach)));
        vec3 stepToLight = vec3(lightDirection.x / uShape.x, lightDirection.yz);
        float lightward = cloudDensity(p + stepToLight * 0.09);
        float shade = lightward * 0.66 + cloudDensity(p + stepToLight * 0.25) * 0.63;
        float daylight = exp(-shade * 2.25);
        float silverLining = clamp((density - lightward) * 2.7, 0.0, 0.60);
        float light = clamp(daylight * 0.79 + silverLining + 0.14, 0.0, 1.0);
        vec3 base = mix(vec3(0.32, 0.40, 0.48), vec3(0.99, 0.985, 0.96), light);
        base = mix(base, vec3(0.63, 0.72, 0.78), nearBank ? 0.0 : 0.27);
        float azimuth = atan(-radial.y, -radial.x);
        float hue = azimuth - uPhase + 0.36;
        vec3 spectrum = 0.73 + 0.29 * cos(hue + vec3(0.0, -2.094, 2.094));
        // Tint the cloud itself in the outer part of the light. Purely
        // additive color saturates to white where the volume is already lit.
        float outerColor = smoothstep(0.17, 0.58, distanceToEye);
        float hueReach = 1.0 - smoothstep(0.60 + uWeather.z * 0.43, 0.97 + uWeather.z * 0.54, distanceToEye);
        // Let light through the thinner edges while retaining shade inside thick clouds.
        float cloudLight = 1.0 - smoothstep(0.49, 0.79, uv.y);
        float transmittedLight = daylight * exp(-density * 1.65);
        float litEdge = clamp(transmittedLight * 0.65 + silverLining, 0.0, 1.0);
        float colorWeight = uWeather.z * outerColor * hueReach * cloudLight * (0.48 + 0.42 * litEdge);
        vec3 tintedCloud = spectrum * (0.50 + 0.46 * light);
        base = mix(base, tintedCloud, colorWeight);
        float gold = eyeReach * (1.0 - outerColor * 0.72) * (0.38 + 0.62 * litEdge);
        float iridescence = outerColor * hueReach * litEdge * 0.66;
        vec3 scatteredLight = vec3(1.0, 0.86, 0.62) * gold + spectrum * iridescence;
        base += (1.0 - base) * scatteredLight * uLight.w * cloudLight;
        // Lift the colored highlights along thin cloud edges without filling the shadows.
        float rimLight = uLight.w * cloudLight * outerColor * hueReach * litEdge * litEdge;
        base += (spectrum - 0.44) * rimLight * 0.85;
        vec2 openingOffset = (p.xy - uOpening.xy) * vec2(5.0, 3.6);
        float openingLight = exp(-dot(openingOffset, openingOffset));
        base += vec3(0.15, 0.095, 0.05) * openingLight * uOpening.z * uWeather.z * litEdge;
        vec3 fromFlash = (p - uFlash.xyz) * vec3(5.3, 3.6, 1.35);
        base += vec3(0.50, 0.61, 0.70) * exp(-dot(fromFlash, fromFlash)) * uFlash.w
          * (0.45 + daylight * 0.55);
        float alpha = 1.0 - exp(-density * stepSize * (nearBank ? 5.7 : 3.1) * uWeather.x);
        alpha *= smoothstep(0.0, 0.30, uv.y) * (1.0 - smoothstep(0.61, 0.97, uv.y));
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
      this.uniforms = Object.fromEntries(['Resolution', 'Shape', 'Weather', 'Opening', 'Flash', 'Light', 'Phase', 'Steps']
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
      const scale = quality < 1 ? .29 : .46;
      const pixels = Math.min(720, Math.ceil(width * scale));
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
      gl.uniform4fv(uniforms.Light, frame.light);
      gl.uniform1f(uniforms.Phase, frame.vortexAngle % (2 * Math.PI));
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
