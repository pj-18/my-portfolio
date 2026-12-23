/**
 * The line of light: one continuous tube through every set, with a soft halo ribbon around it.
 * It is drawn up to `uHead`, so the light always runs a little ahead of the camera.
 */
import {
  AdditiveBlending,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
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

export function makeThread(knots: Knot[], flaky: { from: number; to: number }): Group {
  const curve = new CatmullRomCurve3(
    knots.map((k) => k.at),
    false,
    'centripetal',
  );
  const per = 8;
  const count = (knots.length - 1) * per;
  const last = knots.length - 1;

  const tube = { position: [] as number[], normal: [] as number[], t: [] as number[], color: [] as number[], index: [] as number[] };
  const ribbon = { position: [] as number[], tangent: [] as number[], side: [] as number[], t: [] as number[], color: [] as number[], width: [] as number[], index: [] as number[] };

  const p = new Vector3();
  const tangent = new Vector3();
  const normal = new Vector3(0, 1, 0);
  const binormal = new Vector3();
  const around = new Vector3();
  const color = new Color();

  for (let i = 0; i <= count; i++) {
    const k = i / per;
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
    for (const side of [-1, 1]) {
      ribbon.position.push(p.x, p.y, p.z);
      ribbon.tangent.push(tangent.x, tangent.y, tangent.z);
      ribbon.side.push(side);
      ribbon.t.push(k);
      ribbon.color.push(color.r, color.g, color.b);
      ribbon.width.push(width);
    }
    if (i < count) ribbon.index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }

  const uniforms = { ...shared, uFrom: { value: flaky.from }, uTo: { value: flaky.to } };

  /* Inside the corridor the signal is flaky: ahead of the "passed" wave it jumps about and burns red,
     behind it the line settles and turns green. */
  const vertexPars = /* glsl */ `
    attribute float aT;
    attribute vec3 aColor;
    uniform float uTime, uPass, uFrom, uTo;
    varying float vT;
    varying vec3 vColor;
    varying float vDepth;
    float rnd(float n) { return fract(sin(n * 91.3458) * 47453.5453) - 0.5; }
    vec3 signal(vec3 p) {
      float inside = smoothstep(uFrom, uFrom + 1.0, aT) * (1.0 - smoothstep(uTo - 1.5, uTo, aT));
      float ahead = smoothstep(uPass + 1.0, uPass - 5.0, p.z);
      float n = floor(aT * 5.0);
      float beat = floor(uTime * 5.0);
      vec3 jump = vec3(rnd(n + beat * 3.1), rnd(n * 1.7 + beat), 0.0) * vec3(1.15, 0.95, 0.0);
      vec3 passed = mix(vec3(0.12, 1.0, 0.42), vec3(1.0, 0.09, 0.04), ahead);
      vColor = mix(aColor, passed, inside);
      vT = aT;
      return p + jump * inside * ahead;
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
        ${vertexPars}
        void main() {
          vec4 view = modelViewMatrix * vec4(signal(position), 1.0);
          vDepth = -view.z;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uHead;
        varying float vT;
        varying vec3 vColor;
        varying float vDepth;
        ${fogPars}
        void main() {
          if (vT > uHead) discard;
          float tip = smoothstep(uHead - 1.2, uHead, vT);
          vec3 color = mix(vColor * 2.4 + 0.5, vec3(3.4), tip * 0.7);
          color = mix(color, uFog, fogAmount(vDepth) * 0.75);
          gl_FragColor = vec4(color, 1.0);
          ${output}
        }`,
    }),
  );

  const halo = new BufferGeometry();
  halo.setAttribute('position', new Float32BufferAttribute(ribbon.position, 3));
  halo.setAttribute('aTangent', new Float32BufferAttribute(ribbon.tangent, 3));
  halo.setAttribute('aSide', new Float32BufferAttribute(ribbon.side, 1));
  halo.setAttribute('aT', new Float32BufferAttribute(ribbon.t, 1));
  halo.setAttribute('aColor', new Float32BufferAttribute(ribbon.color, 3));
  halo.setAttribute('aWidth', new Float32BufferAttribute(ribbon.width, 1));
  halo.setIndex(ribbon.index);

  const haloMesh = new Mesh(
    halo,
    new ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        ${vertexPars}
        attribute vec3 aTangent;
        attribute float aSide, aWidth;
        varying float vSide, vFacing;
        void main() {
          vec4 view = modelViewMatrix * vec4(signal(position), 1.0);
          vec3 along = normalize(mat3(modelViewMatrix) * aTangent);
          vec3 eye = normalize(-view.xyz);
          vec3 across = cross(along, eye);
          vFacing = length(across);
          view.xyz += across / max(vFacing, 0.001) * aSide * 0.6 * aWidth;
          vSide = aSide;
          vDepth = -view.z;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uHead;
        varying float vT, vSide, vDepth, vFacing;
        varying vec3 vColor;
        ${fogPars}
        void main() {
          if (vT > uHead) discard;
          float d = abs(vSide);
          float glow = pow(1.0 - d, 3.0) * 0.5 + exp(-d * 16.0) * 0.8;
          // seen end-on, or right against the lens, the ribbon would show its flat shape
          glow *= smoothstep(0.05, 0.4, vFacing) * smoothstep(0.4, 2.2, vDepth);
          glow *= 1.0 - fogAmount(vDepth) * 0.85;
          gl_FragColor = vec4(vColor * glow, 1.0);
          ${output}
        }`,
    }),
  );

  const group = new Group();
  group.add(coreMesh, haloMesh);
  for (const mesh of [coreMesh, haloMesh]) mesh.frustumCulled = false;
  return group;
}
