import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
const script = fileURLToPath(new URL("../scripts/verify-install.js", import.meta.url));
const check = (input) => spawnSync(process.execPath, [script, "0.14.0"], { input, encoding: "utf8" });
test("installation verification requires one enabled matching version", () => {
  assert.equal(check(JSON.stringify([{ name: "rigorup", enabled: true, version: "0.14.0" }])).status, 0);
  for (const input of ["invalid", "[]", JSON.stringify([{ name: "rigorup", enabled: true, version: "0.13.0" }]),
    JSON.stringify([{ name: "rigorup", enabled: false, version: "0.14.0" }]),
    JSON.stringify(Array(2).fill({ name: "rigorup", enabled: true, version: "0.14.0" }))]) {
    const result = check(input);
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stderr, /secret-path/);
  }
});
