import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { copilotEnvironment } from "../copilot-config.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const readJson = (relativePath) => JSON.parse(readFileSync(join(ROOT, relativePath), "utf8"));

test("the shared plugin manifest targets Agent Plugins 1.0", () => {
  const manifest = readJson("plugin.json");
  assert.equal(manifest.$schema, "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json");
  assert.equal(manifest.name, "rigorup");
  assert.equal(manifest.version, "0.11.1");
  assert.equal(manifest.repository, "https://github.com/razaaaa72/rigorup-plugin-tags");
});

test("Antigravity keeps its native manifest while Copilot uses the shared manifest", () => {
  const manifest = readJson(".antigravity-plugin/plugin.json");
  assert.equal(manifest.$schema, "https://antigravity.google/schemas/v1/plugin.json");
  assert.equal(manifest.name, "rigorup");
  assert.equal(manifest.version, "0.11.1");
});

test("the Copilot MCP manifest launches the bundled Rigorup server", () => {
  const manifest = readJson("mcp.json");
  assert.equal(manifest.$schema, "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json");
  assert.deepEqual(Object.keys(manifest.mcpServers), ["questions"]);
  const server = manifest.mcpServers.questions;
  assert.equal(server.type, "stdio");
  assert.equal(server.command, "node");
  assert.deepEqual(server.args, ["${PLUGIN_ROOT}/server/copilot-launcher.js"]);
  assert.equal(existsSync(join(ROOT, "server/copilot-launcher.js")), true);
});

test("the Copilot marketplace exposes this repository's plugin root", () => {
  const marketplace = readJson(".github/plugin/marketplace.json");
  assert.equal(marketplace.name, "rigorup-plugins");
  assert.equal(marketplace.plugins.length, 1);
  const plugin = marketplace.plugins[0];
  assert.equal(plugin.name, "rigorup");
  assert.equal(plugin.version, "0.11.1");
  assert.equal(plugin.source, ".");
});

test("the plugin, MCP server and marketplace use the same release version", () => {
  const plugin = readJson("plugin.json");
  const antigravity = readJson(".antigravity-plugin/plugin.json");
  const server = readJson("server/package.json");
  const lock = readJson("server/package-lock.json");
  const marketplace = readJson(".github/plugin/marketplace.json");
  assert.equal(server.version, plugin.version);
  assert.equal(antigravity.version, plugin.version);
  assert.equal(lock.version, plugin.version);
  assert.equal(lock.packages[""].version, plugin.version);
  assert.equal(marketplace.plugins[0].version, plugin.version);
  assert.match(readFileSync(join(ROOT, "server/dist/server.js"), "utf8"), new RegExp(`VERSION = "${plugin.version}"`));
});

test("the Copilot release keeps the Antigravity MCP config intact", () => {
  const manifest = readJson("mcp_config.json");
  assert.deepEqual(manifest.mcpServers.questions.args, ["${PLUGIN_ROOT}/server/dist/cli.js"]);
  assert.equal(manifest.mcpServers.questions.env.RIGORUP_ENV, "production");
});

test("Copilot reuses the shared Rigorup environment without Antigravity update hints", () => {
  const sharedConfig = readJson("mcp_config.json");
  const env = copilotEnvironment(sharedConfig, "/installed/rigorup", {
    PATH: "/usr/bin",
    RIGORUP_UPDATE_REPO: "inherited-value",
  });
  assert.equal(env.RIGORUP_API_URL, sharedConfig.mcpServers.questions.env.RIGORUP_API_URL);
  assert.equal(env.RIGORUP_ENV, "production");
  assert.equal(typeof env.RIGORUP_SUPABASE_ANON_KEY, "string");
  assert.equal(env.RIGORUP_SUPABASE_ANON_KEY.length > 0, true);
  assert.equal(env.PATH, "/usr/bin");
  assert.equal(Object.hasOwn(env, "RIGORUP_UPDATE_REPO"), false);
});

test("Copilot expands plugin-root references and rejects an invalid shared config", () => {
  const env = copilotEnvironment({ mcpServers: { questions: { env: { STATE_DIR: "${PLUGIN_ROOT}/state" } } } }, "/plugin/root", {});
  assert.equal(env.STATE_DIR, "/plugin/root/state");
  assert.throws(() => copilotEnvironment({}, "/plugin/root", {}), /questions MCP server configuration/);
});

test("Copilot resolves an optional Gemini key from the host environment without overwriting it with blank config", () => {
  const fromPlaceholder = copilotEnvironment({ mcpServers: { questions: { env: { GEMINI_API_KEY: "${GEMINI_API_KEY}" } } } }, "/plugin/root", { GEMINI_API_KEY: "local-test-key" });
  assert.equal(fromPlaceholder.GEMINI_API_KEY, "local-test-key");
  const inherited = copilotEnvironment({ mcpServers: { questions: { env: { GEMINI_API_KEY: "" } } } }, "/plugin/root", { GEMINI_API_KEY: "local-test-key" });
  assert.equal(inherited.GEMINI_API_KEY, "local-test-key");
});

test("the Copilot launcher loads the shared config and starts the bundled CLI", () => {
  const result = spawnSync(process.execPath, [join(ROOT, "server/copilot-launcher.js"), "--help"], {
    encoding: "utf8",
    timeout: 5000,
    env: { ...process.env, RIGORUP_UPDATE_REPO: "inherited-value" },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Usage:/);
  assert.doesNotMatch(result.stdout, /Antigravity/);
});
