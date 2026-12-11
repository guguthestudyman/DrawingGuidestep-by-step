import assert from "node:assert/strict";
import test from "node:test";
import { retryGemini503 } from "../gemini-retry.mjs";

test("retries Gemini 503 responses with increasing delays", async () => {
  const statuses = [503, 503, 200];
  const delays = [];
  const response = await retryGemini503(
    async () => ({ status: statuses.shift() }),
    { wait: async (milliseconds) => delays.push(milliseconds), random: () => 0 },
  );

  assert.equal(response.status, 200);
  assert.deepEqual(delays, [500, 1000]);
});

test("stops after the retry limit when Gemini remains unavailable", async () => {
  let calls = 0;
  const delays = [];
  const response = await retryGemini503(
    async () => {
      calls += 1;
      return { status: 503 };
    },
    { wait: async (milliseconds) => delays.push(milliseconds), random: () => 0 },
  );

  assert.equal(response.status, 503);
  assert.equal(calls, 3);
  assert.deepEqual(delays, [500, 1000]);
});

test("does not retry responses other than HTTP 503", async () => {
  let calls = 0;
  const response = await retryGemini503(async () => {
    calls += 1;
    return { status: 401 };
  }, { wait: async () => assert.fail("unexpected retry") });

  assert.equal(response.status, 401);
  assert.equal(calls, 1);
});
