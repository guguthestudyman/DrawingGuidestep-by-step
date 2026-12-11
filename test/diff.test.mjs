import test from "node:test";
import assert from "node:assert/strict";
import { diffPixels } from "../public/diff.js";

function rgba(width, height, color = [255, 255, 255, 255]) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let offset = 0; offset < pixels.length; offset += 4) {
    pixels.set(color, offset);
  }
  return pixels;
}

function setPixel(pixels, width, x, y, color) {
  pixels.set(color, (y * width + x) * 4);
}

test("keeps prior dark strokes black inside a four-pixel dilation", () => {
  const previous = rgba(11, 11);
  const current = rgba(11, 11);
  setPixel(previous, 11, 5, 5, [0, 0, 0, 255]);
  setPixel(current, 11, 9, 5, [0, 0, 0, 255]);
  setPixel(current, 11, 10, 5, [0, 0, 0, 255]);

  const output = diffPixels(previous, current, 11, 11);
  assert.deepEqual(Array.from(output.slice((5 * 11 + 9) * 4, (5 * 11 + 9) * 4 + 4)), [
    0, 0, 0, 255,
  ]);
  assert.deepEqual(Array.from(output.slice((5 * 11 + 10) * 4, (5 * 11 + 10) * 4 + 4)), [
    229, 57, 53, 255,
  ]);
});

test("treats previously highlighted red strokes as existing and keeps backgrounds white", () => {
  const previous = rgba(3, 1);
  const current = rgba(3, 1);
  setPixel(previous, 3, 0, 0, [229, 57, 53, 255]);
  setPixel(current, 3, 0, 0, [0, 0, 0, 255]);
  setPixel(current, 3, 2, 0, [0, 0, 0, 255]);

  const output = diffPixels(previous, current, 3, 1, { radius: 0 });
  assert.deepEqual(Array.from(output.slice(0, 4)), [0, 0, 0, 255]);
  assert.deepEqual(Array.from(output.slice(4, 8)), [255, 255, 255, 255]);
  assert.deepEqual(Array.from(output.slice(8, 12)), [229, 57, 53, 255]);
});

test("rejects mismatched buffers and invalid dilation radii", () => {
  assert.throws(() => diffPixels(new Uint8Array(4), new Uint8Array(4), 2, 2), RangeError);
  assert.throws(() => diffPixels(new Uint8Array(4), new Uint8Array(4), 1, 1, { radius: 9 }), RangeError);
});
