import assert from 'node:assert/strict';
import test from 'node:test';
import { along, clock, drop, near, slide, THROUGH } from '../src/scripts/take/slide.ts';

const steps = Array.from({ length: 1001 }, (_, i) => i / 1000);

test('the clock only runs forwards, and slows down for the second half', () => {
  for (let i = 1; i < steps.length; i++) assert.ok(clock(steps[i]) > clock(steps[i - 1]), `at ${steps[i]}`);
  const early = clock(0.2) - clock(0.1);
  const late = clock(0.8) - clock(0.7);
  assert.ok(late < early / 8, `${late} against ${early}`);
});

test('the car never jumps', () => {
  for (let i = 1; i < steps.length; i++) {
    const [a, b] = [slide(steps[i - 1]), slide(steps[i])];
    assert.ok(Math.hypot(b.x - a.x, b.z - a.z) < 0.12, `place at ${steps[i]}`);
    for (const key of ['nose', 'steer', 'lean', 'pitch'] as const) assert.ok(Math.abs(b[key] - a[key]) < 0.02, `${key} at ${steps[i]}`);
  }
});

test('the car stays on the track', () => {
  for (const p of steps) {
    const { x, z } = slide(p);
    assert.ok(Math.abs(near(x, z).side) < 0.6, `at ${p}`);
  }
});

test('it slides: the nose points into the bend and the front wheels point out of it', () => {
  const { nose, heading, steer } = slide(0.6);
  assert.ok(nose - heading > 0.5);
  assert.ok(steer > 0.4);
});

test('scrolling back shows the same pictures', () => {
  const forwards = steps.map((p) => slide(p));
  const backwards = [...steps].reverse().map((p) => slide(p)).reverse();
  assert.deepEqual(backwards, forwards);
});

test('near() undoes along(), before, in and after the bend', () => {
  for (const s of [-30, -4, 0.5, 9, 20, 26, 40]) {
    for (const side of [-3, 0, 2.5]) {
      const { x, z } = along(s, side);
      const back = near(x, z);
      assert.ok(Math.abs(back.s - s) < 1e-6 && Math.abs(back.side - side) < 1e-6, `s ${s}, side ${side}: ${JSON.stringify(back)}`);
    }
  }
});

test('the drop hangs in front of the car, above the ground', () => {
  for (const p of steps.filter((v) => v > 0.4 && v <= THROUGH)) {
    const at = drop(p);
    assert.ok(at.y > 1 && at.y < 3, `height at ${p}: ${at.y}`);
    assert.ok(at.z - slide(p).z > 2, `depth at ${p}`);
  }
});
