import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cameraExif, shutter } from '../src/lib/photo-exif.ts';

test('cameraExif: keeps the camera settings', () => {
  assert.deepEqual(
    cameraExif({
      Make: 'FUJIFILM',
      Model: 'X-T30\0',
      LensModel: 'XF35mmF2 R WR',
      FocalLength: 35,
      FNumber: 5.6,
      ExposureTime: 1 / 500,
      ISO: 160,
      DateTimeOriginal: '2026:10:12 17:58:21',
    }),
    {
      IFD0: { Make: 'FUJIFILM', Model: 'X-T30' },
      IFD2: {
        LensModel: 'XF35mmF2 R WR',
        FocalLength: '35000000/1000000',
        FNumber: '5600000/1000000',
        ExposureTime: '1000/500000',
        ISOSpeedRatings: '160',
        DateTimeOriginal: '2026:10:12 17:58:21',
      },
    },
  );
});

test('cameraExif: private details never get through', () => {
  const kept = JSON.stringify(
    cameraExif({
      Make: 'Apple',
      GPSLatitude: [17, 23, 0],
      latitude: 17.38,
      SerialNumber: 'private',
      LensSerialNumber: 'private',
      OwnerName: 'private',
      Artist: 'private',
      Software: 'private',
      UserComment: 'private',
    }),
  );
  assert.equal(kept, '{"IFD0":{"Make":"Apple"},"IFD2":{}}');
});

test('cameraExif: missing or broken values are left out', () => {
  assert.deepEqual(cameraExif({}), { IFD0: {}, IFD2: {} });
  assert.deepEqual(
    cameraExif({ Model: '  ', FNumber: 0, FocalLength: NaN, ExposureTime: Infinity, ISO: 0, DateTimeOriginal: '0000-00-00' }),
    { IFD0: {}, IFD2: {} },
  );
  assert.deepEqual(cameraExif({ ISO: [400, 400] }).IFD2, { ISOSpeedRatings: '400' });
});

test('shutter: fractions when fast, seconds when slow', () => {
  assert.equal(shutter(1 / 8000), '1/8000s');
  assert.equal(shutter(1 / 60), '1/60s');
  assert.equal(shutter(0.25), '1/4s');
  assert.equal(shutter(0.3), '0.3s');
  assert.equal(shutter(0.6), '0.6s');
  assert.equal(shutter(0.8), '0.8s');
  assert.equal(shutter(1), '1s');
  assert.equal(shutter(2.5), '2.5s');
  assert.equal(shutter(30), '30s');
  assert.equal(shutter(0), null);
  assert.equal(shutter(undefined), null);
});

test('every shutter speed survives being saved and read back', () => {
  for (const speed of [8000, 6400, 4000, 3200, 1250, 500, 320, 125, 60, 30, 15, 13, 8, 5, 4]) {
    const [n, d] = cameraExif({ ExposureTime: 1 / speed }).IFD2.ExposureTime.split('/').map(Number);
    assert.equal(shutter(n / d), `1/${speed}s`);
  }
});
