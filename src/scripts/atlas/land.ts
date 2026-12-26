/** The country under the trips: real hills and coast, drawn from the picture `npm run tours:land` makes. */
import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, PlaneGeometry, RedFormat, ShaderMaterial, Uniform, Vector2, Vector3 } from 'three';
import type { LandInfo } from '../../lib/land';
import type { Spot } from '../../lib/atlas';
import { fogPars, noise, output, shared } from '../take/glsl';

/** Scene units per degree of longitude. */
const DEGREE = 8;
/** How high the highest hill stands. True to scale it would be 0.2: hills this wide need the help. */
const PEAK = 4.4;

export interface Land {
  mesh: Mesh;
  place(spot: Spot, lift?: number): Vector3;
  /** The light at the tip of a line, and how far it reaches over the hills. */
  tip: { at: Vector3; color: Color; reach: Uniform<number> };
}

/** The land's picture, as plain bytes: one height per pixel. */
export async function readLand(src: string): Promise<{ bytes: Uint8Array<ArrayBuffer>; width: number; height: number }> {
  const response = await fetch(src);
  if (!response.ok) throw new Error(`The land: HTTP ${response.status}`);
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
  const { width, height } = image;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('No 2D canvas to read the land with.');
  context.drawImage(image, 0, 0);
  image.close();
  const rgba = context.getImageData(0, 0, width, height).data;
  const bytes = new Uint8Array(width * height);
  for (let i = 0; i < bytes.length; i++) bytes[i] = rgba[i * 4];
  return { bytes, width, height };
}

