/**
 * Shader effects: sky, the water around the island, rain, snow, splashes, chimney smoke, LED screens,
 * search lights and the final colour grade. All share one set of uniforms that the engine updates.
 */
import * as THREE from "three";

export type Uniforms = {
  uTime: { value: number };
  uNight: { value: number };
  uRain: { value: number };
  uSnow: { value: number };
  uClouds: { value: number };
  uFlash: { value: number };
  uEra: { value: number };
  uSkyTop: { value: THREE.Color };
  uSkyBottom: { value: THREE.Color };
  uGlow: { value: THREE.Color };
  uSunDir: { value: THREE.Vector3 };
  uRes: { value: THREE.Vector2 };
  uScale: { value: number };
};

export function createUniforms(): Uniforms {
  return {
    uTime: { value: 0 },
    uNight: { value: 0 },
    uRain: { value: 0 },
    uSnow: { value: 0 },
    uClouds: { value: 0.3 },
    uFlash: { value: 0 },
    uEra: { value: 1 },
    uSkyTop: { value: new THREE.Color() },
    uSkyBottom: { value: new THREE.Color() },
    uGlow: { value: new THREE.Color(1, 0.7, 0.4) },
    uSunDir: { value: new THREE.Vector3(1, 1, 0.5) },
    uRes: { value: new THREE.Vector2(1, 1) },
    uScale: { value: 40 },
  };
}

const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
    return v;
  }
