// 0.16.0: only a person can approve. What the assistant says, types into a file or sends to a tool approves nothing.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { approvalProblems } from "../dist/pictures/approval.js";
import { signedReview } from "../dist/pictures/workflow.js";
import { save } from "./helpers/figures.js";
import { TEACHER } from "./helpers/person.js";
import { waiting } from "./helpers/waiting.js";

test("nothing the assistant sends approves a picture: old confirmations are only a request", async () => {
    const w = await waiting();
    const r = await w.prepare(w.q, { confirmed_human_review: true, reviewer_type: "subject_expert" });
    assert.equal(r.data.status, "PENDING_HUMAN_APPROVAL");
    assert.equal(r.data.reviewed, false);
    assert.match((await w.upload()).text, /No person has approved/);
    assert.equal(w.uploads.length, 0);
});

test("a person's approval is bound to the picture, source, figure, question, answer, reviewer and time", async () => {
    const w = await waiting();
    await w.prepare();
    await w.human.approve(w.call);
    const { human } = w.record().review, p = human.payload;
    assert.equal(p.snapshot.sha256, w.who.sha256);
    assert.equal(p.snapshot.source_sha256, w.record().source_sha256);
    assert.deepEqual(p.snapshot.figures, w.ids);
    assert.equal(p.snapshot.question_key, "q1");
    assert.equal(p.job_code, w.code);
    assert.equal(p.snapshot.question_text, w.q.content);
    assert.equal(p.snapshot.expected_answer, w.q.answer_options[0].text);
    assert.deepEqual(p.snapshot.reviewed_choice.key, [0]);
    assert.equal(p.reviewer.user_id, TEACHER.id);
    assert.equal(p.reviewer.role, "teacher");
    assert.equal(p.subject_expert, true);
    assert.ok(Date.parse(p.at));
    const url = (await w.upload()).data.url;
    assert.ok((await save(w.call, w.code, [{ ...w.q, image_url: url }])).ok);
    const [id] = w.stored.keys();
    assert.equal((await signedReview(w.dir, w.record())).question_id, id, "tied to the saved question's id");
});

test("changing the question, its options, its answer or its place voids the approval", async () => {
    const w = await waiting();
    await w.prepare(); await w.human.approve(w.call);
    const image_url = (await w.upload()).data.url, at = { key: "q1", job_code: w.code };
    const why = async (change, place = at) => (await approvalProblems(w.dir, { ...w.q, image_url, ...change }, null, place)).join(" ");
    assert.equal(await why({}), "");
    assert.match(await why({ content: "Another question?" }), /question text/);
    assert.match(await why({ correct_answers: [1] }), /correct answer/);
    assert.match(await why({ answer_options: w.q.answer_options.map((o, i) => (i ? o : { text: "other" })) }), /options/);
    assert.match(await why({}, { ...at, key: "q2" }), /approved for question q1/);
    assert.match(await why({}, { ...at, job_code: "jb-000000" }), /approved in job/);
    await save(w.call, w.code, [{ ...w.q, image_url }]);
    assert.match(await why({ id: "99999999-9999-4999-8999-999999999999" }), /another saved question/);
});

test("an approval written or edited in the files is not one", async () => {
    const w = await waiting();
    await w.prepare(); await w.human.approve(w.call);
    const good = w.record(), put = (r) => writeFileSync(w.file, JSON.stringify(r));
    // The way 0.15 kept it: plain words.
    put({ ...good, review: { sha256: good.sha256, confirmed_human_review: true, reviewer_type: "subject_expert", question_text: w.q.content, expected_answer: "x" } });
    assert.match((await w.upload()).text, /No person has approved/);
    for (const change of [(p) => { p.snapshot.expected_answer = "mass of the trolley"; }, (p) => { p.reviewer.name = "head@example.test"; }, (p) => { p.subject_expert = false; }, (p) => { p.at = "2020-01-01T00:00:00Z"; }]) {
        const r = structuredClone(good); change(r.review.human.payload); put(r);
        assert.equal(await signedReview(w.dir, r), null);
    }
    // Another candidate's genuine signature.
    const other = structuredClone(good); other.candidate_id = "11111111-1111-4111-8111-111111111111";
    assert.equal(await signedReview(w.dir, other), null);
    put(good);
    w.ctx.approvalKeys.replace();
    assert.match((await w.upload()).text, /No person has approved/, "a signature of another key does not count");
});

test("a source figure decision written into the job file is dropped", async () => {
    const w = await waiting(), file = join(w.dir, "jobs.json"), all = JSON.parse(readFileSync(file, "utf8"));
    all.jobs[0].figures.items[0].waived = { reviewer: "A. Teacher", note: "Not needed.", decision: "waive", at: "2026-12-30" };
    writeFileSync(file, JSON.stringify(all));
    const report = await w.call("quality_report", { job_code: w.code });
    assert.equal(report.data.image_coverage[0].waived, 0);
    assert.deepEqual(report.data.human_decisions, []);
});

