// What the two reviews of the 0.16.0 additions found, each as it was reproduced.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ask, consume, itemsOf, settle } from "../dist/approval/queue.js";
import { bindApprovalKeys, sign, verified } from "../dist/approval/signing.js";
import { spendPermission } from "../dist/approval/tools.js";
import { createTextbookPrompt } from "../dist/guidance.js";
import { required } from "../dist/pictures/figures.js";
import { findJob, saveJob } from "../dist/questions/jobs.js";
import { comparisonsFor, mathsProblems } from "../dist/questions/quality.js";
import { copiedFrom, printedQuestion } from "../dist/questions/textbook.js";
import { COURSE, MICRO, SUB, mcq, open, review, save, sourceWith, startJob, world } from "./helpers/figures.js";
import { startPaperFixture } from "./helpers/paper.js";
import { memoryKeys } from "./helpers/person.js";

test("a copy of any printed question is a copy, whichever is named; a bare equation is one only with its own values", () => {
    const page = "Solve these linear equations.\n1 5x + 3 = 18\n2 3x - 4 = 11\n3 Two skaters stand still on smooth ice and then push away from one another strongly. Explain why.";
    assert.match(printedQuestion(page, "2", "3x - 4 = 11"), /3x - 4/, "terse items are questions");
    assert.equal(printedQuestion("1 5 10\n2 8 12\n3 9 14", "2", "8 12"), null, "rows of numbers are not");
    assert.match(copiedFrom({ content: "Two skaters stand still on smooth ice and then push away from one another strongly. Explain why." }, "3 Two skaters stand still on smooth ice and then push away from one another strongly. Explain why."), /textbook's own/);
    assert.equal(copiedFrom({ content: "Solve the equation $7x + 2 = 30$." }, "1 Solve the equation 5x + 3 = 18"), null);
    assert.match(copiedFrom({ content: "Solve the equation $5x + 3 = 18$." }, "1 Solve the equation 5x + 3 = 18"), /textbook's own/);
});

test("dates, spans and phrases of prose are not maths; maths and formulas still are", () => {
    for (const t of ["The 1930s saw", "In 1945 a conference was held", "The war (1914-1918).", "the 2008/9 crisis", "the 9/11 attacks", "a 50/50 split", "Read lines 3-5.", "See pages 12-14.", "a Year 11 A level class"])
        assert.deepEqual(mathsProblems(t, "q"), [], t);
    for (const t of ["Work out 3/4 of it", "x + 3 = 5", "It equals 12-14.", "about 25%", "Find 1918-1914.", "$\\mathrm{H_2O}$", "$\\text{1/2}$", "$\\mathrm{x^2/y}$"])
        assert.notDeepEqual(mathsProblems(t, "q"), [], t);
    assert.deepEqual(mathsProblems("$5\\ \\text{km/h}$ and $\\mathrm{m/s}$", "q"), []);
});

test("a textbook figure is owed by its own example or numbered question only", () => {
    const owed = (figure, cited) => required({ textbook: { sections: [] }, saved: { q1: { reference: { page: 5, question: cited } } }, figures: { items: [{ id: "f", page: 5, question: figure, essential: true, category: "PHOTO" }] } }).length;
    // Exercises on neighbouring pages both have a question 1.
    const sections = [{ kind: "chapter", from_page: 1, to_page: 9 }, { kind: "exercises", from_page: 4, to_page: 5 }, { kind: "exercises", from_page: 6, to_page: 6 }];
    const across = (page) => required({ textbook: { sections }, saved: { q1: { reference: { page, question: "1" } } }, figures: { items: [{ id: "f", page: 5, question: "1", essential: true, category: "GRAPH" }] } }).length;
    assert.deepEqual([across(4), across(5), across(6)], [1, 1, 0]);
    assert.deepEqual([owed("Worked example 3", "Example 3"), owed("3", "Example 3"), owed("2.1", "2.4"), owed("2.4", "2.4"), owed("Example 3", "3")], [1, 1, 0, 1, 0]);
});

test("a question changed after it was saved is compared with the later ones too", () => {
    const fp = (content) => ({ content, answer: "a", text: content, point: "p" });
    const saved = { q1: { fp: fp("one") }, q2: { fp: fp("two") } };
    assert.deepEqual(comparisonsFor(saved, "q1"), []);
    saved.q1.changed = true;
    assert.deepEqual(comparisonsFor(saved, "q1").map((c) => c.key), ["q2"]);
});

test("a correction cannot turn a question into another of the job", async () => {
    const w = world(), { call } = await open(w.ctx), source = sourceWith([], 4), { code } = await startJob(call, source, { count: 4, easy: 4, medium: 0, hard: 0, images: 0 });
    const saved = await save(call, code, [1, 2, 3, 4].map((n) => mcq(n, { difficulty: "easy", reference: source.ref(n) })));
    assert.ok(saved.ok, saved.text);
    const [a, , c] = [...w.stored.values()];
    const out = await call("fix_question", { question: a.id, if_updated_at: a.updated_at, tree: { ...structuredClone(a), title: c.title, content: c.content, answer_options: c.answer_options, correct_answers: c.correct_answers, explanation: c.explanation } });
    assert.match(out.text, /Not saved\. q1: the same question as q3/);
});

test("Focused tests a finished job cannot fill are reported, not awaited", async () => {
    const w = world(), { call } = await open(w.ctx), source = sourceWith([], 10), { code } = await startJob(call, source, { count: 10, easy: 10, medium: 0, hard: 0, images: 0 });
    const other = "44444444-4444-4444-8444-444444444444", micro = "66666666-6666-4666-8666-666666666666", tree = await w.ctx.api.getCourseTree();
    const modules = structuredClone(tree.modules);
    modules[0].sub_modules.push({ id: other, title: "Second", micro_modules: [{ id: micro, title: "M" }] });
    w.ctx.api.getCourseTree = async () => ({ ...tree, modules });
    const saved = await save(call, code, Array.from({ length: 10 }, (_, i) => mcq(i + 1, { difficulty: "easy", reference: source.ref(i + 1), ...(i < 5 ? {} : { sub_module_id: other, micro_module_id: micro }) })));
    assert.ok(saved.ok, saved.text);
    await review(call, saved);
    const { data } = await call("job_status", { job_code: code });
    assert.deepEqual(data.quality_operations, []);
    assert.equal(data.focused_tests_unfilled.length, 8);
});

test("the textbook prompt asks for nothing an exam questions PDF needs", () => {
    assert.doesNotMatch(createTextbookPrompt({}), /record_exam_image_count|exam_images/);
});

test("a decision goes to its own job, and is used once", async () => {
    const { ctx } = world(), { stateDir } = ctx.config, snapshot = { question_key: "q1", refused: 3 };
    const a = await ask(stateDir, { id: "retry:jb-a:q1", kind: "retry", job_code: "jb-a", snapshot }), b = await ask(stateDir, { id: "retry:jb-b:q1", kind: "retry", job_code: "jb-b", snapshot });
    assert.notEqual(a.digest, b.digest);
    await settle(stateDir, b.id, b.digest, "approved", {});
    assert.deepEqual((await itemsOf(stateDir)).map((i) => i.status), ["pending", "approved"]);
    assert.deepEqual((await Promise.all([1, 2, 3].map(() => consume(stateDir, b.id, b.digest)))).filter(Boolean).length, 1);
    await writeFile(join(stateDir, "human-approvals.json"), "");
    await assert.rejects(itemsOf(stateDir), /approval record .* is damaged/);
});

test("a paid permission with a limit is not used by a call that names no cost", async () => {
    const { ctx } = world(), { stateDir } = ctx.config, request = { provider: "p", png: Buffer.from("x") };
    bindApprovalKeys(stateDir, memoryKeys());
    await assert.rejects(spendPermission(ctx, { ...request, max_inr: 5 }));
    const [item] = await itemsOf(stateDir), signed = await sign(stateDir, { kind: "paid_image", decision: "approve", snapshot: item.snapshot });
    await settle(stateDir, item.id, item.digest, "approved", { signed });
    await assert.rejects(spendPermission(ctx, request), /needs a person's permission/);
});

test("a password store that cannot be read stops the work and voids no signature", async () => {
    const { ctx } = world(), { stateDir } = ctx.config, keys = memoryKeys();
    bindApprovalKeys(stateDir, keys);
    const signed = await sign(stateDir, { kind: "figure", decision: "approve" });
    bindApprovalKeys(stateDir, { load: async () => { throw new Error("locked"); } });
    await assert.rejects(verified(stateDir, signed), /password store could not be opened/);
    bindApprovalKeys(stateDir, keys);
    assert.ok(await verified(stateDir, signed));
});

test("signing while a save runs makes neither fail", async () => {
    const w = world(), { call } = await open(w.ctx), source = sourceWith([], 4), { code } = await startJob(call, source, { count: 4, easy: 4, medium: 0, hard: 0, images: 0 }), { stateDir } = w.ctx.config;
    const job = await findJob(stateDir, code);
    job.attempts = { q9: { count: 3, total: 3, last: ["q9: x"], seen: [] } };
    await saveJob(stateDir, job);
    assert.ok((await call("resolve_quality_flag", { job_code: code, key: "q9", decision: "retry", note: "It can be written correctly now." })).ok);
    await call("request_human_approval", {});
    const send = w.ctx.api.importQuestions;
    let reached, go;
    const started = new Promise((r) => { reached = r; }), held = new Promise((r) => { go = r; });
    w.ctx.api.importQuestions = async (r) => { reached(); await held; return send(r); };
    const saving = save(call, code, [1, 2].map((n) => mcq(n, { difficulty: "easy", reference: source.ref(n) })));
    await started;
    const signing = w.ctx.human.decide();
    setTimeout(go, 150);
    const [saved, signed] = await Promise.all([saving, signing]);
    assert.ok(saved.ok, saved.text);
    assert.match(signed.html, /q9: approved/);
    const after = await findJob(stateDir, code);
    assert.deepEqual([Object.keys(after.saved), after.attempts.q9], [["q1", "q2"], undefined]);
});

test("a copied question the review doubts enters the test only when a person signed for this version and these remarks", async () => {
    const w = world(), { client, call } = await open(w.ctx), paper = { kind: "open_ended", month: "June", year: 2024, paper_number: "Paper 1", paper_code: "1PH0/1F" };
    const { question_type, key: _k, module_id: _m, ...base } = mcq(1, { difficulty: "easy" });
    const tree = { type: "multiple_choice", ...base, points: 1, sub_module_id: SUB, micro_module_id: MICRO };
    const written = { type: "open_ended", title: "Reason", sub_module_id: SUB, micro_module_id: MICRO, content: "State one reason.", points: 1, rubric: { marking_scheme: [{ description: "One point", marks: 1 }], rubric_source: "ai_drafted" } };
    const fixture = await startPaperFixture(client, COURSE, paper, [{ tree }, { tree: written }], { mode: "exact" });
    assert.ok(fixture.job, JSON.stringify(fixture.error));
    const saved = await call("save_question_trees", { course: COURSE, paper, job_code: fixture.job, questions: [{ key: "1", tree }] });
    assert.ok(saved.ok, saved.text);
    const review_code = /review_code "(rv-[0-9a-f]{6})"/.exec(saved.text)[1], set = /"(qs-[0-9a-f]{6})"/.exec(saved.text)[1];
    const sheet = (await call("review_questions", { review_code })).text, choice = /^([P-Z])\) (?:resultant force|balanced forces) of the/m.exec(sheet)[1];
    const answer = (syllabus) => call("check_review_answers", { review_code, answers: [{ number: 1, choice, syllabus, note: "The course does not teach this." }] });
    const answered = await answer("out");
    assert.ok(answered.ok, answered.text);
    const checked = await call("check_explanations", { review_code, checks: [{ number: 1, explanation: "consistent", reference: "none", same_as: [] }] });
    assert.ok(checked.ok, checked.text);
    const second = await call("save_question_trees", { course: COURSE, paper, job_code: fixture.job, questions: [{ key: "2", tree: written }] });
    assert.ok(second.ok, second.text);
    const rv = /review_code "(rv-[0-9a-f]{6})"/.exec(second.text)[1], part = /^Part (\S+) \[\d+\]/m.exec((await call("review_questions", { review_code: rv })).text)[1];
    const parts = await call("answer_parts", { review_code: rv, answers: [{ number: 1, syllabus: "in", parts: [{ part, answer: "A reason" }] }] });
    assert.ok(parts.ok, parts.text);
    await call("review_questions", { review_code: rv });
    const marked = await call("check_marking", { review_code: rv, checks: [{ number: 1, parts: [{ part, verdict: "agree" }] }] });
    assert.ok(marked.ok, marked.text);
    const make = () => call("create_tests", { course: COURSE, set_codes: [set, /"(qs-[0-9a-f]{6})"/.exec(second.text)[1]] });
    assert.match((await make()).text, /The review doubts a copied question: 1\. .*request_human_approval/s);
    await w.human.approve(call, { decision: "reject", note: "Not in this course." });
    assert.equal((await make()).ok, false, "a No keeps it out");
    await w.human.approve(call);
    const after = await make();
    assert.ok(after.ok, after.text);
    assert.equal(w.inserts.length, 1);
});

test("a repeat named for the first time reopens a settled flag; the same one again does not", async () => {
    const w = world(), { call } = await open(w.ctx), source = sourceWith([], 4), { code } = await startJob(call, source, { count: 4, easy: 4, medium: 0, hard: 0, images: 0 });
    const saved = await save(call, code, [1, 2, 3, 4].map((n) => mcq(n, { difficulty: "easy", reference: source.ref(n) })));
    let review_code;
    await review(call, saved, { checks: (c) => { review_code = c; } });
    await call("review_questions", { review_code, from: 1 });
    const check = async (same_as) => { const r = await call("check_explanations", { review_code, checks: [1, 2, 3, 4].map((number) => ({ number, explanation: "consistent", reference: "similar", same_as: number === 4 ? same_as : [] })) }); assert.ok(r.ok, r.text); return (await findJob(w.ctx.config.stateDir, code)).flags?.q4; };
    assert.equal((await check(["q1"])).decision, undefined);
    assert.ok((await call("resolve_quality_flag", { job_code: code, key: "q4", decision: "distinct", note: "One asks for a force and the other for a speed." })).ok);
    assert.equal((await check(["q1"])).decision, "distinct");
    assert.equal((await check(["q1", "q2"])).decision, undefined);
});

/** Runs trial.js in a throwaway home against a stand-in for agy that keeps its plugins in a file. */
function trialHome(plugins) {
    const home = mkdtempSync(join(tmpdir(), "rigorup-agy-")), state = join(home, "agy.json"), bin = join(home, "agy");
    writeFileSync(state, JSON.stringify({ plugins, fail: [] }));
    writeFileSync(bin, `#!${process.execPath}
const fs = require("node:fs"), path = require("node:path"), f = ${JSON.stringify(state)}, s = JSON.parse(fs.readFileSync(f, "utf8")), [, , , verb, arg] = process.argv;
if (s.fail.includes(verb)) { console.error("locked: " + verb); process.exit(1); }
if (verb === "list") console.log(JSON.stringify(Object.entries(s.plugins).map(([name, enabled]) => ({ name, enabled }))));
if (verb === "install") s.plugins[path.basename(arg)] = true;
if (verb === "enable" || verb === "disable") s.plugins[arg] = verb === "enable";
if (verb === "uninstall") delete s.plugins[arg];
fs.writeFileSync(f, JSON.stringify(s));
`);
    chmodSync(bin, 0o755);
    const run = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/trial.js", import.meta.url)), ...args], { encoding: "utf8", env: { ...process.env, HOME: home, PATH: `${home}:${process.env.PATH}`, RIGORUP_TRIAL_ASSUME_CLOSED: "1" } });
    const read = () => JSON.parse(readFileSync(state, "utf8")).plugins;
    return { run, read, fail: (...fail) => writeFileSync(state, JSON.stringify({ plugins: read(), fail })) };
}
test("the trial never leaves both plugins on, and puts the usual one back as it was", { skip: process.platform === "win32" && "the stand-in for agy is a script file" }, () => {
    for (const on of [true, false]) {
        const t = trialHome({ rigorup: on });
        t.fail("install");
        assert.match(t.run("start").stderr, /locked: install/);
        assert.deepEqual(t.read(), { rigorup: on }, "a failed start changes nothing");
        t.fail();
        assert.equal(t.run("start").status, 0);
        assert.deepEqual(t.read(), { rigorup: false, "rigorup-trial": true });
        t.fail("uninstall");
        assert.match(t.run("stop").stderr, /still installed/);
        assert.deepEqual(t.read(), { rigorup: false, "rigorup-trial": false });
        t.fail();
        assert.equal(t.run("stop").status, 0);
        assert.deepEqual(t.read(), { rigorup: on });
    }
});

test("a textbook's printed heading is told apart from a wide figure", async () => {
    const { pixelEvidence } = await import("../dist/pdf/figures.js"), { createCanvas } = await import("@napi-rs/canvas");
    const look = async (draw) => {
        const c = createCanvas(840, 60), g = c.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, 840, 60); g.fillStyle = "#0a54ab"; g.strokeStyle = "#0a54ab"; g.lineWidth = 2; g.font = "18px sans-serif";
        draw(g);
        return (await pixelEvidence(c.toBuffer("image/png"))).heading;
    };
    assert.equal(await look((g) => { g.fillRect(0, 0, 840, 2); g.fillRect(0, 0, 260, 48); g.fillStyle = "#fff"; g.fillText("ECONOMICS IN PRACTICE", 10, 30); }), true);
    assert.equal(await look((g) => { g.fillRect(0, 30, 840, 2); for (let x = 20; x < 840; x += 80) { g.fillRect(x, 22, 2, 18); g.fillText(String(x / 20), x, 56); } }), false, "a number line is a figure");
});

test("maths outside dollars is quoted, and a 2D image is not maths", () => {
    assert.deepEqual(mathsProblems("The beam makes a 2D image, not a 3D one.", "q1"), []);
    assert.match(mathsProblems("The cell is wide, so the ratio is 40 x 25 here.", "q1")[0], /at "[^"]*40 x 25[^"]*"/);
});
