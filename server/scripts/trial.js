#!/usr/bin/env node
/**
 * A trial of this version beside the installed one (Mac and Windows). The trial is a plugin of its own, "rigorup-trial",
 * with its own MCP server name, sign-in, records and approval key; the installed plugin is switched off for the trial and
 * on again after it, and is never replaced. In practice mode, the default, nothing is written to RigorUp.
 *
 *   node server/scripts/trial.js build <folder>          make the trial plugin in a new folder, install nothing
 *   node server/scripts/trial.js backup                  copy the installed plugin and its records
 *   node server/scripts/trial.js start [--live]          backup, build, install the trial, switch the usual plugin off
 *   node server/scripts/trial.js stop                    remove the trial, switch the usual plugin on (records are kept)
 *   node server/scripts/trial.js status                  what is installed and switched on
 *
 * --live saves drafts to the real RigorUp. Close Antigravity before start and stop.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const TRIAL = "rigorup-trial";
const NAMES = [/\brigorup_questions\b/g, `${TRIAL}_questions`];
const SKIP = new Set([".git", ".github", "install-source.json", "update.sh", "update.ps1", "update.cmd"]);
const plugins = () => join(homedir(), ".gemini", "config", "plugins");
class Stop extends Error {}
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const put = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

/** Makes the trial plugin from this copy. The target must be new or empty. */
export function build(target, { live = false, from = ROOT } = {}) {
    const to = resolve(target);
    if (existsSync(to) && readdirSync(to).length) throw new Stop(`${to} is not empty. Name a new folder.`);
    if (!relative(from, to).startsWith("..") && relative(from, to) !== to) throw new Stop("Name a folder outside this one.");
    mkdirSync(to, { recursive: true });
    cpSync(from, to, { recursive: true, verbatimSymlinks: true, filter: (path) => !SKIP.has(relative(from, path).split(sep)[0]) });
    for (const file of ["plugin.json", ".antigravity-plugin/plugin.json"]) {
        const path = join(to, file);
        if (existsSync(path)) put(path, { ...json(path), name: TRIAL, ...(json(path).displayName ? { displayName: "Rigorup trial" } : {}) });
    }
    rmSync(join(to, ".claude-plugin"), { recursive: true, force: true });
    const mcp = json(join(to, "mcp_config.json")), env = mcp.mcpServers.questions.env;
    delete env.RIGORUP_UPDATE_REPO; // a trial never says that an update is out
    delete env.RIGORUP_STATE_DIR;
    Object.assign(env, { RIGORUP_PROFILE: live ? "trial-live" : "trial", RIGORUP_PRACTICE: live ? "0" : "1" });
    put(join(to, "mcp_config.json"), mcp);
    // The rule, the hook and the skills name the server of this plugin, not the usual one's.
    for (const file of ["server/dist/routing.js", "rules/rigorup.md"]) {
        const path = join(to, file), text = readFileSync(path, "utf8");
        writeFileSync(path, text.replace(...NAMES));
    }
    return { folder: to, version: json(join(to, "plugin.json")).version, mode: live ? "live" : "practice" };
}
/** Copies the installed plugin and its records to a dated folder. Sign-ins stay in the computer's password store. */
export function backup() {
    const to = join(homedir(), ".rigorup-backups", new Date().toISOString().replace(/[:.]/g, "-")), copied = [];
    for (const [name, path] of [["plugin-rigorup", join(plugins(), "rigorup")], ["records", join(homedir(), ".rigorup-mcp")]]) {
        if (!existsSync(path)) continue;
        mkdirSync(to, { recursive: true, mode: 0o700 });
        cpSync(path, join(to, name), { recursive: true, verbatimSymlinks: true, preserveTimestamps: true });
        copied.push(name);
    }
    return { folder: copied.length ? to : null, copied };
}
function agy(...args) {
    const windows = process.platform === "win32";
    // On Windows agy may be a .cmd file, which only the shell can start; every argument here is quoted for it.
    const r = windows ? spawnSync(`agy ${args.map((a) => `"${a}"`).join(" ")}`, { encoding: "utf8", shell: true, timeout: 120000 }) : spawnSync("agy", args, { encoding: "utf8", timeout: 120000 });
    if (r.error || r.status !== 0) throw new Stop(`agy ${args.slice(0, 2).join(" ")} failed: ${(r.stderr || r.stdout || r.error?.message || "").trim().slice(0, 400)}`);
    return r.stdout;
}
const installed = () => { const list = JSON.parse(agy("plugin", "list", "--json").trim() || "[]"); return Array.isArray(list) ? list : list.plugins ?? []; };
const isOn = (p) => Boolean(p) && p.enabled !== false && p.status !== "disabled";
/** Whether the usual plugin was on before the trial. */
const before = () => join(homedir(), ".rigorup-backups", "before-trial.json");
const find = (name) => installed().find((p) => p.name === name) ?? null;
function assertClosed() {
    if (process.env.RIGORUP_TRIAL_ASSUME_CLOSED === "1") return; // the validation script works in a throwaway home
    const open = process.platform === "win32"
        ? /Antigravity\.exe/i.test(spawnSync("tasklist", ["/FI", "IMAGENAME eq Antigravity.exe"], { encoding: "utf8" }).stdout ?? "")
        : spawnSync("pgrep", ["-x", "Antigravity"]).status === 0;
    if (open) throw new Stop("Antigravity is open. Quit it completely, then run this again.");
}
export function status() {
    const show = (name) => { const p = find(name); if (!p) return "not installed"; const version = existsSync(join(plugins(), name, "plugin.json")) ? json(join(plugins(), name, "plugin.json")).version : "?"; return `${version}, ${isOn(p) ? "on" : "off"}`; };
    const mcp = join(plugins(), TRIAL, "mcp_config.json");
    return { rigorup: show("rigorup"), [TRIAL]: show(TRIAL), mode: existsSync(mcp) ? (json(mcp).mcpServers.questions.env.RIGORUP_PRACTICE === "1" ? "practice" : "live") : null };
}
export function start({ live = false } = {}) {
    assertClosed();
    if (find(TRIAL)) throw new Stop("The trial is already installed. Run stop first.");
    const saved = backup(), stage = mkdtempSync(join(tmpdir(), "rigorup-trial-"));
    try {
        const made = build(join(stage, TRIAL), { live });
        mkdirSync(dirname(before()), { recursive: true, mode: 0o700 });
        const on = isOn(find("rigorup"));
        put(before(), { on });
        // The usual plugin goes off first, so the two are never on together.
        if (on) agy("plugin", "disable", "rigorup");
        try { agy("plugin", "install", made.folder); }
        catch (error) {
            try { if (on) agy("plugin", "enable", "rigorup"); }
            catch (second) { throw new Stop(`${error.message}\n${second.message}\nThe usual plugin is still off. Run: agy plugin enable rigorup`); }
            throw error;
        }
    }
    finally { try { rmSync(stage, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* a temporary folder */ } }
    return { backup: saved.folder, ...status() };
}
export function stop() {
    assertClosed();
    if (find(TRIAL)) {
        if (isOn(find(TRIAL))) agy("plugin", "disable", TRIAL);
        try { agy("plugin", "uninstall", TRIAL); }
        catch (error) { throw new Stop(`${error.message}\nThe trial is off but still installed, and the usual plugin was not switched on. Run stop again, or: agy plugin uninstall ${TRIAL}, then agy plugin enable rigorup`); }
    }
    const usual = find("rigorup");
    if (usual && !isOn(usual) && (existsSync(before()) ? json(before()).on : true)) agy("plugin", "enable", "rigorup");
    return { ...status(), trial_records: ["trial", "trial-live"].map((p) => join(homedir(), `.rigorup-mcp-${p}`)).filter(existsSync) };
}
// The same file may be named through a link or, on Windows, a short name.
if (process.argv[1] && realpathSync.native(process.argv[1]) === realpathSync.native(fileURLToPath(import.meta.url))) {
    const [command, ...rest] = process.argv.slice(2), live = rest.includes("--live"), folder = rest.find((a) => !a.startsWith("--"));
    const work = { build: () => { if (!folder) throw new Stop("Name the new folder: trial.js build <folder>"); return build(folder, { live }); }, backup, start: () => start({ live }), stop, status }[command];
    try {
        if (!work) throw new Stop("Usage: node server/scripts/trial.js build <folder> | backup | start [--live] | stop | status");
        console.log(JSON.stringify(work(), null, 2));
    }
    catch (error) { console.error(error instanceof Stop ? error.message : error); process.exit(1); }
}