`;

/** A full-screen quad behind everything: gradient, clouds, stars, moon, lightning. */
export function createSky(u: Uniforms) {
  const material = new THREE.ShaderMaterial({
    uniforms: u,
    depthWrite: false,
    depthTest: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSkyTop, uSkyBottom;
      uniform float uNight, uTime, uClouds, uRain, uFlash, uEra;
      uniform vec2 uRes;
      varying vec2 vUv;
      ${NOISE}
      void main() {
        float aspect = uRes.x / uRes.y;
        vec2 uv = vUv;
        vec3 col = mix(uSkyBottom, uSkyTop, smoothstep(0.0, 1.0, uv.y));
        float clear = (1.0 - uClouds * 0.85) * (1.0 - uRain);
        // stars
        vec2 sp = uv * vec2(aspect, 1.0) * 150.0;
        vec2 cell = floor(sp);
        float h = hash(cell);
        float star = step(0.986, h) * (1.0 - smoothstep(0.0, 0.45, length(fract(sp) - 0.5)));
        col += vec3(0.85, 0.92, 1.0) * star * (0.55 + 0.45 * sin(uTime * 2.0 + h * 80.0)) * uNight * clear * 1.6;
        // moon
        vec2 mp = (uv - vec2(0.84, 0.83)) * vec2(aspect, 1.0);
        float d = length(mp);
        float craters = fbm(mp * 90.0) * 0.25;
        col += vec3(0.95, 0.96, 1.0) * (1.0 - smoothstep(0.03, 0.034, d)) * (0.8 - craters) * uNight * (1.0 - uRain) * (1.0 - uClouds * 0.7);
        col += vec3(0.35, 0.45, 0.8) * exp(-d * 10.0) * 0.18 * uNight * clear;
        // clouds, drifting
        vec2 cp = uv * vec2(aspect, 1.0) * 2.6 + vec2(uTime * 0.012, uTime * 0.002);
        float c = fbm(cp) * 0.7 + fbm(cp * 2.3 - uTime * 0.02) * 0.3;
        float cover = mix(0.2, 0.92, max(uClouds, uRain));
        float cm = smoothstep(1.0 - cover, 1.0 - cover + 0.3, c);
        vec3 lit = mix(vec3(1.0, 0.98, 0.95), vec3(0.55, 0.6, 0.68), uRain);
        vec3 cloudCol = mix(lit, vec3(0.08, 0.1, 0.16) + uSkyBottom * 0.4, uNight);
        float edge = smoothstep(0.0, 0.25, c - (1.0 - cover));
        col = mix(col, cloudCol * (0.85 + 0.15 * edge), cm * 0.8);
        // neon haze from below in the last era
        col += vec3(0.55, 0.25, 0.6) * 0.1 * uNight * step(4.5, uEra) * (1.0 - smoothstep(0.0, 0.55, uv.y));
        col += vec3(0.0, 0.6, 0.8) * 0.06 * uNight * step(4.5, uEra) * (1.0 - smoothstep(0.0, 0.3, abs(uv.y - 0.25)));
        // lightning
        col += vec3(0.8, 0.85, 1.0) * uFlash * (0.4 + 0.6 * cm);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return mesh;
}

/** Water around the island: waves, sky reflection, city lights mirrored at night, foam at the shore, rain rings. */
export function createWater(u: Uniforms, islandHalf: number) {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...u, uHalf: { value: islandHalf } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSkyTop, uSkyBottom, uGlow, uSunDir;
      uniform float uTime, uNight, uRain, uHalf, uEra, uFlash;
      varying vec3 vWorld;
      ${NOISE}
      void main() {
        vec2 p = vWorld.xz;
        float n1 = noise(p * 1.3 + vec2(uTime * 0.18, uTime * 0.1));
        float n2 = noise(p * 3.4 - vec2(uTime * 0.25, -uTime * 0.15));
        vec3 N = normalize(vec3((n1 - 0.5) * 0.5 + (n2 - 0.5) * 0.25, 1.0, (noise(p * 1.6 + 7.0 + uTime * 0.14) - 0.5) * 0.5));
        // rain rings
        if (uRain > 0.01) {
          vec2 g = p * 2.5;
          vec2 c = floor(g);
          vec2 f = fract(g) - 0.5;
          float ph = fract(uTime * 0.9 + hash(c) * 7.0);
          float r = length(f - (vec2(hash(c + 3.1), hash(c + 5.7)) - 0.5) * 0.5);
          float ring = sin((r - ph * 0.45) * 70.0) * (1.0 - smoothstep(0.0, 0.05, abs(r - ph * 0.45))) * (1.0 - ph);
          N.xz += ring * 0.35 * uRain;
          N = normalize(N);
        }
        vec3 V = normalize(cameraPosition - vWorld);
        float fres = pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 2.5);
        vec3 shallow = vec3(0.1, 0.3, 0.3);
        vec3 deep = mix(mix(shallow, vec3(0.03, 0.1, 0.16), smoothstep(0.5, 5.0, max(abs(vWorld.x), abs(vWorld.z)) - uHalf)), vec3(0.008, 0.02, 0.05), uNight);
        deep = mix(deep, vec3(0.05, 0.08, 0.1), uRain * 0.5);
        vec3 refl = mix(uSkyBottom, uSkyTop, 0.35);
        vec3 col = mix(deep, refl, 0.2 + fres * 0.65);
        vec3 L = normalize(uSunDir);
        float spec = pow(clamp(dot(reflect(-L, N), V), 0.0, 1.0), 90.0);
        col += spec * mix(vec3(1.0, 0.92, 0.75) * 1.4, vec3(0.6, 0.7, 1.0) * 0.6, uNight) * (1.0 - uRain * 0.7);
        float d = max(abs(vWorld.x), abs(vWorld.z));
        // city lights reflected near the island, rippling
        float sparkle = smoothstep(0.7, 0.95, noise(p * vec2(9.0, 3.0) + vec2(0.0, uTime * 0.6)));
        col += uGlow * uNight * exp(-max(d - uHalf, 0.0) * 1.8) * (0.1 + 0.25 * sparkle) * (1.0 + uRain * 0.5);
        // foam where the water meets the island
        float foam = (1.0 - smoothstep(0.0, 0.35, d - uHalf)) * (0.35 + 0.65 * n2);
        col = mix(col, vec3(0.85, 0.93, 0.97) * mix(1.0, 0.25, uNight), foam * 0.7);
        col += vec3(0.8, 0.85, 1.0) * uFlash * 0.3;
        float alpha = (1.0 - smoothstep(12.5, 20.0, length(vWorld.xz)));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(90, 90, 1, 1), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = -10;
  return mesh;
}

/** Rain: streaks that fall through a box over the island; how many show depends on uRain. */
export function createRain(u: Uniforms, count = 5000) {
  const seeds = new Float32Array(count * 2 * 3);
  const ends = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const s = [Math.random(), Math.random(), Math.random()];
    for (let k = 0; k < 2; k++) {
      seeds.set(s, (i * 2 + k) * 3);
      ends[i * 2 + k] = k;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 2 * 3), 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 3));
  geo.setAttribute("aEnd", new THREE.BufferAttribute(ends, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      attribute float aEnd;
      uniform float uTime, uRain;
      varying float vA;
      void main() {
        float H = 16.0;
        vec3 p = vec3((aSeed.x - 0.5) * 26.0, 0.0, (aSeed.z - 0.5) * 26.0);
        float fall = mod(aSeed.y * H + uTime * (11.0 + aSeed.x * 3.0), H);
        p.y = H - fall - 1.0;
        vec3 dir = normalize(vec3(0.18, -1.0, 0.08));
        p.xz += dir.xz * fall;
        p -= dir * aEnd * 0.5;
        vA = step(fract(aSeed.x * 91.7 + aSeed.z * 13.3), uRain) * step(0.0, p.y) * (1.0 - aEnd * 0.85);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      varying float vA;
      void main() {
        if (vA <= 0.0) discard;
        gl_FragColor = vec4(mix(vec3(0.75, 0.82, 0.92), vec3(0.55, 0.7, 0.95), uNight), 0.42 * vA);
      }
    `,
  });
  const lines = new THREE.LineSegments(geo, material);
  lines.frustumCulled = false;
  return lines;
}

