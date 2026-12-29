/**
 * The opening's forest: PJ's Polo on a dirt road, first in green daylight, then with a low sun on wet mud, then in the
 * rain. It is one forest with three kinds of light. The car stays where it is and the road, trees and grass stream past,
 * bent to the road's curve in the shaders, so it can go as fast as it likes. What happens when is in slide.ts.
 */
import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  CanvasTexture,
  Color,
  DataTexture,
  DirectionalLight,
  DoubleSide,
  EquirectangularReflectionMapping,
  Float32BufferAttribute,
  FloatType,
  Group,
  HalfFloatType,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LineSegments,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  RGBAFormat,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type FogExp2,
  type Scene as Stage,
  type WebGLRenderer,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { fogPars, output, shared } from './glsl';
import { makePolo, type Driver } from './polo';
import { canvas, glow, random } from './sets';
import { DROP, ease, GRAVITY, inDrop, LOOP, REST, SCALE, SPEED, WAY, type Moment } from './slide';

/** What is on this layer stays sharp while the rest of the picture goes out of focus. */
export const NEAR = 1;

export interface Rally {
  group: Group;
  /** Sets everything up for this moment, the scene's air included. */
  tick(m: Moment, time: number, stage: Stage): void;
  /** Takes the pictures that the drop shows. After tick(), before the real one. */
  reflect(renderer: WebGLRenderer, stage: Stage, camera: PerspectiveCamera, m: Moment, time: number, tall: boolean): void;
  /** How many device pixels a thing one unit big takes, one unit away: what flies through the air is sized to match. */
  size(pixels: number): void;
  /** Gives back what the scene's own objects don't show: the drop's pictures, and what the paint reflects. */
  dispose(): void;
}

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

/** Towards the sun: low, over the trees ahead of the car. */
const SUN = new Vector3(0.13, 0.25, -0.94).normalize();

/* ---------- three kinds of light ---------- */

interface Light {
  /** The mist, how thick it is, and the sky above it. */
  fog: Color;
  density: number;
  sky: Color;
  sun: Color;
  /** What the trees and the verges are multiplied by. */
  leaf: Color;
  /** How wet the road is, 0 to 1. */
  wet: number;
  key: number;
  fill: number;
}
const rgb = (r: number, g: number, b: number) => new Color(r, g, b);
const DAY: Light = { fog: rgb(0.24, 0.27, 0.2), density: 0.0125, sky: rgb(0.68, 0.71, 0.6), sun: rgb(0.24, 0.22, 0.14), leaf: rgb(1.7, 2.3, 1.25), wet: 0.2, key: 1.3, fill: 0.7 };
const GOLD: Light = { fog: rgb(0.19, 0.155, 0.09), density: 0.012, sky: rgb(0.72, 0.6, 0.38), sun: rgb(1, 0.7, 0.36), leaf: rgb(0.8, 0.86, 0.42), wet: 0.85, key: 3.2, fill: 0.5 };
const RAIN: Light = { fog: rgb(0.15, 0.175, 0.185), density: 0.0195, sky: rgb(0.4, 0.45, 0.48), sun: rgb(0.05, 0.055, 0.06), leaf: rgb(0.8, 1.1, 0.9), wet: 0.95, key: 0.35, fill: 0.55 };

/** What the paint reflects: sky, a band of trees, and the ground, with the sun if there is one. */
function around(light: Light, sunny: number): DataTexture {
  const [w, h] = [128, 64];
  const data = new Float32Array(w * h * 4);
  const dir = new Vector3();
  const { sky, fog } = light;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const up = ((y + 0.5) / h - 0.5) * Math.PI;
      const round = ((x + 0.5) / w - 0.5) * Math.PI * 2;
      dir.set(Math.cos(up) * Math.cos(round), Math.sin(up), Math.cos(up) * Math.sin(round));
      const s = Math.max(0, dir.dot(SUN));
      const trees = 0.34 + 0.12 * Math.sin(round * 9) + 0.07 * Math.sin(round * 23 + 1) + 0.04 * Math.sin(round * 51);
      const open = clamp((dir.y - trees) / 0.12);
      const haze = (s ** 6 * 0.7 + s ** 60 * 1.6 + s ** 700 * 14) * sunny;
      const i = (y * w + x) * 4;
      for (const [c, k] of (['r', 'g', 'b'] as const).entries()) {
        const above = sky[k] * 1.15 + haze * [1, 0.72, 0.4][c];
        const wood = fog[k] * 0.24 + haze * [0.4, 0.25, 0.11][c];
        const below = [0.075, 0.056, 0.04][c] + fog[k] * 0.08;
        data[i + c] = dir.y < 0 ? below + (wood - below) * clamp(1 + dir.y * 8) : wood + (above - wood) * open;
      }
      data[i + 3] = 1;
    }
  }
  const texture = new DataTexture(data, w, h, RGBAFormat, FloatType);
  texture.mapping = EquirectangularReflectionMapping;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/* ---------- shader pieces ---------- */

/** The mist brightens upwards into the sky and glows towards the sun, and everything fades into it with distance. */
const mist = /* glsl */ `
${fogPars}
uniform vec3 uSun, uSunny, uSky;
vec3 mist(vec3 dir) {
  float s = max(dot(dir, uSun), 0.0);
  return mix(uFog, uSky, smoothstep(-0.02, 0.42, dir.y)) + uSunny * (pow(s, 5.0) * 0.07 + pow(s, 24.0) * 0.2 + pow(s, 200.0) * 0.8);
}
vec3 fade(vec3 color, vec3 from, vec3 to) {
  vec3 way = to - from;
  float d = length(way);
  way /= d;
  // the sun burns through the mist: whatever stands between it and us dissolves in the glare
  float glare = pow(max(dot(way, uSun), 0.0), 9.0) * smoothstep(12.0, 46.0, d);
  return mix(color, mist(way), max(fogAmount(d), glare * 0.75 * uSunny.r)) + uSunny * glare * 0.12 * uSunny.r;
}
`;

/** Noise that repeats after `per` cells in y, as the road does. This hash keeps its quality far along it. */
const repeating = /* glsl */ `
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float pnoise(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float y0 = mod(i.y, per), y1 = mod(i.y + 1.0, per);
  return mix(mix(hash(vec2(i.x, y0)), hash(vec2(i.x + 1.0, y0)), f.x), mix(hash(vec2(i.x, y1)), hash(vec2(i.x + 1.0, y1)), f.x), f.y);
}
`;

