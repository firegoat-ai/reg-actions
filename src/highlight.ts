import { readFileSync, writeFileSync } from 'fs';
import { PNG } from 'pngjs';

export type Box = { x0: number; y0: number; x1: number; y1: number };

const CELL_SIZE = 12;
const MERGE_MARGIN = 12;
const BOX_PADDING = 4;
const BORDER_WIDTH = 3;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const pixelDiffers = (expected: PNG, actual: PNG, x: number, y: number): boolean => {
  if (x >= expected.width || y >= expected.height || x >= actual.width || y >= actual.height) return true;
  const e = (y * expected.width + x) * 4;
  const a = (y * actual.width + x) * 4;
  return (
    expected.data[e] !== actual.data[a] ||
    expected.data[e + 1] !== actual.data[a + 1] ||
    expected.data[e + 2] !== actual.data[a + 2] ||
    expected.data[e + 3] !== actual.data[a + 3]
  );
};

const overlaps = (a: Box, b: Box, margin: number): boolean =>
  a.x0 - margin <= b.x1 && b.x0 - margin <= a.x1 && a.y0 - margin <= b.y1 && b.y0 - margin <= a.y1;

export const changedRegions = (expected: PNG, actual: PNG): Box[] => {
  // Both images' extent: a region only one of them covers is a change.
  const width = Math.max(expected.width, actual.width);
  const height = Math.max(expected.height, actual.height);
  const cols = Math.ceil(width / CELL_SIZE);
  const rows = Math.ceil(height / CELL_SIZE);
  const cells = new Map<number, Box>();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!pixelDiffers(expected, actual, x, y)) continue;
      const key = Math.floor(y / CELL_SIZE) * cols + Math.floor(x / CELL_SIZE);
      const cell = cells.get(key);
      if (cell) {
        cell.x0 = Math.min(cell.x0, x);
        cell.y0 = Math.min(cell.y0, y);
        cell.x1 = Math.max(cell.x1, x);
        cell.y1 = Math.max(cell.y1, y);
      } else {
        cells.set(key, { x0: x, y0: y, x1: x, y1: y });
      }
    }
  }

  const boxes: Box[] = [];
  const visited = new Set<number>();
  for (const start of cells.keys()) {
    if (visited.has(start)) continue;
    visited.add(start);
    const box = { ...cells.get(start)! };
    const queue = [start];
    while (queue.length > 0) {
      const key = queue.pop()!;
      const cx = key % cols;
      const cy = Math.floor(key / cols);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          const next = ny * cols + nx;
          const cell = cells.get(next);
          if (!cell || visited.has(next)) continue;
          visited.add(next);
          box.x0 = Math.min(box.x0, cell.x0);
          box.y0 = Math.min(box.y0, cell.y0);
          box.x1 = Math.max(box.x1, cell.x1);
          box.y1 = Math.max(box.y1, cell.y1);
          queue.push(next);
        }
      }
    }
    boxes.push(box);
  }

  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < boxes.length && !merged; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        if (!overlaps(boxes[i], boxes[j], MERGE_MARGIN)) continue;
        boxes[i] = {
          x0: Math.min(boxes[i].x0, boxes[j].x0),
          y0: Math.min(boxes[i].y0, boxes[j].y0),
          x1: Math.max(boxes[i].x1, boxes[j].x1),
          y1: Math.max(boxes[i].y1, boxes[j].y1),
        };
        boxes.splice(j, 1);
        merged = true;
        break;
      }
    }
  }
  return boxes.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
};

export const drawBoxes = (image: PNG, boxes: Box[]): void => {
  for (const box of boxes) {
    const x0 = Math.max(0, box.x0 - BOX_PADDING);
    const y0 = Math.max(0, box.y0 - BOX_PADDING);
    const x1 = Math.min(image.width - 1, box.x1 + BOX_PADDING);
    const y1 = Math.min(image.height - 1, box.y1 + BOX_PADDING);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const onBorder =
          x - x0 < BORDER_WIDTH || x1 - x < BORDER_WIDTH || y - y0 < BORDER_WIDTH || y1 - y < BORDER_WIDTH;
        if (!onBorder) continue;
        const i = (y * image.width + x) * 4;
        image.data[i] = 0xff;
        image.data[i + 1] = 0;
        image.data[i + 2] = 0;
        image.data[i + 3] = 0xff;
      }
    }
  }
};

// Changed pixels over both images' extent, the same comparison the red boxes use,
// and how many red boxes that makes.
export const diffSize = (
  expectedPath: string,
  actualPath: string,
): { pixels: number; total: number; regions: number } | null => {
  const expectedBuffer = readFileSync(expectedPath);
  const actualBuffer = readFileSync(actualPath);
  if (!isPng(expectedBuffer) || !isPng(actualBuffer)) return null;
  const expected = PNG.sync.read(expectedBuffer);
  const actual = PNG.sync.read(actualBuffer);
  const width = Math.max(expected.width, actual.width);
  const height = Math.max(expected.height, actual.height);
  let pixels = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (pixelDiffers(expected, actual, x, y)) pixels++;
    }
  }
  return { pixels, total: width * height, regions: changedRegions(expected, actual).length };
};

export const isPng = (buffer: Buffer): boolean => buffer.subarray(0, 8).equals(PNG_SIGNATURE);

// Outlines the changed regions on the expected (before) image, in place; the
// actual (after) image is only read, so it stays as the PR renders it.
export const highlightChanges = (expectedPath: string, actualPath: string): number | null => {
  const expectedBuffer = readFileSync(expectedPath);
  const actualBuffer = readFileSync(actualPath);
  if (!isPng(expectedBuffer) || !isPng(actualBuffer)) return null;
  const expected = PNG.sync.read(expectedBuffer);
  const boxes = changedRegions(expected, PNG.sync.read(actualBuffer));
  drawBoxes(expected, boxes);
  writeFileSync(expectedPath, PNG.sync.write(expected));
  return boxes.length;
};
