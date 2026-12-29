// Prepare a disposable Antigravity workspace without installing or changing user settings.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const control = process.argv[2] && resolve(process.argv[2]);
if (!control || !existsSync(control)) throw new Error("Supply the trusted RigorUp_Check.cjs path.");
const parent = process.env.RIGORUP_CHECK_PARENT ? resolve(process.env.RIGORUP_CHECK_PARENT) : tmpdir();
const workspace = mkdtempSync(join(parent, "rigorup-runtime-check-"));
const plugin = join(workspace, ".agents", "plugins", "rucheck");
const writeJson = (path, data) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
};
for (const relative of ["plugin.json", ".antigravity-plugin/plugin.json", "skills", "rules", "hooks.json", "server/package.json", "server/dist", "server/hooks"]) {
  mkdirSync(dirname(join(plugin, relative)), { recursive: true });
  cpSync(join(root, relative), join(plugin, relative), { recursive: true });
}
for (const relative of ["plugin.json", ".antigravity-plugin/plugin.json"]) {
  const path = join(plugin, relative);
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  manifest.name = "rucheck";
  writeJson(path, manifest);
}
symlinkSync(join(root, "server", "node_modules"), join(plugin, "server", "node_modules"),
  process.platform === "win32" ? "junction" : "dir");
const env = {
  RIGORUP_API_URL: "https://api.example.test", RIGORUP_SUPABASE_URL: "https://sb.example.test",
  RIGORUP_SUPABASE_ANON_KEY: "synthetic", RIGORUP_ENV: "test", RIGORUP_STATE_DIR: join(workspace, "state"),
  RIGORUP_UPDATE_REPO: "", GEMINI_API_KEY: "",
};
const authoring = {
  command: process.execPath, args: [join(plugin, "server", "dist", "cli.js")], env,
};
// Register the server directly with the workspace so its identity is visible
// even when the host does not load workspace plugin manifests.
writeJson(join(workspace, ".agents", "mcp_config.json"), { mcpServers: { rigorup_authoring: authoring, rigorup_control: {
  command: process.execPath, args: [control, "--mcp", root],
} } });
console.log(workspace);
