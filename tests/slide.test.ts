import assert from 'node:assert/strict';
import test from 'node:test';
import { clock, DROP, FRONT, inDrop, moment, PLAY, REST, THROUGH, type Moment } from '../src/scripts/take/slide.ts';

/** Every number in a moment, for comparing two of them. */
const flat = (m: Moment) => [m.now, m.bend, m.yaw, m.steer, m.lean, m.pitch, m.rush, m.gold, m.blur, m.filled, m.turnedOver, m.dark, m.aside, m.glance, m.camera.roll, ...m.camera.pos, ...m.camera.look];
const jump = (a: Moment, b: Moment) => Math.max(...flat(a).map((v, i) => Math.abs(v - flat(b)[i])));

test('the clock only runs forwards, slows down for the resting frame, and hardly moves after it', () => {
  for (let t = 0.01; t < 60; t += 0.01) assert.ok(clock(t) >= clock(t - 0.01), `at ${t}`);
  assert.ok(Math.abs(clock(1) - 1) < 1e-9);
  assert.ok(clock(PLAY) - clock(PLAY - 0.1) < 0.006);
  assert.ok(clock(1e6) - REST <= 0.1001);
});

test('nothing jumps while the opening plays, or as the resting frame is reached', () => {
  for (let i = 1; i <= 1200; i++) {
    const [a, b] = [moment((i - 1) / 200, 0, 0), moment(i / 200, 0, 0)];
    assert.ok(jump(a, b) < 0.09, `at ${i / 200}: ${jump(a, b)}`);
  }
});

test('nothing jumps while scrolling, but for the drop and the cut to the front', () => {
  for (let i = 1; i <= 4000; i++) {
    const [s, t] = [(i - 1) / 4000, i / 4000];
    if ((s < THROUGH && t >= THROUGH) || (s < FRONT && t >= FRONT)) continue;
    const d = jump(moment(PLAY, s, 5), moment(PLAY, t, 5));
    assert.ok(d < 0.09, `at ${t}: ${d}`);
  }
});

test('scrolling back shows the same pictures', () => {
  for (const s of [0, 0.1, 0.3, 0.5]) {
    const before = flat(moment(9, s, 1));
    moment(9, 0.9, 2);
    assert.deepEqual(flat(moment(9, s, 3)), before);
  }
});

test('it slides: the nose points into the bend and the front wheels point out of it', () => {
  const { yaw, steer, bend } = moment(PLAY, 0, 0);
  assert.ok(yaw > 0.8 && steer < -0.3 && bend > 0);
  assert.ok(Math.abs(moment(0, 0, 0).yaw) < 0.1);
});

test('the drop fills the frame, on any screen, and shows just what comes next', () => {
  const m = moment(PLAY, THROUGH - 1e-6, 5);
  const [x, y, z] = m.camera.pos;
  const away = Math.hypot(x - DROP.x, y - DROP.y, z - DROP.z);
  assert.ok(away > DROP.radius + 0.03, 'the camera is still outside it');
  assert.ok(Math.asin(DROP.radius / away) > 0.87, 'wider than a very wide window needs');
  assert.ok(m.filled > 0.99 && m.turnedOver === 1);
  assert.deepEqual(flat(inDrop(5)), flat(moment(PLAY, THROUGH, 5)));
  assert.ok(Math.abs(moment(PLAY, THROUGH, 5).camera.roll - Math.PI) < 1e-9, 'upside down, as in the drop');
});

test('it ends in the dark', () => assert.equal(moment(PLAY, 1, 5).dark, 1));
