/** The sets the camera flies through. Each builder returns a group plus what the camera needs to know. */
import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  PointLight,
  Points,
  Quaternion,
  RingGeometry,
  Shape,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
  type Texture,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { fogPars, noise, output, shared } from './glsl';
import { FILL, type Sheet } from './logos';

/** Repeatable randomness, so every visit films the same take. */
export function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function canvas(size: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void) {
  const el = document.createElement('canvas');
  el.width = el.height = size;
  const ctx = el.getContext('2d');
  if (ctx) draw(ctx, size);
  const texture = new CanvasTexture(el);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

let glowTexture: CanvasTexture | null = null;
export function glow(color: Color | number, size: number, strength = 1) {
  glowTexture ??= canvas(256, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.12, 'rgba(255,255,255,.62)');
    g.addColorStop(0.35, 'rgba(255,255,255,.16)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });
  const sprite = new Sprite(
    new SpriteMaterial({ map: glowTexture, color: new Color(color).multiplyScalar(strength), blending: AdditiveBlending, depthWrite: false, transparent: true, fog: false }),
  );
  sprite.scale.setScalar(size);
  return sprite;
}

/* ---------- the iris: where the light starts, and what closes on it at the end ---------- */

export interface Iris {
  group: Group;
  /** 0 shut, 1 wide open. `near` is how far the camera is: up close the glare would fill the frame. */
  open(amount: number, near: number): void;
}

const BLADES = 9;
const THROAT = 4.1;

export function makeIris(at: Vector3, color: Color): Iris {
  const group = new Group();
  group.position.copy(at);

  const shape = new Shape();
  shape.moveTo(0, -4.6);
  shape.quadraticCurveTo(0.42, 0, 0, 4.6);
  shape.lineTo(5, 4.6);
  shape.lineTo(5, -4.6);
  const plate = new ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.015, bevelSegments: 1, curveSegments: 14 });
  const metal = new MeshStandardMaterial({ color: 0x2a2a30, metalness: 0.92, roughness: 0.42 });
  // The plates are bigger than the lens: cut away whatever falls outside the barrel.
  metal.onBeforeCompile = (shader) => {
    shader.uniforms.uCentre = { value: at };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt;\nuniform vec3 uCentre;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\nif (length(vAt.xy - uCentre.xy) > ${(THROAT + 0.25).toFixed(2)}) discard;`);
  };

  const blades: { arm: Group; mesh: Mesh }[] = [];
  for (let i = 0; i < BLADES; i++) {
    const arm = new Group();
    const mesh = new Mesh(plate, metal);
    mesh.rotation.x = 0.07; // a hair of tilt, so each blade tucks under the next all the way round
    arm.add(mesh);
    group.add(arm);
    blades.push({ arm, mesh });
  }

  const barrel = new MeshStandardMaterial({ color: 0x0f0f12, metalness: 0.7, roughness: 0.5, side: DoubleSide });
  const tube = new Mesh(new CylinderGeometry(THROAT, THROAT, 2.2, 96, 1, true), barrel);
  tube.rotation.x = Math.PI / 2;
  tube.position.z = 0.6;
  const marks = canvas(1024, (ctx, s) => {
    ctx.translate(s / 2, s / 2);
    ctx.strokeStyle = ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.font = '600 25px "Archivo Variable", sans-serif';
    const stops = ['1.4', '2', '2.8', '4', '5.6', '8', '11', '16', '22'];
    for (let i = 0; i < 108; i++) {
      ctx.save();
      ctx.rotate((i / 108) * Math.PI * 2);
      const major = i % 12 === 0;
      ctx.globalAlpha = major ? 1 : 0.4;
      ctx.fillRect(-1, -s * 0.395, 2, major ? 16 : 8);
      if (major) ctx.fillText(stops[i / 12], 0, -s * 0.425);
      ctx.restore();
    }
  });
  const outer = 5.5;
  const ring = new Mesh(
    new RingGeometry(THROAT - 0.02, outer, 128),
    new MeshStandardMaterial({ color: 0x141418, metalness: 0.75, roughness: 0.46, emissiveMap: marks, emissive: new Color(color).lerp(new Color(0xffffff), 0.5), emissiveIntensity: 0.55 }),
  );
  ring.position.z = 1.7;
  const rim = new Mesh(new CylinderGeometry(outer, outer, 2.4, 128, 1, true), barrel);
  rim.rotation.x = Math.PI / 2;
  rim.position.z = 0.5;
  group.add(tube, ring, rim);

  const back = glow(color, 15, 1.1);
  back.position.z = -3;
  const heart = glow(0xffffff, 3.4, 1.1);
  heart.position.z = -1.5;
  const behind = new PointLight(color, 90, 26, 1.7);
  behind.position.z = -2.4;
  const front = new PointLight(color, 60, 24, 1.8);
  front.position.set(3.5, -2.5, 5);
  const cool = new PointLight(0x8fb4ff, 70, 30, 1.8);
  cool.position.set(-6, 5, 7);
  group.add(back, heart, behind, front, cool);

  return {
    group,
    open(amount, near) {
      const calm = Math.min(1, Math.max(0, (near - 1) / 8));
      back.material.opacity = 0.25 + 0.75 * calm;
      heart.material.opacity = calm ** 1.5;
      const gap = 0.12 + amount * 3.5;
      blades.forEach(({ arm, mesh }, i) => {
        arm.rotation.z = (i / BLADES) * Math.PI * 2 + (1 - amount) * 0.9;
        mesh.position.x = gap;
      });
      heart.scale.setScalar(1.2 + amount * 1.6);
    },
  };
}

/* ---------- the day job: a corridor of code, passing line by line ---------- */

/** The ceiling stops short: the camera and the line come up through there, on their way to the cinema. */
export const CORRIDOR = { from: -10, to: -74, ceiling: -58 };

export function makeCorridor(): Group {
  const next = random(11);
  const spots: { m: Matrix4; seed: number }[] = [];
  const add = (x: number, y: number, z: number, length: number, floor: boolean) => {
    const q = new Quaternion();
    if (floor) q.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    spots.push({ m: new Matrix4().compose(new Vector3(x, y, z - length / 2), q, new Vector3(1, 1, length)), seed: next() });
  };
  const line = (x: number, y: number, floor: boolean, to = CORRIDOR.to) => {
    let z = CORRIDOR.from - next() * 3;
    while (z > to) {
      z -= Math.floor(next() * 4) * 0.55; // indentation
      const words = 2 + Math.floor(next() * 5);
      for (let i = 0; i < words && z > to; i++) {
        const length = 0.35 + next() ** 2 * 2.1;
        add(x, y, z, length, floor);
        z -= length + 0.22;
      }
      z -= 0.8 + next() * 3.2;
    }
  };
  for (let y = -2.9; y <= 3; y += 0.46) {
    line(-5.2, y, false);
    line(5.2, y, false);
  }
  for (let x = -4.6; x <= 4.7; x += 0.62) {
    line(x, -3.4, true);
    line(x, 3.5, true, CORRIDOR.ceiling);
  }

  const mesh = new InstancedMesh(
    new BoxGeometry(0.03, 0.13, 1),
    new ShaderMaterial({
      uniforms: { ...shared },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        varying float vSeed, vDepth, vZ;
        void main() {
          vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vec4 view = viewMatrix * world;
          vZ = world.z;
          vDepth = -view.z;
          vSeed = aSeed;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uPass, uTime;
        varying float vSeed, vDepth, vZ;
        ${fogPars}
        void main() {
          float passed = smoothstep(uPass - 2.5, uPass + 0.5, vZ + (vSeed - 0.5) * 5.0);
          float front = exp(-abs(vZ - uPass) * 0.35);
          vec3 waiting = vSeed > 0.93 ? vec3(1.0, 0.1, 0.05) * (0.8 + 0.4 * sin(uTime * 2.0 + vSeed * 90.0)) : vec3(0.075, 0.07, 0.085) * (0.6 + vSeed);
          vec3 done = vec3(0.06, 0.62, 0.26) * (0.18 + pow(vSeed, 3.0) * 1.3);
          vec3 color = mix(waiting, done, passed) + vec3(0.1, 1.0, 0.42) * front * passed * 1.2;
          color = mix(color, uFog, fogAmount(vDepth));
          gl_FragColor = vec4(color, 1.0);
          ${output}
        }`,
    }),
    spots.length,
  );
  spots.forEach((s, i) => mesh.setMatrixAt(i, s.m));
  mesh.geometry.setAttribute('aSeed', new InstancedBufferAttribute(new Float32Array(spots.map((s) => s.seed)), 1));
  mesh.frustumCulled = false;
  const group = new Group();
  group.add(mesh);
  return group;
}

