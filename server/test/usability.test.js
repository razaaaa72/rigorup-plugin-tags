// 0.16.0 trial findings: course choice in the browser, bold text, computer-generated micrographs, no reopened page.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { classifyReference } from "../dist/pictures/workflow.js";
import { resolveCourse } from "../dist/server.js";
import { itemsOf } from "../dist/approval/queue.js";
import { CATEGORIES } from "../dist/pictures/figures.js";
import { findJob, saveJob } from "../dist/questions/jobs.js";
import { candidate, mcq, open, photo, recordAll, sourceWith, startJob, world } from "./helpers/figures.js";
import { person } from "./helpers/person.js";
import { waiting } from "./helpers/waiting.js";

test("a person picks the course on the approval page, and only that one is confirmed", async () => {
    const { ctx } = world(), human = person(ctx), { call } = await open(ctx);
    const rows = ["66566252-6489-470e-9c7b-274b379c7d6a", "f654cc29-4136-4971-b3e0-0b660fac6fa6"].map((id, i) => ({ id, title: "Biology 9700", qualification: `Q${i}`, status: "published" }));
    ctx.api.findCourses = async () => rows;
    ctx.api.getCourseById = async (_, id) => rows.find((r) => r.id === id) ?? null;
    await assert.rejects(resolveCourse(ctx, "Biology 9700"), /request_human_approval/);
    await call("request_human_approval", {});
    assert.match((await human.decide()).html, /Choose one of the courses/);
    assert.equal((await human.decide({ change: (f) => f.set("c_0", rows[1].id) })).status, 200);
    assert.equal((await call("request_human_approval", {})).data.items[0].course_id, rows[1].id);
    assert.equal(await resolveCourse(ctx, rows[1].id), rows[1].id);
    await assert.rejects(resolveCourse(ctx, rows[0].id), /confirm/i);
});

test("the page shows bold text, says a picture is computer-generated, and does not open again for what was left", async () => {
    const w = await waiting();
    await w.prepare({ ...w.q, content: `${w.q.content} Look at **X**.` });
    await w.call("request_human_approval", { job_code: w.code });
    // Opened but never looked at: a later session opens it again.
    await (await open(w.ctx)).call("request_human_approval", { job_code: w.code });
    assert.equal(w.human.opened.length, 2);
    const page = await w.human.page();
    assert.match(page, /<b>X<\/b>/); assert.doesNotMatch(page, /\*\*X/); assert.match(page, /computer-generated/);
    // A new session, after the first page closed: its own server, the same records.
    const { call } = await open(w.ctx), before = w.human.opened.length;
    const again = await call("request_human_approval", { job_code: w.code });
    assert.equal(again.data.pending, 1); assert.equal(w.human.opened.length, before);
    await call("request_human_approval", { job_code: w.code, reopen: true });
    assert.equal(w.human.opened.length, before + 1);
});

test("a word about microscopes does not make a table a micrograph", () => {
    for (const text of ["Table with columns for light microscope magnification", "Stage micrometer scale above a graticule"])
        assert.notEqual(classifyReference(text).kind, "micrograph");
    for (const text of ["Cells seen under a light microscope", "Electron micrograph of a leaf"]) assert.equal(classifyReference(text).kind, "micrograph");
});

test("a figure whose kind is not settled does not raise the number of picture questions", async () => {
    const { ctx } = world(), { call } = await open(ctx), source = sourceWith(["GRAPH", "GRAPH"], 10);
    const { code } = await startJob(call, source, { count: 10, easy: 10, medium: 0, hard: 0, images: 1 });
    const { recorded } = await recordAll(call, code, ["GRAPH", "UNKNOWN"]);
    assert.ok(recorded.ok, recorded.text);
    assert.equal((await findJob(ctx.config.stateDir, code)).plan.images, 1);
});

