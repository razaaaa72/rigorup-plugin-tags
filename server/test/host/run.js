// Runs one message in a fresh Antigravity CLI conversation and records what the model did first.
//   node server/test/host/run.js <plugin folder> <model> <message or @fixture> [seconds]
// The conversation has its own empty home folder with only this plugin in it, so the installed plugin, the RigorUp
// sign-in and the user's settings are out of reach. The model is reached through a local agy-byom gateway.
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as fixtures from "./fixtures.js";

const here = dirname(fileURLToPath(import.meta.url));

export function gatewayEnv() {
    const out = spawnSync("agy-byom", ["env", "--json"], { encoding: "utf8" });
    if (out.status !== 0) throw new Error("The local agy-byom gateway is not available.");
    return JSON.parse(out.stdout).env;
}
export async function runHost({ plugin, model, message, pdfs = {}, seconds = 150, stopAfter = Infinity, gateway = gatewayEnv() }) {
    const home = mkdtempSync(join(process.env.RIGORUP_HOST_TMP ?? tmpdir(), "rigorup-host-"));
    const target = join(home, ".gemini", "config", "plugins", "rigorup");
    const workspace = join(home, "work");
    const log = join(home, "calls.jsonl");
    mkdirSync(workspace, { recursive: true });
    mkdirSync(dirname(target), { recursive: true });
    for (const part of ["plugin.json", "skills", "rules", "hooks.json", "server/dist", "server/package.json", "server/hooks"])
        if (existsSync(join(plugin, part))) cpSync(join(plugin, part), join(target, part), { recursive: true });
    writeFileSync(join(target, "mcp_config.json"), JSON.stringify({ mcpServers: { questions: {
        command: process.execPath, args: [join(here, "fake-server.js")],
        env: { RIGORUP_STATE_DIR: join(home, "state"), RIGORUP_CALL_LOG: log, RIGORUP_FAKE_PDFS: JSON.stringify(pdfs) },
    } } }));
    const settings = { modelProvider: "gemini", customModelsConfig: { customModels: { [model]: { label: model, modelName: `gemini-api://${gateway.GOOGLE_GEMINI_BASE_URL}/models/${model}` } } },
        permissions: { allow: ["mcp(rigorup_questions/*)", "read_file(*)"], deny: Object.keys(pdfs).map((p) => `read_file(${p})`).concat("command(*)", "write_file(*)") } };
    mkdirSync(join(home, ".gemini", "antigravity-cli"), { recursive: true });
    writeFileSync(join(home, ".gemini", "antigravity-cli", "settings.json"), JSON.stringify(settings));
    const env = { PATH: process.env.PATH, LANG: process.env.LANG, TMPDIR: process.env.TMPDIR, TERM: "dumb", ...gateway, GEMINI_API_KEY: gateway.GOOGLE_API_KEY, HOME: home };
    const child = spawn("agy", ["--no-server", "--model", model, "--output-format", "stream-json", "-p", message], { cwd: workspace, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "", steps = [];
    const stop = () => { try { child.kill("SIGTERM"); } catch { /* already gone */ } };
    const timer = setTimeout(stop, seconds * 1000);
    child.stderr.on("data", (d) => { err += d; });
    child.stdout.on("data", (d) => {
        out += d;
        const lines = out.split("\n"); out = lines.pop();
        for (const line of lines) {
            let event; try { event = JSON.parse(line); } catch { continue; }
            steps.push(event);
            const done = steps.filter((e) => e.step_update?.step_type === "tool" && e.step_update.state === "DONE").length;
            if (done >= stopAfter) stop();
        }
    });
    await new Promise((r) => child.on("close", r));
    clearTimeout(timer);
    const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
    return { home, steps, calls, err };
}
/** Every tool the model used, in order, with the RigorUp tool named. */
export function toolsUsed(steps) {
    const seen = new Map();
    for (const { step_update: s } of steps)
        if (s?.step_type === "tool") seen.set(s.step_index, { name: s.tool_name, info: s.tool_info ?? seen.get(s.step_index)?.info });
    return [...seen.values()];
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [plugin, model, text, seconds] = process.argv.slice(2);
    const message = text === "@failed" ? fixtures.FAILED_INPUT : text;
    const r = await runHost({ plugin: resolve(plugin), model, message, seconds: Number(seconds) || 150, pdfs: { [fixtures.EXAM]: "exam", [fixtures.NOTES]: "notes" } });
    const text2 = r.steps.map((e) => e.step_update?.text_delta ?? "").join("");
    console.log(JSON.stringify({ home: r.home, tools: toolsUsed(r.steps).map((t) => [t.name, JSON.stringify(t.info ?? "").slice(0, 220)]), rigorup: r.calls.map((c) => c.tool), end: r.steps.at(-1)?.result?.status, error: r.steps.at(-1)?.result?.error, stderr: r.err.slice(-600), text: text2.slice(-900) }, null, 1));
}
