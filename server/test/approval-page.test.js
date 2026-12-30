// 0.16.0: the approval page itself: who may sign, what they see, and what becomes of their decisions.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { approvalProblems, listCandidates } from "../dist/pictures/approval.js";
import { CandidateStore } from "../dist/pictures/workflow.js";
import { ask, itemsOf } from "../dist/approval/queue.js";
import { compare, mcq, open, save, sourceWith, startJob, world } from "./helpers/figures.js";
import { memoryKeys, person, TEACHER } from "./helpers/person.js";
import { waiting } from "./helpers/waiting.js";

test("the page needs the person's own password, the right organisation, and its secret token", async () => {
    const w = await waiting();
    await w.prepare();
    await w.call("request_human_approval", { job_code: w.code });
    assert.equal((await w.human.decide({ password: "wrong" })).status, 401);
    assert.equal((await w.human.decide({ change: (f) => f.set("csrf", "x") })).status, 403);
    assert.equal((await w.human.decide({ change: (f) => f.delete("password") })).status, 400);
    assert.equal((await fetch(w.human.opened[0].replace(/[0-9a-f]{8}$/, "00000000"))).status, 404);
    assert.match((await w.human.decide({ expert: false })).html, /qualified in the subject/);
    assert.equal((await itemsOf(w.dir, { status: "pending" })).length, 1);
    const outside = person(w.ctx, { user: { ...TEACHER, organization_id: "org2" } });
    w.ctx.openBrowser(w.human.opened[0]);
    assert.ok(outside);
    assert.match((await w.upload()).text, /No person has approved/);
    // The page and its answers never carry the password, and it is not kept on disk.
    assert.ok(!readFileSync(join(w.dir, "human-approvals.json"), "utf8").includes("right"));
});

test("someone from another organisation, or a student, cannot sign", async () => {
    for (const [who, pattern] of [[{ user: { ...TEACHER, organization_id: "org2" } }, /another organisation/], [{ role: "student" }, /academic team/]]) {
        const w = await waiting(), other = person(w.ctx, who);
        await w.prepare();
        await w.call("request_human_approval", { job_code: w.code });
        assert.match((await other.decide()).html, pattern);
        assert.match((await w.upload()).text, /No person has approved/);
    }
});

test("a question changed while the page was open is not decided by the old page", async () => {
    const w = await waiting();
    await w.prepare();
    await w.call("request_human_approval", { job_code: w.code });
    const changed = { ...w.q, content: `${w.q.content} Choose one.` };
    const out = await w.human.decide({ change: () => { } , pick: () => "approve" }).then(async () => {
        // First decision was for the old text; preparing the new text asks again.
        await w.prepare(changed);
        return w.call("request_human_approval", { job_code: w.code });
    });
    assert.equal(out.data.pending, 1);
    const stale = new URLSearchParams();
    const old = await w.human.decide({ change: (f) => { for (const [k, v] of f) stale.set(k, v); f.set("g_0", "0".repeat(64)); } });
    assert.equal(old.status, 400);
    assert.match(old.html, /changed while this page was open/);
    assert.equal((await itemsOf(w.dir, { status: "pending" })).length, 1);
});

test("a picture a person turns down goes back to be made again, with the reason", async () => {
    const w = await waiting();
    await w.prepare();
    await w.call("request_human_approval", { job_code: w.code });
    assert.match((await w.human.decide({ decision: "reject" })).html, /short note/);
    await w.human.decide({ decision: "reject", note: "The mitochondria have no cristae." });
    assert.match((await w.upload()).text, /No person has approved/);
    const status = await w.call("request_human_approval", { job_code: w.code });
    assert.equal(status.data.status, "DECIDED");
    assert.equal(status.data.items[0].note, "The mitochondria have no cristae.");
    const report = await w.call("quality_report", { job_code: w.code });
    assert.match(report.text, /did not approve candidate .*no cristae/);
    // The same picture with corrected wording waits again: nothing says to make another one.
    await w.prepare({ ...w.q, content: `${w.q.content} Choose one.` });
    assert.doesNotMatch((await w.call("quality_report", { job_code: w.code })).text, /Make another one/);
});

test("one page decides several items at once, and shows the pictures, the question and the answer", async () => {
    const w = await waiting(), q2 = mcq(2);
    await w.prepare(w.q);
    await w.call("review_source_figure", { job_code: w.code, figure_id: w.ids[0], decision: "waive", note: "Only if the picture is refused." });
    await w.call("request_human_approval", { job_code: w.code });
    await w.call("request_human_approval", { job_code: w.code });
    assert.equal(w.human.opened.length, 1, "the browser opens once");
    const html = await w.human.page();
    assert.match(html, /2 decisions wait/);
    assert.ok(html.includes(w.q.content) && html.includes("Correct answer: A"));
    const images = [...html.matchAll(/src="([^"]+)"/g)].map((m) => m[1]), base = new URL(w.human.opened[0]).origin;
    assert.equal(images.length, 3);
    for (const src of images) { const r = await fetch(base + src); assert.equal(r.headers.get("content-type"), "image/png"); assert.equal(r.status, 200); await r.arrayBuffer(); }
    const out = await w.human.decide({ pick: (html) => (html.includes("Finish the job without") ? "later" : "approve") });
    assert.match(out.html, /1 still to decide/);
    assert.ok((await w.upload()).ok);
    assert.equal(w.human.logins.length, 1, "one sign-in for all of them");
    assert.ok(q2);
});

