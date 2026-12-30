// What the second review of 0.16.0 broke, and the checks it could remove without a test noticing. Everything outside
// this computer is faked.
import assert from "node:assert/strict";
import { copyFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { test } from "node:test";
import { registerPicture } from "../dist/pictures/approval.js";
import { figureProblems } from "../dist/pictures/figures.js";
import { findJob, noteComparison, saveJob } from "../dist/questions/jobs.js";
import { assertReady, questionLedger } from "../dist/questions/ledger.js";
import { mathsProblems } from "../dist/questions/quality.js";
import { startPaperFixture } from "./helpers/paper.js";
import { writePdf } from "./helpers/pdf.js";
import { candidate, compare, COURSE, diagramArt, draw, linkOf, mcq, MICRO, open, photo, recordAll, review, save, sourceWith, startJob, SUB, world } from "./helpers/figures.js";

async function job(categories, plan = {}) {
    const w = world(), { call, client } = await open(w.ctx), source = sourceWith(categories, 10);
    const { code } = await startJob(call, source, { count: 10, easy: 10, medium: 0, hard: 0, images: categories.length, ...plan });
    const rec = await recordAll(call, code, categories), dir = w.ctx.config.stateDir;
    assert.ok(rec.recorded.ok, rec.recorded.text);
    return { ...w, call, client, source, code, dir, ...rec, stored: w.stored, load: () => findJob(dir, code), q: (n, extra) => mcq(n, { reference: source.ref(n), ...extra }),
        report: async () => (await call("quality_report", { job_code: code })).data, record: (args) => call("record_source_figures", { job_code: code, ...args }) };
}
const PAPER = { kind: "open_ended", month: "May/June", year: "2025", paper_number: "Paper 4", paper_code: "0625/42" };
const tree = (extra = {}) => ({ type: "open_ended", title: "Trolley on a ramp", content: "Explain why the trolley speeds up.", points: 1, sub_module_id: SUB, micro_module_id: MICRO,
    rubric: { marking_scheme: [{ description: "The resultant force acts down the ramp", marks: 1 }], rubric_source: "ai_drafted" }, ...extra });
async function paper(item, mode = "exact") {
    const w = world(), { call, client } = await open(w.ctx);
    const fixture = await startPaperFixture(client, COURSE, PAPER, [item], { mode });
    assert.ok(!fixture.error, JSON.stringify(fixture.error));
    return { ...w, call, code: fixture.job, load: () => findJob(w.ctx.config.stateDir, fixture.job) };
}

test("S2: a page the scan cannot read is settled by eye, and does not lock the job", async () => {
    const j = await job(["GRAPH"]), stored = await j.load();
    stored.figure_scan.failed = [2];
    await saveJob(j.dir, stored);
    const before = await j.record({});
    assert.equal(before.data.inventory_status, "INCOMPLETE");
    assert.match(before.text, /page 2 could not be scanned/);
    assert.equal((await j.record({ pages_without_figures: [2] })).data.inventory_status, "COMPLETE");
    assert.deepEqual((await j.report()).pages_checked_by_eye_only, [2], "and the report says it rests on what was seen");
    await j.call("scan_source_figures", { job_code: j.code });
    assert.deepEqual((await j.load()).figure_scan.failed, [], "a page that failed once is tried again");
});
test("S4: a report or a comparison made during a save does not make that save fail, and is not lost", async () => {
    const j = await job(["GRAPH"]);
    assert.ok((await save(j.call, j.code, [j.q(1, { image_url: linkOf(await draw(j.call, j.code, 1, j.ids)) })])).ok);
    const saving = await j.load();
    await j.report();
    assert.ok((await compare(j.call, j.code, "q1")).ok);
    await saveJob(j.dir, { ...saving, repairs: ["written by the save"] });
    const after = await j.load();
    assert.deepEqual(after.repairs, ["written by the save"]);
    assert.equal((await j.report()).image_coverage[0].approved, 1);
    await Promise.all(["a", "b", "c"].map((id) => noteComparison(j.dir, j.code, { picture_views: { [id]: { image_sha256: id } } })));
    assert.deepEqual(Object.keys((await j.load()).picture_views).filter((k) => k.length === 1).sort(), ["a", "b", "c"]);
});
test("S5: figures a person let go no longer count as too many for the plan", async () => {
    const j = await job(["GRAPH", "GRAPH"]), stored = await j.load(), [one] = stored.figures.items;
    stored.figures.items = Array.from({ length: 12 }, (_, i) => ({ ...one, id: `f1-00000${i.toString(16)}`, question: String(i + 1), waived: null }));
    // Signed as the approval page signs them: a waiver without a person's signature does not count.
    const { sign } = await import("../dist/approval/signing.js");
    for (const f of stored.figures.items.slice(0, 2)) f.waived = { reviewer: "A. Teacher", note: "Not needed.", decision: "waive", human: await sign(j.dir, { v: 1, kind: "figure", job_code: j.code, decision: "approve", snapshot: { figure_id: f.id, crop_sha256: f.crop_sha256, decision: "waive", category: null }, reviewer: { name: "A. Teacher" } }) };
    await saveJob(j.dir, stored);
    const { unresolved } = await j.report();
    assert.ok(!unresolved.some((u) => /questions to cover/.test(u)), unresolved.join("\n"));
    const more = await j.load();
    more.figures.items[0].waived = null;
    await saveJob(j.dir, more);
    assert.ok((await j.report()).unresolved.some((u) => /figures of 11 questions to cover/.test(u)));
});
test("S6: a table in the passage gives the question its tags, and the report agrees", async () => {
    const table = "| Time (s) | Speed |\n| --- | --- |\n| 1 | 2 |";
    const j = await paper({ tree: tree() });
    const r = await j.call("save_question_trees", { course: COURSE, job_code: j.code, paper: PAPER, questions: [{ key: "1", tree: tree(), passage: { content: table } }] });
    assert.ok(r.ok, r.text);
    const kept = (await j.load()).saved["1"], stored = { ...tree(), tags_jsonb: ["table", "tablebasedquestion"] };
    assert.equal(kept.passage_table, true);
    assert.deepEqual(questionLedger(stored, "1", kept).tags, []);
    assert.equal(questionLedger(stored, "1").tags.length, 1, "without a passage table the tags are wrong");
    // Single questions go another way.
    const s = await paper({ question_type: "multiple_choice", points: 1 }), q = mcq(1);
    const single = await s.call("save_questions", { course: COURSE, job_code: s.code, paper: PAPER, source: "pdf_mapping", passages: [{ key: "p1", content: table }],
        questions: [{ ...q, key: "1", passage_key: "p1", syllabus_point: undefined }] });
    assert.ok(single.ok, single.text);
    assert.ok([...s.stored.values()][0].tags_jsonb.includes("tablebasedquestion"));
    assert.equal((await s.load()).saved["1"].passage_table, true);
});
test("S7: a key refused once and then given up does not keep a full job repairing", async () => {
    const j = await job([]);
    assert.equal((await save(j.call, j.code, [j.q(1, { key: "q1-draft", explanation: "Because." })])).ok, false);
    assert.equal((await j.report()).quality_status, "REPAIRING");
    const saved = await save(j.call, j.code, Array.from({ length: 10 }, (_, i) => j.q(i + 1)));
    assert.ok(saved.ok, saved.text);
    await review(j.call, saved);
    assert.notEqual((await j.report()).quality_status, "REPAIRING");
});
test("S8: another PDF under the same name is scanned again and its figures recorded anew", async () => {
    const j = await job(["GRAPH"]), other = sourceWith(["PHOTO", "PHOTO"], 10);
    copyFileSync(other.path, j.source.path);
    for (let from_page = 1; from_page <= other.pages; from_page += 4) await j.call("read_pdf", { path: j.source.path, images: true, from_page });
    const r = await j.record({});
    assert.equal(r.data.inventory_status, "INCOMPLETE");
    assert.equal(r.data.open.length, 2, r.text);
    assert.equal((await j.load()).exam_image_count.needs_review, true);
    assert.equal((await j.load()).replaced_figures.length, 1);
});
test("S9: one figure given to two questions keeps both, and a second call cannot drop the first", async () => {
    const j = await job(["GRAPH"]), entry = { region: j.regions[0].id, category: "GRAPH", description: "A line graph of two quantities", assessment_purpose: "Read the figure to answer the question." };
    const lost = await j.record({ figures: [{ ...entry, question: "2" }] });
    assert.equal(lost.ok, false);
    assert.match(lost.text, /recorded for question 1/);
    assert.ok((await j.record({ figures: [{ ...entry, question: "1" }, { ...entry, question: "2" }] })).ok);
    const [f] = (await j.load()).figures.items;
    assert.deepEqual([f.question, f.shared_with], ["1", ["2"]]);
    assert.ok((await j.record({ figures: [{ ...entry, question: "3", corrects_question: true }] })).ok);
    assert.equal((await j.load()).figures.items[0].question, "3");
});
test("S9: a figure recorded again with a corrected box stays one figure, with a crop that opens", async () => {
    const j = await job(["GRAPH"]), { box } = j.regions[0];
    const r = await j.record({ figures: [{ page: 1, box: { ...box, right: box.right + 0.03, bottom: box.bottom + 0.03 }, question: "1", category: "GRAPH", description: "A line graph of two quantities", assessment_purpose: "Read the figure to answer the question." }] });
    assert.ok(r.ok, r.text);
    assert.deepEqual((await j.load()).figures.items.map((f) => f.id), j.ids);
    assert.ok((await j.call("review_source_figure", { job_code: j.code, figure_id: j.ids[0] })).ok);
});
test("S10: a paper question refused for its text counts against its number and stops at the limit", async () => {
    const bad = tree({ content: "Explain why $\\frac{1}{ is not shown." }), j = await paper({ tree: tree() });
    const send = () => j.call("save_question_trees", { course: COURSE, job_code: j.code, paper: PAPER, questions: [{ key: "1", tree: bad }] });
    for (let i = 0; i < 3; i++) assert.equal((await send()).ok, false);
    assert.equal((await j.load()).attempts["1"].count, 3);
    assert.equal((await send()).data?.code, "REPAIR_LIMIT_REACHED");
});
test("a cover's copyright year is not taken for the sitting", async () => {
    const w = world(), { call } = await open(w.ctx);
    const pdf = writePdf("paper.pdf", [["Cambridge IGCSE Physics 0625/42", "(c) UCLES 2024", "The total mark for this paper is 4."], ["1 State one unit of speed. [2]", "2 State one unit of mass. [2]"]]);
    const ms = writePdf("ms.pdf", [["Mark scheme 0625/42", "1 m/s [2]", "2 kg [2]"]]);
    for (const path of [pdf, ms]) await call("read_pdf", { path });
    const r = await call("start_job", { course: COURSE, kind: "paper", paper_pdf: pdf, mark_scheme_pdf: ms, paper: PAPER });
    assert.ok(r.ok, r.text);
});

// ── Checks that could be removed without a test failing ───────────────────────────────────────

test("maths the dashboard's older KaTeX cannot show is refused", () => {
    assert.equal(mathsProblems("Look at $\\underbracket{x}$ here.", "q1").length > 0, true);
    assert.deepEqual(mathsProblems("Look at $\\underline{x}$ here.", "q1"), []);
});
test("a broken table is refused at save", async () => {
    const j = await job([]);
    const r = await save(j.call, j.code, [j.q(1, { content: "Which row is right?\n\n| Time | Speed |\n| --- | --- |\n| 1 | 2 | 3 |" })]);
    assert.equal(r.ok, false);
    assert.equal(j.stored.size, 0);
});
test("a stored question whose maths broke later stops the tests, and wrong tags keep the job from complete", async () => {
    const j = await job([]), saved = await save(j.call, j.code, Array.from({ length: 10 }, (_, i) => j.q(i + 1))), set = await review(j.call, saved);
    const [first] = j.stored.values(), was = first.content;
    first.content = "What is $\\frac{1}{$ here?";
    assert.equal((await j.call("create_tests", { course: COURSE, set_codes: [set] })).ok, false);
    await assert.rejects(async () => assertReady(j.ctx, await j.load(), j.stored), /maths or tables that will not show/);
    first.content = was;
    first.tags_jsonb = [...first.tags_jsonb, "image"];
    const r = await j.report();
    assert.ok(r.unresolved.some((u) => /has the tags image without/.test(u)));
    assert.equal(r.checks.tags.passed, 9);
    assert.notEqual(r.quality_status, "COMPLETED");
});
test("a realistic picture without a subject expert's approval is refused at save", async () => {
    const j = await job(["PHOTO"]), url = "https://sb.example.test/storage/v1/object/public/question-images/u1/x.png";
    const c = await candidate(j.call, j.source, j.code, 1, photo(300));
    const problems = async (expert) => {
        await registerPicture(j.dir, url, { method: "REFERENCE_GUIDED_GENERATION", job: j.code, figures: j.ids, candidate_id: c.data.candidate_id, expert });
        return (await figureProblems(j.dir, await j.load(), mcq(1, { image_url: url }), "q1", { reference: { page: 1, question: "1" } })).map((p) => p.data.code);
    };
    assert.deepEqual(await problems(false), ["EXPERT_REVIEW_REQUIRED"]);
});
test("a drawing brought back by a prepared request for a photograph is refused", async () => {
    const j = await job(["PHOTO"]), image_path = join(dirname(j.source.path), "flat.png");
    writeFileSync(image_path, await diagramArt(3).encode("png"));
    const p = await j.call("prepare_picture_request", { job_id: j.code, question_target: "q1", pdf_source: { path: j.source.path, page: 1, box: j.regions[0].box }, reference_kind: "photograph", brief: "A realistic picture of a comparable object.", strategy: "reference" });
    const r = await j.call("import_prepared_picture", { request_id: p.data.request_id, image_path });
    assert.equal(r.ok, false);
    assert.equal(r.data?.code, "IMAGE_TYPE_MISMATCH", r.text);
});
