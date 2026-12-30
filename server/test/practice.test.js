// A practice run: the course is real, and everything the run writes stays on this computer.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ApiClient } from "../dist/api/client.js";
import { practiceApi } from "../dist/api/practice.js";
import { loadConfig } from "../dist/config.js";
import { build, TRIAL } from "../scripts/trial.js";
import { compare, COURSE, draw, linkOf, mcq, open, recordAll, review, save, sourceWith, startJob, world } from "./helpers/figures.js";

const ENV = { RIGORUP_API_URL: "https://api.example.test", RIGORUP_SUPABASE_URL: "https://sb.example.test", RIGORUP_SUPABASE_ANON_KEY: "anon", RIGORUP_ENV: "production" };
const READS = ["getCourseTree", "getCourseRubric", "findCourses", "getCourseById", "getCourseForTests", "getDiagnosticOrgType"];
/** RigorUp where only the reads of the course work: any other call fails the test. */
function readOnly(ctx) {
    const inner = { ...ctx.api, getCourseById: async (_org, id) => (id === COURSE ? { id, title: "British Edexcel GCSE Physics Foundation", status: "draft" } : null) }, touched = [];
    const real = new Proxy({}, { get: (_t, name) => typeof inner[name] !== "function" ? undefined : (...args) => { if (!READS.includes(name)) touched.push(name); return inner[name](...args); } });
    ctx.config.practice = true;
    ctx.api = practiceApi(real, ctx.config);
    return touched;
}

test("a whole job runs in practice, with pictures, a fix, tests and a restart, and nothing reaches RigorUp", async () => {
    const w = world(), touched = readOnly(w.ctx), { call } = await open(w.ctx), source = sourceWith(["GRAPH"], 20);
    const { code } = await startJob(call, source, { count: 20, easy: 10, medium: 10, hard: 0, images: 1 });
    const { ids } = await recordAll(call, code, ["GRAPH"]);
    await call("record_exam_image_count", { job_code: code, note: "Looked at every page.", pages: Array.from({ length: source.pages }, (_, i) => ({ page: i + 1, questions: i < 1 ? ["1"] : [] })) });
    const drawn = await draw(call, code, 1, [ids[0]]);
    assert.ok(drawn.ok, drawn.text);
    const saved = await save(call, code, Array.from({ length: 20 }, (_, i) => mcq(i + 1, { difficulty: i < 10 ? "easy" : "medium", reference: source.ref(i + 1), ...(i ? {} : { image_url: linkOf(drawn) }) })));
    assert.ok(saved.ok, saved.text);
    assert.match(saved.text, /PRACTICE RUN/);
    const set = await review(call, saved);
    assert.ok((await compare(call, code, "q1")).ok);
    for (const f of (await call("job_status", { job_code: code })).data.questions_flagged_as_alike) await call("resolve_quality_flag", { job_code: code, key: f.split(" ")[0], decision: "distinct", note: "Read both: they test different things." });
    assert.match((await call("create_tests", { course: COURSE, set_codes: [set], publish: true })).text, /nothing is published|Easy/);
    const record = JSON.parse(readFileSync(join(w.ctx.config.stateDir, "practice", "rigorup.json"), "utf8"));
    assert.equal(Object.keys(record.questions).length, 20);
    assert.deepEqual(record.tests.map((t) => [t.description.split(" - ")[0], t.status]), [["Easy", "draft"], ["Medium", "draft"]]);
    // Another chat, another process: the same job goes on, and a repeat saves nothing twice.
    const again = await open(w.ctx);
    const status = await again.call("job_status", { job_code: code });
    assert.equal(status.data.saved_count, 20, status.text);
    const id = Object.keys(record.questions)[3], before = (await w.ctx.api.getQuestion(id)).updated_at;
    const fixed = await again.call("fix_question", { question: id, if_updated_at: before, parts: [{ id, title: "A clearer title" }] });
    assert.ok(fixed.ok, fixed.text);
    assert.equal((await again.call("fix_question", { question: id, if_updated_at: before, parts: [{ id, title: "From an old copy" }] })).ok, false);
    assert.deepEqual(touched, []);
    assert.equal(w.inserts.length + w.uploads.length + w.stored.size, 0);
});

