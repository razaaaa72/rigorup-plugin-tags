// Check only the explicitly named synthetic workspace server. No platform writes.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const workspace = process.argv[2];
if (!workspace) throw new Error("Supply the generated runtime-check workspace path.");
const config = JSON.parse(readFileSync(resolve(workspace, ".agents/mcp_config.json"), "utf8"));
const server = config.mcpServers?.rigorup_authoring;
if (!server || server.env?.RIGORUP_ENV !== "test" ||
    server.env?.RIGORUP_API_URL !== "https://api.example.test" ||
    server.env?.RIGORUP_SUPABASE_URL !== "https://sb.example.test")
    throw new Error("Expected the generated synthetic authoring configuration.");
const client = new Client({ name: "workspace-authoring-check", version: "1" });
try {
    await client.connect(new StdioClientTransport({ command: server.command, args: server.args,
        env: { ...server.env, PATH: process.env.PATH ?? "" }, stderr: "pipe" }));
    const version = client.getServerVersion()?.version;
    const names = new Set((await client.listTools()).tools.map(t => t.name));
    const required = ["whoami", "find_course", "get_course_tree", "read_pdf", "start_job",
        "record_inventory", "save_questions", "save_question_trees", "review_questions",
        "check_review_answers", "check_explanations", "create_tests", "create_diagnostic_test",
        "rigorup_readiness", "workflow_guide", "generate_reference_picture",
        "import_picture_candidate", "review_picture_candidate", "upload_picture_candidate", "verify_picture_attachment"];
    const missing = required.filter(name => !names.has(name));
    console.log(JSON.stringify({ server: "rigorup_authoring", version, count: names.size,
        missing, tools: [...names].sort() }, null, 2));
    if (version !== "0.15.0" || missing.length) process.exitCode = 1;
} finally {
    await client.close();
}
