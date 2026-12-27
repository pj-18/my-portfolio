/**
 * The start of "On the road": PJ's Polo sliding round a forest track, in slow motion once it is close. Everything
 * that moves is worked out from the slide's own clock (slide.ts), so the mud hangs in the air when the visitor
 * stops scrolling, and flies back to the wheels when they scroll up.
 */
import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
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
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { fogPars, noise, output, shared } from './glsl';
import { makePolo, type Driver } from './polo';
import { canvas, glow, random } from './sets';
import { along, clock, drop, DROP, GRAVITY, LAST, near, SCALE, slide, slideAt, THROUGH } from './slide';

export interface Rally {
  group: Group;
  /** `p` is how far through the slide the visitor is, `clear` how much of the mist has lifted (0 to 1). */
  tick(p: number, clear: number): void;
  /** Takes the small picture that the drop shows. Before the big one, each frame. */
  reflect(renderer: WebGLRenderer, scene: Scene): void;
  /** How many device pixels a thing one unit big takes, one unit away: what flies through the air is sized to match. */
  size(pixels: number): void;
}

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ease = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Towards the sun: low, behind the trees, on the far side of the car. */
const SUN = new Vector3(-0.3, 0.3, -0.9).normalize();
const GOLD = new Color('#ffb25a');

/** What the paint reflects: a bright misty sky, a low sun, a dark band of trees and brown ground. */
function forestLight(): DataTexture {
  const [w, h] = [128, 64];
  const data = new Float32Array(w * h * 4);
  const dir = new Vector3();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const up = ((y + 0.5) / h - 0.5) * Math.PI;
      const round = ((x + 0.5) / w - 0.5) * Math.PI * 2;
      dir.set(Math.cos(up) * Math.cos(round), Math.sin(up), Math.cos(up) * Math.sin(round));
      const sun = Math.max(0, dir.dot(SUN));
      const trees = 0.32 + 0.1 * Math.sin(round * 9) + 0.07 * Math.sin(round * 23 + 1) + 0.04 * Math.sin(round * 51);
      const open = clamp((dir.y - trees) / 0.12);
      const haze = sun ** 6 * 0.75 + sun ** 60 * 1.6 + sun ** 700 * 14;
      const sky = [0.72 + haze, 0.56 + haze * 0.72, 0.41 + haze * 0.4];
      const wood = [0.07 + haze * 0.4, 0.056 + haze * 0.25, 0.036 + haze * 0.11];
      const mud = [0.08, 0.052, 0.032];
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) data[i + c] = dir.y < 0 ? mud[c] + (wood[c] - mud[c]) * clamp(1 + dir.y * 8) : wood[c] + (sky[c] - wood[c]) * open;
      data[i + 3] = 1;
    }
  }
  const texture = new DataTexture(data, w, h, RGBAFormat, FloatType);
  texture.mapping = EquirectangularReflectionMapping;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** The mist glows towards the sun, and everything fades into it with distance. */
const mist = /* glsl */ `
${fogPars}
uniform vec3 uSun, uGold;
uniform float uClear;
vec3 mist(vec3 dir) {
  float s = max(dot(dir, uSun), 0.0);
  float low = 1.0 - smoothstep(-0.1, 0.75, dir.y);
  return uFog * mix(1.0, 0.75 + 0.5 * low, uClear) + uGold * (pow(s, 4.0) * 0.2 + pow(s, 18.0) * 0.32 + pow(s, 160.0) * 0.6) * uClear;
}
vec3 fade(vec3 color, vec3 from, vec3 to) {
  vec3 way = to - from;
  float d = length(way);
  return mix(color, mist(way / d), fogAmount(d));
}
`;

/** How high the ground is: flat on the track, with banks either side. */
function groundAt(x: number, z: number): number {
  const { side } = near(x, z);
  const far = Math.abs(side);
  const roll = Math.sin(x * 0.23 + 1.3) * Math.cos(z * 0.19) * 0.5 + Math.sin(x * 0.51 - z * 0.37) * 0.22;
  return ease(3.6, 10, far) * (0.75 + roll * 1.3) + ease(12, 40, far) * 2.4 - 0.1 * Math.exp(-(((far - 1.25) / 0.3) ** 2));
}

/** The clearing the camera flies through: nothing tall may stand in it. */
const inShot = (x: number, z: number) => z > -7 && x > -10 && x < 21;