/** Snow: soft flakes drifting down. */
export function createSnow(u: Uniforms, count = 2500) {
  const seeds = new Float32Array(count * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 3));
  const material = new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime, uSnow, uScale;
      varying float vA;
      void main() {
        float H = 14.0;
        vec3 p = vec3((aSeed.x - 0.5) * 24.0, 0.0, (aSeed.z - 0.5) * 24.0);
        p.y = H - mod(aSeed.y * H + uTime * (0.7 + aSeed.z * 0.5), H) - 0.5;
        p.x += sin(uTime * 0.7 + aSeed.y * 30.0) * 0.35;
        p.z += cos(uTime * 0.5 + aSeed.x * 30.0) * 0.25;
        vA = step(fract(aSeed.z * 57.1), uSnow) * step(0.0, p.y);
        gl_PointSize = (0.05 + aSeed.x * 0.05) * uScale;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (vA <= 0.0 || d > 0.5) discard;
        gl_FragColor = vec4(vec3(1.0), (1.0 - smoothstep(0.1, 0.5, d)) * 0.9);
      }
    `,
  });
  const pts = new THREE.Points(geo, material);
  pts.frustumCulled = false;
  return pts;
}

/** Little rings where raindrops hit the ground. */
export function createSplashes(u: Uniforms, half: number, count = 450) {
  const geo = new THREE.PlaneGeometry(0.28, 0.28);
  geo.rotateX(-Math.PI / 2);
  const phases = new Float32Array(count);
  for (let i = 0; i < count; i++) phases[i] = Math.random();
  geo.setAttribute("aPhase", new THREE.InstancedBufferAttribute(phases, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute float aPhase;
      varying vec2 vUv;
      varying float vPhase;
      void main() {
        vUv = uv;
        vPhase = aPhase;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uRain;
      varying vec2 vUv;
      varying float vPhase;
      void main() {
        float t = fract(uTime * 1.6 + vPhase * 9.0);
        float r = length(vUv - 0.5) * 2.0;
        float ring = (1.0 - smoothstep(0.0, 0.12, abs(r - t))) * (1.0 - t);
        float a = ring * step(fract(vPhase * 31.0), uRain) * 0.55;
        if (a < 0.01) discard;
        gl_FragColor = vec4(0.8, 0.88, 1.0, a);
      }
    `,
  });
  const mesh = new THREE.InstancedMesh(geo, material, count);
  const m = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    m.makeTranslation((Math.random() - 0.5) * half * 2, 0.105, (Math.random() - 0.5) * half * 2);
    mesh.setMatrixAt(i, m);
  }
  mesh.frustumCulled = false;
  return mesh;
}

