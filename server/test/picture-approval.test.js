// 0.16.0: the server itself holds every source picture to its own kind, and nothing is called complete before it is.
// Numbers in the names are the regression list of the 0.16.0 specification. Offline: Rigorup and providers are faked.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { candidate, compare, COURSE, diagramArt, draw, linkOf, mcq, open, PASS, photo, recordAll, review, save, sourceWith, startJob, words, world, MICRO, SUB } from "./helpers/figures.js";
import { writePdf } from "./helpers/pdf.js";
import { explained } from "./helpers/explained.js";
import { registerPicture } from "../dist/pictures/approval.js";
import { allowedMethods, figureProblems, looksPhotographic } from "../dist/pictures/figures.js";
import { pixelEvidence } from "../dist/pdf/figures.js";
import { explanationProblems, mathsProblems, reasoningFlags, similarQuestions } from "../dist/questions/quality.js";
import { repairQuestion } from "../dist/questions/repair.js";
import { tableProblems, treeTableProblems } from "../dist/questions/tables.js";
import { generatedTags } from "../dist/questions/tags.js";
import { checkReference, pdfKey, recordRead } from "../dist/questions/sources.js";
import { findJob, saveJob } from "../dist/questions/jobs.js";

const PLAN = { count: 10, easy: 10, medium: 0, hard: 0 };
/** A job of ten questions whose source has one figure per category, all recorded. */
async function job(categories, { change, plan = {} } = {}) {
    const w = world(), { call, client } = await open(w.ctx), source = sourceWith(categories, 10);
    const { code } = await startJob(call, source, { ...PLAN, images: categories.length, ...plan });
    const rec = await recordAll(call, code, categories, change);
    assert.ok(rec.recorded.ok, rec.recorded.text);
    return { ...w, call, client, source, code, ...rec, q: (n, extra) => mcq(n, { reference: source.ref(n), ...extra }) };
}
const mismatch = (r, sourceType, method = "DRAW_PICTURE") => {
    assert.equal(r.ok, false, r.text);
    assert.equal(r.data.code, "IMAGE_TYPE_MISMATCH");
    assert.equal(r.data.sourceType, sourceType);
    assert.equal(r.data.requestedMethod, method);
    assert.deepEqual(r.data.allowedMethods, ["APPROVED_AUTHENTIC_IMAGE", "REFERENCE_GUIDED_GENERATION"]);
    assert.equal(r.data.recoverable, true);
};

// ── Pictures: approval and comparison ─────────────────────────────────────────────────────────

test("12: a link the server did not upload is refused", async () => {
    const j = await job(["GRAPH"]);
    const r = await save(j.call, j.code, [j.q(1, { image_url: "https://sb.example.test/storage/v1/object/public/question-images/u1/elsewhere.png" })]);
    assert.equal(r.ok, false);
    assert.match(r.text, /Unverified image URL/);
});

test("13: a figure two questions share is required once and may serve both", async () => {
    const j = await job(["GRAPH"], { change: (f) => ({ ...f, shared_with: ["2"] }) });
    const link = linkOf(await draw(j.call, j.code, 1, j.ids));
    const r = await save(j.call, j.code, [j.q(1, { image_url: link }), j.q(2, { image_url: link })]);
    assert.ok(r.ok, r.text);
    for (const key of ["q1", "q2"]) assert.ok((await compare(j.call, j.code, key)).ok);
    const report = await j.call("quality_report", { job_code: j.code });
    assert.deepEqual(report.data.image_coverage, [{ category: "GRAPH", required: 1, generated: 1, approved: 1, waived: 0, pending: 0 }]);
});

test("14: an approved realistic picture is accepted, and counts only once compared; a change opens it again", async () => {
    const j = await job(["PHOTOMICROGRAPH"]);
    const q = { ...j.q(1), content: `The picture is computer-generated. ${j.q(1).content}` }, c = await candidate(j.call, j.source, j.code, 1, photo(400, { grey: true }), { question: q });
    assert.ok(c.url, c.text);
    const saved = await save(j.call, j.code, [{ ...q, image_url: c.url }]);
    assert.ok(saved.ok, saved.text);
    const state = async () => (await j.call("quality_report", { job_code: j.code })).data.image_coverage[0];
    assert.equal((await state()).pending, 1);
    // A verdict without having looked, without a note, or that skips a check that always applies, is not recorded.
    assert.equal((await j.call("review_question_picture", { job_code: j.code, key: "q1", checks: PASS, note: "It looks like the source to me." })).ok, false);
    assert.equal((await compare(j.call, j.code, "q1", { ...PASS, scientifically_correct: "not_applicable" })).ok, false);
    assert.ok((await compare(j.call, j.code, "q1", { ...PASS, structures_present: "fail" })).ok);
    assert.equal((await state()).pending, 1);
    assert.ok((await compare(j.call, j.code, "q1")).ok);
    assert.equal((await state()).approved, 1);
    const id = [...j.stored.keys()][0];
    j.stored.get(id).content += " Explain briefly.";
    assert.equal((await state()).approved, 0);
});

test("15: an UNKNOWN figure waits for a person, who settles it; the decision needs a person's signature", async () => {
    const j = await job(["GRAPH"], { change: (f) => ({ ...f, category: "UNKNOWN" }) });
    assert.equal(j.recorded.data.inventory_status, "NEEDS_REVIEW");
    assert.equal((await draw(j.call, j.code, 1, j.ids)).ok, false);
    const decide = (extra) => j.call("review_source_figure", { job_code: j.code, figure_id: j.ids[0], decision: "confirm_category", category: "GRAPH", ...extra });
    assert.equal((await decide({})).ok, false);
    const asked = await decide({ reviewer: "A. Teacher", note: "It is a line graph.", confirmed_human_decision: true });
    assert.equal(asked.data.status, "PENDING_HUMAN_APPROVAL");
    assert.equal((await draw(j.call, j.code, 1, j.ids)).ok, false, "a name typed by the assistant decides nothing");
    await j.call.human.approve(j.call);
    assert.ok((await draw(j.call, j.code, 1, j.ids)).ok);
});

test("an authentic image needs its source and licence", async () => {
    const j = await job(["PHOTO"]);
    assert.match((await candidate(j.call, j.source, j.code, 1, photo(500), { origin: "authentic" })).text, /credit.*licence/);
    const r = await candidate(j.call, j.source, j.code, 1, photo(500), { origin: "authentic", credit: "A. Photographer, university archive", licence: "CC BY 4.0" });
    assert.ok(r.ok, r.text);
    assert.equal(r.data.provenance.authentic.licence, "CC BY 4.0");
});

test("a source crop is refused for a new question", async () => {
    const j = await job(["PHOTO"]);
    const r = await j.call("crop_pdf_picture", { path: j.source.path, page: 1, box: j.regions[0].box, job_code: j.code });
    assert.equal(r.data.code, "SOURCE_COPY_NOT_ALLOWED");
    const link = linkOf(await j.call("crop_pdf_picture", { path: j.source.path, page: 1, box: j.regions[0].box }));
    mismatch(await save(j.call, j.code, [j.q(1, { image_url: link })]), "PHOTO", "SOURCE_CROP");
});

