import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { inspectToolExchanges } from "../scripts/tool-exchange.js";

const call = { id: "private-call-id", type: "function", function: { name: "read_pdf", arguments: '{"path":"private-path"}' } };
const tool = { type: "function", function: { name: "read_pdf", parameters: { type: "object" } } };
const exchange = (request, message) => ({ request, response: { choices: [{ message }] } });

test("tool exchange diagnostics correlate actual call IDs and omit payloads", () => {
  const report = inspectToolExchanges([
    exchange({ tools: [tool], tool_choice: "required" }, { tool_calls: [call] }),
    exchange({ tools: [tool], messages: [{ role: "assistant", tool_calls: [call] },
      { role: "tool", tool_call_id: call.id, content: "private result" }] }, { content: "private answer" }),
  ]);
  assert.deepEqual(report.map((r) => r.issues), [[], []]);
  assert.equal(report[0].response_tool_calls, 1);
  assert.equal(report[1].request_tool_results, 1);
  assert.doesNotMatch(JSON.stringify(report), /private|read_pdf/);
});

test("tool exchange diagnostics flag missing forwarding, invalid arguments and unmatched results", () => {
  const report = inspectToolExchanges(exchange({
    tool_choice: "required", messages: [{ role: "tool", tool_call_id: "unknown" }],
  }, { tool_calls: [{ ...call, function: { ...call.function, arguments: "null" } }] }))[0];
  for (const issue of ["required_without_tools", "call_not_in_request_tools", "arguments_not_json_object", "unmatched_tool_result"])
    assert.ok(report.issues.includes(issue), issue);
  assert.ok(inspectToolExchanges(exchange({ tools: [tool], tool_choice: "required" }, { content: "no call" }))[0]
    .issues.includes("required_call_missing"));
  assert.throws(() => inspectToolExchanges({}), /request\/response/);
});

test("ordered exchanges flag missing returned results and violated tool choices", () => {
  const report = inspectToolExchanges([
    exchange({ tools: [tool], tool_choice: "none" }, { tool_calls: [call] }),
    exchange({ tools: [tool], tool_choice: { type: "function", function: { name: "other" } } }, { tool_calls: [call] }),
  ]);
  assert.ok(report[0].issues.includes("call_with_tools_disabled"));
  assert.ok(report[1].issues.includes("previous_call_result_missing"));
  assert.ok(report[1].issues.includes("choice_not_in_request_tools"));
  assert.ok(report[1].issues.includes("call_does_not_match_choice"));
});

test("diagnostic CLI rejects invalid input without echoing it", () => {
  const script = fileURLToPath(new URL("../scripts/check-tool-exchange.js", import.meta.url));
  const result = spawnSync(process.execPath, [script], { input: "private invalid input", encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stderr + result.stdout, /private/);
});
