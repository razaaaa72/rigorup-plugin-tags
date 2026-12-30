import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const serverRoot = fileURLToPath(new URL("..", import.meta.url));
const packageManifest = JSON.parse(readFileSync(join(serverRoot, "package.json"), "utf8"));

test("the plugin package includes every declared runtime dependency", () => {
    for (const [name, expectedVersion] of Object.entries(packageManifest.dependencies)) {
        const packagePath = join(serverRoot, "node_modules", ...name.split("/"), "package.json");
        assert.ok(existsSync(packagePath), `missing bundled runtime dependency ${name}`);
        const bundled = JSON.parse(readFileSync(packagePath, "utf8"));
        if (!expectedVersion.startsWith("^") && !expectedVersion.startsWith("~"))
            assert.equal(bundled.version, expectedVersion, `${name} must match package.json`);
    }
});

test("the plugin bundles a working KaTeX renderer without a runtime npm install", () => {
    const bundlePath = join(serverRoot, "dist", "vendor", "katex.cjs");
    assert.ok(existsSync(bundlePath), "missing bundled KaTeX renderer");
    const katex = createRequire(import.meta.url)(bundlePath);
    assert.equal(katex.version, "0.18.3");
    assert.equal(createRequire(import.meta.url)(join(serverRoot, "dist", "vendor", "katex-frontend.cjs")).version, "0.16.22");
    assert.match(katex.renderToString("\\frac{1}{2}"), /class="katex"/);
});
