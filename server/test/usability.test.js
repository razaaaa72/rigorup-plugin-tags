// 0.16.0 trial findings: course choice in the browser, bold text, computer-generated micrographs, no reopened page.
import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyReference } from "../dist/pictures/workflow.js";
import { resolveCourse } from "../dist/server.js";
import { findJob } from "../dist/questions/jobs.js";
import { open, recordAll, sourceWith, startJob, world } from "./helpers/figures.js";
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