/** Chimney smoke: a few puffs per chimney that rise, drift and fade. */
export function createSmoke(u: Uniforms, chimneys: THREE.Vector3[], perChimney = 7) {
  const n = chimneys.length * perChimney;
  const base = new Float32Array(n * 3);
  const phase = new Float32Array(n);
  chimneys.forEach((c, i) => {
    for (let k = 0; k < perChimney; k++) {
      base.set([c.x, c.y, c.z], (i * perChimney + k) * 3);
      phase[i * perChimney + k] = k / perChimney + Math.random() * 0.05;
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(base, 3));
  geo.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute float aPhase;
      uniform float uTime, uScale;
      varying float vT;
      void main() {
        float t = fract(uTime * 0.09 + aPhase);
        vT = t;
        vec3 p = position + vec3(t * 0.45 + sin(t * 6.0 + aPhase * 40.0) * 0.05, t * 1.3, t * 0.15);
        gl_PointSize = (0.07 + t * 0.32) * uScale;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNight, uRain;
      varying float vT;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float a = (1.0 - smoothstep(0.0, 0.5, d)) * (1.0 - vT) * smoothstep(0.0, 0.08, vT) * 0.38 * (1.0 - uRain * 0.6);
        gl_FragColor = vec4(mix(vec3(0.92), vec3(0.35, 0.38, 0.45), uNight), a);
      }
    `,
  });
  const pts = new THREE.Points(geo, material);
  pts.frustumCulled = false;
  return pts;
}

/** An animated LED screen / hologram: scrolling colour patterns and scan lines. */
export function ledMaterial(u: Uniforms, a: string, b: string, seed: number) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: u.uTime, uA: { value: new THREE.Color(a) }, uB: { value: new THREE.Color(b) }, uSeed: { value: seed } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uSeed;
      uniform vec3 uA, uB;
      varying vec2 vUv;
      void main() {
        vec2 uv = vUv;
        float t = uTime + uSeed * 10.0;
        float scene = mod(floor(t / 6.0), 3.0);
        float p;
        if (scene < 0.5) p = smoothstep(0.3, 0.7, sin(uv.x * 7.0 + t * 1.4) * sin(uv.y * 5.0 - t * 0.8) * 0.5 + 0.5);
        else if (scene < 1.5) p = step(0.5, fract(uv.y * 6.0 - t * 0.6 + floor(uv.x * 4.0) * 0.25));
        else p = 1.0 - smoothstep(0.0, 0.08, abs(length(uv - 0.5) - fract(t * 0.5) * 0.7));
        vec3 col = mix(uA, uB, p);
        col *= 0.85 + 0.15 * step(0.5, fract(uv.y * 80.0));
        float frame = step(0.04, uv.x) * step(uv.x, 0.96) * step(0.04, uv.y) * step(uv.y, 0.96);
        col = mix(vec3(0.05), col, frame);
        gl_FragColor = vec4(col * 1.35, 1.0);
      }
    `,
  });
}