test("signed decisions survive a missing or replaced signing key", async () => {
    const w = await waiting(), jobs = () => readFileSync(join(w.dir, "jobs.json"), "utf8");
    await w.call("review_source_figure", { job_code: w.code, figure_id: w.ids[0], decision: "waive", note: "Not needed here." });
    await w.human.approve(w.call);
    const signed = jobs(), mac = JSON.parse(signed).jobs[0].figures.items[0].waived.human.mac;
    w.ctx.approvalKeys.clear();
    await assert.rejects(findJob(w.dir, w.code), /signing key/);
    assert.match((await w.call("record_source_figures", { job_code: w.code, pages_without_figures: [9] })).text, /signing key/);
    assert.equal(jobs(), signed, "nothing was written");
    // Another key: the decision no longer counts, but its record is kept through a save.
    w.ctx.approvalKeys.replace();
    const job = await findJob(w.dir, w.code);
    assert.equal(job.figures.items[0].waived, null);
    await saveJob(w.dir, job);
    assert.ok(jobs().includes(mac));
});

test("the course page lists the current search only, never courses of an earlier one", async () => {
    const { ctx } = world(), { call } = await open(ctx), id = (n) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
    const row = (n, title) => ({ id: id(n), title, status: "published" });
    const found = { Biology: [row(1, "Biology A"), row(2, "Biology B")], Physics: [row(3, "Physics A"), row(4, "Physics B")] };
    ctx.api.findCourses = async (_, q) => found[q];
    ctx.api.getCourseById = async (_, wanted) => Object.values(found).flat().find((r) => r.id === wanted) ?? null;
    const shown = async () => (await itemsOf(ctx.config.stateDir)).find((i) => i.kind === "course").snapshot.courses.map((c) => c.id);
    await call("find_course", { name: "Biology" }); await call("find_course", { name: "Physics" });
    await assert.rejects(resolveCourse(ctx, id(3)), /confirm/);
    assert.deepEqual(await shown(), [id(3), id(4)]);
    // A course of the earlier search, by its id: only that one is asked about.
    await assert.rejects(resolveCourse(ctx, id(1)), /confirm/);
    assert.deepEqual(await shown(), [id(1)]);
});

test("a generated picture of every realistic category is refused until its question says it is computer-generated; an authentic one is not", async () => {
    const { ctx } = world(), { call } = await open(ctx), realistic = CATEGORIES.slice(0, 7);
    const source = sourceWith(realistic.map((c) => /MICROGRAPH/.test(c) ? c : "PHOTO"), 10), { code } = await startJob(call, source, { count: 10, easy: 10, medium: 0, hard: 0, images: 1 });
    const { recorded } = await recordAll(call, code, realistic);
    assert.ok(recorded.ok, recorded.text);
    const real = "The picture shows an object. Which quantity explains it best?";
    for (const [i, category] of realistic.entries()) {
        const prepare = async (made, content) => {
            assert.ok(made.ok, made.text);
            const question = { ...mcq(i + 1), content };
            return call("review_picture_candidate", { candidate_id: made.data.candidate_id, sha256: made.data.sha256, question_key: `q${i + 1}`, assessed_features_preserved: true, labels_correct: true, scale_accurate: true, answer_consistent: true, originality_checked: true,
                question_text: content, expected_answer: question.answer_options[0].text, notes: "Compared.", reviewed_question: question });
        };
        const made = await candidate(call, source, code, i + 1, photo(700 + i));
        assert.match((await prepare(made, real)).text, /computer-generated, so the question must say so/, category);
        assert.equal((await prepare(made, `The picture is computer-generated. ${real}`)).data?.status, "PENDING_HUMAN_APPROVAL", category);
        const authentic = await candidate(call, source, code, i + 1, photo(800 + i), { origin: "authentic", credit: "A. Person", licence: "CC BY 4.0" });
        assert.equal((await prepare(authentic, real)).data?.status, "PENDING_HUMAN_APPROVAL", category);
    }
});
