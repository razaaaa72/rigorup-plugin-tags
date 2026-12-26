import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiClient } from "../dist/api/client.js";

test("transient reads retry within bounds and writes are never retried", async () => {
  let calls = 0;
  const api = new ApiClient({
    config: {}, session: { getAccessToken: async () => "synthetic" },
    fetch: async () => {
      calls++;
      return new Response("", { status: 503, headers: { "retry-after": "0" } });
    },
  });
  assert.equal((await api.call("https://example.test", () => ({ method: "GET" }), 1000)).status, 503);
  assert.equal(calls, 3);
  calls = 0;
  assert.equal((await api.call("https://example.test", () => ({ method: "POST" }), 1000)).status, 503);
  assert.equal(calls, 1);
});

test("rate limits without a usable short retry window are returned to the caller", async () => {
  let calls = 0;
  const api = new ApiClient({ config: {}, session: { getAccessToken: async () => "synthetic" },
    fetch: async () => { calls++; return new Response("", { status: 429 }); } });
  assert.equal((await api.call("https://example.test", () => ({ method: "GET" }), 1000)).status, 429);
  assert.equal(calls, 1);
});