export function makeRally(at: Vector3, look: Driver, quality: 0 | 1 | 2): Rally {
  const group = new Group();
  group.position.copy(at);
  const next = random(17);
  const span = (from: number, to: number) => from + next() * (to - from);
  const many = [0.4, 0.65, 1][quality];
  const clear = { value: 1 };
  const uniforms = { ...shared, uSun: { value: SUN }, uGold: { value: GOLD }, uClear: clear };

  /* ---- the sky and the far trees ---- */
  const dome = new Mesh(
    new SphereGeometry(110, 48, 24),
    new ShaderMaterial({
      uniforms,
      side: BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `varying vec3 vWorld; void main() { vWorld = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec3 vWorld;
        ${mist}
        ${noise}
        void main() {
          vec3 dir = normalize(vWorld - cameraPosition);
          vec3 color = mist(dir);
          // ranks of firs, each fainter than the one in front
          float a = atan(dir.x, -dir.z);
          for (int i = 0; i < 3; i++) {
            float k = float(i);
            float n = 26.0 + k * 11.0;
            float cell = a * n + k * 3.7;
            float tall = 0.1 + 0.11 * hash(vec2(floor(cell), k)) + 0.03 * k;
            float tree = tall * (1.0 - abs(fract(cell) - 0.5) * 1.5) + 0.012 * vnoise(vec2(a * 300.0, dir.y * 160.0));
            color *= 1.0 - uClear * (0.1 + 0.05 * k) * smoothstep(0.01, -0.01, dir.y - tree);
          }
          gl_FragColor = vec4(color, 1.0);
          ${output}
        }`,
    }),
  );
  dome.renderOrder = -3;
  dome.frustumCulled = false;
  group.add(dome);
  const sun = glow(0xffc27a, 66, 0.42);
  sun.position.copy(SUN).multiplyScalar(88);
  group.add(sun);
  const key = new DirectionalLight(0xffc98a, 2.2);
  key.position.copy(SUN).multiplyScalar(20);
  // a second, softer light from behind the camera, or the side we look at would be a silhouette
  const fill = new DirectionalLight(0xffe6c8, 1.25);
  fill.position.set(6, 9, 14);
  group.add(key, key.target, fill, fill.target);

  /* ---- the ground ---- */
  const cells = quality ? 200 : 120;
  const plane = new PlaneGeometry(130, 120, cells, cells).rotateX(-Math.PI / 2).translate(0, 0, -28);
  const spots = plane.attributes.position;
  const path = new Float32Array(spots.count * 2);
  for (let i = 0; i < spots.count; i++) {
    const [x, z] = [spots.getX(i), spots.getZ(i)];
    const { s, side } = near(x, z);
    spots.setY(i, groundAt(x, z));
    path.set([side, s], i * 2);
  }
  plane.setAttribute('aPath', new Float32BufferAttribute(path, 2));
  plane.computeVertexNormals();
  const car = { value: new Vector4(0, 0, 1, 0) };
  const ground = new Mesh(
    plane,
    new ShaderMaterial({
      uniforms: { ...uniforms, uCar: car, uAt: { value: at } },
      vertexShader: /* glsl */ `
        attribute vec2 aPath;
        varying vec3 vWorld, vN; varying vec2 vPath;
        void main() {
          vPath = aPath; vN = normal;
          vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec4 uCar; // where it is, and which way it points
        uniform vec3 uAt;
        varying vec3 vWorld, vN; varying vec2 vPath;
        ${mist}
        ${noise}
        float rough(vec2 p) { return vnoise(p * 0.9) * 0.5 + vnoise(p * 2.7 + 7.0) * 0.28 + vnoise(p * 8.0 + 3.0) * 0.15 + vnoise(p * 23.0) * 0.07; }
        void main() {
          vec2 p = vWorld.xz - uAt.xz;
          float off = abs(vPath.x);
          float track = 1.0 - smoothstep(2.7, 4.3, off + (vnoise(p * 0.8) - 0.5) * 1.6);
          float rut = exp(-pow((off - 1.25) / 0.34, 2.0));
          float h = rough(p);
          float e = 0.05;
          vec2 slope = vec2(rough(p + vec2(e, 0.0)) - h, rough(p + vec2(0.0, e)) - h) / e;
          vec3 n = normalize(normalize(vN) + vec3(-slope.x, 0.0, -slope.y) * 0.32);
          vec3 eye = normalize(cameraPosition - vWorld);

          vec3 mud = mix(vec3(0.12, 0.071, 0.038), vec3(0.052, 0.03, 0.017), clamp(rut * 0.7 + (0.55 - h) * 1.2, 0.0, 1.0));
          vec3 moss = mix(vec3(0.028, 0.034, 0.012), vec3(0.085, 0.066, 0.026), h);
          vec3 color = mix(moss, mud, track);
          float sunlit = max(dot(n, uSun), 0.0);
          color *= 0.55 + sunlit * 2.6;

          // standing water in the ruts and the hollows, which mirrors the bright mist
          float wet = smoothstep(0.5, 0.62, vnoise(p * vec2(0.33, 0.33) + 11.0) + rut * 0.2 - h * 0.22) * track;
          vec3 flat_ = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.93 * wet));
          vec3 back = reflect(-eye, flat_);
          back.y = abs(back.y);
          float glance = 0.04 + 0.96 * pow(1.0 - max(dot(flat_, eye), 0.0), 5.0);
          color = mix(color, color * 0.35 + mist(normalize(back)) * (0.35 + glance), wet * 0.85);
          // damp mud glints where it faces the sun
          color += uGold * pow(max(dot(reflect(-eye, n), uSun), 0.0), 26.0) * 0.5 * track * uClear;

          // the car's shadow: right under it, and stretched away from the sun
          float shade = 0.0;
          for (int i = 0; i < 7; i++) {
            float up = float(i) / 6.0;
            vec2 q = p - uCar.xy + uSun.xz / uSun.y * up * 2.1;
            q = vec2(dot(q, uCar.zw), dot(q, vec2(-uCar.w, uCar.z)));
            vec2 d = abs(q) - vec2(mix(3.1, 1.6, up), mix(1.2, 0.8, up));
            float away = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
            shade = max(shade, (1.0 - smoothstep(-0.35, 0.3 + up * 0.7, away)) * mix(0.93, 0.5, up));
          }
          color *= 1.0 - shade;

          // the headlamps' pool
          vec2 q = p - uCar.xy;
          q = vec2(dot(q, uCar.zw) - 3.2, dot(q, vec2(-uCar.w, uCar.z)));
          float pool = smoothstep(0.0, 2.5, q.x) * exp(-q.x * 0.17) * exp(-pow(q.y / (1.3 + q.x * 0.32), 2.0));
          color += vec3(1.0, 0.86, 0.62) * pool * (0.1 + h * 0.22);

          gl_FragColor = vec4(fade(color, cameraPosition, vWorld), 1.0);
          ${output}
        }`,
    }),
  );
  ground.renderOrder = -2;
  group.add(ground);

  /* ---- firs and grass: painted cards, two crossed for each tree ---- */
  const cards = (geometry: BufferGeometry, map: ReturnType<typeof canvas>, list: { m: Matrix4; seed: number }[], sway: number, light: number) => {
    const many = new InstancedBufferGeometry();
    many.index = geometry.index;
    for (const name of ['position', 'uv']) many.setAttribute(name, geometry.getAttribute(name));
    const place = new Float32Array(list.length * 16);
    list.forEach(({ m }, i) => m.toArray(place, i * 16));
    for (let c = 0; c < 4; c++) many.setAttribute(`aRow${c}`, new InstancedBufferAttribute(new Float32Array(list.flatMap((_, i) => [...place.subarray(i * 16 + c * 4, i * 16 + c * 4 + 4)])), 4));
    many.setAttribute('aSeed', new InstancedBufferAttribute(new Float32Array(list.map((l) => l.seed)), 1));
    many.instanceCount = list.length;
    const mesh = new Mesh(
      many,
      new ShaderMaterial({
        uniforms: { ...uniforms, uMap: { value: map } },
        side: DoubleSide,
        vertexShader: /* glsl */ `
          attribute vec4 aRow0, aRow1, aRow2, aRow3; attribute float aSeed;
          uniform float uTime;
          varying vec2 vUv; varying vec3 vWorld; varying float vSeed;
          void main() {
            vUv = uv; vSeed = aSeed;
            vec4 world = modelMatrix * mat4(aRow0, aRow1, aRow2, aRow3) * vec4(position, 1.0);
            world.x += sin(uTime * (0.7 + aSeed) + aSeed * 40.0 + world.z * 0.3) * uv.y * uv.y * ${sway.toFixed(3)};
            vWorld = world.xyz;
            gl_Position = projectionMatrix * viewMatrix * world;
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uMap;
          varying vec2 vUv; varying vec3 vWorld; varying float vSeed;
          ${mist}
          void main() {
            vec4 leaf = texture2D(uMap, vUv);
            if (leaf.a < 0.4) discard;
            vec3 dir = normalize(vWorld - cameraPosition);
            // lit from behind: the thin edges glow, more so towards the sun
            float through = pow(max(dot(dir, uSun), 0.0), 3.0) * uClear;
            vec3 color = leaf.rgb * (0.5 + vSeed * 0.45) * ${light.toFixed(2)};
            color += uGold * leaf.rgb * through * 3.2 * (1.0 - smoothstep(0.4, 1.0, leaf.a));
            color += uGold * leaf.g * through * 0.9;
            gl_FragColor = vec4(fade(color, cameraPosition, vWorld), 1.0);
            ${output}
          }`,
      }),
    );
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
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
  const upright = (x: number, z: number, tall: number, turn: number, sink = 0) => new Matrix4().makeRotationY(turn).scale(new Vector3(tall, tall, tall)).setPosition(x, groundAt(x, z) - sink, z);
  const firs: { m: Matrix4; seed: number }[] = [];
  while (firs.length < 330 * many) {
    const [x, z] = [span(-46, 44), span(-78, 14)];
    const { side } = near(x, z);
    if (Math.abs(side) < 5.6 + next() * 2 || inShot(x, z)) continue;
    // thinner towards the sun, so that its light gets in
    if (Math.abs(x + 0.33 * -z * -1 + 4) < 5 && z < -12 && next() < 0.75) continue;
    firs.push({ m: upright(x, z, span(13, 25), next() * 3, 0.6), seed: next() });
  }
  cards(crossed(0.62), fir, firs, 0.12, 1);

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
  const tufts: { m: Matrix4; seed: number }[] = [];
  while (tufts.length < 1900 * many) {
    const s = span(-46, 34);
    const side = (next() < 0.5 ? -1 : 1) * (3.5 + next() ** 1.7 * 9);
    const { x, z } = along(s, side);
    if (side < 0 && inShot(x, z) && z > 4.5) continue; // the camera is down there
    tufts.push({ m: upright(x, z, span(0.55, 1.35) * (1 + Math.max(0, Math.abs(side) - 6) * 0.05), next() * 3, 0.06), seed: next() });
  }
  cards(crossed(1.1), blades, tufts, 0.05, 0.8);

  /* ---- shafts of light between the trees ---- */
  if (quality) {
    const beams: BufferGeometry[] = [];
    const lie = SUN.clone();
    for (let i = 0; i < 9; i++) {
      const wide = span(1.2, 3.6);
      const beam = new PlaneGeometry(wide, 46).translate(0, 23, 0);
      // stand the plane along the light, then turn it about its own length to face the camera
      const across = new Vector3(0, 0.15, 1).cross(lie).normalize();
      const face = new Vector3().crossVectors(across, lie);
      beam.applyMatrix4(new Matrix4().makeBasis(across, lie, face)).translate(span(-16, 17), -1, span(-20, -5));
      beam.setAttribute('aSeed', new Float32BufferAttribute(new Array(4).fill(next()), 1));
      beams.push(beam);
    }
    const shafts = new Mesh(
      mergeGeometries(beams),
      new ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
        vertexShader: /* glsl */ `
          attribute float aSeed; varying vec2 vUv; varying float vSeed, vDepth;
          void main() { vUv = uv; vSeed = aSeed; vec4 view = modelViewMatrix * vec4(position, 1.0); vDepth = -view.z; gl_Position = projectionMatrix * view; }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uGold; uniform float uTime, uClear;
          varying vec2 vUv; varying float vSeed, vDepth;
          ${noise}
          void main() {
            float across = smoothstep(0.0, 0.4, vUv.x) * smoothstep(1.0, 0.6, vUv.x);
            float smoke = 0.35 + 0.65 * vnoise(vec2(vUv.x * 3.0 + vSeed * 50.0, vUv.y * 9.0 - uTime * 0.05));
            float a = across * smoke * smoothstep(0.0, 0.1, vUv.y) * smoothstep(0.9, 0.35, vUv.y) * (0.035 + vSeed * 0.05) * smoothstep(3.0, 9.0, vDepth);
            gl_FragColor = vec4(uGold * a * uClear, 1.0);
            ${output}
          }`,
      }),
    );
    shafts.renderOrder = 2;
    group.add(shafts);
  }

  /* ---- the car ---- */
  const polo = makePolo(look, forestLight(), quality === 2 ? 4096 : 2048);
  polo.group.scale.setScalar(SCALE);
  group.add(polo.group);
  const lamps = polo.lamps.map((place) => {
    const lamp = glow(0xdfe9ff, 2.6, 0.26);
    lamp.position.copy(place).setX(place.x + 0.06);
    lamp.scale.setScalar(1.7 / SCALE);
    // tested nearer than it is: the bodywork round the lamp would cut the glow off in a straight line
    lamp.material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('gl_Position = projectionMatrix * mvPosition;', `gl_Position = projectionMatrix * mvPosition;
        vec4 nearer = projectionMatrix * vec4(mvPosition.xy, min(mvPosition.z + 1.3, -0.2), 1.0);
        gl_Position.z = nearer.z / nearer.w * gl_Position.w;`);
    };
    polo.group.add(lamp);
    return lamp;
  });

  /* ---- what the wheels throw up ---- */
  const now = { value: 0 };
  /** One thing in the air: when and where it left the ground, how fast, and how big it is. */
  interface Fling {
    born: number;
    from: Vector3;
    way: Vector3;
    size: number;
    seed: number;
  }
  const wheels = [...polo.rear, ...polo.rear.map((p) => p.clone().setX(1.168))]; // rear left, rear right, front left, front right
  const turnTo = new Vector3(0, 1, 0);
  /** `ahead`: ploughed out sideways, the way the car slides, rather than flung back by a spinning wheel. */
  const fling = (born: number, ahead: boolean, lively: number, size: number): Fling => {
    const { x, z, heading, nose } = slideAt(born);
    const wheel = ahead ? (next() < 0.55 ? 1 : 3) : next() < 0.65 ? 1 : 0;
    const from = wheels[wheel].clone().multiplyScalar(SCALE).applyAxisAngle(turnTo, nose - Math.PI / 2).add(new Vector3(x, 0, z));
    const going = new Vector3(Math.sin(heading), 0, Math.cos(heading));
    const facing = new Vector3(Math.sin(nose), 0, Math.cos(nose));
    const way = ahead ? going.multiplyScalar(span(5, 21) * lively) : going.multiplyScalar(span(1, 8)).addScaledVector(facing, -span(3, 15) * lively);
    way.add(new Vector3(span(-1, 1) * 2.6, span(1.5, ahead ? 7.5 : 9.5) * lively, span(-1, 1) * 2.6));
    from.x += span(-0.3, 0.3);
    from.z += span(-0.3, 0.3);
    return { born, from, way, size, seed: next() };
  };
  /** Most of it leaves the ground just before time slows, so that it is up there when it does. */
  const moment = () => (next() < 0.72 ? LAST - 0.62 * next() ** 0.8 - 0.015 : span(0.2, LAST));
  const attach = (geometry: BufferGeometry, list: Fling[], perInstance: boolean) => {
    const make = (values: number[], size: number) => (perInstance ? new InstancedBufferAttribute(new Float32Array(values), size) : new Float32BufferAttribute(values, size));
    geometry.setAttribute('aFrom', make(list.flatMap((f) => [f.from.x, f.from.y, f.from.z, f.born]), 4));
    geometry.setAttribute('aWay', make(list.flatMap((f) => [f.way.x, f.way.y, f.way.z, f.size]), 4));
    geometry.setAttribute('aSeed', make(list.map((f) => f.seed), 1));
  };
  const flight = /* glsl */ `
    attribute vec4 aFrom, aWay; attribute float aSeed;
    uniform float uNow;
    /** Where it is now; w is how long it has been in the air, or less than nothing if it isn't. */
    vec4 flight(float drag) {
      float t = uNow - aFrom.w;
      vec3 p = aFrom.xyz + aWay.xyz * (drag > 0.0 ? (1.0 - exp(-drag * t)) / drag : t);
      p.y -= ${(GRAVITY / 2).toFixed(3)} * t * t * (drag > 0.0 ? 0.0 : 1.0);
      return vec4(p, p.y < 0.0 ? -1.0 : t);
    }`;

  const clods: Fling[] = Array.from({ length: Math.round(1300 * many) }, (_, i) => fling(moment(), i % 5 < 3, 1, 0.012 + next() ** 6 * 0.07));
  const facets = new IcosahedronGeometry(1, 1);
  facets.deleteAttribute('normal').deleteAttribute('uv');
  const lump = mergeVertices(facets); // shared corners, so it is shaded round
  const bumps = lump.attributes.position;
  for (let i = 0; i < bumps.count; i++) {
    const [x, y, z] = [bumps.getX(i), bumps.getY(i), bumps.getZ(i)];
    const r = 0.84 + 0.2 * Math.sin(x * 2.3 + y * 1.7 + 1) + 0.13 * Math.cos(z * 3.9 - y * 2.3) + 0.09 * Math.sin(y * 5.1 + x * 3.7);
    bumps.setXYZ(i, x * r, y * r, z * r);
  }
  lump.computeVertexNormals();
  const mud = new InstancedBufferGeometry();
  mud.index = lump.index;
  mud.setAttribute('position', bumps);
  mud.setAttribute('normal', lump.attributes.normal);
  attach(mud, clods, true);
  mud.instanceCount = clods.length;
  const lumps = new Mesh(
    mud,
    new ShaderMaterial({
      uniforms: { ...uniforms, uNow: now },
      vertexShader: /* glsl */ `
        ${flight}
        varying vec3 vN, vWorld; varying float vSeed;
        void main() {
          vec4 at = flight(0.0);
          float a = at.w * (6.0 + aSeed * 22.0) + aSeed * 40.0;
          vec3 axis = normalize(vec3(sin(aSeed * 91.0), cos(aSeed * 57.0), sin(aSeed * 23.0 + 1.0)));
          // stretched a little the way it flies
          vec3 p = position * vec3(1.0, 0.75 + aSeed * 0.5, 1.0);
          p = p * cos(a) + cross(axis, p) * sin(a) + axis * dot(axis, p) * (1.0 - cos(a));
          vN = normal * cos(a) + cross(axis, normal) * sin(a) + axis * dot(axis, normal) * (1.0 - cos(a));
          vSeed = aSeed;
          vec4 world = modelMatrix * vec4(at.xyz + p * aWay.w * step(0.0, at.w) * smoothstep(0.0, 0.04, at.w), 1.0);
          vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vN, vWorld; varying float vSeed;
        ${mist}
        void main() {
          vec3 n = normalize(vN), eye = normalize(cameraPosition - vWorld);
          vec3 color = mix(vec3(0.045, 0.025, 0.013), vec3(0.1, 0.06, 0.034), vSeed);
          color *= 0.5 + 0.35 * max(n.y, 0.0) + 2.4 * max(dot(n, uSun), 0.0);
          color += uGold * pow(1.0 - max(dot(n, eye), 0.0), 3.0) * max(dot(-eye, uSun), 0.0) * 0.28; // wet, with the sun behind it
          gl_FragColor = vec4(fade(color, cameraPosition, vWorld), 1.0);
          ${output}
        }`,
    }),
  );
  lumps.frustumCulled = false;
  group.add(lumps);

  // drops of water: sharp at the car, wide soft discs of light nearer the lens or far behind
  const scale = { value: 1000 };
  const beads: Fling[] = Array.from({ length: Math.round(1100 * many) }, (_, i) => fling(moment(), i % 3 > 0, 1.12, 0.006 + next() ** 5 * 0.028));
  const beading = new BufferGeometry();
  beading.setAttribute('position', new Float32BufferAttribute(new Float32Array(beads.length * 3), 3));
  attach(beading, beads, false);
  const spray = new Points(
    beading,
    new ShaderMaterial({
      uniforms: { ...uniforms, uNow: now, uScale: scale },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        ${flight}
        uniform float uScale;
        varying float vSoft, vA, vSeed; varying vec3 vWorld;
        void main() {
          vec4 at = flight(0.0);
          vec4 world = modelMatrix * vec4(at.xyz, 1.0);
          vec4 view = viewMatrix * world;
          float d = max(-view.z, 0.2);
          float blur = abs(1.0 / d - 1.0 / 4.0) * 0.09; // the lens is focused on the door
          float r = aWay.w + blur * d * 0.55;
          vSoft = clamp(blur * d * 0.55 / r, 0.0, 1.0);
          vA = step(0.0, at.w) * smoothstep(0.35, 0.9, d) * mix(1.0, clamp(aWay.w * aWay.w / (r * r) * 4.0, 0.03, 0.55), vSoft);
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
          float body = smoothstep(1.0, mix(0.82, 0.45, vSoft), r);
          vec3 bead = mix(vec3(0.035, 0.022, 0.013), uFog * 1.4 + uGold * 0.3, smoothstep(0.1, 1.0, q.y));
          bead += vec3(1.0, 0.9, 0.72) * smoothstep(0.32, 0.05, length(q - vec2(-0.3, -0.42))) * 1.5;
          vec3 disc = uGold * 0.75 * (0.5 + max(dot(dir, uSun), 0.0)) + uFog * 0.5;
          vec3 color = mix(bead, disc, vSoft);
          body *= mix(0.4 + 0.6 * smoothstep(0.45, 0.95, r) + smoothstep(0.32, 0.05, length(q - vec2(-0.3, -0.42))), 0.45, vSoft); // clear in the middle
          gl_FragColor = vec4(color, min(body, 1.0) * vA * uClear * (1.0 - fogAmount(length(vWorld - cameraPosition))));
          ${output}
        }`,
    }),
  );
  spray.frustumCulled = false;
  spray.renderOrder = 4;
  group.add(spray);

  // and the cloud that hangs behind
  const puffs: Fling[] = Array.from({ length: Math.round(130 * many) }, (_, i) => {
    const puff = fling(0.1 + (i / (130 * many)) * (LAST - 0.12), false, 0.5, span(0.7, 1.7));
    const { nose } = slideAt(puff.born);
    puff.way.set(-Math.sin(nose) * span(2, 9) + span(-1.5, 1.5), span(0.3, 2.2), -Math.cos(nose) * span(2, 9) + span(-1.5, 1.5)); // backwards only, or it would drift through the car
    puff.from.y = 0.25;
    return puff;
  });
  const cloud = new BufferGeometry();
  cloud.setAttribute('position', new Float32BufferAttribute(new Float32Array(puffs.length * 3), 3));
  attach(cloud, puffs, false);
  const smoke = new Points(
    cloud,
    new ShaderMaterial({
      uniforms: { ...uniforms, uNow: now, uScale: scale },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        ${flight}
        uniform float uScale;
        varying float vA, vSeed; varying vec3 vWorld;
        void main() {
          vec4 at = flight(1.6);
          vec4 world = modelMatrix * vec4(at.xyz, 1.0);
          vec4 view = viewMatrix * world;
          float d = max(-view.z, 0.2);
          float r = aWay.w * (0.5 + 1.9 * (1.0 - exp(-max(at.w, 0.0) * 1.7)));
          vA = smoothstep(0.0, 0.1, at.w) * exp(-max(at.w, 0.0) * 0.75) * smoothstep(2.5, 6.0, d);
          vSeed = aSeed; vWorld = world.xyz;
          gl_PointSize = min(uScale * 2.0 * r / d, 900.0);
          gl_Position = projectionMatrix * view;
          if (at.w < 0.0) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uNow;
        varying float vA, vSeed; varying vec3 vWorld;
        ${mist}
        ${noise}
        void main() {
          vec2 q = gl_PointCoord * 2.0 - 1.0;
          float r = length(q);
          if (r > 1.0) discard;
          float curl = vnoise(q * 1.7 + vSeed * 60.0) * 0.6 + vnoise(q * 4.2 + vSeed * 90.0 + uNow) * 0.4;
          float a = smoothstep(1.0, 0.1, r + (curl - 0.5) * 0.9) * vA * 0.42;
          vec3 dir = normalize(vWorld - cameraPosition);
          vec3 color = mix(vec3(0.17, 0.11, 0.066), mist(dir), 0.55) + uGold * pow(max(dot(dir, uSun), 0.0), 5.0) * 0.35 * curl;
          gl_FragColor = vec4(color, a * uClear);
          ${output}
        }`,
    }),
  );
  smoke.frustumCulled = false;
  smoke.renderOrder = 3;
  group.add(smoke);

  /* ---- the drop: a lens that shows the car upside down ---- */
  const small = quality === 2 ? 640 : 384;
  const picture = quality ? new WebGLRenderTarget(small, small, { type: HalfFloatType, samples: 4 }) : null;
  const eye = new PerspectiveCamera(78, 1, 0.3, 160);
  const inside = { uPicture: { value: picture?.texture ?? null }, uFill: { value: 0 } };
  const lens = new Mesh(
    new SphereGeometry(DROP.radius, 64, 48),
    new ShaderMaterial({
      uniforms: { ...uniforms, ...inside },
      defines: picture ? { LIVE: '' } : {},
      vertexShader: /* glsl */ `
        varying vec3 vN, vView, vWorld, vWorldN;
        void main() {
          // it wobbles, as they do
          vec3 p = position * (1.0 + 0.022 * sin(position.y * 8.0 + position.x * 5.0));
          vec4 world = modelMatrix * vec4(p, 1.0);
          vec4 view = viewMatrix * world;
          vWorld = world.xyz; vView = view.xyz;
          vWorldN = normalize(mat3(modelMatrix) * normal);
          vN = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uPicture; uniform float uFill;
        varying vec3 vN, vView, vWorld, vWorldN;
        ${mist}
        ${noise}
        void main() {
          vec3 n = normalize(vN);
          vec3 eye = normalize(-vView);
          // turned about the line of sight, or a drop off to one side would show its picture off centre
          vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), eye));
          vec2 q = vec2(dot(n, side), dot(n, cross(eye, side)));
          float r = length(q);
          // what is behind it, upside down and bent more towards the rim
          vec2 at = -q * (0.36 + 0.13 * r * r);
          #ifdef LIVE
            float split = 0.006 + 0.02 * r * r;
            vec3 color = vec3(texture2D(uPicture, 0.5 + at * (1.0 - split)).r, texture2D(uPicture, 0.5 + at).g, texture2D(uPicture, 0.5 + at * (1.0 + split)).b);
          #else
            // no spare picture on a slow device: sky below, ground above, and a red car hanging from it
            vec3 color = mix(vec3(0.07, 0.045, 0.026), uFog * 1.7 + uGold * 0.4 * exp(-dot(q + vec2(0.2, 0.5), q + vec2(0.2, 0.5)) * 4.0), smoothstep(0.14, -0.1, q.y));
            vec2 c = vec2(q.x, 0.13 - q.y); // the right way up again, around its middle
            float hull = smoothstep(0.02, -0.02, length(max(abs(c + vec2(0.0, 0.01)) - vec2(0.33, 0.035), 0.0)) - 0.055);
            float roof = smoothstep(1.06, 0.94, length((c - vec2(-0.05, 0.06)) / vec2(0.25, 0.15)));
            float pane = smoothstep(1.08, 0.92, length((c - vec2(-0.05, 0.07)) / vec2(0.2, 0.105))) * smoothstep(0.055, 0.07, c.y) * smoothstep(0.006, 0.012, abs(c.x + 0.06));
            vec2 w = vec2(abs(c.x + 0.01) - 0.235, c.y + 0.085);
            color = mix(color, vec3(0.5, 0.012, 0.018) * (0.75 + c.y * 3.0), max(hull, roof));
            color = mix(color, vec3(0.02), max(pane, smoothstep(0.08, 0.068, length(w))));
            color = mix(color, vec3(0.13), smoothstep(0.044, 0.034, length(w)));
          #endif
          float rim = pow(clamp(r, 0.0, 1.0), 7.0);
          color *= 1.0 - 0.72 * smoothstep(0.72, 0.97, r);
          color += (uGold * 0.55 + uFog) * rim * (0.35 + 0.65 * smoothstep(0.2, -0.9, n.y));
          color += vec3(1.0, 0.93, 0.8) * (smoothstep(0.15, 0.03, length(q - vec2(-0.42, 0.52))) * 1.6 + smoothstep(0.06, 0.01, length(q - vec2(0.5, -0.56))) * 0.9);
          gl_FragColor = vec4(mix(color, uFog, uFill), 1.0);
          ${output}
        }`,
    }),
  );
  lens.renderOrder = 5;
  group.add(lens);

  let drawn = NaN;
  let turn = 0;
  return {
    group,
    size: (pixels) => void (scale.value = pixels),
    tick(p, open) {
      now.value = clock(p);
      clear.value = open;
      const { x, z, nose, steer, roll, lean, pitch } = slide(p);
      polo.group.position.set(x, 0, z);
      polo.group.rotation.y = nose - Math.PI / 2;
      polo.pose(steer, roll, lean, pitch);
      car.value.set(x, z, Math.sin(nose), Math.cos(nose));
      sun.material.opacity = open;
      lamps.forEach((lamp) => (lamp.material.opacity = open));
      const at = drop(p);
      lens.position.set(at.x, at.y, at.z);
      const grown = ease(0.4, 0.52, p);
      lens.visible = grown > 0;
      lens.scale.setScalar(Math.max(0.001, grown));
      inside.uFill.value = ease(THROUGH - 0.045, THROUGH - 0.008, p);
    },
    reflect(renderer, scene) {
      if (!picture || !lens.visible || now.value === drawn) return;
      if (++turn % 2 && !Number.isNaN(drawn)) return; // every other frame is plenty for something this slow and this bent
      drawn = now.value;
      const hidden: Object3D[] = [lens, spray, smoke];
      hidden.forEach((o) => (o.visible = false));
      eye.position.copy(lens.position).add(group.position);
      eye.lookAt(scratch.copy(polo.group.position).add(group.position).setY(group.position.y + 1.15));
      eye.updateMatrixWorld();
      const before = renderer.getRenderTarget();
      const head = shared.uHead.value;
      shared.uHead.value = -1; // the line runs right through the drop: from in there it would be one great flare
      renderer.setRenderTarget(picture);
      renderer.render(scene, eye);
      renderer.setRenderTarget(before);
      shared.uHead.value = head;
      hidden.forEach((o) => (o.visible = true));
    },
  };
}

const scratch = new Vector3();
