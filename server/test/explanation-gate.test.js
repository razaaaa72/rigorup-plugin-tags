// 0.16.0: an explanation that fails the required format stops every test, drafts included, for new and older questions.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { COURSE, mcq, open, review, save, sourceWith, startJob, world } from "./helpers/figures.js";

/** Ten easy questions saved, reviewed and complete: ready for the Easy test. */
async function ready() {
    const w = world(), { call } = await open(w.ctx), source = sourceWith([], 10);
    const { code } = await startJob(call, source, { count: 10, easy: 10, medium: 0, hard: 0, images: 0 });
    await call("record_exam_image_count", { job_code: code, pages: [{ page: 1, questions: [] }], note: "Looked at the page: no picture." });
    const saved = await save(call, code, Array.from({ length: 10 }, (_, i) => mcq(i + 1, { reference: source.ref(i + 1) })));
    assert.ok(saved.ok, saved.text);
    const set = await review(call, saved);
    const make = () => call("create_tests", { course: COURSE, set_codes: [set], publish: true });
    const ids = [...w.stored.keys()], job = () => JSON.parse(readFileSync(join(w.ctx.config.stateDir, "jobs.json"), "utf8")).jobs[0];
    return { ...w, call, code, make, ids, job, saved, set };
}
/** Changes a stored question the way an older release left it: the same version check, another explanation. */
const older = (w, id, explanation) => {
    const { getTrees, getQuestion } = w.ctx.api;
    let on = true;
    const change = (q) => (on && q?.id === id ? { ...q, explanation } : q);
    w.ctx.api.getTrees = async (list) => (await getTrees(list)).map(change);
    w.ctx.api.getQuestion = async (q) => change(await getQuestion(q));
    return () => { on = false; };
};
const flat = (text) => text.replace(/\n+/g, " ");

test("no test is made while one explanation fails the format, nothing saved is changed, and the job says which question waits", async () => {
    const w = await ready(), id = w.ids[3], before = structuredClone([...w.stored]);
    older(w, id, "It is A.");
    const refused = await w.make();
    assert.equal(refused.ok, false);
    assert.equal(refused.data.code, "EXPLANATION_FORMAT_FAILED");
    assert.deepEqual(refused.data.questions.map((q) => q.question_id), [id]);
    assert.equal(w.inserts.length, 0, "not even a draft");
    assert.deepEqual([...w.stored], before, "the saved questions are untouched");
    assert.deepEqual(Object.keys(w.job().pending_review), ["q4"]);
    const report = await w.call("quality_report", { job_code: w.code });
    assert.notEqual(report.data.quality_status, "COMPLETED");
    assert.deepEqual(report.data.pending_review.map((p) => p.key), ["q4"]);
});

test("an explanation whose only fault is its layout is put right by the server on request, without a new word", async () => {
    const w = await ready(), id = w.ids[0], good = w.stored.get(id).explanation;
    w.stored.get(id).explanation = flat(good).replace(/ (Key terms:|How to approach:|Given:|To find:)/g, "\n$1").replace(/ (Step 1:|Therefore,)/g, "\n$1");
    const refused = await w.make();
    assert.equal(refused.data.code, "EXPLANATION_FORMAT_FAILED");
    assert.equal(refused.data.questions[0].layout_only, true);
    const fixed = await w.call("fix_question", { question: id, if_updated_at: "2026-12-30T10:00:00Z", repair_layout: true });
    assert.ok(fixed.ok, fixed.text);
    const words = (t) => t.replace(/\s+/g, " ").trim();
    assert.equal(words(w.stored.get(id).explanation), words(good));
    assert.match(fixed.text, /Review again/);
    assert.deepEqual(w.job().pending_review, {}, "corrected, so no longer pending");
    const early = await w.make();
    assert.equal(early.ok, false, "a corrected question is reviewed again first");
    assert.equal(w.inserts.length, 0);
});

test("repair_layout refuses an explanation that lacks content, and a question refused too often waits for a person", async () => {
    const w = await ready(), id = w.ids[1];
    older(w, id, "It is A.");
    const no = await w.call("fix_question", { question: id, if_updated_at: "x", repair_layout: true });
    assert.equal(no.ok, false);
    assert.match(no.text, /Laying it out again is not enough/);
    const send = () => w.call("fix_question", { question: id, if_updated_at: "x", parts: [{ id, explanation: "Because it is A." }] });
    for (let i = 0; i < 3; i++) assert.match((await send()).text, /Fix these first/);
    const stuck = await send();
    assert.equal(stuck.data.code, "REPAIR_LIMIT_REACHED");
    const report = await w.call("quality_report", { job_code: w.code });
    assert.equal(report.data.quality_status, "BLOCKED");
});

test("the tests are made once every explanation is right", async () => {
    const w = await ready();
    const made = await w.make();
    assert.ok(made.ok, made.text);
    assert.equal(w.inserts.length, 1);
    assert.equal(w.job().pending_review, undefined);
});

test("a diagnostic is held to the same rule, and a jobless set of older questions too", async () => {
    const { assertExplanations } = await import("../dist/questions/explanation-gate.js");
    const w = world();
    const good = { id: "a", title: "Good", type: "multiple_choice", ...mcq(1), question_type: undefined };
    await assertExplanations(w.ctx, [good]);
    await assert.rejects(assertExplanations(w.ctx, [good, { ...good, id: "b", title: "Old", explanation: "Step 1: guess" }]), (e) => e.structuredContent.questions[0].question_id === "b");
    // A part of a larger question counts as well.
    await assert.rejects(assertExplanations(w.ctx, [{ id: "c", type: "structured", title: "Parts", parts: [{ ...good, id: "d", part_label: "a", explanation: "" }] }]), /Parts/);
    const server = readFileSync(new URL("../dist/server.js", import.meta.url), "utf8");
    assert.equal(server.split("await assertExplanations(").length - 1, 2, "create_tests and create_diagnostic_test both call it");
});