/** From "so far along the road, so far to the right of its middle" to a place around the car. */
const roadway = /* glsl */ `
uniform float uRun, uBend, uLow;
/** Which way the road points there, in radians to the right. */
float heading(float d) { return clamp(uBend * d, -1.3, 1.9); }
vec2 road(float d, float side) {
  float k = max(uBend, 1e-4), a = heading(d);
  float rest = d - a / k;
  vec2 ahead = vec2(sin(a), -cos(a)), right = vec2(cos(a), sin(a));
  return vec2((1.0 - cos(a)) / k, -sin(a) / k) + ahead * rest + right * side;
}
/** The nearest repeat of a spot on the road that the camera can see. */
float ahead(float s) { return mod(s - uRun - uLow, ${LOOP.toFixed(1)}) + uLow; }
/** The lie of the land: ruts in the road, a low verge on the right, a rocky bank on the left. */
float high(float s, float side) {
  float w = s * ${((Math.PI * 2) / LOOP).toFixed(8)};
  float roll = sin(w * 5.0 + side * 0.21) * cos(w * 4.0 - side * 0.17) * 0.5 + sin(w * 13.0 + side * 0.4) * 0.22 + sin(w * 29.0 - side * 0.9) * 0.1;
  float right = smoothstep(4.4, 11.0, side) * (0.4 + roll * 0.8) + smoothstep(12.0, 45.0, side) * 3.0;
  float left = smoothstep(4.6, 8.4, -side) * (2.3 + roll * 2.1) + smoothstep(10.0, 45.0, -side) * 8.0;
  float rut = abs(side) - 1.25;
  return right + left - 0.09 * exp(-rut * rut * 11.0);
}
`;