/** The stack's logos, hung along both walls. They end before the toolkit's names fill the frame. */
const SIGNS = { from: -21, to: -59, size: 1.5, turn: 0.55 };

export function makeSigns(texture: Texture, { grid, count }: Sheet, tall: boolean): Mesh {
  const cells = new Float32Array(count * 2);
  const plane = new PlaneGeometry(SIGNS.size / FILL, SIGNS.size / FILL);
  const mesh = new InstancedMesh(
    plane,
    new ShaderMaterial({
      uniforms: { ...shared, uLogos: { value: texture }, uGrid: { value: grid } },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec2 aCell;
        varying vec2 vUv, vCell;
        varying float vDepth, vZ;
        void main() {
          vec4 view = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
          vUv = uv;
          vCell = aCell;
          vZ = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).z; // a sign lights up all at once
          vDepth = -view.z;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uLogos;
        uniform float uPass, uGrid;
        varying vec2 vUv, vCell;
        varying float vDepth, vZ;
        ${fogPars}
        void main() {
          vec4 logo = texture2D(uLogos, (vCell + vUv) / uGrid);
          // the darkest brand colours need a lift to read against the dark, and the palest would glare
          float luma = dot(logo.rgb, vec3(0.2126, 0.7152, 0.0722));
          vec3 color = logo.rgb * (2.0 - smoothstep(0.05, 0.18, luma)) * min(1.0, 0.58 / max(luma, 0.01));
          // dimmed until the tests reach it, then a flare that settles at full colour
          float passed = smoothstep(uPass - 2.5, uPass + 0.5, vZ);
          float front = exp(-abs(vZ - uPass) * 0.35);
          color *= mix(0.62, 1.0, passed) + front * passed * 0.6;
          color = mix(color, uFog, fogAmount(vDepth));
          // a patch of plain air behind the logo, which reads as a gap in the code
          float shade = 0.88 * (1.0 - smoothstep(0.3, 0.5, length(vUv - 0.5))) * (1.0 - logo.a);
          float solid = logo.a + shade;
          // gone before it is close enough to loom over the words
          float near = smoothstep(4.6, 6.6, vDepth);
          gl_FragColor = vec4((color * logo.a + uFog * shade) / max(solid, 0.001), solid * near);
          ${output}
        }`,
    }),
    count,
  );
  const m = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const one = new Vector3(1, 1, 1);
  for (let i = 0; i < count; i++) {
    const side = i % 2 ? 1 : -1;
    const high = Math.floor(i / 2) % 2 === 0;
    // the words are bottom left, so that wall keeps its signs up out of their way.
    // A tall screen has height to spare and no width: three rows, closer in
    const y = tall ? [2.7, 0.4, 1.55][i % 3] : side < 0 ? (high ? 2 : 1.1) : high ? 1.7 : -0.7;
    const z = SIGNS.from + (i / Math.max(1, count - 1)) * (SIGNS.to - SIGNS.from);
    q.setFromAxisAngle(up, side * -SIGNS.turn);
    const slot = count - 1 - i; // drawn far to near, so the near ones cover the far ones
    mesh.setMatrixAt(slot, m.compose(new Vector3(side * (tall ? 2.4 : 4.5), y, z), q, one));
    cells.set([i % grid, grid - 1 - Math.floor(i / grid)], slot * 2); // the texture's first row is its top one
  }
  plane.setAttribute('aCell', new InstancedBufferAttribute(cells, 2));
  mesh.frustumCulled = false;
  mesh.renderOrder = -1; // under the line's glow
  return mesh;
}

/* ---------- the film diary: down the aisle, into the screen ---------- */

/** `touch` is where the line of light meets the screen, and burns through it. */
export const CINEMA = { from: -84, to: -142, screen: -152, touch: { x: -0.3, y: 5.1 } };
/** Raked seating: the floor drops towards the screen. */
export const floorAt = (z: number) => 3.4 * Math.max(0, Math.min(1, (z - CINEMA.to) / (CINEMA.from - CINEMA.to)));

export interface Cinema {
  group: Group;
  /** 3, 2, 1: which leader frame is on the screen, how bright it is, and how wide a hole the line has burned in it. */
  count(n: number, light: number, hole: number): void;
}

export function makeCinema(): Cinema {
  const group = new Group();

  const seat = mergeGeometries([
    new BoxGeometry(0.92, 0.95, 0.18, 1, 1, 1).translate(0, 0.86, 0.36),
    new BoxGeometry(0.8, 0.2, 0.18).translate(0, 1.4, 0.36),
    new BoxGeometry(0.86, 0.16, 0.7).translate(0, 0.46, -0.05),
    new BoxGeometry(0.1, 0.5, 0.75).translate(-0.52, 0.5, 0),
  ]);
  const spots: Vector3[] = [];
  for (let z = CINEMA.from; z > CINEMA.to; z -= 2.3) {
    for (let i = 0; i < 9; i++) for (const side of [-1, 1]) spots.push(new Vector3(side * (2.5 + i * 1.12), floorAt(z), z));
  }
  const seats = new InstancedMesh(seat, new MeshStandardMaterial({ color: 0x5a1026, roughness: 0.72, metalness: 0.05 }), spots.length);
  const m = new Matrix4();
  spots.forEach((p, i) => seats.setMatrixAt(i, m.makeTranslation(p)));
  seats.frustumCulled = false;
  group.add(seats);

  const length = CINEMA.from - CINEMA.screen + 12;
  const floor = new Mesh(new PlaneGeometry(40, length, 1, 60).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: 0x14080d, roughness: 0.9, vertexColors: true, transparent: true }));
  floor.position.z = CINEMA.from + 8 - length / 2;
  const at = floor.geometry.attributes.position;
  // it comes up out of the dark, so the way in from the corridor has no edge
  const shade: number[] = [];
  for (let i = 0; i < at.count; i++) {
    const z = at.getZ(i) + floor.position.z;
    at.setY(i, floorAt(z));
    shade.push(1, 1, 1, Math.min(1, Math.max(0, (CINEMA.from + 7 - z) / 8)) ** 2);
  }
  floor.geometry.setAttribute('color', new Float32BufferAttribute(shade, 4));
  floor.renderOrder = -1; // under the lamps' glow
  floor.geometry.computeVertexNormals();
  group.add(floor);

  // aisle lights and wall sconces
  const lamps: Matrix4[] = [];
  for (let z = CINEMA.from; z > CINEMA.to; z -= 2.3) {
    for (const x of [-1.75, 1.75]) lamps.push(new Matrix4().makeTranslation(x, floorAt(z) + 0.08, z));
  }
  const strip = new InstancedMesh(new BoxGeometry(0.05, 0.05, 0.26), new MeshBasicMaterial({ color: new Color(1.6, 0.62, 0.12) }), lamps.length);
  lamps.forEach((l, i) => strip.setMatrixAt(i, l));
  strip.frustumCulled = false;
  group.add(strip);
  for (let z = CINEMA.from - 6; z > CINEMA.to - 4; z -= 13) {
    for (const side of [-1, 1]) {
      const sconce = glow(0xff7a2a, 5, 0.42);
      sconce.position.set(side * 14.5, floorAt(z) + 6, z);
      group.add(sconce);
    }
  }

  // the screen: a film leader, counting the chapter down
  const digits = canvas(1024, (ctx, s) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${s * 0.4}px "Archivo Variable", "Arial", sans-serif`;
    [0, 1, 2].forEach((i) => ctx.fillText(String(i + 1), ((i % 2) + 0.5) * (s / 2), (Math.floor(i / 2) + 0.53) * (s / 2)));
  });
  const uniforms = { ...shared, uDigits: { value: digits }, uCount: { value: 3 }, uLight: { value: 1 }, uHole: { value: 0 } };
  const size = { w: 27, h: 11.4 };
  const middle = 6;
  const screen = new Mesh(
    new PlaneGeometry(size.w, size.h),
    new ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uDigits;
        uniform float uCount, uTime, uLight, uHole;
        varying vec2 vUv;
        ${noise}
        float ring(float d, float r) { return smoothstep(0.02, 0.0, abs(d - r)); }
        void main() {
          vec2 at = (vUv - 0.5) * vec2(${size.w.toFixed(1)}, ${size.h.toFixed(1)});
          // the frame melts where the line of light touches it: how far this pixel is from the hole's ragged edge
          vec2 burnt = at - vec2(${CINEMA.touch.x.toFixed(2)}, ${(CINEMA.touch.y - middle).toFixed(2)});
          float ragged = (vnoise(burnt * 1.3 + 40.0) - 0.5) * 1.1 + (vnoise(burnt * 4.5 + 90.0) - 0.5) * 0.35;
          float edge = length(burnt) + ragged * min(1.0, uHole) - uHole;
          float burning = smoothstep(0.0, 0.15, uHole);
          if (burning > 0.0 && edge < 0.0) discard;
          vec2 p = at * 0.2;
          float d = length(p);
          float sweep = fract(atan(p.x, p.y) / 6.28318 - uTime * 0.22);
          float light = mix(0.62, 0.86, sweep);
          float ink = max(ring(d, 0.86), ring(d, 0.96));
          ink = max(ink, smoothstep(0.012, 0.0, abs(p.x)) + smoothstep(0.012, 0.0, abs(p.y)));
          float cell = uCount - 1.0;
          vec2 q = p * 0.62 + 0.5;
          float digit = 0.0;
          if (all(greaterThan(q, vec2(0.0))) && all(lessThan(q, vec2(1.0)))) {
            vec2 corner = vec2(mod(cell, 2.0), 1.0 - floor(cell / 2.0));
            digit = texture2D(uDigits, (q + corner) * 0.5).r;
          }
          ink = clamp(max(ink * 0.75, digit), 0.0, 1.0);
          light *= 1.0 - ink * 0.86;
          light *= 0.93 + 0.07 * vnoise(vUv * 420.0 + floor(uTime * 12.0) * 7.0);
          light *= 1.0 - dot(vUv - 0.5, vUv - 0.5) * 0.9;
          vec3 color = vec3(1.0, 0.9, 0.76) * light * 0.62 * uLight;
          // scorched brown around the hole, and white-hot at its rim
          color *= mix(vec3(1.0), mix(vec3(0.1, 0.03, 0.01), vec3(1.0), smoothstep(0.05, 1.5, edge)), burning);
          color += (vec3(1.0, 0.3, 0.05) * exp(-edge * 4.0) * 1.1 + vec3(1.0, 0.75, 0.4) * exp(-edge * 22.0) * 3.0) * burning;
          gl_FragColor = vec4(color, 1.0);
          ${output}
        }`,
    }),
  );
  screen.position.set(0, middle, CINEMA.screen);
  group.add(screen);

  const spill = new PointLight(0xffdcb0, 900, 75, 1.65);
  spill.position.set(0, 7, CINEMA.screen + 9);
  const house = new PointLight(0xff4d8d, 45, 34, 1.7);
  house.position.set(0, 12, CINEMA.from - 4);
  group.add(spill, house);

  // the projector's beam, from the booth over our heads
  const throwLength = CINEMA.from + 4 - CINEMA.screen;
  const cone = new Mesh(
    new CylinderGeometry(0.15, 6.4, throwLength, 40, 1, true).rotateX(-Math.PI / 2),
    new ShaderMaterial({
      uniforms: { ...shared },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vN, vV; varying float vDepth;
        void main() {
          vUv = uv;
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal); vV = normalize(-view.xyz); vDepth = -view.z;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv; varying vec3 vN, vV; varying float vDepth;
        ${noise}
        void main() {
          float soft = pow(abs(dot(vN, vV)), 1.6);
          float smoke = vnoise(vec2(vUv.x * 26.0, vUv.y * 5.0 + uTime * 0.12)) * 0.6 + 0.4;
          float a = soft * smoke * (0.03 + 0.11 * pow(vUv.y, 2.0)) * smoothstep(0.5, 6.0, vDepth);
          gl_FragColor = vec4(vec3(1.0, 0.84, 0.66) * a, 1.0);
          ${output}
        }`,
    }),
  );
  cone.position.set(0, 9.2, (CINEMA.from + 4 + CINEMA.screen) / 2);
  cone.rotation.x = -0.055;
  group.add(cone);

  return {
    group,
    count(n, light, hole) {
      uniforms.uCount.value = n;
      uniforms.uLight.value = light;
      uniforms.uHole.value = hole;
      // what's left of the screen lights the room, and must not reach the darkroom behind it
      spill.intensity = 900 * Math.min(1, light) * Math.max(0, 1 - hole / 5);
    },
  };
}

