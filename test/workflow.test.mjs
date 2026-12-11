import test from "node:test";
import assert from "node:assert/strict";
import { getStepImageInputs } from "../workflow.mjs";

test("the first generated step uses only the anchor image", () => {
  assert.deepEqual(getStepImageInputs(0, "ignored-previous", "anchor-image"), ["anchor-image"]);
});

test("later generated steps use the prior frame and anchor in order", () => {
  assert.deepEqual(getStepImageInputs(1, "previous-frame", "anchor-image"), [
    "previous-frame",
    "anchor-image",
  ]);
});

test("rejects missing sequencing inputs", () => {
  assert.throws(() => getStepImageInputs(-1, "previous", "anchor"), RangeError);
  assert.throws(() => getStepImageInputs(0, "previous", ""), TypeError);
  assert.throws(() => getStepImageInputs(2, "", "anchor"), TypeError);
});
