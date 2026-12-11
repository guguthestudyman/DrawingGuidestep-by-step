import assert from "node:assert/strict";
import test from "node:test";
import { getVisionProviderSettings } from "../vision-provider.mjs";

test("OpenAI remains the default provider configuration", () => {
  assert.deepEqual(getVisionProviderSettings("openai", {}), {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4.1-mini",
  });
});

test("Gemini uses the Google OpenAI-compatible endpoint and multimodal model", () => {
  assert.deepEqual(getVisionProviderSettings("gemini", {}), {
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-4-hydrogen",
  });
});

test("provider URLs and models can be overridden without changing the other provider", () => {
  assert.deepEqual(getVisionProviderSettings("gemini", {
    GEMINI_BASE_URL: "https://gemini.example/v1/",
    GEMINI_VISION_MODEL: "vision-model",
  }), {
    label: "Google Gemini",
    baseUrl: "https://gemini.example/v1",
    model: "vision-model",
  });
});

test("unsupported vision providers are rejected", () => {
  assert.equal(getVisionProviderSettings("cloud-vision", {}), null);
});
