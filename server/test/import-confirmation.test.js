import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiClient } from "../dist/api/client.js";
import { importReport } from "../dist/questions/save.js";

test("an import response must confirm every submitted question with unique IDs and indexes", async () => {
  const request = { questions: [{}, {}] };
  const apiFor = (questions) => new ApiClient({
    config: { apiUrl: "https://example.test" },
    session: { getAccessToken: async () => "synthetic" },
    fetch: async () => new Response(JSON.stringify({ ok: true, questions }), { status: 200 }),
  });
  for (const questions of [[], [{ id: "a", index: 0 }], [{ id: "a", index: 0 }, { id: "a", index: 1 }],
    [{ id: "a", index: 0 }, { id: "b", index: 0 }], [{ id: "", index: 0 }, { id: "b", index: 1 }]]) {
    await assert.rejects(apiFor(questions).importQuestions(request), /confirm.*before/i);
  }
  const confirmed = await apiFor([{ id: "b", index: 1 }, { id: "a", index: 0 }]).importQuestions(request);
  assert.deepEqual(confirmed.saved.map((q) => q.id), ["b", "a"]);
});

test("a lost import response is unconfirmed and is not automatically retried", async () => {
  let calls = 0;
  const api = new ApiClient({ config: { apiUrl: "https://example.test" },
    session: { getAccessToken: async () => "synthetic" },
    fetch: async () => { calls++; throw new Error("connection lost"); } });
  await assert.rejects(api.importQuestions({ questions: [{}] }), /unconfirmed.*before/i);
  assert.equal(calls, 1);
  api.fetch = async () => { calls++; return new Response("{}", { status: 500 }); };
  await assert.rejects(api.importQuestions({ questions: [{}] }), /unconfirmed.*before/i);
  assert.equal(calls, 2);
  const report = importReport([
    { group: { rows: [{}], keys: ["q1"] }, outcome: { ok: true, saved: [{ id: "a", created: true }], warnings: [] } },
    { group: { rows: [{}], keys: ["q2"] }, outcome: { ok: false, unconfirmed: true, message: "Response lost" } },
    { group: { rows: [{}], keys: ["q3"] }, outcome: { ok: false, stopped: true, message: "Not sent", problems: [] } },
  ], 3);
  assert.match(report.text, /unconfirmed for keys:\s*- q2/i);
  assert.match(report.text, /Not saved: 1 questions/);
  assert.doesNotMatch(report.text, /Not saved: 2/);
});
