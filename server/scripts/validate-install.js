#!/usr/bin/env node
/**
 * Checks this copy of the plugin on the computer it runs on, Windows above all. Everything happens in a throwaway home
 * folder: the installed plugin, its records and its sign-in are not touched, no RigorUp account is used, no picture is
 * sent and nothing is written to RigorUp.
 *
 *   node server/scripts/validate-install.js [--stable <folder of plugin 0.15.0>] [--report <folder>] [--quick] [--without-agy]
 *
 * --quick leaves out the tests that no check below names. --without-agy is for a computer without Antigravity, such as a
 * build server: the checks that install with agy are reported as left out, never as passed.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { availableParallelism, homedir, release, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), ".."), ROOT = resolve(SERVER, "..");
const args = process.argv.slice(2), valueOf = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const windows = process.platform === "win32", version = JSON.parse(readFileSync(join(ROOT, "plugin.json"), "utf8")).version;
const realPlugin = join(homedir(), ".gemini", "config", "plugins", "rigorup");
const base = realpathSync.native(mkdtempSync(join(tmpdir(), "rigorup check "))), home = join(base, "home with spaces é");
mkdirSync(home, { recursive: true });
const env = { ...process.env, HOME: home, USERPROFILE: home, RIGORUP_TRIAL_ASSUME_CLOSED: "1" };
for (const name of ["RIGORUP_STATE_DIR", "RIGORUP_PROFILE", "RIGORUP_PRACTICE", "GEMINI_API_KEY"]) delete env[name];
const results = [];
class Skip extends Error {}
async function check(name, work) {
    const t = Date.now(), r = { name, status: "PASS", detail: "" };
    try { r.detail = (await work()) ?? ""; }
    catch (error) { r.status = error instanceof Skip ? "SKIPPED" : "FAIL"; r.detail = String(error?.message ?? error).slice(0, 1500); }
    r.seconds = Math.round((Date.now() - t) / 100) / 10;
    results.push(r);
    console.log(`${r.status.padEnd(8)}${name} (${r.seconds} s)${r.detail ? `\n        ${r.detail.split("\n").slice(0, 6).join("\n        ")}` : ""}`);
    return r.status === "PASS";
}
const inHome = (path) => { try { path = realpathSync.native(String(path)); } catch { /* not there */ } return String(path).toLowerCase().startsWith(home.toLowerCase()); };
/** The files, sizes and times of the real plugin and its records, to compare at the end. */
function realState() {
    const seen = [realPlugin, join(homedir(), ".rigorup-mcp")].flatMap((dir) => (existsSync(dir) ? readdirSync(dir, { recursive: true }).filter((f) => !/node_modules/.test(f)).sort().map((f) => { const s = statSync(join(dir, f), { throwIfNoEntry: false }); return s?.isFile() ? `${dir}/${f} ${s.size} ${s.mtimeMs}` : ""; }) : [`${dir} absent`]));
    return createHash("sha256").update(seen.join("\n")).digest("hex");
}
const realBefore = realState();
const must = (ok, message) => { if (!ok) throw new Error(message); };
function run(command, list, options = {}) {
    const shell = windows && command === "agy";
    const r = shell ? spawnSync(`agy ${list.map((a) => `"${a}"`).join(" ")}`, { encoding: "utf8", env, shell: true, timeout: 180000, ...options }) : spawnSync(command, list, { encoding: "utf8", env, timeout: 180000, ...options });
    if (r.error) throw r.error;
    return { code: r.status, out: `${r.stdout ?? ""}`, err: `${r.stderr ?? ""}` };
}
const plugins = () => JSON.parse(run("agy", ["plugin", "list", "--json"]).out.trim() || "[]");
const testHome = join(home, ".gemini", "config", "plugins");
/** agy must work inside the throwaway home before anything is installed with it. */
function assertSandboxed() {
    if (args.includes("--without-agy")) throw new Skip("left out with --without-agy");
    // Listing shows only what is there: a marker plugin in the throwaway home proves that agy reads that home.
    const marker = join(testHome, "rigorup-check-marker");
    mkdirSync(marker, { recursive: true });
    writeFileSync(join(marker, "plugin.json"), JSON.stringify({ name: "rigorup-check-marker", version: "1.0.0", description: "Shows which home agy uses" }));
    const listed = plugins();
    rmSync(marker, { recursive: true, force: true });
    if (!listed.some((p) => p.name === "rigorup-check-marker") || listed.some((p) => !inHome(p.path) && p.name !== "rigorup-check-marker")) throw new Skip("agy does not keep to the throwaway home on this computer, so nothing was installed. Check installing by hand with server/scripts/trial.js.");
}
/** Runs test files, each in a process of its own, and gives the counts. */
function tests(files, concurrency) {
    return new Promise((done, fail) => {
        const child = spawn(process.execPath, ["--test", "--test-reporter=tap", `--test-concurrency=${concurrency}`, ...files.map((f) => join("test", f))], { cwd: SERVER, env });
        let out = "";
        child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { out += d; });
        child.on("error", fail);
        child.on("close", (code) => {
            const count = (word) => Number(new RegExp(`^# ${word} (\\d+)`, "m").exec(out)?.[1] ?? NaN), failed = [...out.matchAll(/^\s*not ok \d+ - (.*)$/gm)].map((m) => m[1]);
            if (code !== 0 || !count("pass") || count("fail") !== 0 || count("cancelled") !== 0) return fail(new Error(`${count("pass") || 0} passed, ${count("fail") || "?"} failed:\n${failed.slice(0, 12).join("\n") || out.slice(-800)}`));
            done(`${count("pass")} tests passed${count("skipped") ? `, ${count("skipped")} skipped` : ""}`);
        });
    });
}
/** Starts the plugin as Antigravity does and speaks MCP with it over its standard input and output. */
async function startup(folder) {
    const { Client } = await import("@modelcontextprotocol/sdk/client/index.js"), { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
    const mcp = JSON.parse(readFileSync(join(folder, "mcp_config.json"), "utf8")).mcpServers.questions;
    const settings = { ...mcp.env, RIGORUP_PROFILE: "check", RIGORUP_PRACTICE: "1" };
    delete settings.RIGORUP_UPDATE_REPO;
    const client = new Client({ name: "validate-install", version });
    await client.connect(new StdioClientTransport({ command: mcp.command, args: mcp.args.map((a) => a.replace("${PLUGIN_ROOT}", folder)), env: { ...env, ...settings }, stderr: "pipe" }));
    try {
        const { tools } = await client.listTools(), ready = await client.callTool({ name: "rigorup_readiness", arguments: {} });
        return { info: client.getServerVersion(), tools: tools.map((t) => t.name).sort(), ready: ready.structuredContent ?? {} };
    }
    finally { await client.close(); }
}
const copy = join(base, "plugin copy", "rigorup");
let stable = valueOf("--stable") ? resolve(valueOf("--stable")) : existsSync(join(realPlugin, "plugin.json")) ? realPlugin : null;
const expected = JSON.parse(readFileSync(join(SERVER, "scripts", "expected-tools.json"), "utf8"));

console.log(`RigorUp plugin ${version} on ${process.platform} ${release()} (${process.arch}), Node ${process.version}\nThrowaway home: ${home}\n`);
await check("Node and the programs the plugin needs", () => {
    const [major, minor] = process.versions.node.split(".").map(Number);
    must(major > 22 || (major === 22 && minor >= 13), `Node ${process.version} is too old: 22.13 or later is needed.`);
    if (args.includes("--without-agy")) return `Node ${process.version}; agy left out`;
    const agy = run("agy", ["--version"]);
    must(agy.code === 0, "agy was not found. Install Antigravity's command line tool.");
    return `Node ${process.version}, agy ${agy.out.trim().split("\n")[0]}`;
});
await check("The package is complete, in a folder with spaces", () => {
    cpSync(ROOT, copy, { recursive: true, verbatimSymlinks: true, filter: (p) => !/[\\/]\.git$/.test(p) });
    const r = run(process.execPath, [join(copy, "server", "scripts", "check-runtime.js")]);
    must(r.code === 0, r.err || r.out);
    return r.out.trim();
});
const sandboxed = await check("agy keeps to the throwaway home", assertSandboxed);
const clean = await check("Clean install", () => {
    if (!sandboxed) throw new Skip("needs the check above");
    const r = run("agy", ["plugin", "install", copy]);
    must(r.code === 0, r.err || r.out);
    const p = plugins().find((x) => x.name === "rigorup");
    must(p?.version === version && p.enabled !== false, `installed: ${JSON.stringify({ version: p?.version, enabled: p?.enabled })}`);
    must(inHome(p.path), "installed outside the throwaway home");
    return `rigorup ${p.version}, ${p.mcpServers?.length ?? 0} MCP server, ${p.skills?.length ?? 0} skills`;
});
await check("MCP startup, version and every expected tool", async () => {
    const folder = existsSync(join(testHome, "rigorup", "mcp_config.json")) ? join(testHome, "rigorup") : copy, { info, tools, ready } = await startup(folder);
    must(info.version === version, `the server says ${info.version}`);
    const missing = expected.filter((t) => !tools.includes(t)), extra = tools.filter((t) => !expected.includes(t));
    must(!missing.length && !extra.length, `missing: ${missing.join(", ") || "none"}; not expected: ${extra.join(", ") || "none"}`);
    must(inHome(ready.state_folder ?? "") && ready.practice_run === true, "the server did not use the throwaway home");
    return `${info.name} ${info.version}, ${tools.length} tools, from ${folder}`;
});
await check("Upgrade from 0.15.0, with its records kept", () => {
    if (!clean) throw new Skip("needs the clean install above");
    if (!stable) throw new Skip("no 0.15.0 plugin here: pass --stable <folder>");
    const was = JSON.parse(readFileSync(join(stable, "plugin.json"), "utf8")).version;
    if (was === version) throw new Skip(`the installed plugin is already ${was}: pass --stable <folder of 0.15.0>`);
    const old = join(base, "stable", "rigorup"), records = join(home, ".rigorup-mcp");
    cpSync(stable, old, { recursive: true, verbatimSymlinks: true });
    run("agy", ["plugin", "uninstall", "rigorup"]);
    let r = run("agy", ["plugin", "install", old]);
    must(r.code === 0 && plugins().find((p) => p.name === "rigorup")?.version === was, `could not install ${was}: ${r.err || r.out}`);
    mkdirSync(records, { recursive: true });
    writeFileSync(join(records, "marker.txt"), "kept");
    r = run("agy", ["plugin", "install", copy]);
    must(r.code === 0, r.err || r.out);
    const now = plugins().filter((p) => p.name === "rigorup");
    must(now.length === 1 && now[0].version === version, `after the upgrade: ${now.map((p) => p.version).join(", ")}`);
    must(readFileSync(join(records, "marker.txt"), "utf8") === "kept", "the records were changed");
    return `${was} to ${version}`;
});
await check("Trial beside the installed plugin, backup and rollback", () => {
    if (!clean) throw new Skip("needs the clean install above");
    const trial = (...a) => { const r = run(process.execPath, [join(copy, "server", "scripts", "trial.js"), ...a]); must(r.code === 0, r.err || r.out); return JSON.parse(r.out); };
    const before = plugins().find((p) => p.name === "rigorup")?.version;
    if (!before) run("agy", ["plugin", "install", copy]);
    const on = trial("start"), listed = plugins();
    must(on.mode === "practice" && listed.find((p) => p.name === "rigorup-trial")?.enabled !== false && listed.find((p) => p.name === "rigorup")?.enabled === false, JSON.stringify(on));
    must(existsSync(join(on.backup, "plugin-rigorup", "plugin.json")), "the backup is not complete");
    const off = trial("stop"), after = plugins();
    must(!after.some((p) => p.name === "rigorup-trial") && after.find((p) => p.name === "rigorup")?.enabled !== false, JSON.stringify(off));
    return `trial on, then off; rigorup is ${after.find((p) => p.name === "rigorup").version} and on again`;
});
await check("The computer's password store", async () => {
    const { AsyncEntry } = await import("@napi-rs/keyring"), entry = new AsyncEntry("rigorup-mcp-validation", `check-${process.pid}`), value = `v${Date.now()}`;
    try { await entry.setPassword(value); must(await entry.getPassword() === value, "the saved value did not come back"); }
    finally { await entry.deletePassword().catch(() => { }); }
    return "saved, read and removed a test entry";
});
const present = (list) => list.filter((f) => existsSync(join(SERVER, "test", f)));
const NAMED = [
    ["PDF reading and rendering", ["question-numbering.test.js", "multiscale.test.js"]],
    ["Picture candidates: storage and approval", ["human-approval.test.js", "picture-approval.test.js", "approval-page.test.js"]],
    ["Picture classification", ["picture-enforcement.test.js", "image-workflow.test.js"]],
    ["KaTeX, tables and explanations", ["quality.test.js", "quality-enforcement.test.js", "scope-audit.test.js"]],
    ["Job recovery after an interruption, HTTP 429", ["picture-recovery.test.js", "job-continuity.test.js", "read-retry.test.js"]],
    ["Textbook and practice runs", ["textbook.test.js", "practice.test.js"]],
];
const named = new Set(NAMED.flatMap(([, files]) => files)), others = readdirSync(join(SERVER, "test")).filter((f) => f.endsWith(".test.js") && !named.has(f));
// Every test file runs once, in one of these groups; two groups at a time, so that a small computer is not overloaded.
const groups = [["Every other test of the plugin", others], ...NAMED], each = Math.max(1, Math.floor(availableParallelism() / 3));
console.log("Running the tests; this takes a few minutes on a slow computer…");
const worker = async () => {
    for (let next = groups.shift(); next; next = groups.shift()) {
        const [name, files] = next;
        await check(name, () => {
            if (files === others && args.includes("--quick")) throw new Skip("left out with --quick");
            must(present(files).length === files.length, "a test file is missing from the package");
            return tests(files, each);
        });
    }
};
await Promise.all([worker(), worker()]);
await check("Nothing outside the throwaway home was changed", () => {
    must(realState() === realBefore, "the real plugin or its records changed while this ran. If Antigravity was open and working, close it and run this again");
    if (!existsSync(join(realPlugin, "plugin.json"))) return "no RigorUp plugin is installed here";
    return `the installed plugin is still ${JSON.parse(readFileSync(join(realPlugin, "plugin.json"), "utf8")).version}`;
});
const count = (s) => results.filter((r) => r.status === s).length, verdict = count("FAIL") ? "FAILED" : count("SKIPPED") ? "PASSED WITH CHECKS LEFT OUT" : "PASSED";
const report = { plugin_version: version, platform: process.platform, release: release(), arch: process.arch, node: process.version, at: new Date().toISOString(), verdict, results: results.map((r) => ({ ...r, detail: r.detail.replaceAll(homedir(), "~") })) };
const folder = resolve(valueOf("--report") ?? process.cwd()), file = join(folder, `rigorup-validation-${process.platform}-${report.at.slice(0, 19).replace(/[:T]/g, "-")}.json`);
mkdirSync(folder, { recursive: true });
writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
console.log(`\n${verdict}: ${count("PASS")} passed, ${count("FAIL")} failed, ${count("SKIPPED")} left out.\nReport: ${file}`);
process.exit(count("FAIL") ? 1 : 0);