test("text of a question cannot run as code on the page, and its maths is shown", async () => {
    const w = await waiting(), q = { ...w.q, content: 'Computer-generated. Find $\\frac{1}{2}$ <script>alert(1)</script><img src=x onerror=alert(1)>' };
    await w.prepare(q);
    await w.call("request_human_approval", { job_code: w.code });
    const res = await w.human.get(), html = await res.text();
    assert.ok(!html.includes("<script") && !html.includes("<img src=x"));
    assert.match(html, /<mfrac>/);
    assert.match(res.headers.get("content-security-policy"), /default-src 'none'/);
});

test("without a page or a password store the decision stays pending; nothing falls back to the assistant's word", async () => {
    const w = await waiting();
    await w.prepare();
    w.ctx.approvalKeys = { ...memoryKeys(), loadOrCreate: async () => { throw new Error("locked"); } };
    assert.match((await w.call("request_human_approval", {})).text, /password store/);
    delete w.ctx.startApproval;
    assert.match((await w.call("request_human_approval", {})).text, /stay pending/);
    assert.match((await w.upload()).text, /No person has approved/);
    assert.equal((await itemsOf(w.dir, { status: "pending" })).length, 1);
});

test("a picture approved in 0.15 stays on its saved question, and needs a signature anywhere else", async () => {
    const w = await waiting();
    await w.prepare(); await w.human.approve(w.call);
    const image_url = (await w.upload()).data.url, r = w.record();
    const reviewed_choice = r.review.human.payload.snapshot.reviewed_choice;
    writeFileSync(w.file, JSON.stringify({ ...r, review: { sha256: r.sha256, reviewer_type: "subject_expert", question_text: w.q.content, expected_answer: w.q.answer_options[0].text, reviewed_choice } }));
    const question = { ...w.q, id: "x", image_url };
    assert.deepEqual(await approvalProblems(w.dir, question, question), []);
    assert.match((await approvalProblems(w.dir, { ...question, correct_answers: [2] }, question))[0], /correct answer/);
    assert.match((await approvalProblems(w.dir, { ...w.q, image_url }))[0], /no person has signed/);
});

test("a source region is left out only by a signed decision, and tampering brings it back", async () => {
    const w = world(), { call } = await open(w.ctx), source = sourceWith(["PHOTO"], 10);
    const { code } = await startJob(call, source, { count: 10, easy: 10, medium: 0, hard: 0, images: 0 });
    const scan = await call("scan_source_figures", { job_code: code }), region = scan.data.regions[0].id;
    const leave = (extra) => call("record_source_figures", { job_code: code, not_figures: [{ region, reason: "decoration", note: "A cover picture.", ...extra }] });
    assert.equal((await leave({ reviewer: "A. Teacher" })).data.code, "SOURCE_FIGURE_REVIEW_REQUIRED");
    const asked = await leave({ ask_person: true });
    assert.deepEqual(asked.data.waiting_for_a_person, [region]);
    assert.equal(asked.data.inventory_status, "INCOMPLETE");
    await w.human.approve(call);
    const state = async () => (await call("quality_report", { job_code: code })).data;
    assert.equal((await state()).inventory_complete, true);
    assert.equal((await state()).regions_left_out[0].reviewer, TEACHER.email);
    const file = join(w.ctx.config.stateDir, "jobs.json"), all = JSON.parse(readFileSync(file, "utf8"));
    all.jobs[0].figures.excluded[0].human.payload.reviewer.name = "someone";
    writeFileSync(file, JSON.stringify(all));
    assert.equal((await state()).inventory_complete, false);
});

test("a full picture question goes from candidate to verified with one person's signature", async () => {
    const w = await waiting();
    await w.prepare(); await w.human.approve(w.call);
    const image_url = (await w.upload()).data.url;
    assert.ok((await save(w.call, w.code, [{ ...w.q, image_url }])).ok);
    assert.ok((await compare(w.call, w.code, "q1")).ok);
    const report = await w.call("quality_report", { job_code: w.code });
    assert.equal(report.data.image_coverage[0].approved, 1);
    assert.equal((await listCandidates(new CandidateStore(w.dir))).length, 1);
});

test("a question a save would refuse is not put before a person", async () => {
    const w = await waiting();
    const refused = await w.prepare({ ...w.q, content: `${w.q.content} Find $x^{2} when x is 3.` });
    assert.match(refused.text, /Nothing was sent for approval.*not closed/s);
    assert.equal((await itemsOf(w.dir, { status: "pending" })).length, 0);
    assert.ok((await w.prepare({ ...w.q, content: `${w.q.content} The bar is $3.6\\text{ cm}$ long.` })).ok);
});

test("the page of one job never shows or signs what waits for another", async () => {
    const w = await waiting();
    await w.prepare();
    const other = { kind: "exclusion", snapshot: { region: "p9-9", asks: "Leave out the region of another job?" } };
    await ask(w.dir, { ...other, id: "exclusion:jb-aaaaaa:p9-9", job_code: "jb-aaaaaa" });
    // Without a job code the assistant is told which jobs wait, and nothing opens.
    assert.match((await w.call("request_human_approval", {})).text, /jb-aaaaaa/);
    assert.equal(w.human.opened.length, 0);
    await w.call("request_human_approval", { job_code: w.code });
    assert.doesNotMatch(await w.human.page(), /another job/);
    assert.equal((await w.human.decide()).status, 200);
    assert.deepEqual((await itemsOf(w.dir, { status: "pending" })).map((i) => i.job_code), ["jb-aaaaaa"]);
});
