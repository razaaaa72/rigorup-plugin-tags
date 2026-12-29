import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { pdfBytes } from "./helpers/pdf.js";

test("isolated workspace starts the local server with test-only configuration", async () => {
  const script = fileURLToPath(new URL("../scripts/prepare-runtime-check.js", import.meta.url));
  const fixture = mkdtempSync(join(tmpdir(), "rigorup-workspace-fixture-"));
  const control = join(fixture, "control.cjs");
  writeFileSync(control, "// Not executed by this test.\n");
  let workspace;
  let client;
  try {
    const prepared = spawnSync(process.execPath, [script, control], { encoding: "utf8" });
    assert.equal(prepared.status, 0, prepared.stderr);
    workspace = prepared.stdout.trim();
    const plugin = join(workspace, ".agents", "plugins", "rucheck");
    const manifest = JSON.parse(readFileSync(join(plugin, ".antigravity-plugin", "plugin.json"), "utf8"));
    assert.equal(manifest.version, "0.15.1");
    const server = JSON.parse(readFileSync(join(workspace, ".agents", "mcp_config.json"), "utf8")).mcpServers.rigorup_authoring;
    assert.equal(server.env.RIGORUP_ENV, "test");
    assert.equal(server.env.RIGORUP_API_URL, "https://api.example.test");
    assert.equal(server.env.RIGORUP_UPDATE_REPO, "");
    assert.equal(server.env.RIGORUP_STATE_DIR, join(workspace, "state"));
    client = new Client({ name: "workspace-test", version: "1" });
    await client.connect(new StdioClientTransport({ command: server.command, args: server.args,
      env: { PATH: process.env.PATH ?? "", HOME: fixture, ...server.env }, stderr: "pipe" }));
    assert.equal(client.getServerVersion().version, "0.15.1");
    const tools=(await client.listTools()).tools;
    assert.ok(tools.some(t=>t.name==="upload_picture_candidate"));
    assert.ok(tools.some(t=>t.name==="save_question_trees"));
    const pdf = join(fixture, "isolated.pdf");
    writeFileSync(pdf, pdfBytes([["Offline workspace integration check"]]));
    const read = await client.callTool({ name: "read_pdf", arguments: { path: pdf, images: false } });
    assert.ok(!read.isError);
    assert.match(read.content[0].text, /Offline workspace integration check/);
  } finally {
    await client?.close();
    if (workspace) rmSync(workspace, { recursive: true, force: true });
    rmSync(fixture, { recursive: true, force: true });
  }
});
