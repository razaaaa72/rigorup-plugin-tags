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

// ── Pictures: providers, uploads and routing ──────────────────────────────────────────────────

test("16, 17: a provider's failure keeps the request and the figure open, and a rate limit asks for a wait", async () => {
    const j = await job(["PHOTO"]);
    const { PictureRequests } = await import("../dist/pictures/requests.js");
    const prepared = await j.call("prepare_picture_request", { job_id: j.code, question_target: "q1", pdf_source: { path: j.source.path, page: 1, box: j.regions[0].box }, reference_kind: "photograph", brief: "A realistic picture of a comparable object.", strategy: "reference" });
    assert.ok(prepared.ok, prepared.text);
    assert.deepEqual(prepared.data.figures, j.ids);
    const requests = new PictureRequests(j.ctx.config.stateDir), id = prepared.data.request_id;
    const { record, dir } = await requests.load(id);
    const at = new Date().toISOString();
    await requests.save(dir, { ...record, status: "failed", failure: { http_status: 429, at } });
    const report = await j.call("quality_report", { job_code: j.code });
    assert.equal(report.data.image_coverage[0].pending, 1);
    assert.match(report.text, /failed \(HTTP 429\)/);
    assert.match((await j.call("retry_picture_request", { request_id: id })).text, /Try again in \d+ seconds/);
    const again = await requests.retry(id, undefined, Date.parse(at) + 61_000);
    assert.equal(again.status, "prepared");
    assert.equal(again.failures.length, 1);
    // Bounded: the same provider is not asked for ever.
    for (let n = 0; n < 2; n++) {
        const now = await requests.load(id);
        await requests.save(now.dir, { ...now.record, status: "failed", failure: { http_status: 503, at } });
        if (n === 0) await requests.retry(id);
    }
    await assert.rejects(() => requests.retry(id), /failed 3 times/);
});

test("18: an interrupted upload is not sent twice", async () => {
    const j = await job(["PHOTO"]), q = { ...j.q(1), content: `The picture is computer-generated. ${j.q(1).content}` }, upload = j.ctx.api.uploadPicture;
    j.ctx.api.uploadPicture = async (png) => { await upload(png); throw new Error("connection lost"); };
    const c = await candidate(j.call, j.source, j.code, 1, photo(600), { question: q });
    assert.equal(c.ok, false);
    j.ctx.api.uploadPicture = upload;
    const r = await j.call("upload_picture_candidate", { candidate_id: c.candidate_id, sha256: c.sha256, confirmed_upload: true });
    assert.match(r.text, /uncertain/);
    assert.equal(j.uploads.length, 1);
    assert.match((await j.call("quality_report", { job_code: j.code })).text, /upload's outcome is unconfirmed/);
});

test("categories route to the methods the specification allows", () => {
    for (const c of ["PHOTO", "REALISTIC_OBJECT", "REALISTIC_APPARATUS", "BIOLOGICAL_SPECIMEN", "PHOTOMICROGRAPH", "ELECTRON_MICROGRAPH", "HISTOLOGY"]) assert.ok(!allowedMethods(c).includes("DRAW_PICTURE"), c);
    for (const c of ["GRAPH", "CIRCUIT_DIAGRAM", "GEOMETRIC_DIAGRAM", "SIMPLE_SCIENTIFIC_DIAGRAM"]) assert.ok(allowedMethods(c).includes("DRAW_PICTURE"), c);
    for (const c of ["MIXED_FIGURE", "OTHER", "UNKNOWN"]) assert.deepEqual(allowedMethods(c), []);
    assert.deepEqual(allowedMethods("TABLE"), ["STRUCTURED_TABLE"]);
});
test("the pixel check tells textured pictures from line art", async () => {
    assert.ok(looksPhotographic(await pixelEvidence(await photo(1).encode("png"))));
    assert.ok(looksPhotographic(await pixelEvidence(await photo(2, { grey: true }).encode("png"))));
    assert.ok(!looksPhotographic(await pixelEvidence(await diagramArt(1).encode("png"))));
});

test("an image file that is not there is named, by every tool that reads one, and the request stays as it was", async () => {
    const j = await job(["PHOTO"]), gone = join(j.ctx.config.stateDir, "not-made.png"), at = { path: j.source.path, page: 1, box: j.regions[0].box };
    const prepared = await j.call("prepare_picture_request", { job_id: j.code, question_target: "q1", pdf_source: at, reference_kind: "photograph", brief: "A realistic picture of the same object.", strategy: "reference" });
    const request_id = prepared.data.request_id;
    await j.call("claim_host_picture_request", { request_id, confirmed_host_processing: true });
    for (const [tool, args] of [["import_prepared_picture", { request_id }], ["import_picture_candidate", { ...at, job_code: j.code, reference_kind: "photograph", visual_brief: "A realistic picture of the same object.", origin: "antigravity" }], ["inspect_picture_reference", {}]]) {
        const r = await j.call(tool, { ...args, image_path: gone });
        assert.equal(r.ok, false);
        assert.match(r.text, /No file at .*not-made\.png/, `${tool}: ${r.text}`);
    }
    assert.match((await j.call("prepare_picture_request", { job_id: "local", question_target: "q1", reference_path: gone, reference_kind: "photograph", brief: "A realistic picture of the same object.", strategy: "reference" })).text, /No file at/);
    writeFileSync(gone, "");
    assert.match((await j.call("import_prepared_picture", { request_id, image_path: gone })).text, /empty/);
    assert.equal((await j.call("picture_request_status", { request_id })).data.status, "host_pending");
});
