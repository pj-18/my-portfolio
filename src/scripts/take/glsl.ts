import { Color, Uniform, Vector3 } from 'three';

/** Uniforms every hand-written material shares, updated once per frame in world.ts. */
export const shared = {
  uTime: new Uniform(0),
  uFog: new Uniform(new Color(0x000000)),
  uFogDensity: new Uniform(0.03),
  uHead: new Uniform(0),
  /** The line is not drawn before this knot: the part in the forest would hang over the map after it. */
  uTail: new Uniform(-1),
  /** z of the "tests passed" wave in the day-job corridor. */
  uPass: new Uniform(0),
  /** How flaky the line is there: 0 calm, 1 red and shaking. It rises just before the tests appear. */
  uFlaky: new Uniform(0),
  uCamera: new Uniform(new Vector3()),
};

export const fogPars = /* glsl */ `
uniform vec3 uFog;
uniform float uFogDensity;
float fogAmount(float d) { return 1.0 - exp(-uFogDensity * uFogDensity * d * d); }
`;

/** Ends every fragment shader: tone maps when drawing straight to the screen, does nothing in the composer. */
export const output = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;

export const noise = /* glsl */ `
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
`;
