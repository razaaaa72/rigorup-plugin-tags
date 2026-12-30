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

// ── Pictures ──────────────────────────────────────────────────────────────────────────────────

for (const [n, category] of [[1, "PHOTO"], [2, "PHOTOMICROGRAPH"], [3, "ELECTRON_MICROGRAPH"]])
    test(`${n}: a ${category} cannot be answered with a drawing, whatever way the drawing arrives`, async () => {
        const j = await job([category]);
        mismatch(await draw(j.call, j.code, 1, j.ids), category);
        // Found from the crop when figure_ids is left out.
        mismatch(await draw(j.call, j.code, 1, null, { reference_kind: "scientific_diagram", crop_shows: "a line diagram", reference_crop: { path: j.source.path, page: 1, box: j.regions[0].box } }), category);
        // Drawn as if it were an original diagram, then used on the question that mirrors the photographed one.
        const link = linkOf(await draw(j.call, j.code, 1, null));
        assert.ok(link);
        mismatch(await save(j.call, j.code, [j.q(1, { image_url: link })]), category);
        mismatch(await save(j.call, j.code, [j.q(1, { image_url: link, source_figure: j.ids[0] })]), category);
        // Drawn without naming any job.
        const loose = linkOf(await j.call("draw_picture", { layout: "single", panels: [{ kind: "diagram", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><circle cx="150" cy="120" r="80" fill="none" stroke="black" stroke-width="4"/><text x="250" y="60" font-size="20">A</text></svg>' }] }));
        mismatch(await save(j.call, j.code, [j.q(1, { image_url: loose })]), category);
        // Saved as an image file and brought in as a "candidate".
        mismatch(await candidate(j.call, j.source, j.code, 1, diagramArt(2)), category, "IMPORTED_DRAWING");
        assert.equal(j.stored.size, 0);
    });

test("a photograph recorded as a drawing, or as not needed, waits for a person instead of being believed", async () => {
    const j = await job(["PHOTO"], { change: (f) => ({ ...f, category: "SIMPLE_SCIENTIFIC_DIAGRAM", description: "A simple line drawing of a cell" }) });
    assert.equal(j.recorded.data.recorded[0].status, "NEEDS_REVIEW");
    assert.equal((await draw(j.call, j.code, 1, j.ids)).data.code, "IMAGE_TYPE_MISMATCH");
    const out = await j.call("record_source_figures", { job_code: j.code, not_figures: [{ region: j.regions[0].id, reason: "decoration" }] });
    assert.equal(out.data.code, "SOURCE_FIGURE_REVIEW_REQUIRED");
    const w = await job(["PHOTO"], { change: (f) => ({ ...f, essential: false }) });
    assert.equal(w.recorded.data.recorded[0].status, "NEEDS_REVIEW");
});

test("4: a detailed illustration drawn without its labels and structures is refused", async () => {
    const labels = ["nucleus", "ribosome", "membrane", "vacuole", "cytoplasm"];
    const j = await job(["DETAILED_SCIENTIFIC_ILLUSTRATION"], { change: (f) => ({ ...f, labels }) });
    const r = await draw(j.call, j.code, 1, j.ids);
    assert.equal(r.data.code, "IMAGE_TOO_SIMPLE", r.text);
    assert.match(r.text, /1 of 5 labels/);
    // Drawn without naming the figure and claimed afterwards: its detail was never checked.
    const link = linkOf(await draw(j.call, j.code, 1, null));
    assert.equal((await save(j.call, j.code, [j.q(1, { image_url: link, source_figure: j.ids[0] })])).data.code, "SOURCE_FIGURE_MISMATCH");
});

test("5, 6: ten questions with a spare graph and no photograph make no test", async () => {
    const j = await job(["GRAPH", "PHOTO"]);
    const a = linkOf(await draw(j.call, j.code, 1, [j.ids[0]])), b = linkOf(await draw(j.call, j.code, 5, null));
    const rows = Array.from({ length: 10 }, (_, i) => j.q(i + 1, i === 0 ? { image_url: a } : i === 4 ? { image_url: b } : {}));
    // All ten at once would leave no question for the photograph.
    const all = await save(j.call, j.code, rows);
    assert.equal(all.data.code, "SOURCE_FIGURES_WOULD_BE_DROPPED", all.text);
    // Forced into the store as an older client would have left it: the test is still refused.
    const saved = await save(j.call, j.code, rows.slice(0, 9));
    assert.ok(saved.ok, saved.text);
    const set = await review(j.call, saved);
    const made = await j.call("create_tests", { course: COURSE, set_codes: [set] });
    assert.equal(made.ok, false);
    assert.equal(j.inserts.length, 0);
    const status = await j.call("job_status", { job_code: j.code });
    assert.ok(status.data.missing_operations.includes("resolve_source_pictures"));
    assert.equal(status.data.quality_status, "PENDING_IMAGE_GENERATION");
    assert.notEqual(status.data.status, "COMPLETED");
});

test("7, 10: a picture made for one figure is refused on a question that mirrors another", async () => {
    const j = await job(["GRAPH", "GRAPH"]);
    const link = linkOf(await draw(j.call, j.code, 1, [j.ids[0]]));
    const r = await save(j.call, j.code, [j.q(2, { image_url: link })]);
    assert.equal(r.data.code, "SOURCE_FIGURE_MISMATCH", r.text);
    const none = await save(j.call, j.code, [j.q(1, { image_url: link, source_figure: "f9-ffffff" })]);
    assert.equal(none.data.code, "UNKNOWN_SOURCE_FIGURE");
});

test("8, 9: an unapproved picture has no link, and one changed after approval is refused at save", async () => {
    const j = await job(["PHOTO"]);
    const plain = await candidate(j.call, j.source, j.code, 1, photo(300));
    assert.ok(plain.ok, plain.text);
    assert.equal((await j.call("upload_picture_candidate", { candidate_id: plain.data.candidate_id, sha256: plain.data.sha256, confirmed_upload: true })).ok, false);
    const q = { ...j.q(1), content: `The picture is computer-generated. ${j.q(1).content}` }, c = await candidate(j.call, j.source, j.code, 1, photo(301), { question: q });
    assert.ok(c.url, c.text);
    writeFileSync(join(j.ctx.config.stateDir, "image-candidates", c.candidate_id, "candidate.png"), await photo(302).encode("png"));
    assert.equal((await save(j.call, j.code, [{ ...q, image_url: c.url }])).ok, false);
    assert.equal(j.stored.size, 0);
});

test("11: on a paper, a picture belongs to its figure's part", async () => {
    const j = await job(["GRAPH"]);
    const made = await findJob(j.ctx.config.stateDir, j.code);
    const paper = { ...made, kind: "paper", mode: "adapted", paper_pdf: made.exam_image_count.pdf };
    paper.figures.items[0].part = "b.ii";
    const url = "https://sb.example.test/storage/v1/object/public/question-images/u1/part.png";
    await registerPicture(j.ctx.config.stateDir, url, { method: "DRAW_PICTURE", job: j.code, figures: [j.ids[0]] });
    const tree = (label, sub) => ({ content: "x", parts: [{ part_label: label, content: "y", parts: [{ part_label: sub, content: "z", image_url: url }] }] });
    assert.deepEqual(await figureProblems(j.ctx.config.stateDir, paper, tree("b", "ii"), "Question 1", { number: "1" }), []);
    assert.equal((await figureProblems(j.ctx.config.stateDir, paper, tree("a", "ii"), "Question 1", { number: "1" }))[0].data.code, "WRONG_PART_ATTACHMENT");
});