/** A beam of light going up into the sky; only visible at night. */
export function beamMaterial(u: Uniforms, color: string) {
  return new THREE.ShaderMaterial({
    uniforms: { uNight: u.uNight, uRain: u.uRain, uColor: { value: new THREE.Color(color) } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uNight, uRain;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float a = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.5) * (0.5 + 0.5 * sin(vUv.x * 6.2831)) * 0.22 * uNight * (1.0 + uRain);
        gl_FragColor = vec4(uColor * a, a);
      }
    `,
  });
}

/** Final grade: slight chromatic aberration, saturation, cool nights, vignette and a little film grain. */
export const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uNight: { value: 0 },
    uRain: { value: 0 },
    uEra: { value: 1 },
    uRes: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uNight, uRain, uEra;
    uniform vec2 uRes;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      float ca = (uEra > 4.5 ? 0.0018 : 0.0008) * dot(c, c);
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + c * ca * 4.0).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - c * ca * 4.0).b;
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(l), col, 0.92 - uRain * 0.15);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.18);
      col = mix(col, col * vec3(1.03, 1.0, 0.95), (1.0 - uNight) * 0.5);
      col = mix(col, col * vec3(0.9, 0.97, 1.1), uNight * 0.6);
      col = mix(col, col * vec3(0.94, 0.98, 1.04), uRain * 0.5);
      float vig = (1.0 - smoothstep(0.3, 0.95, length(c * vec2(1.0, 1.15))));
      col *= mix(0.7, 1.0, vig);
      col += (hash(vUv * uRes + fract(uTime * 7.0) * 100.0) - 0.5) * 0.022;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/**
 * Rain and snow drawn over the whole screen (not only above the island): big slanted streaks in a few depth layers,
 * or soft drifting flakes. Runs after tone mapping, so it works in display colours.
 */
export const WeatherShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uRain: { value: 0 },
    uSnow: { value: 0 },
    uNight: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uRain, uSnow, uNight;
    uniform vec2 uRes;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

    float rainLayer(vec2 uv, float columns, float speed, float seed) {
      uv.x += uv.y * 0.22;                       // slanted by the wind
      vec2 p = vec2(uv.x * columns, uv.y * columns * 0.12 + uTime * speed);
      vec2 cell = floor(p);
      vec2 f = fract(p);
      float h = hash(cell + seed);
      if (h > uRain * 0.85 + 0.1) return 0.0;    // fewer drops in light rain
      float x = abs(f.x - (0.15 + 0.7 * fract(h * 7.31)));
      float width = 0.045;
      float streak = (1.0 - smoothstep(0.0, width, x)) * smoothstep(0.0, 0.35, f.y) * (1.0 - smoothstep(0.75, 1.0, f.y));
      return streak;
    }

    float snowLayer(vec2 uv, float cells, float speed, float seed) {
      vec2 p = uv * cells + vec2(sin(uTime * 0.4 + seed) * 0.6, uTime * speed);
      vec2 cell = floor(p);
      vec2 f = fract(p);
      float h = hash(cell + seed);
      if (h > uSnow * 0.8 + 0.1) return 0.0;
      vec2 c = vec2(0.2 + 0.6 * fract(h * 3.7), 0.2 + 0.6 * fract(h * 9.1));
      c.x += sin(uTime * 1.3 + h * 20.0) * 0.12;
      float r = 0.06 + 0.07 * fract(h * 5.3);
      return 1.0 - smoothstep(r * 0.4, r, length(f - c));
    }

    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      vec2 uv = vec2(vUv.x * uRes.x / uRes.y, vUv.y);
      if (uRain > 0.01) {
        float drops = rainLayer(uv, 26.0, 2.6, 1.0) * 0.9 + rainLayer(uv, 40.0, 3.4, 7.0) * 0.6 + rainLayer(uv, 62.0, 4.2, 13.0) * 0.4;
        vec3 tint = mix(vec3(0.8, 0.86, 0.95), vec3(0.6, 0.72, 0.95), uNight);
        col = mix(col, col * 0.86 + tint * 0.08, uRain * 0.5);   // grey, wet air
        col = mix(col, tint, clamp(drops, 0.0, 1.0) * 0.45 * uRain);
      }
      if (uSnow > 0.01) {
        float flakes = snowLayer(uv, 9.0, 0.35, 2.0) + snowLayer(uv, 15.0, 0.5, 5.0) * 0.8 + snowLayer(uv, 24.0, 0.7, 11.0) * 0.6;
        col = mix(col, col * 0.9 + vec3(0.08), uSnow * 0.4);
        col = mix(col, vec3(0.97), clamp(flakes, 0.0, 1.0) * 0.85 * uSnow);
      }
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};
