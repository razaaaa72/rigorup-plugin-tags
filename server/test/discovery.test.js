import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { pdfBytes } from "./helpers/pdf.js";

test("the shipped CLI starts and discovers the workflow tools over stdio", async () => {
  const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), "rigorup-stdio-"));
  const transport = new StdioClientTransport({ command: process.execPath, args: [cli], env: {
    PATH: process.env.PATH ?? "", HOME: dir, RIGORUP_STATE_DIR: join(dir, "state"),
    RIGORUP_API_URL: "https://api.example.test", RIGORUP_SUPABASE_URL: "https://sb.example.test",
    RIGORUP_SUPABASE_ANON_KEY: "synthetic", RIGORUP_ENV: "test",
  }, stderr: "pipe" });
  const client = new Client({ name: "offline-discovery", version: "1" });
  try {
    await client.connect(transport);
    assert.equal(client.getServerVersion()?.version, "0.16.0");
    const { tools } = await client.listTools();
    const names = new Set(tools.map((t) => t.name));
    // The list the validation script compares an installation with.
    assert.deepEqual([...names].sort(), JSON.parse(readFileSync(new URL("../scripts/expected-tools.json", import.meta.url), "utf8")));
    for (const name of ["whoami", "find_course", "save_questions", "save_question_trees", "create_tests",
      "create_diagnostic_test", "workflow_guide", "rigorup_readiness", "job_status", "recover_paper_job",
      "generate_reference_picture","import_picture_candidate","review_picture_candidate","upload_picture_candidate",
      "classify_picture_reference","inspect_picture_candidate","verify_picture_attachment",
      "prepare_picture_request","picture_request_status","list_picture_requests","claim_host_picture_request",
      "import_prepared_picture","generate_prepared_google_picture"])
      assert.ok(names.has(name), name);

    assert.match(client.getInstructions(), /Local files are not proof/);
    assert.ok(tools.find((t) => t.name === "save_question_trees").inputSchema.properties.payload_json);
    const challenge = randomBytes(12).toString("hex");
    const path = join(dir, "synthetic.pdf");
    writeFileSync(path, pdfBytes([[`RigorUp probe ${challenge}`]]));
    const result = await client.callTool({ name: "read_pdf", arguments: { path, from_page: 1, to_page: 1, images: false } });
    assert.ok(!result.isError, result.content.filter((c) => c.type === "text").map((c) => c.text).join("\n"));
    assert.match(result.content.filter((c) => c.type === "text").map((c) => c.text).join("\n"), new RegExp(challenge));
  } finally { await client.close(); rmSync(dir, { recursive: true, force: true }); }
});
