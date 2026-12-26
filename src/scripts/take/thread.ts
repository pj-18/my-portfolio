/**
 * The line of light: one continuous tube through every set, with a soft halo around it.
 * It is drawn up to `uHead`, so the light always runs a little ahead of the camera.
 */
import {
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CustomBlending,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Line3,
  MaxEquation,
  Mesh,
  OneFactor,
  ShaderMaterial,
  Vector3,
} from 'three';
import { fogPars, output, shared } from './glsl';

export interface Knot {
  at: Vector3;
  color: Color;
  /** Thickness, relative to the default. */
  width: number;
}

const RADIAL = 6;
/** Tube rings between two knots. */
const PER = 16;
/** The halo is drawn in straight pieces: as long as they can be while staying this close to the line. */
const STRAY = 0.03;

interface Point {
  /** x, y, z, and how far along the line it is, in knots. */
  place: number[];
  /** r, g, b, width. */
  look: number[];
}

/** What a thread can have of its own, on a page with several. Left out, it follows the film's `uHead`. */
export interface Own {
  uHead: { value: number };
  /** Brightness: 1 as designed. */
  uLit: { value: number };
  /** Thickness, on top of each knot's own, for a line that is seen from near and far. */
  uFat: { value: number };
}

/** Drops the points a straight piece can do without. Fewer, longer pieces overlap less, which is what the halo costs. */
function straighten(path: Point[], flaky: { from: number; to: number }): Point[] {
  const kept = [path[0]];
  const chord = new Line3();
  const at = new Vector3();
  const near = new Vector3();
  let start = 0;
  for (let end = 2; end < path.length; end++) {
    const t = path[end].place[3];
    // the shader bends the flaky stretch, so that keeps its short pieces; elsewhere the color still has to follow
    let fits = end - start <= (t > flaky.from && t < flaky.to + 1 ? 2 : PER * 4);
    chord.start.fromArray(path[start].place);
    chord.end.fromArray(path[end].place);
    for (let i = start + 1; fits && i < end; i++) {
      at.fromArray(path[i].place);
      fits = chord.closestPointToPoint(at, true, near).distanceTo(at) <= STRAY;
    }
    if (fits) continue;
    start = end - 1;
    kept.push(path[start]);
  }
  kept.push(path[path.length - 1]);
  return kept;
}

