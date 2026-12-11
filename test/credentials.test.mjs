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

test("uses only the selected provider's environment fallback", () => {
  assert.deepEqual(resolveCredentials({ fluxKey: "visitor-flux" }, {
    OPENAI_API_KEY: "shared-openai",
    GEMINI_API_KEY: "shared-gemini",
  }, "gemini"), {
    fluxKey: "visitor-flux",
    visionKey: "shared-gemini",
  });
});

test("a visitor vision key takes precedence for Gemini too", () => {
  assert.deepEqual(resolveCredentials({
    fluxKey: "visitor-flux",
    visionKey: "visitor-gemini",
  }, {
    OPENAI_API_KEY: "shared-openai",
    GEMINI_API_KEY: "shared-gemini",
  }, "gemini"), {
    fluxKey: "visitor-flux",
    visionKey: "visitor-gemini",
  });
});