export function makeLand(info: LandInfo, picture: { bytes: Uint8Array<ArrayBuffer>; width: number; height: number }, detail: number): Land {
  const { width: cols, height: rows } = picture;
  const width = (info.box[1][0] - info.box[0][0]) * DEGREE;
  const depth = (width * rows) / cols;

  const map = new DataTexture(picture.bytes, cols, rows, RedFormat);
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter; // the small copies are only for the shallows: see `near`
  map.generateMipmaps = true;
  map.unpackAlignment = 1;
  map.needsUpdate = true;

  const tip = { at: new Vector3(), color: new Color(), reach: new Uniform(0) };
  const plane = new PlaneGeometry(width, depth, detail, Math.round((detail * depth) / width)).rotateX(-Math.PI / 2).deleteAttribute('normal');

  const height = /* glsl */ `
    uniform sampler2D uMap;
    uniform vec2 uSize; // of the picture, in pixels
    // smooth between pixels, not just joined up: straight joins would show as facets in the hills and corners in the contours
    float stored(vec2 uv) {
      vec2 at = uv * uSize - 0.5, f = fract(at);
      at -= f;
      vec2 f2 = f * f, f3 = f2 * f;
      vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0, w3 = f3 / 6.0;
      vec2 a = w0 + w1, b = 1.0 - a;
      vec2 lo = (at - 0.5 + w1 / a) / uSize, hi = (at + 1.5 + w3 / b) / uSize;
      return (textureLod(uMap, lo, 0.0).r * a.x + textureLod(uMap, vec2(hi.x, lo.y), 0.0).r * b.x) * a.y
           + (textureLod(uMap, vec2(lo.x, hi.y), 0.0).r * a.x + textureLod(uMap, hi, 0.0).r * b.x) * b.y;
    }
    float rise(float v) { v = max(0.0, v - 1.0 / 255.0) * 255.0 / 254.0; return v * v * ${PEAK.toFixed(2)}; }`;

  const mesh = new Mesh(
    plane,
    new ShaderMaterial({
      uniforms: {
        ...shared,
        uMap: { value: map },
        uSize: { value: new Vector2(cols, rows) },
        uSpan: { value: new Vector2(width, depth) },
        uTop: { value: info.top },
        uTip: { value: tip.at },
        uTipColor: { value: tip.color },
        uReach: tip.reach,
      },
      vertexShader: /* glsl */ `
        varying vec2 vPlace; varying vec3 vWorld; varying float vDepth;
        ${height}
        void main() {
          vPlace = vec2(uv.x, 1.0 - uv.y); // the picture starts at the north
          vec4 world = modelMatrix * vec4(position.x, rise(stored(vPlace)), position.z, 1.0);
          vec4 view = viewMatrix * world;
          vWorld = world.xyz; vDepth = -view.z;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uCamera, uTip, uTipColor;
        uniform vec2 uSpan;
        uniform float uTime, uTop, uReach;
        varying vec2 vPlace; varying vec3 vWorld; varying float vDepth;
        ${height}
        ${fogPars}
        ${noise}
        float line(float v, float width) {
          float w = max(fwidth(v), 1e-5);
          return (1.0 - smoothstep(width, width + 1.0, abs(fract(v - 0.5) - 0.5) / w)) * (1.0 - smoothstep(0.25, 0.6, w));
        }
        void main() {
          float v = stored(vPlace);
          float h = rise(v);
          float ground = smoothstep(0.004, 0.02, v);
          vec2 e = 1.0 / uSize;
          vec2 slope = vec2(rise(stored(vPlace + vec2(e.x, 0.0))) - h, rise(stored(vPlace + vec2(0.0, e.y))) - h) / (uSpan * e);
          vec3 n = normalize(vec3(-slope.x * 1.5, 1.0, -slope.y * 1.5));

          // moonlight from the north-west, the way maps are shaded, and a cooler fill from the sea side
          float moon = max(0.0, dot(n, normalize(vec3(-0.7, 0.55, -0.5))));
          float fill = max(0.0, dot(n, normalize(vec3(0.8, 0.35, 0.4))));
          float high = smoothstep(0.1, 2.6, h);
          vec3 land = mix(vec3(0.010, 0.024, 0.024), vec3(0.055, 0.075, 0.070), high);
          land *= 0.35 + 2.1 * moon * moon + 0.35 * fill;
          float metres = h / ${PEAK.toFixed(2)} * uTop;
          land += vec3(0.10, 0.34, 0.29) * line(metres / 200.0, 0.1) * (0.06 + 0.2 * high);

          // shallow, and lighter, close to land
          float near = textureLod(uMap, vPlace, 5.0).r * 0.6 + textureLod(uMap, vPlace, 3.5).r * 0.4;
          vec3 sea = vec3(0.002, 0.009, 0.015) + vec3(0.012, 0.075, 0.085) * smoothstep(0.0, 0.3, near);
          float ripple = vnoise(vWorld.xz * vec2(1.3, 4.0) + vec2(uTime * 0.3, uTime * 0.12)) * vnoise(vWorld.xz * vec2(0.5, 0.9) - uTime * 0.05);
          sea += vec3(0.02, 0.08, 0.10) * smoothstep(0.42, 0.9, ripple) * 0.3 * (1.0 - smoothstep(40.0, 110.0, vDepth));
          vec3 color = mix(sea, land, ground);
          // the coast is drawn where the sea ends
          color += vec3(0.16, 0.50, 0.45) * (1.0 - smoothstep(0.4, 1.6, abs(v - 0.012) / max(fwidth(v), 1e-5))) * 0.6;

          vec3 toTip = uTip - vWorld;
          float far = length(toTip);
          float caught = 0.25 + 0.75 * max(0.0, dot(n, toTip / max(far, 1e-3)));
          color += uTipColor * caught * exp(-far * far / max(uReach * uReach, 1e-4)) * 0.55 * mix(0.35, 1.0, ground);

          // the picture ends in the dark, not at an edge
          vec2 edge = min(vPlace, 1.0 - vPlace);
          float gone = 1.0 - smoothstep(0.0, 0.1, edge.x) * smoothstep(0.0, 0.1, edge.y);
          color = mix(color, uFog, max(gone, fogAmount(vDepth)));
          gl_FragColor = vec4(color, 1.0);
          ${output}
        }`,
    }),
  );
  mesh.frustumCulled = false;

  return {
    mesh,
    tip,
    place: ([x, y, metres], lift = 0) => new Vector3((x - 0.5) * width, (metres / info.top) * PEAK + lift, (y - 0.5) * depth),
  };
}
