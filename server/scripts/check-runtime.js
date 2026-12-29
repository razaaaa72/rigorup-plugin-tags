// Verify the shipped JavaScript runtime. This repository does not include TypeScript sources.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 13))
  throw new Error("RigorUp requires Node.js 22.13.0 or later for PDF processing.");
const { VERSION } = await import("../dist/server.js");
const { skillMarkdown } = await import("../dist/guidance.js");
const { skillMarkdown: qaSkill } = await import("../dist/qa/guidance.js");

const root = fileURLToPath(new URL("../../", import.meta.url));
const readJson = (path) => JSON.parse(readFileSync(join(root, path), "utf8"));
function check(condition, message) { if (!condition) throw new Error(message); }
for (const path of ["plugin.json", ".antigravity-plugin/plugin.json", ".claude-plugin/plugin.json", "server/package.json", "server/package-lock.json"])
  check(readJson(path).version === VERSION, `Version mismatch in ${path}`);
check(readJson(".claude-plugin/marketplace.json").plugins[0].version === VERSION, "Marketplace version mismatch");
for (const [path, expected] of [["skills/rigorup-questions/SKILL.md", skillMarkdown()], ["skills/rigorup-qa/SKILL.md", qaSkill()]])
  check(readFileSync(join(root, path), "utf8") === expected, `Regenerate ${path} with npm run skill`);
let checked = 0;
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory() && entry.name !== "vendor") walk(path);
    else if (entry.isFile() && entry.name.endsWith(".js")) {
      const result = spawnSync(process.execPath, ["--check", path], { encoding: "utf8" });
      check(result.status === 0, result.stderr || `Syntax check failed for ${path}`);
      checked++;
    }
  }
}
check(existsSync(join(root, "server/dist/cli.js")), "Missing CLI entrypoint");
walk(join(root, "server/dist"));
walk(join(root, "server/hooks"));
// The host drops a rule with an unknown trigger, and a hook that fails, without a word: check both here.
check(/^---\r?\ntrigger: always_on\r?\n/.test(readFileSync(join(root, "rules/rigorup.md"), "utf8")), "rules/rigorup.md must be always_on");
const { command } = readJson("hooks.json")["rigorup-routing"].PreInvocation[0];
const hook = spawnSync(process.execPath, command.split(" ").slice(1), { cwd: root, encoding: "utf8",
  input: JSON.stringify({ invocationNum: 0, lastUserInput: "Cambridge IGCSE Biology (0610)(draft)\n/tmp/a.pdf exam questions\n/tmp/b.pdf revision notes" }) });
check(hook.status === 0 && /whoami/.test(hook.stdout), "The routing hook did not answer");
console.log(`RigorUp ${VERSION} runtime verified, ${checked} JavaScript files checked.`);