export function makeRally(at: Vector3, look: Driver, quality: 0 | 1 | 2): Rally {
  const group = new Group();
  group.position.copy(at);
  const next = random(17);
  const span = (from: number, to: number) => from + next() * (to - from);
  const many = [0.4, 0.65, 1][quality];
  const u = {
    ...shared,
    uSun: { value: SUN },
    uSunny: { value: new Color() },
    uSky: { value: new Color() },
    uLeaf: { value: new Color() },
    uWet: { value: 0 },
    uRun: { value: 0 },
    uBend: { value: 0 },
    uLow: { value: -24 },
    uRush: { value: 0 },
    uTurned: { value: 0 },
    uAt: { value: at },
    uNow: { value: 0 },
    uYaw: { value: 0 },
    uScale: { value: 1000 },
    uFocus: { value: 10 },
    uBolt: { value: 0 },
    /** Where the car is, and which way it points. */
    uCar: { value: new Vector4(0, 0, 0, -1) },
    /** Its headlamps, and how much of them the road sees. */
    uLampL: { value: new Vector3() },
    uLampR: { value: new Vector3() },
    uBeam: { value: 0 },
  };

  /* ---- the sky and the far trees ---- */
  const dome = new Mesh(
    new SphereGeometry(118, 48, 24),
    new ShaderMaterial({
      uniforms: u,
      side: BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `varying vec3 vWorld; void main() { vWorld = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec3 vWorld;
        uniform float uTurned, uBolt;
        uniform vec3 uLeaf;
        ${mist}
        ${repeating}
        void main() {
          vec3 dir = normalize(vWorld - cameraPosition);
          vec3 color = mist(dir) * (1.0 + uBolt * 0.55);
          // ranks of firs, each fainter than the one in front. They go round as the road turns
          float a = atan(dir.x, -dir.z) + uTurned;
          for (int i = 0; i < 3; i++) {
            float k = float(i);
            float n = 7.0 * (4.0 + k * 2.0); // whole trees in a circle
            float cell = a * n / 6.2831853 * 2.0 + k * 3.7;
            float tall = 0.07 + 0.13 * hash(vec2(mod(floor(cell), n * 2.0), k)) + 0.035 * k;
            float tooth = abs(fract(cell) - 0.5) * 2.0;
            float edge = tall * (1.0 - tooth * 0.85) + 0.012 * sin(dir.y * 700.0 + cell * 9.0) * tooth;
            vec3 rank = mix(uFog * 0.5 + uLeaf * 0.008, uFog, 0.45 + 0.16 * k);
            color = mix(color, rank + uSunny * pow(max(dot(dir, uSun), 0.0), 7.0) * 0.25, 0.8 * smoothstep(0.008, -0.008, dir.y - edge));
          }
          gl_FragColor = vec4(color, 1.0);
          ${output}
        }`,
    }),
  );
  dome.renderOrder = -3;
  dome.frustumCulled = false;
  group.add(dome);
  const sun = glow(0xffc878, 52, 0.3);
  sun.position.copy(SUN).multiplyScalar(90);
  group.add(sun);
  const key = new DirectionalLight(0xffd9a4, 1);
  key.position.copy(SUN).multiplyScalar(20);
  // a second, softer light from behind the camera, or the side we look at would be a silhouette
  const fill = new DirectionalLight(0xffffff, 1);
  group.add(key, key.target, fill, fill.target);

  /* ---- the ground: a strip that follows the road ---- */
  const LONG = LOOP - 2;
  const [rows, across] = quality ? [148, 60] : [74, 40];
  const strip = new PlaneGeometry(1, 1, across, rows);
  const spots = strip.attributes.position;
  for (let i = 0; i < spots.count; i++) {
    const f = spots.getX(i) * 2; // closer together near the road
    spots.setXYZ(i, Math.sign(f) * (Math.abs(f) * 14 + Math.abs(f) ** 3 * 44), (0.5 - spots.getY(i)) * LONG, 0);
  }
  strip.deleteAttribute('normal').deleteAttribute('uv');
  // the way the triangles face depends on the way round they are laid: draw both
  const ground = new Mesh(
    strip,
    new ShaderMaterial({
      uniforms: u,
      side: DoubleSide,
      vertexShader: /* glsl */ `
        varying vec3 vWorld, vN; varying vec2 vPath;
        ${roadway}
        void main() {
          float step_ = ${(LONG / rows).toFixed(4)};
          float d = uLow + position.y + step_ - mod(uRun, step_); // the corners stay with the ground, not the car
          float s = d + uRun, side = position.x;
          float h = high(s, side), e = 0.35;
          float a = heading(d);
          vec3 fwd = vec3(sin(a), 0.0, -cos(a)), right = vec3(cos(a), 0.0, sin(a));
          vN = normalize(vec3(0.0, 1.0, 0.0) - right * (high(s, side + e) - h) / e - fwd * (high(s + e, side) - h) / e);
          vPath = vec2(side, s);
          vec2 p = road(d, side);
          vWorld = (modelMatrix * vec4(p.x, h, p.y, 1.0)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec4 uCar;
        uniform vec3 uAt, uLeaf, uLampL, uLampR;
        uniform float uWet, uRush, uBeam;
        varying vec3 vWorld, vN; varying vec2 vPath;
        ${mist}
        ${repeating}
        float at(vec2 p, float often, float off) { return pnoise(vec2(p.x * often + off, p.y * often), often * ${LOOP.toFixed(1)}); }
        float still(vec2 p) { return at(p, 0.9, 0.0) * 0.46 + at(p, 2.7, 7.0) * 0.28 + at(p, 8.0, 3.0) * 0.19 + at(p, 22.0, 0.0) * 0.07 * (1.0 - uWet); }
        /** At speed the ground is a blur of streaks along the road. */
        float streaks(vec2 p) { return pnoise(vec2(p.x * 2.6, p.y * 0.08), 12.0) * 0.45 + pnoise(vec2(p.x * 7.0 + 5.0, p.y * 0.2), 30.0) * 0.35 + pnoise(vec2(p.x * 19.0, p.y * 0.32), 48.0) * 0.2; }
        float rough(vec2 p) {
          float fast = smoothstep(0.0, 0.8, uRush);
          return fast >= 1.0 ? streaks(p) : fast <= 0.0 ? still(p) : mix(still(p), streaks(p), fast);
        }
        void main() {
          vec2 p = vPath;
          float off = abs(p.x);
          float near_ = 1.0 - smoothstep(18.0, 60.0, length(vWorld - cameraPosition));
          float track = 1.0 - smoothstep(3.6, 5.0, off + (at(p, 0.8, 2.0) - 0.5) * 1.5);
          float rut = exp(-pow((off - 1.25) / 0.36, 2.0)) + 0.5 * exp(-pow((p.x - 2.7) / 0.2, 2.0));
          float h = rough(p);
          float e = 0.05;
          vec2 slope = vec2(rough(p + vec2(e, 0.0)) - h, rough(p + vec2(0.0, e)) - h) / e * mix(0.5, 1.0, near_);
          vec3 n = normalize(normalize(vN) + vec3(-slope.x, 0.0, slope.y) * mix(0.3, 0.1, uWet * track));
          vec3 eye = normalize(cameraPosition - vWorld);

          vec3 mud = mix(vec3(0.15, 0.112, 0.078), vec3(0.06, 0.043, 0.03), clamp(rut * 0.65 + (0.55 - h) * 1.3, 0.0, 1.0)) * mix(1.0, 0.55, uWet);
          vec3 moss = mix(vec3(0.01, 0.014, 0.005), vec3(0.03, 0.034, 0.013), h) * uLeaf;
          // bare rock where the bank is steep
          float steep = smoothstep(0.82, 0.62, normalize(vN).y + (at(p, 0.4, 4.0) - 0.5) * 0.35);
          vec3 rock = mix(vec3(0.05, 0.046, 0.04), vec3(0.3, 0.28, 0.24), smoothstep(0.25, 0.75, h)) * (uFog * 1.6 + 0.35);
          vec3 color = mix(mix(moss, rock, steep), mud, track);
          float lit = max(dot(n, uSun), 0.0);
          color *= uSky * 1.25 + uSunny * lit * 3.2;

          // water in the ruts and the hollows, and a wet skin over the rest, which mirror the sky
          float pool = smoothstep(0.46, 0.62, at(p, 0.32, 11.0) + rut * 0.2 - h * 0.24) * track;
          float wet = uWet * max(pool, 0.45 * track);
          vec3 flat_ = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.9 * pool * uWet));
          vec3 back = reflect(-eye, flat_);
          back.y = abs(back.y);
          float glance = 0.03 + 0.97 * pow(1.0 - max(dot(flat_, eye), 0.0), 5.0);
          color = mix(color, color * 0.4 + mist(normalize(back)) * (0.08 + glance * 0.8) * 0.8, wet);
          color += uSunny * (pow(max(dot(reflect(-eye, n), uSun), 0.0), 16.0) * 0.26 + pow(max(dot(reflect(-eye, n), uSun), 0.0), 110.0) * 1.0) * track;

          // the car's shadow: right under it, and stretched away from the sun
          vec2 c = vWorld.xz - uAt.xz - uCar.xy;
          float shade = 0.0;
          float low = clamp(uSunny.r * 1.4, 0.0, 1.0); // without a sun there is only what is under the car
          for (int i = 0; i < 7; i++) {
            float up = float(i) / 6.0;
            vec2 q = c + uSun.xz / uSun.y * up * 2.1 * low;
            q = vec2(dot(q, uCar.zw), dot(q, vec2(-uCar.w, uCar.z)));
            vec2 d = abs(q) - vec2(mix(3.1, 1.6, up), mix(1.2, 0.8, up));
            float away = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
            shade = max(shade, (1.0 - smoothstep(-0.35, 0.35 + up * 0.7, away)) * mix(0.93, 0.5 * low, up));
          }
          color *= 1.0 - shade;

          // the headlamps: a pool of light ahead, and their long reflections in the wet
          vec2 q = vec2(dot(c, uCar.zw) - 3.2, dot(c, vec2(-uCar.w, uCar.z)));
          color += vec3(0.9, 0.93, 1.0) * smoothstep(0.0, 2.5, q.x) * exp(-q.x * 0.17) * exp(-pow(q.y / (1.3 + q.x * 0.32), 2.0)) * (0.08 + h * 0.2) * uBeam;
          for (int i = 0; i < 2; i++) {
            vec3 lamp = normalize((i == 0 ? uLampL : uLampR) - vWorld);
            float shine = pow(max(dot(normalize(lamp + eye), normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.72))), 0.0), 700.0);
            color += vec3(0.85, 0.92, 1.0) * shine * uBeam * uWet * 2.2 * track * max(dot(-lamp.xz, uCar.zw), 0.0);
          }

          gl_FragColor = vec4(fade(color, cameraPosition, vWorld), 1.0);
          ${output}
        }`,
    }),
  );
  ground.renderOrder = -2;
  ground.frustumCulled = false;
  group.add(ground);

  /* ---- firs and grass: painted cards, two crossed for each ---- */
  /** Where on the road it stands, how far to the right of it, and how tall it is. */
  interface Plant {
    s: number;
    side: number;
    tall: number;
  }
  const cards = (geometry: BufferGeometry, map: CanvasTexture, list: Plant[], sink: number, sway: number, light: number) => {
    const all = new InstancedBufferGeometry();
    all.index = geometry.index;
    for (const name of ['position', 'uv']) all.setAttribute(name, geometry.getAttribute(name));
    all.setAttribute('aPlace', new InstancedBufferAttribute(new Float32Array(list.flatMap((p) => [p.s, p.side, p.tall, next() * 3])), 4));
    all.setAttribute('aSeed', new InstancedBufferAttribute(new Float32Array(list.map(() => next())), 1));
    all.instanceCount = list.length;
    const mesh = new Mesh(
      all,
      new ShaderMaterial({
        uniforms: { ...u, uMap: { value: map } },
        side: DoubleSide,
        vertexShader: /* glsl */ `
          attribute vec4 aPlace; attribute float aSeed;
          uniform float uTime;
          varying vec2 vUv; varying vec3 vWorld; varying float vSeed;
          ${roadway}
          void main() {
            vUv = uv; vSeed = aSeed;
            float d = ahead(aPlace.x);
            vec2 foot = road(d, aPlace.y);
            float c = cos(aPlace.w), z = sin(aPlace.w);
            vec3 p = position * aPlace.z;
            p.xz = vec2(p.x * c + p.z * z, p.z * c - p.x * z);
            p += vec3(foot.x, high(aPlace.x, aPlace.y) - ${sink.toFixed(3)}, foot.y);
            p.x += sin(uTime * (0.7 + aSeed) + aSeed * 40.0) * uv.y * uv.y * ${sway.toFixed(3)};
            vec4 world = modelMatrix * vec4(p, 1.0);
            vWorld = world.xyz;
            gl_Position = projectionMatrix * viewMatrix * world;
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uMap; uniform vec3 uLeaf;
          varying vec2 vUv; varying vec3 vWorld; varying float vSeed;
          ${mist}
          void main() {
            vec4 leaf = texture2D(uMap, vUv);
            if (leaf.a < 0.4) discard;
            vec3 dir = normalize(vWorld - cameraPosition);
            // lit from behind: the thin edges glow, more so towards the sun
            float back = pow(max(dot(dir, uSun), 0.0), 3.0);
            vec3 color = leaf.rgb * uLeaf * (0.4 + vSeed * 0.45 + vUv.y * 0.5) * ${light.toFixed(2)};
            color += uSunny * leaf.rgb * back * 3.0 * (1.0 - smoothstep(0.4, 1.0, leaf.a));
            color += uSunny * leaf.g * back * 0.9;
            gl_FragColor = vec4(fade(color, cameraPosition, vWorld), 1.0);
            ${output}
          }`,
      }),
    );
    mesh.frustumCulled = false;
    group.add(mesh);
  };
  const crossed = (w: number) => mergeGeometries([0, 1].map((i) => new PlaneGeometry(w, 1).translate(0, 0.5, 0).rotateY((i * Math.PI) / 2)));
  const fir = canvas(quality ? 1024 : 512, (ctx, s) => {
    const draw = random(4);
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#1d130b';
    ctx.lineWidth = s * 0.018;
    ctx.beginPath();
    ctx.moveTo(s / 2, s);
    ctx.lineTo(s / 2, s * 0.06);
    ctx.stroke();
    // boughs, from the bottom up, so the upper ones hang over the lower
    for (let y = 0.9; y > 0.02; y -= 0.0065) {
      const reach = (0.06 + 0.4 * ((y - 0.02) / 0.9) ** 0.85) * (0.72 + draw() * 0.4);
      for (const side of [-1, 1]) {
        const drop = reach * (0.2 + draw() * 0.24);
        for (let t = 0; t < 1; t += 0.017) {
          const x = s * (0.5 + side * reach * t);
          const top = s * (y + drop * t * t);
          const leaf = s * (0.007 + 0.016 * (1 - t) + draw() * 0.009);
          const shade = 0.55 + draw() * 0.75;
          ctx.strokeStyle = `rgb(${Math.round(33 * shade)},${Math.round(42 * shade)},${Math.round(20 * shade)})`;
          ctx.lineWidth = s * (0.0013 + draw() * 0.0015);
          ctx.beginPath();
          ctx.moveTo(x, top);
          ctx.lineTo(x + side * leaf * 0.7, top + leaf);
          ctx.moveTo(x, top);
          ctx.lineTo(x - side * leaf * 0.2, top + leaf * 0.9);
          ctx.stroke();
        }
      }
    }
  });
  const firs: Plant[] = [];
  const stand = (count: number, from: number, to: number, small: number, tall: number) => {
    for (let i = 0; i < count * many; i++) firs.push({ s: next() * LOOP, side: from + (to - from) * next() ** 1.35, tall: span(small, tall) });
  };
  stand(170, -8.5, -40, 9, 18);
  stand(170, 9.5, 42, 9, 19);
  stand(26, 6.8, 9.5, 2.5, 6); // young ones at the edge
  cards(crossed(0.62), fir, firs, 0.5, 0.12, 1);

  const blades = canvas(512, (ctx, s) => {
    const draw = random(6);
    ctx.lineCap = 'round';
    for (let i = 0; i < 120; i++) {
      const x = s * (0.5 + (draw() - 0.5) * 0.62);
      const tall = s * (0.35 + draw() * 0.6);
      const bend = (draw() - 0.5) * s * 0.42;
      const shade = 0.5 + draw() * 0.8;
      ctx.strokeStyle = `rgb(${Math.round(104 * shade)},${Math.round(92 * shade)},${Math.round(38 * shade)})`;
      ctx.lineWidth = s * (0.004 + draw() * 0.006);
      ctx.beginPath();
      ctx.moveTo(x, s);
      ctx.quadraticCurveTo(x, s - tall * 0.6, x + bend, s - tall);
      ctx.stroke();
    }
  });
  const tufts: Plant[] = [];
  for (let i = 0; i < 2600 * many; i++) {
    const side = (next() < 0.42 ? -1 : 1) * (4.5 + next() ** 1.25 * 9);
    tufts.push({ s: next() * LOOP, side, tall: span(0.3, 0.95) * (0.45 + 0.55 * ease(4.4, 7.5, Math.abs(side) + span(-0.8, 0.8))) });
  }
  cards(crossed(1.2), blades, tufts, 0.06, 0.05, 0.42);

  /* ---- shafts of light between the trees, when the sun is out ---- */
  if (quality) {
    const beams: BufferGeometry[] = [];
    for (let i = 0; i < 9; i++) {
      const beam = new PlaneGeometry(span(1.2, 3.6), 46).translate(0, 23, 0);
      // stand the plane along the light, then turn it about its own length to face the camera
      const side = new Vector3(0, 0.15, 1).cross(SUN).normalize();
      beam.applyMatrix4(new Matrix4().makeBasis(side, SUN, new Vector3().crossVectors(side, SUN))).translate(span(-14, 14), -1, span(-16, -4));
      beam.setAttribute('aSeed', new Float32BufferAttribute(new Array(4).fill(next()), 1));
      beams.push(beam);
    }
    const shafts = new Mesh(
      mergeGeometries(beams),
      new ShaderMaterial({
        uniforms: u,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
        vertexShader: /* glsl */ `
          attribute float aSeed; varying vec2 vUv; varying float vSeed, vDepth;
          void main() { vUv = uv; vSeed = aSeed; vec4 view = modelViewMatrix * vec4(position, 1.0); vDepth = -view.z; gl_Position = projectionMatrix * view; }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uSunny; uniform float uTime;
          varying vec2 vUv; varying float vSeed, vDepth;
          ${repeating}
          void main() {
            float across = smoothstep(0.0, 0.4, vUv.x) * smoothstep(1.0, 0.6, vUv.x);
            float smoke = 0.35 + 0.65 * pnoise(vec2(vUv.x * 3.0 + vSeed * 50.0, vUv.y * 9.0 - uTime * 0.05), 1000.0);
            float a = across * smoke * smoothstep(0.0, 0.1, vUv.y) * smoothstep(0.9, 0.35, vUv.y) * (0.01 + vSeed * 0.014) * smoothstep(5.0, 13.0, vDepth);
            gl_FragColor = vec4(uSunny * a * smoothstep(0.3, 1.0, uSunny.r), 1.0);
            ${output}
          }`,
      }),
    );
    shafts.renderOrder = 2;
    group.add(shafts);
  }

  /* ---- the car ---- */
  const lights = { day: around(DAY, 0.12), gold: around(GOLD, 1), rain: around(RAIN, 0) };
  const polo = makePolo(look, lights.day, quality === 2 ? 4096 : 2048);
  polo.group.scale.setScalar(SCALE);
  group.add(polo.group);
  /** A glow at a lamp on the nose. */
  const beam = (place: Vector3, color: number, size: number, strength: number) => {
    const lamp = glow(color, size, strength);
    lamp.position.copy(place).setX(place.x + 0.06);
    // tested nearer than it is: the bodywork round the lamp would cut the glow off in a straight line
    lamp.material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('gl_Position = projectionMatrix * mvPosition;', `gl_Position = projectionMatrix * mvPosition;
        vec4 nearer = projectionMatrix * vec4(mvPosition.xy, min(mvPosition.z + 1.3, -0.2), 1.0);
        gl_Position.z = nearer.z / nearer.w * gl_Position.w;`);
    };
    polo.group.add(lamp);
    return lamp;
  };
  const lamps = polo.lamps.map((place) => beam(place, 0xdfe9ff, 1.7 / SCALE, 0.26));
  // the fog lamps are warmer and smaller, and only glow in the rain
  const fogs = polo.fogs.map((place) => beam(place, 0xffe2b4, 0.75 / SCALE, 0.4));

  const brakes = polo.tails.map((place) => {
    const lamp = glow(0xff2a12, 1.1 / SCALE, 0.3); // any stronger and the black round the bars turns red
    lamp.position.copy(place);
    polo.group.add(lamp);
    return lamp;
  });

  /* ---- what the wheels throw up ---- */
  /** One thing in the air: where it starts (and when in its loop), its speed against the car's, and how big it is. */
  interface Fling {
    from: Vector3;
    phase: number;
    way: Vector3;
    size: number;
  }
  const attach = (geometry: BufferGeometry, list: Fling[], perInstance: boolean) => {
    const make = (values: number[], size: number) => (perInstance ? new InstancedBufferAttribute(new Float32Array(values), size) : new Float32BufferAttribute(values, size));
    geometry.setAttribute('aFrom', make(list.flatMap((f) => [f.from.x, f.from.y, f.from.z, f.phase]), 4));
    geometry.setAttribute('aWay', make(list.flatMap((f) => [f.way.x, f.way.y, f.way.z, f.size]), 4));
    geometry.setAttribute('aSeed', make(list.map(() => next()), 1));
  };
  /**
   * Two ways to fly. LIFE: over and over from the turning wheels, for as long as the car drives. Without it: once, passing
   * through its own place in the resting frame, so that what hangs in the air there is composed, not left to chance.
   */
  const flight = /* glsl */ `
    attribute vec4 aFrom, aWay; attribute float aSeed;
    uniform float uNow, uYaw;
    /** Where it is now; w is how long it has been in the air, or less than nothing if it isn't. */
    vec4 flight() {
      #ifdef LIFE
        float t = mod(uNow + aFrom.w * LIFE, LIFE);
        float c = cos(uYaw), s = sin(uYaw);
        vec3 p = vec3(aFrom.x * s + aFrom.z * c, aFrom.y, aFrom.z * s - aFrom.x * c) + aWay.xyz * t;
      #else
        float t = uNow - ${REST.toFixed(5)};
        vec3 p = aFrom.xyz + aWay.xyz * t;
      #endif
      #ifndef FLOATS
        p.y -= ${(GRAVITY / 2).toFixed(3)} * t * t;
      #endif
      #ifndef LIFE
        t += 0.34;
      #endif
      return vec4(p, p.y < 0.0 ? -1.0 : t);
    }`;
  const wheels = [polo.rear[1], polo.rear[0], ...polo.rear.map((p) => p.clone().setX(1.168))];
  /** Off a wheel: mostly the rear one on the camera's side. */
  const thrown = (size: number, lively: number): Fling => ({
    from: wheels[next() < 0.6 ? 0 : next() < 0.6 ? 1 : 2 + Math.floor(next() * 2)].clone().multiplyScalar(SCALE).add(new Vector3(span(-0.3, 0.3), 0, span(-0.15, 0.15))),
    phase: next(),
    way: new Vector3(span(-2.5, 4), span(1, 9) * lively, span(9, 30) * lively),
    size,
  });
  const inTheWay = (p: Vector3) => {
    const far = (p.z - DROP.z) / WAY[2];
    return far > -0.4 && Math.hypot(p.x - DROP.x - WAY[0] * far, p.y - DROP.y - WAY[1] * far) < 0.42;
  };
  /** Hanging in the resting frame: a cloud round the near rear wheel that thins out towards the camera. */
  const hung = (size: number, wide: number): Fling => {
    const from = new Vector3();
    do {
      const r = next() ** 0.75 * wide;
      const a = next() * Math.PI * 2;
      from.set(-0.9 + Math.cos(a) * r * 1.25 + span(-0.4, 0.4), 0.15 + Math.abs(Math.sin(a) * r * 0.75 + span(0, 0.8)), 2.6 + next() ** 1.5 * 7);
      // not inside the car, nor on the camera's way to the drop
    } while ((from.x > 0 && from.z < 3.2) || inTheWay(from));
    return { from, phase: 0, way: new Vector3((from.x + 0.9) * span(0.4, 1.6), span(-1, 3.5), span(3, 13)), size };
  };

  const facets = new IcosahedronGeometry(1, quality ? 3 : 1);
  facets.deleteAttribute('normal').deleteAttribute('uv');
  const lump = mergeVertices(facets); // shared corners, so it is shaded round
  const bumps = lump.attributes.position;
  for (let i = 0; i < bumps.count; i++) {
    const [x, y, z] = [bumps.getX(i), bumps.getY(i), bumps.getZ(i)];
    const r = 0.84 + 0.2 * Math.sin(x * 2.3 + y * 1.7 + 1) + 0.13 * Math.cos(z * 3.9 - y * 2.3) + 0.09 * Math.sin(y * 5.1 + x * 3.7) + 0.05 * Math.sin(x * 11 + z * 7) * Math.sin(y * 13 - x * 5);
    bumps.setXYZ(i, x * r, y * r, z * r);
  }
  lump.computeVertexNormals();
  const mud = new InstancedBufferGeometry();
  mud.index = lump.index;
  mud.setAttribute('position', bumps);
  mud.setAttribute('normal', lump.attributes.normal);
  const clods: Fling[] = Array.from({ length: Math.round(620 * many) }, () => hung(0.012 + next() ** 5 * 0.06, 4.6));
  // a few big ones, nearer the lens. Placed by hand: they make the picture
  for (const [x, y, z, r] of [[2.5, 3.1, 6.6, 0.2], [3.5, 1.5, 6.2, 0.15], [0.9, 2.9, 7.4, 0.11], [-2.3, 2.6, 5.4, 0.17], [4.4, 2.7, 4.6, 0.13], [1.7, 0.75, 7.6, 0.09], [-0.2, 3.5, 5.9, 0.1], [3, 0.6, 5.2, 0.12], [-3.4, 1.2, 5.6, 0.14], [1.6, 2.2, 8.3, 0.06]] as const) {
    clods.push({ from: new Vector3(x, y, z), phase: 0, way: new Vector3(x * 0.5, 1.2, 9), size: r });
  }
  const loose = mud.clone() as InstancedBufferGeometry;
  attach(mud, clods, true);
  mud.instanceCount = clods.length;
  const dirt: Fling[] = Array.from({ length: Math.round(420 * many) }, () => thrown(0.012 + next() ** 4 * 0.05, 1));
  attach(loose, dirt, true);
  loose.instanceCount = dirt.length;
  const lumps = [mud, loose].map((geometry, i) => {
    const mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        uniforms: u,
        defines: i ? { LIFE: '0.45' } : {},
        vertexShader: /* glsl */ `
          ${flight}
          varying vec3 vN, vWorld; varying float vSeed;
          void main() {
            vec4 at = flight();
            float a = at.w * (4.0 + aSeed * 16.0) + aSeed * 40.0;
            vec3 axis = normalize(vec3(sin(aSeed * 91.0), cos(aSeed * 57.0), sin(aSeed * 23.0 + 1.0)));
            vec3 p = position * vec3(1.0, 0.65 + aSeed * 0.5, 1.0);
            p = p * cos(a) + cross(axis, p) * sin(a) + axis * dot(axis, p) * (1.0 - cos(a));
            vN = normal * cos(a) + cross(axis, normal) * sin(a) + axis * dot(axis, normal) * (1.0 - cos(a));
            vSeed = aSeed;
            vec4 world = modelMatrix * vec4(at.xyz + p * aWay.w * smoothstep(0.0, 0.12, at.w), 1.0);
            vWorld = world.xyz;
            gl_Position = projectionMatrix * viewMatrix * world;
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vN, vWorld; varying float vSeed;
          ${mist}
          void main() {
            vec3 n = normalize(vN), eye = normalize(cameraPosition - vWorld);
            vec3 color = mix(vec3(0.03, 0.02, 0.013), vec3(0.075, 0.05, 0.032), vSeed);
            color *= uSky * (0.8 + 0.5 * n.y) + uSunny * 2.8 * max(dot(n, uSun), 0.0);
            color += (uSunny * 0.4 + uFog * 0.12) * pow(1.0 - max(dot(n, eye), 0.0), 3.0) * (0.3 + max(dot(-eye, uSun), 0.0)); // wet, with the light behind it
            gl_FragColor = vec4(fade(color, cameraPosition, vWorld), 1.0);
            ${output}
          }`,
      }),
    );
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  });

  // drops of water: sharp where the lens is focused, wide soft discs of light nearer it or far behind
  const beads: Fling[] = Array.from({ length: Math.round(1250 * many) }, () => hung(0.005 + next() ** 7 * 0.024, 4.8));
  // and strings of it, flung in arcs: drops so close together that they run into one
  for (const [x0, y0, z0, x1, y1, z1, lift] of [[2.6, 3.7, 5.2, 4.6, 1.9, 5.8, 0.25], [-1.7, 0.4, 5.6, -0.7, 2.1, 5, 0.3], [-1.2, 1.4, 3.4, 0.6, 3.6, 4.4, 0.35], [0.7, 0.5, 6.4, 2.5, 1.2, 6.9, 0.3], [-4, 2.2, 5, -2.4, 3, 4.6, 0.2]]) {
    const count = Math.round(190 * (quality ? 1 : 0.5));
    for (let i = 0; i < count; i++) {
      const f = i / count;
      const wave = Math.sin(f * 9 + x0) * 0.07 + Math.sin(f * 23 + y0) * 0.03;
      const from = new Vector3(x0 + (x1 - x0) * f + wave, y0 + (y1 - y0) * f + Math.sin(f * Math.PI) * lift + wave, z0 + (z1 - z0) * f);
      beads.push({ from, phase: 0, way: new Vector3(x0 * 0.4, 1, 7), size: 0.0028 + 0.007 * Math.max(0, Math.sin(f * 31 + z0)) ** 5 });
    }
  }
  const mistOff: Fling[] = Array.from({ length: Math.round(500 * many) }, () => thrown(0.008 + next() ** 4 * 0.02, 1.15));
  const spray = [beads, mistOff].map((list, i) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(list.length * 3), 3));
    attach(geometry, list, false);
    const points = new Points(
      geometry,
      new ShaderMaterial({
        uniforms: u,
        defines: i ? { LIFE: '0.5' } : {},
        transparent: true,
        depthWrite: false,
        vertexShader: /* glsl */ `
          ${flight}
          uniform float uScale, uFocus;
          varying float vSoft, vA, vSeed; varying vec3 vWorld;
          void main() {
            vec4 at = flight();
            vec4 world = modelMatrix * vec4(at.xyz, 1.0);
            vec4 view = viewMatrix * world;
            float d = max(-view.z, 0.2);
            float blur = abs(1.0 / d - 1.0 / uFocus) * 0.06;
            float r = aWay.w + blur * d * 0.55;
            vSoft = clamp(blur * d * 0.55 / r, 0.0, 1.0);
            vA = smoothstep(0.0, 0.1, at.w) * smoothstep(0.35, 0.9, d) * mix(1.0, clamp(aWay.w * aWay.w / (r * r) * 5.0, 0.04, 0.6), vSoft);
            vSeed = aSeed; vWorld = world.xyz;
            gl_PointSize = min(uScale * 2.0 * r / d, 220.0);
            gl_Position = projectionMatrix * view;
            if (at.w < 0.0) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying float vSoft, vA, vSeed; varying vec3 vWorld;
          ${mist}
          void main() {
            vec2 q = gl_PointCoord * 2.0 - 1.0;
            float r = length(q);
            if (r > 1.0) discard;
            vec3 dir = normalize(vWorld - cameraPosition);
            // sharp: a tiny lens, bright at the bottom where it shows the sky. Soft: an even disc
            float body = smoothstep(1.0, mix(0.82, 0.55, vSoft), r);
            vec3 bead = mix(uFog * 0.1, uSky * 0.8 + uSunny * 0.4 * vec3(1.0, 0.8, 0.5), smoothstep(0.1, 1.0, q.y));
            bead += (uSky + uSunny) * smoothstep(0.32, 0.05, length(q - vec2(-0.3, -0.42))) * 1.1;
            vec3 disc = uSunny * (0.4 + max(dot(dir, uSun), 0.0) * 0.8) * vec3(1.0, 0.85, 0.6) + uSky * 0.35;
            vec3 color = mix(bead, disc, vSoft);
            body *= mix(0.4 + 0.6 * smoothstep(0.45, 0.95, r) + smoothstep(0.32, 0.05, length(q - vec2(-0.3, -0.42))), 0.4 + 0.35 * smoothstep(0.6, 0.92, r), vSoft); // clear in the middle
            gl_FragColor = vec4(color, min(body, 1.0) * vA * (1.0 - fogAmount(length(vWorld - cameraPosition))));
            ${output}
          }`,
      }),
    );
    points.frustumCulled = false;
    points.renderOrder = 4;
    group.add(points);
    return points;
  });

  // smoke off the tyres, left behind in the air
  const puffs: Fling[] = Array.from({ length: Math.round(100 * many) }, () => {
    const puff = thrown(span(0.5, 1.25), 1);
    puff.way.set(span(-3.4, 1.2), span(0.4, 3), span(4, 20));
    puff.from.y = 0.25;
    return puff;
  });
  const cloud = new BufferGeometry();
  cloud.setAttribute('position', new Float32BufferAttribute(new Float32Array(puffs.length * 3), 3));
  attach(cloud, puffs, false);
  const smoke = new Points(
    cloud,
    new ShaderMaterial({
      uniforms: u,
      defines: { LIFE: '0.85', FLOATS: '' },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        ${flight}
        uniform float uScale;
        varying float vA, vSeed; varying vec3 vWorld;
        void main() {
          vec4 at = flight();
          vec4 world = modelMatrix * vec4(at.xyz, 1.0);
          vec4 view = viewMatrix * world;
          float d = max(-view.z, 0.2);
          float r = aWay.w * (0.35 + 2.3 * (1.0 - exp(-at.w * 2.2)));
          vA = smoothstep(0.0, 0.05, at.w) * smoothstep(0.85, 0.25, at.w) * smoothstep(2.0, 6.0, d) * smoothstep(0.0, 0.35, uYaw + 0.14);
          vSeed = aSeed; vWorld = world.xyz;
          gl_PointSize = min(uScale * 2.0 * r / d, 640.0);
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uNow;
        varying float vA, vSeed; varying vec3 vWorld;
        ${mist}
        ${repeating}
        void main() {
          vec2 q = gl_PointCoord * 2.0 - 1.0;
          float r = length(q);
          if (r > 1.0) discard;
          float curl = pnoise(q * 1.9 + vSeed * 60.0, 1000.0) * 0.6 + pnoise(q * 4.6 + vSeed * 90.0, 1000.0) * 0.4;
          float a = smoothstep(1.0, 0.1, r + (curl - 0.5) * 1.1) * vA * 0.16;
          vec3 dir = normalize(vWorld - cameraPosition);
          vec3 color = mix(vec3(0.24, 0.2, 0.16) * uSky, uFog, 0.5) + uSunny * pow(max(dot(dir, uSun), 0.0), 9.0) * 0.12 * curl;
          gl_FragColor = vec4(color, a);
          ${output}
        }`,
    }),
  );
  smoke.frustumCulled = false;
  smoke.renderOrder = 3;
  group.add(smoke);

  /* ---- the rain ---- */
  const streaks = Math.round(1500 * many);
  const falls = new BufferGeometry();
  falls.setAttribute('position', new Float32BufferAttribute(Array.from({ length: streaks }, () => [next(), next(), next()]).flatMap((p) => [...p, ...p]), 3));
  falls.setAttribute('aEnd', new Float32BufferAttribute(Array.from({ length: streaks * 2 }, (_, i) => i % 2), 1));
  const rain = new LineSegments(
    falls,
    new ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute float aEnd; varying float vA;
        uniform float uNow;
        void main() {
          vec3 box = vec3(24.0, 14.0, 26.0);
          vec3 fall = vec3(2.0, -30.0, ${(SPEED * 0.5).toFixed(1)});
          vec3 p = mod(position * box + fall * uNow - cameraPosition, box) - box * 0.5;
          vA = smoothstep(13.0, 5.0, length(p)) * smoothstep(0.6, 2.5, length(p)) * (1.0 - aEnd);
          p += cameraPosition + fall * aEnd * 0.017;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSky; varying float vA;
        void main() { gl_FragColor = vec4(uSky * 1.4, vA * 0.34); ${output} }`,
    }),
  );
  rain.frustumCulled = false;
  rain.renderOrder = 4;
  group.add(rain);

  // lightning, far behind the car
  const flash = canvas(512, (ctx, s) => {
    const draw = random(12);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = '#fff';
    ctx.shadowColor = '#9fc4ff';
    ctx.shadowBlur = s * 0.03;
    const fork = (x: number, y: number, to: number, wide: number, wander: number) => {
      ctx.lineWidth = wide;
      ctx.beginPath();
      ctx.moveTo(x, y);
      while (y < to) {
        x += (draw() - 0.5) * wander;
        y += s * (0.012 + draw() * 0.03);
        ctx.lineTo(x, y);
        if (wide > 2 && draw() < 0.13) {
          ctx.stroke();
          fork(x, y, Math.min(to, y + s * (0.1 + draw() * 0.2)), wide * 0.4, wander * 1.7);
          ctx.lineWidth = wide;
          ctx.beginPath();
          ctx.moveTo(x, y);
        }
      }
      ctx.stroke();
    };
    fork(s * 0.5, 0, s, s * 0.012, s * 0.05);
  });
  const bolt = new Mesh(
    new PlaneGeometry(38, 54),
    new ShaderMaterial({
      uniforms: { ...u, uMap: { value: flash } },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `uniform sampler2D uMap; uniform float uBolt; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(uMap, vUv).rgb * vec3(0.8, 0.9, 1.1) * uBolt * 4.0 * texture2D(uMap, vUv).a, 1.0); ${output} }`,
    }),
  );
  bolt.position.set(21, 25, 84); // over the road, in the gap between the trees
  bolt.renderOrder = -2.5;
  group.add(bolt);

  /* ---- the drop: a lens that shows the car upside down, and then somewhere else ---- */
  const small = [256, 448, 768][quality];
  // smooth edges only at the best quality: through the bent water nobody sees them, and they are most of what these weigh
  const film = () => new WebGLRenderTarget(small, small, { type: HalfFloatType, samples: quality === 2 ? 4 : 0 });
  const pictures = [film(), film()];
  const eye = new PerspectiveCamera(74, 1, 0.3, 160);
  const inside = { uHere: { value: pictures[0].texture }, uThere: { value: pictures[1].texture }, uOver: { value: 0 }, uFilled: { value: 0 }, uWide: { value: 1 } };
  const lens = new Mesh(
    new SphereGeometry(DROP.radius, 64, 48),
    new ShaderMaterial({
      uniforms: { ...u, ...inside },
      vertexShader: /* glsl */ `
        varying vec3 vN, vView; varying vec4 vClip;
        void main() {
          // it wobbles, as they do
          vec3 p = position * (1.0 + 0.016 * sin(position.y * 17.0 + position.x * 11.0));
          vec4 view = modelViewMatrix * vec4(p, 1.0);
          vView = view.xyz;
          vN = normalize(normalMatrix * normal);
          vClip = gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uHere, uThere; uniform float uOver, uFilled, uWide;
        varying vec3 vN, vView; varying vec4 vClip;
        ${mist}
        vec3 peek(sampler2D map, vec2 at, float split) {
          return vec3(texture2D(map, 0.5 + at * (1.0 - split)).r, texture2D(map, 0.5 + at).g, texture2D(map, 0.5 + at * (1.0 + split)).b);
        }
        void main() {
          vec3 n = normalize(vN);
          vec3 eye = normalize(-vView);
          // turned about the line of sight, or a drop off to one side would show its picture off centre
          vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), eye));
          vec2 q = vec2(dot(n, side), dot(n, cross(eye, side)));
          float r = length(q);
          // what is behind it, upside down and bent more towards the rim. As it fills the frame the bending goes, and the
          // picture lies exactly where the next shot will be: that one starts upside down too
          vec2 at = -q * (0.34 + 0.15 * r * r);
          vec2 flat_ = -vClip.xy / vClip.w * 0.5;
          float split = (0.006 + 0.02 * r * r) * (1.0 - uFilled);
          vec3 here = peek(uHere, at, split);
          vec3 there = peek(uThere, mix(at * vec2(min(1.0, 1.0 / uWide), min(1.0, uWide)), flat_, uFilled), split);
          vec3 color = mix(here, there, uOver);
          float bare = 1.0 - uFilled;
          color *= 1.0 - 0.75 * smoothstep(0.7, 0.97, r) * bare;
          color += (uSunny * 0.5 + uSky * 0.7) * pow(clamp(r, 0.0, 1.0), 7.0) * (0.35 + 0.65 * smoothstep(0.2, -0.9, n.y)) * bare;
          color += (uSky + uSunny) * (smoothstep(0.08, 0.02, length(q - vec2(-0.46, 0.56))) * 0.9 + smoothstep(0.035, 0.01, length(q - vec2(0.52, -0.58))) * 0.6) * bare;
          gl_FragColor = vec4(color, 1.0);
          ${output}
        }`,
    }),
  );
  lens.position.set(DROP.x, DROP.y, DROP.z);
  lens.layers.set(NEAR);
  lens.renderOrder = 5;
  group.add(lens);

  /* ---- all of it, at one moment ---- */
  let struck = -1; // when the front shot began
  const apply = (m: Moment, time: number, stage: Stage) => {
    const wet = m.scene === 'rain';
    const [a, b, f] = wet ? [RAIN, RAIN, 0] : [DAY, GOLD, m.gold];
    const mix = (k: 'density' | 'wet' | 'key' | 'fill') => a[k] + (b[k] - a[k]) * f;
    u.uSky.value.copy(a.sky).lerp(b.sky, f);
    u.uSunny.value.copy(a.sun).lerp(b.sun, f);
    u.uLeaf.value.copy(a.leaf).lerp(b.leaf, f);
    u.uWet.value = mix('wet');
    shared.uFog.value.copy(a.fog).lerp(b.fog, f);
    shared.uFogDensity.value = mix('density');
    (stage.background as Color).copy(shared.uFog.value);
    const air = stage.fog as FogExp2;
    air.color.copy(shared.uFog.value);
    air.density = shared.uFogDensity.value;

    // lightning: once as the shot begins, then every seven seconds. A single swell each time, never a strobe
    if (!m.front) struck = -1;
    else if (struck < 0) struck = time;
    const since = m.front ? (time - struck) % 7 : 9;
    u.uBolt.value = ease(0.25, 0.4, since) * (1 - ease(0.5, 1.7, since));
    bolt.visible = u.uBolt.value > 0;

    key.color.copy(wet ? white : u.uSunny.value).multiplyScalar(wet ? 1 : 1 / Math.max(0.001, u.uSunny.value.r));
    key.intensity = mix('key') + u.uBolt.value * 1.5;
    fill.intensity = mix('fill');
    fill.position.set(6, 9, m.front ? -14 : 14);
    sun.material.opacity = wet ? 0 : f;

    u.uNow.value = wet ? m.now % 600 : m.now;
    u.uRun.value = m.run % LOOP;
    u.uBend.value = m.bend;
    u.uTurned.value = m.turned % (Math.PI * 2);
    u.uLow.value = m.front ? 26 - LOOP : -24;
    u.uRush.value = m.rush;
    u.uYaw.value = m.yaw;
    u.uFocus.value = m.focus;
    u.uCar.value.set(0, 0, Math.sin(m.yaw), -Math.cos(m.yaw));
    polo.group.rotation.y = Math.PI / 2 - m.yaw;
    polo.pose(m.steer, m.roll, m.lean, m.pitch, m.glance);
    polo.mirror(wet ? lights.rain : m.gold > 0.5 ? lights.gold : lights.day, wet ? 0.5 : 0.6 + 0.4 * f);
    u.uBeam.value = wet ? 1 : 0.25;
    polo.group.updateMatrixWorld();
    [u.uLampL, u.uLampR].forEach((lamp, i) => lamp.value.copy(polo.lamps[i]).applyMatrix4(polo.group.matrixWorld));
    lamps.forEach((lamp) => lamp.scale.setScalar((m.front ? 2.7 : 1.5) / SCALE));
    fogs.forEach((lamp) => (lamp.visible = wet));
    brakes.forEach((lamp) => (lamp.visible = !m.front));
    rain.visible = wet;
    lumps[0].visible = spray[0].visible = !wet && m.now > REST - 0.4;
    // what hangs near the drop stays sharp with it
    const layer = m.blur > 0.04 ? NEAR : 0;
    lumps[0].layers.set(layer);
    spray[0].layers.set(layer);
  };

  let turn = 0;
  return {
    group,
    size: (pixels) => void (u.uScale.value = pixels),
    dispose() {
      for (const thing of [...pictures, ...Object.values(lights)]) thing.dispose();
    },
    tick(m, time, stage) {
      apply(m, time, stage);
      lens.visible = m.scene === 'dry' && m.blur > 0;
      lens.scale.setScalar(Math.max(0.001, ease(0, 0.5, m.blur)));
      inside.uOver.value = m.turnedOver;
      inside.uFilled.value = m.filled;
    },
    reflect(renderer, stage, camera, m, time, tall) {
      if (!lens.visible) return;
      turn++;
      const before = renderer.getRenderTarget();
      const take = (which: number) => {
        lens.visible = false;
        eye.updateMatrixWorld();
        renderer.setRenderTarget(pictures[which]);
        renderer.clear();
        renderer.render(stage, eye);
        renderer.setRenderTarget(before);
        lens.visible = true;
      };
      const scaleWas = u.uScale.value;
      u.uScale.value = small * 0.6;
      if (m.turnedOver < 1 && turn % 3 === 1) {
        // from the drop, at the wheel behind it
        eye.fov = 88;
        eye.aspect = 1;
        eye.updateProjectionMatrix();
        eye.layers.set(0);
        eye.position.copy(lens.position).add(group.position);
        eye.lookAt(scratch.set(-0.7, 1.1, 0).add(group.position));
        take(0);
      }
      if (m.turnedOver > 0 && (m.filled > 0.3 || turn % 2)) {
        // the next shot, just as it will start
        const then = inDrop(time, tall);
        apply(then, time, stage);
        eye.fov = camera.fov;
        eye.aspect = camera.aspect;
        inside.uWide.value = camera.aspect;
        eye.updateProjectionMatrix();
        eye.position.set(...then.camera.pos).add(group.position);
        eye.lookAt(scratch.set(...then.camera.look).add(group.position));
        take(1);
        apply(m, time, stage);
      }
      u.uScale.value = scaleWas;
    },
  };
}

const scratch = new Vector3();
const white = new Color(1, 1, 1);