/* ---------- the soundtrack: the thread becomes the groove ---------- */

export const RECORD = { radius: 13, label: 4.3 };

export interface Turntable {
  group: Group;
  disc: Object3D;
  /** The light in the air behind the record, 0 to 1: the camera leaves through it. */
  haze(amount: number): void;
}

export function makeRecord(song: string, at: Vector3): Turntable {
  const group = new Group();
  const disc = new Group();
  disc.position.copy(at);

  const vinyl = new Mesh(
    new CircleGeometry(RECORD.radius, 160).rotateX(-Math.PI / 2),
    new ShaderMaterial({
      uniforms: { ...shared, uCentre: { value: at } },
      vertexShader: /* glsl */ `
        varying vec3 vWorld; varying float vDepth;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vec4 view = viewMatrix * world;
          vWorld = world.xyz; vDepth = -view.z;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uCentre, uCamera;
        uniform float uTime;
        varying vec3 vWorld; varying float vDepth;
        ${fogPars}
        ${noise}
        // a groove is a tiny ridge running round the disc: light catches it across, never along
        float sheen(vec3 light, vec3 eye, vec3 along) {
          vec3 h = normalize(light + eye);
          float th = dot(h, along);
          return pow(sqrt(max(0.0, 1.0 - th * th)), 90.0);
        }
        void main() {
          vec3 rel = vWorld - uCentre;
          float r = length(rel.xz);
          vec3 along = normalize(vec3(-rel.z, 0.0, rel.x));
          vec3 eye = normalize(uCamera - vWorld);
          float fine = 0.6 + 0.4 * vnoise(vec2(r * 46.0, 1.0));
          float bands = smoothstep(0.0, 0.05, abs(fract(r * 0.42) - 0.5) );
          float s1 = sheen(normalize(vec3(-0.6, 0.7, -0.8)), eye, along);
          float s2 = sheen(normalize(vec3(0.9, 0.5, 0.3)), eye, along);
          vec3 color = vec3(0.006, 0.008, 0.011);
          color += (vec3(0.22, 0.75, 0.95) * s1 * 0.85 + vec3(0.62, 0.35, 1.0) * s2 * 0.4) * fine * mix(0.35, 1.0, bands);
          color = mix(color, uFog, fogAmount(vDepth));
          gl_FragColor = vec4(color, 1.0);
          ${output}
        }`,
    }),
  );
  const label = new Mesh(
    new CircleGeometry(RECORD.label, 72).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({
      map: canvas(1024, (ctx, s) => {
        ctx.fillStyle = '#1c8fae';
        ctx.fillRect(0, 0, s, s);
        ctx.fillStyle = '#04161c';
        ctx.textAlign = 'center';
        ctx.font = '700 190px "Archivo Variable", sans-serif';
        ctx.fillText('PJ', s / 2, s * 0.36);
        ctx.font = '500 44px "Archivo Variable", sans-serif';
        ctx.fillText('Side A', s / 2, s * 0.66);
        ctx.fillText(song.length > 26 ? `${song.slice(0, 25)}…` : song, s / 2, s * 0.73);
        ctx.beginPath();
        ctx.arc(s / 2, s / 2, 20, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#04161c';
        ctx.beginPath();
        ctx.arc(s / 2, s / 2, s * 0.47, 0, Math.PI * 2);
        ctx.stroke();
      }),
      color: 0x9a9a9a,
    }),
  );
  label.position.y = 0.03;
  const edge = new Mesh(new CylinderGeometry(RECORD.radius, RECORD.radius, 0.12, 160, 1, true), new MeshBasicMaterial({ color: 0x06222b }));
  edge.position.y = -0.06;
  disc.add(vinyl, label, edge);
  group.add(disc);

  const haze = glow(0x2b9fc4, 60, 0.32);
  haze.position.set(at.x, at.y + 10, at.z - 34);
  group.add(haze);
  return { group, disc, haze: (amount) => void (haze.material.opacity = amount) };
}

/* ---------- the darkroom: the thread is the drying line ---------- */

/** Right behind the cinema's screen, and off to the side the line bends to. The first print hangs at `first`. */
export const LINE = { y: 3.2, z: -180, from: 4, first: 12 };

export function makeDarkroom(to: number): { group: Group; sway(time: number): void } {
  const group = new Group();
  const next = random(5);
  const count = 52;
  const papers = new InstancedMesh(new PlaneGeometry(1, 1), new MeshStandardMaterial({ color: 0x4a1a14, roughness: 0.9, side: DoubleSide, envMapIntensity: 0.3 }), count);
  papers.instanceMatrix.setUsage(DynamicDrawUsage);
  papers.frustumCulled = false;
  const spots = Array.from({ length: count }, (_, i) => {
    const row = i % 3;
    const h = 1.8 + next() * 1.6;
    return { x: LINE.from - 18 + ((i + next()) / count) * (to - LINE.from + 36), y: LINE.y + 1.2 + row * 1.4, z: LINE.z - 6 - row * 5, w: h * (next() > 0.5 ? 1.45 : 0.7), h, phase: next() * 7 };
  });
  const m = new Matrix4();
  const q = new Quaternion();
  const axis = new Vector3(1, 0.4, 0).normalize();
  const place = (time: number) => {
    spots.forEach((s, i) => {
      q.setFromAxisAngle(axis, Math.sin(time * 0.5 + s.phase) * 0.07);
      papers.setMatrixAt(i, m.compose(new Vector3(s.x, s.y - s.h / 2, s.z), q, new Vector3(s.w, s.h, 1)));
    });
    papers.instanceMatrix.needsUpdate = true;
  };
  place(0);
  group.add(papers);

  const wire = new MeshBasicMaterial({ color: 0x5a0d06 });
  for (let row = 0; row < 3; row++) {
    const line = new Mesh(new BoxGeometry(to - LINE.from + 70, 0.02, 0.02), wire);
    line.position.set((to + LINE.from) / 2, LINE.y + 1.2 + row * 1.4, LINE.z - 6 - row * 5);
    group.add(line);
  }

  const bulb = new SphereGeometry(0.34, 24, 16);
  const hot = new MeshBasicMaterial({ color: new Color(5, 0.32, 0.12) });
  const lamps = Math.max(2, Math.round((to - LINE.from) / 22));
  for (let i = 0; i < lamps; i++) {
    const x = LINE.from + ((i + 0.5) / lamps) * (to - LINE.from);
    const lamp = new Mesh(bulb, hot);
    lamp.position.set(x, 7.4, LINE.z - 8);
    const halo = glow(0xff2a12, 15, 0.75);
    halo.position.copy(lamp.position);
    const light = new PointLight(0xff2410, 150, 30, 1.6);
    light.position.copy(lamp.position).setZ(LINE.z - 3);
    group.add(lamp, halo, light);
  }
  return { group, sway: place };
}

/* ---------- on the road: the trip's own route, laid over the hills ---------- */

export interface RoadData {
  box: [[number, number], [number, number]];
  days: { path: [number, number][]; accent: string }[];
  coast: [number, number][];
}

export interface Land {
  /** A longitude/latitude, on the ground. */
  place(at: [number, number]): Vector3;
  /** The hills themselves. Slow to shape, and only the end of the film shows them, so they are made on request. */
  ground(): Group;
}

const LAND = { width: 64, height: 56, y: -34, top: LINE.z - 109 };

export function makeLand(road: RoadData, east: number): Land {
  const [[w, s], [e, n]] = road.box;
  const squash = Math.cos((((s + n) / 2) * Math.PI) / 180);
  const scale = Math.min(LAND.width / Math.max(0.01, (e - w) * squash), LAND.height / Math.max(0.01, n - s));
  const toX = (lng: number) => east - (e - lng) * squash * scale;
  const toZ = (lat: number) => LAND.top + (n - lat) * scale;

  const field = new SimplexNoise({ random: random(3) });
  const shore = road.coast.map((p) => ({ x: toX(p[0]), z: toZ(p[1]) })).sort((a, b) => a.z - b.z);
  const coastAt = (z: number) => {
    if (!shore.length) return -Infinity;
    let x = shore[0].x;
    if (z >= shore[shore.length - 1].z) x = shore[shore.length - 1].x + (z - shore[shore.length - 1].z) * 0.25;
    else if (z <= shore[0].z) x = shore[0].x - (shore[0].z - z) * 0.3;
    else
      for (let i = 1; i < shore.length; i++) {
        if (z > shore[i].z) continue;
        const t = (z - shore[i - 1].z) / (shore[i].z - shore[i - 1].z || 1);
        x = shore[i - 1].x + (shore[i].x - shore[i - 1].x) * t;
        break;
      }
    return x - 0.5 + field.noise(z * 0.35, 9) * 0.5;
  };
  /** Height above the sea, and how far inland. The hills stand just behind the coast, like the Ghats. */
  const heightAt = (x: number, z: number) => {
    const inland = x - coastAt(z);
    if (inland < 0) return -0.12;
    const hills = shore.length ? 0.55 + 2.9 * Math.exp(-(((inland - 7) / 6) ** 2)) : 1.6;
    const rough = field.noise(x * 0.16, z * 0.16) * 0.6 + field.noise(x * 0.42, z * 0.42) * 0.28 + field.noise(x * 0.9, z * 0.9) * 0.12;
    return (rough * 0.5 + 0.5) * hills * Math.min(1, inland / 2.5);
  };
  const place = (at: [number, number]) => {
    const x = toX(at[0]);
    const z = toZ(at[1]);
    return new Vector3(x, LAND.y + heightAt(x, z) + 0.16, z);
  };

  const ground = () => {
    const pad = 34;
    const x0 = toX(w) - pad;
    const x1 = east + pad;
    const z0 = LAND.top - pad;
    const z1 = toZ(s) + pad;
    const plane = new PlaneGeometry(x1 - x0, z1 - z0, 190, 170).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const at = plane.attributes.position;
    const route = road.days.flatMap((d) => d.path.map((p) => ({ x: toX(p[0]), z: toZ(p[1]) })));
    const lit = new Float32Array(at.count);
    const sea = new Float32Array(at.count);
    for (let i = 0; i < at.count; i++) {
      const x = at.getX(i);
      const z = at.getZ(i);
      at.setY(i, heightAt(x, z));
      sea[i] = shore.length ? Math.max(-1, Math.min(1, coastAt(z) - x)) : -1;
      let near = Infinity;
      for (const r of route) near = Math.min(near, (r.x - x) ** 2 + (r.z - z) ** 2);
      lit[i] = Math.exp(-near * 0.18);
    }
    plane.setAttribute('aLit', new Float32BufferAttribute(lit, 1));
    plane.setAttribute('aSea', new Float32BufferAttribute(sea, 1));
    plane.computeVertexNormals();

    const hills = new Mesh(
      plane,
      new ShaderMaterial({
        uniforms: { ...shared },
        vertexShader: /* glsl */ `
          attribute float aLit, aSea;
          varying float vH, vLit, vSea, vDepth; varying vec3 vN, vWorld;
          void main() {
            vH = position.y; vLit = aLit; vSea = aSea; vN = normal;
            vec4 world = modelMatrix * vec4(position, 1.0);
            vec4 view = viewMatrix * world;
            vWorld = world.xyz; vDepth = -view.z;
            gl_Position = projectionMatrix * view;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          varying float vH, vLit, vSea, vDepth; varying vec3 vN, vWorld;
          ${fogPars}
          ${noise}
          float contour(float v, float width) {
            float f = abs(fract(v - 0.5) - 0.5) / fwidth(v);
            return 1.0 - smoothstep(width, width + 1.0, f);
          }
          void main() {
            float shade = dot(normalize(vN), normalize(vec3(-0.55, 0.6, 0.35)));
            vec3 land = mix(vec3(0.006, 0.02, 0.018), vec3(0.05, 0.115, 0.1), smoothstep(0.35, 1.0, shade));
            float fade = 1.0 - smoothstep(28.0, 60.0, vDepth);
            land += vec3(0.1, 0.42, 0.34) * contour(vH * 3.4, 0.25) * (0.2 + vH * 0.2) * fade;
            float ripple = vnoise(vWorld.xz * vec2(0.9, 2.6) + vec2(uTime * 0.25, uTime * 0.1));
            vec3 water = vec3(0.004, 0.02, 0.034) + vec3(0.05, 0.2, 0.26) * smoothstep(0.72, 1.0, ripple) * 0.6;
            float surf = exp(-abs(vSea - 0.06 - 0.05 * sin(uTime * 0.7 + vWorld.z * 1.4)) * 14.0);
            vec3 color = mix(land, water, smoothstep(-0.05, 0.05, vSea)) + vec3(0.35, 0.8, 0.72) * surf * 0.5;
            color += vec3(0.16, 0.5, 0.4) * vLit * 0.16;
            color = mix(color, uFog, fogAmount(vDepth));
            gl_FragColor = vec4(color, 1.0);
            ${output}
          }`,
      }),
    );
    hills.position.y = LAND.y;
    const group = new Group();
    group.add(hills);
    return group;
  };
  return { place, ground };
}

/* ---------- dust in the light, everywhere ---------- */

export function makeDust(count: number): Points {
  const next = random(8);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(Array.from({ length: count * 3 }, () => next() * 40), 3));
  geometry.setAttribute('aSeed', new Float32BufferAttribute(Array.from({ length: count }, () => next()), 1));
  const dust = new Points(
    geometry,
    new ShaderMaterial({
      uniforms: { ...shared, uTint: { value: new Color(0xffffff) }, uScale: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform vec3 uCamera; uniform float uTime, uScale;
        varying float vA;
        void main() {
          // one 40-unit box of dust that wraps around the camera, wherever it goes
          vec3 p = position + vec3(sin(uTime * 0.13 + aSeed * 40.0), uTime * 0.05 * (0.4 + aSeed), cos(uTime * 0.11 + aSeed * 60.0));
          p = mod(p - uCamera + 20.0, 40.0) - 20.0 + uCamera;
          vec4 view = viewMatrix * vec4(p, 1.0);
          float d = -view.z;
          vA = smoothstep(0.6, 3.0, d) * (1.0 - smoothstep(9.0, 19.0, d)) * (0.25 + aSeed * 0.75);
          gl_PointSize = uScale * (5.0 + aSeed * aSeed * 26.0) / max(d, 0.6);
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTint; varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(uTint * vA * smoothstep(1.0, 0.1, d) * 0.55, 1.0);
          ${output}
        }`,
    }),
  );
  dust.frustumCulled = false;
  return dust;
}