/** `flaky` is the stretch between two knots that shakes until its tests pass. */
export function makeThread(knots: Knot[], flaky = { from: -9, to: -9 }, own?: Own): Group {
  const curve = new CatmullRomCurve3(
    knots.map((k) => k.at),
    false,
    'centripetal',
  );
  const count = (knots.length - 1) * PER;
  const last = knots.length - 1;

  const tube = { position: [] as number[], normal: [] as number[], t: [] as number[], color: [] as number[], index: [] as number[] };
  const path: Point[] = [];

  const p = new Vector3();
  const tangent = new Vector3();
  const normal = new Vector3(0, 1, 0);
  const binormal = new Vector3();
  const around = new Vector3();
  const color = new Color();

  for (let i = 0; i <= count; i++) {
    const k = i / PER;
    const a = knots[Math.min(last, Math.floor(k))];
    const b = knots[Math.min(last, Math.floor(k) + 1)];
    const mix = k - Math.floor(k);
    curve.getPoint(k / last, p);
    curve.getTangent(k / last, tangent);
    color.copy(a.color).lerp(b.color, mix);
    const width = a.width + (b.width - a.width) * mix;

    // carry the previous normal along, so the tube never twists
    normal.addScaledVector(tangent, -normal.dot(tangent));
    if (normal.lengthSq() < 1e-4) normal.set(tangent.y, -tangent.x, 0.01);
    normal.normalize();
    binormal.crossVectors(tangent, normal);

    for (let r = 0; r < RADIAL; r++) {
      const angle = (r / RADIAL) * Math.PI * 2;
      around.copy(normal).multiplyScalar(Math.cos(angle)).addScaledVector(binormal, Math.sin(angle));
      tube.position.push(p.x + around.x * 0.026 * width, p.y + around.y * 0.026 * width, p.z + around.z * 0.026 * width);
      tube.normal.push(around.x, around.y, around.z);
      tube.t.push(k);
      tube.color.push(color.r, color.g, color.b);
      if (i < count) {
        const c = i * RADIAL + r;
        const d = i * RADIAL + ((r + 1) % RADIAL);
        tube.index.push(c, d, c + RADIAL, d, d + RADIAL, c + RADIAL);
      }
    }
    path.push({ place: [p.x, p.y, p.z, k], look: [color.r, color.g, color.b, width] });
  }

  const uniforms = { ...shared, uLit: { value: 1 }, uFat: { value: 1 }, ...own, uFrom: { value: flaky.from }, uTo: { value: flaky.to } };

  /* The corridor's line is calm and green until the tests are about to run. Then the signal turns flaky:
     ahead of the "passed" wave it shakes and burns red, behind it the line settles and is green again.
     The shake is made of smooth waves, longer than the tube's segments, so the line bends and never kinks. */
  const vertexPars = /* glsl */ `
    uniform float uTime, uPass, uFlaky, uFrom, uTo;
    vec3 wobble(float t) {
      return vec3(
        0.22 * sin(t * 3.1 + uTime * 5.3) + 0.04 * sin(t * 6.3 - uTime * 12.7),
        0.18 * sin(t * 3.6 - uTime * 4.6) + 0.035 * sin(t * 5.9 + uTime * 11.3),
        0.0);
    }
    vec3 signal(vec3 p, float t, vec3 base, out vec3 color) {
      float inside = smoothstep(uFrom, uFrom + 1.0, t) * (1.0 - smoothstep(uTo - 1.5, uTo, t));
      float ahead = (1.0 - smoothstep(uPass - 5.0, uPass + 1.0, p.z)) * uFlaky;
      color = mix(base, mix(vec3(0.12, 1.0, 0.42), vec3(1.0, 0.09, 0.04), ahead), inside);
      return p + wobble(t) * inside * ahead;
    }`;

  const core = new BufferGeometry();
  core.setAttribute('position', new Float32BufferAttribute(tube.position, 3));
  core.setAttribute('normal', new Float32BufferAttribute(tube.normal, 3));
  core.setAttribute('aT', new Float32BufferAttribute(tube.t, 1));
  core.setAttribute('aColor', new Float32BufferAttribute(tube.color, 3));
  core.setIndex(tube.index);

  const coreMesh = new Mesh(
    core,
    new ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        uniform float uFat;
        ${vertexPars}
        attribute float aT;
        attribute vec3 aColor;
        varying float vT, vDepth;
        varying vec3 vColor;
        void main() {
          vec4 view = modelViewMatrix * vec4(signal(position + normal * 0.026 * (uFat - 1.0), aT, aColor, vColor), 1.0);
          vT = aT;
          vDepth = -view.z;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uHead, uLit;
        varying float vT;
        varying vec3 vColor;
        varying float vDepth;
        ${fogPars}
        void main() {
          if (vT > uHead) discard;
          float tip = smoothstep(uHead - 1.2, uHead, vT);
          vec3 color = mix(vColor * 2.4 + 0.5, vec3(3.4), tip * 0.7);
          color = mix(color * uLit, uFog, fogAmount(vDepth) * 0.75);
          gl_FragColor = vec4(color, 1.0);
          ${output}
        }`,
    }),
  );

  /* The halo: a camera-facing card per piece of the line. Each pixel measures its real distance to that
     piece, and the brightest card wins, so the glow keeps its shape however sharply the line turns. */
  const halo = new InstancedBufferGeometry();
  halo.setAttribute('position', new Float32BufferAttribute([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3));
  halo.setIndex([0, 1, 2, 1, 3, 2]);
  const pieces = straighten(path, flaky);
  const from = pieces.slice(0, -1);
  const to = pieces.slice(1);
  const perPiece = (list: number[][]) => new InstancedBufferAttribute(new Float32Array(list.flat()), 4);
  halo.setAttribute('aFrom', perPiece(from.map((s) => s.place)));
  halo.setAttribute('aTo', perPiece(to.map((s) => s.place)));
  halo.setAttribute('aFromLook', perPiece(from.map((s) => s.look)));
  halo.setAttribute('aToLook', perPiece(to.map((s) => s.look)));
  halo.instanceCount = from.length;

  const haloMesh = new Mesh(
    halo,
    new ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: CustomBlending,
      blendEquation: MaxEquation,
      blendSrc: OneFactor,
      blendDst: OneFactor,
      vertexShader: /* glsl */ `
        uniform float uHead, uFat;
        ${vertexPars}
        attribute vec4 aFrom, aTo, aFromLook, aToLook;
        varying vec3 vView;
        flat varying vec3 vA, vB, vColorA, vColorB;
        flat varying vec3 vReach; // halo radius at each end, and how much of the piece is lit
        void main() {
          vA = (modelViewMatrix * vec4(signal(aFrom.xyz, aFrom.w, aFromLook.rgb, vColorA), 1.0)).xyz;
          vB = (modelViewMatrix * vec4(signal(aTo.xyz, aTo.w, aToLook.rgb, vColorB), 1.0)).xyz;
          vReach = vec3(0.6 * uFat * aFromLook.w, 0.6 * uFat * aToLook.w, clamp((uHead - aFrom.w) / (aTo.w - aFrom.w), 0.0, 1.0));
          gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
          if (uHead <= aFrom.w || max(-vA.z, -vB.z) < 0.4) return; // not lit yet, or behind the lens

          // the card covers both ends' circles, as the lens sees them
          float da = max(-vA.z, 0.25), db = max(-vB.z, 0.25);
          vec2 a = vA.xy / da, b = vB.xy / db;
          float ra = vReach.x / da, rb = vReach.y / db;
          float l = length(b - a);
          vec2 along = l > 1e-5 ? (b - a) / l : vec2(1.0, 0.0);
          float x = mix(min(-ra, l - rb), max(ra, l + rb), position.x);
          vec2 q = a + along * x + vec2(-along.y, along.x) * position.y * max(ra, rb);
          float depth = position.x < 0.5 ? da : db;
          vView = vec3(q * depth, -depth);
          gl_Position = projectionMatrix * vec4(vView, 1.0);
          // tested a little nearer than it is, or whatever the line lies on (a record, a hill) would cut its glow in half
          float test = max(depth - 2.0, depth * 0.6);
          gl_Position.z = (projectionMatrix[3][2] / test - projectionMatrix[2][2]) * gl_Position.w;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vView;
        flat varying vec3 vA, vB, vColorA, vColorB, vReach;
        uniform float uLit;
        ${fogPars}
        void main() {
          // the closest this pixel's line of sight comes to the piece
          vec3 ray = normalize(vView);
          vec3 a = vA - ray * dot(vA, ray);
          vec3 e = (vB - vA) - ray * dot(vB - vA, ray);
          float t = clamp(-dot(a, e) / max(dot(e, e), 1e-6), 0.0, vReach.z);
          float d = length(a + e * t) / mix(vReach.x, vReach.y, t);
          if (d >= 1.0) discard;
          float depth = -mix(vA.z, vB.z, t);
          float glow = pow(1.0 - d, 3.0) * 0.5 + exp(-d * 16.0) * 0.8;
          glow *= smoothstep(0.4, 2.2, depth); // right against the lens it would flood the picture
          glow *= 1.0 - fogAmount(depth) * 0.85;
          gl_FragColor = vec4(mix(vColorA, vColorB, t) * glow * uLit, 1.0);
          ${output}
        }`,
    }),
  );

  const group = new Group();
  group.add(coreMesh, haloMesh);
  for (const mesh of [coreMesh, haloMesh]) mesh.frustumCulled = false;
  return group;
}
