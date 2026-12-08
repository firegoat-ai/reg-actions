import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { PNG } from 'pngjs';

import { changedRegions, diffSize, highlightChanges } from './highlight';

const blank = (width: number, height: number): PNG => {
  const png = new PNG({ width, height });
  png.data.fill(0xff);
  return png;
};

const paint = (png: PNG, x0: number, y0: number, x1: number, y1: number) => {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = (y * png.width + x) * 4;
      png.data[i] = 0;
      png.data[i + 1] = 0;
      png.data[i + 2] = 0xff;
    }
  }
};

test('nearby changed pixels merge into one box, distant ones stay separate', () => {
  const expected = blank(200, 200);
  const actual = blank(200, 200);
  paint(actual, 20, 20, 29, 24);
  paint(actual, 36, 20, 45, 24);
  paint(actual, 20, 30, 24, 33);
  paint(actual, 150, 150, 159, 159);

  assert.deepEqual(changedRegions(expected, actual), [
    { x0: 20, y0: 20, x1: 45, y1: 33 },
    { x0: 150, y0: 150, x1: 159, y1: 159 },
  ]);
});

test('identical images have no boxes', () => {
  assert.deepEqual(changedRegions(blank(50, 50), blank(50, 50)), []);
});

test('pixels outside the expected image count as changed', () => {
  assert.deepEqual(changedRegions(blank(10, 5), blank(10, 8)), [{ x0: 0, y0: 5, x1: 9, y1: 7 }]);
});

test('pixels outside the actual image count as changed', () => {
  assert.deepEqual(changedRegions(blank(10, 8), blank(10, 5)), [{ x0: 0, y0: 5, x1: 9, y1: 7 }]);
});

test('highlightChanges draws a red border around the change on the before image and leaves the after image clean', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reg-highlight-'));
  const expected = blank(100, 100);
  const actual = blank(100, 100);
  paint(actual, 40, 40, 49, 49);
  writeFileSync(join(dir, 'expected.png'), PNG.sync.write(expected));
  writeFileSync(join(dir, 'actual.png'), PNG.sync.write(actual));

  assert.equal(highlightChanges(join(dir, 'expected.png'), join(dir, 'actual.png')), 1);

  assert.deepEqual(readFileSync(join(dir, 'actual.png')), PNG.sync.write(actual));
  const written = PNG.sync.read(readFileSync(join(dir, 'expected.png')));
  const rgba = (x: number, y: number) => [...written.data.subarray((y * 100 + x) * 4, (y * 100 + x) * 4 + 4)];
  const red = [0xff, 0, 0, 0xff];
  assert.deepEqual(rgba(36, 36), red);
  assert.deepEqual(rgba(38, 45), red);
  assert.deepEqual(rgba(53, 53), red);
  assert.deepEqual(rgba(45, 51), red);
  assert.deepEqual(rgba(45, 45), [0xff, 0xff, 0xff, 0xff]);
  assert.deepEqual(rgba(39, 45), [0xff, 0xff, 0xff, 0xff]);
  assert.deepEqual(rgba(35, 35), [0xff, 0xff, 0xff, 0xff]);
});

test('non-PNG files are left untouched', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reg-highlight-'));
  writeFileSync(join(dir, 'expected.jpg'), 'not a png');
  writeFileSync(join(dir, 'actual.jpg'), 'not a png either');
  assert.equal(highlightChanges(join(dir, 'expected.jpg'), join(dir, 'actual.jpg')), null);
  assert.equal(readFileSync(join(dir, 'expected.jpg'), 'utf8'), 'not a png');
  assert.equal(readFileSync(join(dir, 'actual.jpg'), 'utf8'), 'not a png either');
});

test('diffSize counts changed pixels over both images, and the red boxes they make', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reg-diffsize-'));
  const actual = blank(10, 12);
  paint(actual, 0, 0, 1, 1);
  writeFileSync(join(dir, 'expected.png'), PNG.sync.write(blank(10, 10)));
  writeFileSync(join(dir, 'actual.png'), PNG.sync.write(actual));
  assert.deepEqual(diffSize(join(dir, 'expected.png'), join(dir, 'actual.png')), { pixels: 4 + 20, total: 120, regions: 1 });
});
