import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../dist/server.js";

test("readiness reports observed server and authentication without inventing model capabilities", async () => {
  let backendCalls = 0;
  const ctx = {
    config: { env: "test", apiHost: "example.test" },
    session: { status: async () => ({ signedIn: false }) },
    api: { getCourseTree: async () => { backendCalls++; } },
  };
  const server = createServer(() => ctx);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "readiness-test", version: "1" });
  await client.connect(b);
  try {
    const result = await client.callTool({ name: "rigorup_readiness", arguments: { course: "Example" } });
    assert.equal(result.structuredContent?.authentication, "required");
    assert.equal(result.structuredContent?.backend, "not_checked");
    assert.equal(result.structuredContent?.model_tool_calling, "unknown");
    assert.equal(backendCalls, 0);
  } finally { await client.close(); await server.close(); }
});

test("routing instructions distinguish RigorUp context, local files and observed completion", async () => {
  const { MCP_ROUTING_INSTRUCTIONS, skillMarkdown } = await import("../dist/guidance.js");
  assert.match(MCP_ROUTING_INSTRUCTIONS, /whoami/);
  assert.match(MCP_ROUTING_INSTRUCTIONS, /job_status/);
  assert.match(MCP_ROUTING_INSTRUCTIONS, /local files are not proof/i);
  assert.match(skillMarkdown(), /a code such as \(9700\)/);
  assert.match(skillMarkdown(), /Not for summaries[^\n]*local-only work or other platforms/);
  assert.ok(Buffer.byteLength(skillMarkdown()) < 24_000, "Antigravity must load the complete skill");
});

test("routing distinguishes the question server from the read-only QA server", async () => {
  const { MCP_ROUTING_INSTRUCTIONS, skillMarkdown } = await import("../dist/guidance.js");
  for (const guidance of [MCP_ROUTING_INSTRUCTIONS, skillMarkdown()]) {
    assert.match(guidance, /QA server.*read-only/i);
    assert.match(guidance, /whoami.*read_pdf.*create_tests/i);
    assert.match(guidance, /server.*advertises/i);
  }
});

test("whoami reports the running version and verifies requested course access", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  let reads = 0;
  const ctx = { config: { env: "test" }, session: { status: async () => ({ signedIn: true,
    profile: { userId: "test-user", role: "teacher", organizationId: "test-org" } }) },
    api: { getCourseTree: async () => ({ course_id: ++reads === 1 ? id : "wrong", course_name: "Test course" }) } };
  const server = createServer(() => ctx);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "identity-test", version: "1" });
  await client.connect(b);
  try {
    const local = await client.callTool({ name: "whoami" });
    assert.match(local.content[0].text, /0\.16\.0.*Local session only/);
    assert.equal(reads, 0);
    const verified = await client.callTool({ name: "whoami", arguments: { course: id } });
    assert.match(verified.content[0].text, /Course read verified/);
    assert.equal((await client.callTool({ name: "whoami", arguments: { course: id } })).isError, true);
  } finally { await client.close(); await server.close(); }
});
