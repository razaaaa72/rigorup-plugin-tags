// Read the Antigravity plugin list from stdin. Never print the full list or its paths.
import { readFileSync } from "node:fs";
const expected = process.argv[2];
try {
  const plugins = JSON.parse(readFileSync(0, "utf8"));
  const matches = Array.isArray(plugins) ? plugins.filter((p) => p.name === "rigorup") : [];
  if (matches.length !== 1 || !matches[0].enabled || matches[0].version !== expected) {
    console.error(`RigorUp ${expected} was not confirmed as the single enabled installation. Check agy plugin list.`);
    process.exitCode = 1;
  } else console.log(`RigorUp ${expected} is installed and enabled.`);
} catch {
  console.error("Could not verify the Antigravity plugin list. Check agy plugin list.");
  process.exitCode = 1;
}
