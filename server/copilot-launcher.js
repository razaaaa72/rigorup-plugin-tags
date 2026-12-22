import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { copilotEnvironment } from "./copilot-config.js";

const serverDir = dirname(fileURLToPath(import.meta.url));
const pluginRoot = resolve(serverDir, "..");

try {
  const sharedConfig = JSON.parse(readFileSync(resolve(pluginRoot, "mcp_config.json"), "utf8"));
  delete process.env.RIGORUP_UPDATE_REPO;
  Object.assign(process.env, copilotEnvironment(sharedConfig, pluginRoot));
  await import(pathToFileURL(resolve(serverDir, "dist", "cli.js")).href);
} catch (error) {
  const message = error instanceof Error ? error.message : "unknown startup error";
  process.stderr.write(`Rigorup MCP could not start in GitHub Copilot: ${message}\n`);
  process.exitCode = 1;
}