test("every method of the RigorUp client is a named read, is kept local, or is refused in practice", async () => {
    const stateDir = mkdtempSync(join(tmpdir(), "rigorup-practice-")), touched = [];
    const real = new Proxy({}, { get: (_t, name) => () => { touched.push(name); return null; } });
    const api = practiceApi(real, { stateDir, supabaseUrl: "https://sb.example.test" });
    const methods = Object.getOwnPropertyNames(ApiClient.prototype).filter((n) => n !== "constructor");
    for (const name of methods) {
        try { await api[name]("x", [], "y"); } catch { /* bad arguments, or refused */ }
    }
    assert.deepEqual(touched.filter((n) => !READS.includes(n)), []);
    for (const name of ["restWrite", "call", "send", "rest", "somethingNew"]) assert.throws(() => api[name](), /not available in a practice run/);
    await assert.rejects(api.publishTest("a", "b"), /nothing is published/);
    await assert.rejects(api.downloadPicture("https://sb.example.test/storage/v1/object/public/question-images/practice/../../x.png"), /not in the practice record/);
});

test("a profile has its own records, sign-in and approval key, and cannot use the usual ones", () => {
    const usual = loadConfig(ENV), trial = loadConfig({ ...ENV, RIGORUP_PROFILE: "trial", RIGORUP_PRACTICE: "1" });
    assert.equal(usual.account, "production@api.example.test", "the installed plugin's sign-in is still found");
    assert.equal(usual.stateDir, join(homedir(), ".rigorup-mcp"));
    assert.equal(usual.practice, false);
    assert.equal(trial.account, "production@api.example.test#trial");
    assert.equal(trial.stateDir, join(homedir(), ".rigorup-mcp-trial"));
    assert.equal(loadConfig({ ...ENV, RIGORUP_PROFILE: "trial", RIGORUP_STATE_DIR: usual.stateDir }).stateDir, `${usual.stateDir}-trial`, "a folder set for the usual one is not shared");
    assert.throws(() => loadConfig({ ...ENV, RIGORUP_PRACTICE: "1" }), /needs RIGORUP_PROFILE/);
    assert.throws(() => loadConfig({ ...ENV, RIGORUP_PROFILE: "../x" }), /short word/);
    assert.throws(() => loadConfig({ ...ENV, RIGORUP_PROFILE: "trial", RIGORUP_PRACTICE: "yes" }), /must be "1" or "0"/);
});

test("the trial plugin has its own name and server, practises unless told otherwise, and never offers an update", () => {
    const dir = mkdtempSync(join(tmpdir(), "rigorup trial ")), read = (f) => readFileSync(join(dir, "p", f), "utf8");
    assert.deepEqual(build(join(dir, "p")).mode, "practice");
    assert.equal(JSON.parse(read("plugin.json")).name, TRIAL);
    assert.equal(JSON.parse(read(".antigravity-plugin/plugin.json")).name, TRIAL);
    const env = JSON.parse(read("mcp_config.json")).mcpServers.questions.env;
    assert.deepEqual([env.RIGORUP_PROFILE, env.RIGORUP_PRACTICE, env.RIGORUP_UPDATE_REPO], ["trial", "1", undefined]);
    for (const f of ["rules/rigorup.md", "server/dist/routing.js"]) { assert.match(read(f), /rigorup-trial_questions/); assert.doesNotMatch(read(f), /\brigorup_questions\b/); }
    assert.throws(() => build(join(dir, "p")), /not empty/);
    build(join(dir, "live"), { live: true });
    const live = JSON.parse(readFileSync(join(dir, "live", "mcp_config.json"), "utf8")).mcpServers.questions.env;
    assert.deepEqual([live.RIGORUP_PROFILE, live.RIGORUP_PRACTICE], ["trial-live", "0"], "practice records never reach a live trial");
});
