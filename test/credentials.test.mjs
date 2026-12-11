import test from "node:test";
import assert from "node:assert/strict";
import { resolveCredentials } from "../credentials.mjs";

test("resolves each visitor's credentials without requiring shared server keys", () => {
  assert.deepEqual(resolveCredentials({
    fluxKey: "visitor-flux",
    visionKey: "visitor-vision",
  }, {}), {
    fluxKey: "visitor-flux",
    visionKey: "visitor-vision",
  });
});

test("visitor keys take precedence over optional local development defaults", () => {
  assert.deepEqual(resolveCredentials({
    fluxKey: "visitor-flux",
    visionKey: "visitor-vision",
  }, {
    BFL_API_KEY: "shared-flux",
    OPENAI_API_KEY: "shared-vision",
  }), {
    fluxKey: "visitor-flux",
    visionKey: "visitor-vision",
  });
});

test("falls back to optional server environment keys only when a visitor key is absent", () => {
  assert.deepEqual(resolveCredentials({ fluxKey: "visitor-flux" }, {
    BFL_API_KEY: "shared-flux",
    OPENAI_API_KEY: "shared-vision",
  }), {
    fluxKey: "visitor-flux",
    visionKey: "shared-vision",
  });
});
