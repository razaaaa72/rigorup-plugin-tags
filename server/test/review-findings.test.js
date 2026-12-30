// What the first review of 0.16.0 broke, one test each. Everything outside this computer is faked.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { looksPhotographic } from "../dist/pictures/figures.js";
import { pixelEvidence } from "../dist/pdf/figures.js";
import { findJob, saveJob } from "../dist/questions/jobs.js";
import { explanationProblems, mathsProblems } from "../dist/questions/quality.js";
import { repairQuestion } from "../dist/questions/repair.js";
import { checkReference, pdfKey } from "../dist/questions/sources.js";
import { tableProblems } from "../dist/questions/tables.js";
import { explained } from "./helpers/explained.js";
import { candidate, compare, diagramArt, draw, figurePdf, graphArt, linkOf, mcq, open, PASS, photo, recordAll, save, sourceWith, startJob, words, world } from "./helpers/figures.js";

const rest = (from) => ({ lines: Array.from({ length: 11 - from }, (_, i) => `${from + i} ${words(from + i)}. [2]`) });
const pagesOf = (pages) => { const path = figurePdf("exam-questions.pdf", pages); return { path, pages: pages.length }; };
const one = (canvas, place = {}) => pagesOf([{ lines: [`1 ${words(1)}. [2]`], art: [{ canvas, ...place }] }, rest(2)]);
async function job(source, plan = {}) {
    const w = world(), { call } = await open(w.ctx);
    const { code } = await startJob(call, source, { count: 10, easy: 10, medium: 0, hard: 0, images: 0, ...plan });
    const regions = (await call("scan_source_figures", { job_code: code })).data.regions;
    return { ...w, call, code, regions, record: (args) => call("record_source_figures", { job_code: code, ...args }), report: () => call("quality_report", { job_code: code }) };
}
const figure = { question: "1", description: "A photograph of an object", assessment_purpose: "Read the figure to answer." };
/** A photograph out of focus: soft tones everywhere and no fine texture. */
function smoothPhoto() {
    const small = createCanvas(14, 10), big = createCanvas(420, 300), g = big.getContext("2d");
    small.getContext("2d").drawImage(photo(5, { w: 42, h: 30 }), 0, 0, 14, 10);
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.drawImage(small, 0, 0, 420, 300);
    return big;
}

test("R1: photographs of one size and place on every page are not taken for a logo", async () => {
    const j = await job(sourceWith(["PHOTO", "PHOTO", "PHOTO"], 10));
    assert.equal(j.regions.length, 3);
    assert.equal((await j.record({})).data.inventory_status, "INCOMPLETE");
});
test("R1: the report stays open until the source's picture questions are counted", async () => {
    const r = await (await job(one(graphArt(1)))).report();
    assert.ok(r.data.unresolved.some((u) => /not counted page by page/.test(u)), r.text);
});
test("R2: a figure said not to be needed stays owed until a person confirms it", async () => {
    const j = await job(one(photo(1)));
    const r = await j.record({ figures: [{ ...figure, region: j.regions[0].id, category: "PHOTO", essential: false, not_essential_reason: "The text is enough." }] });
    const id = r.data.recorded[0].id;
    assert.equal(r.data.recorded[0].status, "NEEDS_REVIEW");
    assert.equal((await j.report()).data.image_coverage.reduce((n, c) => n + c.pending, 0), 1);
    const settled = await j.call("review_source_figure", { job_code: j.code, figure_id: id, decision: "not_needed", reviewer: "A. Teacher", note: "Decorative photograph.", confirmed_human_decision: true });
    assert.ok(settled.ok, settled.text);
    assert.equal((await j.report()).data.image_coverage.reduce((n, c) => n + c.pending, 0), 1);
    await j.call.human.approve(j.call);
    assert.equal((await j.report()).data.image_coverage.reduce((n, c) => n + c.pending, 0), 0);
});
test("R2: a graph recorded as a table waits for a person", async () => {
    const j = await job(one(graphArt(1)));
    const r = await j.record({ figures: [{ ...figure, description: "A line graph of two quantities", region: j.regions[0].id, category: "TABLE" }] });
    assert.equal(r.data.recorded[0].status, "NEEDS_REVIEW");
});
test("R3: a soft photograph is seen as one, cannot be drawn, and flat art does not stand for it", async () => {
    assert.equal(looksPhotographic(await pixelEvidence(await smoothPhoto().encode("png"))), true);
    for (const art of [graphArt(1), diagramArt(1)]) assert.equal(looksPhotographic(await pixelEvidence(await art.encode("png"))), false);
    const asDiagram = await job(one(smoothPhoto()));
    const r = await asDiagram.record({ figures: [{ ...figure, description: "A simple labelled line drawing", region: asDiagram.regions[0].id, category: "SIMPLE_SCIENTIFIC_DIAGRAM" }] });
    assert.equal((await draw(asDiagram.call, asDiagram.code, 1, [r.data.recorded[0].id])).ok, false);
    const source = one(smoothPhoto()), j = await job(source);
    await j.record({ figures: [{ ...figure, region: j.regions[0].id, category: "PHOTO" }] });
    assert.equal((await candidate(j.call, source, j.code, 1, diagramArt(2), { question: mcq(1) })).url, undefined);
});
test("R4: one box over two photographs, or over half of a pair, does not account for them", async () => {
    const stacked = await job(pagesOf([{ lines: [`1 ${words(1)}. [2]`], art: [{ canvas: photo(1), y: 480, w: 300, h: 200 }, { canvas: photo(2), y: 240, w: 300, h: 200 }] }, rest(2)]));
    const both = await stacked.record({ figures: [{ ...figure, page: 1, box: { left: 0.14, top: 0.18, right: 0.67, bottom: 0.72 }, category: "PHOTO" }] });
    assert.equal(both.ok, false);
    assert.match(both.text, /covers 2 separate figures/);
    const pair = await job(pagesOf([{ lines: [`1 ${words(1)}. [2]`], art: [{ canvas: photo(1), x: 60, y: 400, w: 270, h: 200 }, { canvas: photo(2), x: 338, y: 400, w: 180, h: 200 }] }, rest(2)]));
    const half = await pair.record({ figures: [{ ...figure, page: 1, box: { ...pair.regions[0].box, right: 0.555 }, category: "PHOTO" }] });
    assert.equal(half.data.inventory_status, "INCOMPLETE");
});
test("R5: one drawing cannot stand for the graphs of two questions", async () => {
    const j = await job(sourceWith(["GRAPH", "GRAPH"], 10)), { ids } = await recordAll(j.call, j.code, ["GRAPH", "GRAPH"]);
    const saved = await save(j.call, j.code, [mcq(1, { image_url: linkOf(await draw(j.call, j.code, 1, ids)) })]);
    assert.equal(saved.ok, false);
    assert.match(saved.text, /different questions/);
});
test("R6: a small photograph, or a graph on a question's page, is not left out as decoration on the AI's word", async () => {
    for (const source of [one(photo(1, { w: 300, h: 300 }), { y: 500, w: 115, h: 115 }), one(graphArt(1))]) {
        const j = await job(source);
        const r = await j.record({ not_figures: [{ region: j.regions[0].id, reason: "decoration" }] });
        assert.equal(r.ok, false);
        assert.match(r.text, /SOURCE_FIGURE_REVIEW_REQUIRED/);
    }
});
test("R7: recording a doubtful figure again does not settle it", async () => {
    const j = await job(one(graphArt(1))), entry = { ...figure, description: "Something with lines on it", region: j.regions[0].id };
    for (const category of ["UNKNOWN", "GRAPH"]) assert.equal((await j.record({ figures: [{ ...entry, category }] })).data.recorded[0].status, "NEEDS_REVIEW");
});
test("R8: the next question's text is not taken for the last question running on", async () => {
    const quote = "mol of copper sulfate is dissolved in water by a careful student";
    for (const first of [`5 0.25 ${quote}. [2]`, "5"]) {
        const path = figurePdf("exam-questions.pdf", [{ lines: ["3 Describe how a plant makes food in its green leaves today. [2]", "4 Explain why the trolley speeds up on the ramp today. [2]"] },
            { lines: [first, `0.25 ${quote}. [2]`, "6 State the unit of force used by the student here. [1]"] }]);
        const w = world(), { call } = await open(w.ctx);
        await call("read_pdf", { path, images: false });
        assert.equal((await checkReference(w.ctx.config.stateDir, { pdf: path, page: 2, question: "4", quote }, [pdfKey(path)])).verified, false);
    }
});
test("R9: a job of an earlier release can still prepare a picture", async () => {
    const source = sourceWith(["PHOTO"], 10), j = await job(source), dir = j.ctx.config.stateDir;
    const old = await findJob(dir, j.code);
    old.started_version = "0.15.1"; delete old.figure_scan;
    await saveJob(dir, old);
    const r = await candidate(j.call, source, j.code, 1, photo(300));
    assert.ok(r.ok, r.text);
});
const options = ["a one", "b two", "c three", "d four"], good = explained(options, [0]);
const row = (explanation) => ({ key: "q1", question_type: "multiple_choice", content: "x", answer_options: options.map((text) => ({ text })), correct_answers: [0], explanation });
test("R10: the layout repair keeps a greater-than sign", () => {
    const { question } = repairQuestion(row(good.replace(/Given:\n.*/, "Given:\n> 20 N of force is needed to move the box.").replace("\n\nKey terms:", "\nKey terms:")), "q1");
    assert.match(question.explanation, /Given:\n> 20 N of force/);
});
test("R11: prices in a table and a modulus in a sentence are neither maths nor a broken table", () => {
    const prices = "| Item A | Item B |\n| --- | --- |\n| $5 | $10 |";
    assert.deepEqual([...tableProblems(prices, "q"), ...mathsProblems(prices, "q"), ...tableProblems("|a| = 5 and |b| = 3", "q")], []);
});
test("R12: a key term called Conclusion, or a line that begins with Why, is not an extra section", () => {
    assert.deepEqual(explanationProblems(row(good.replace(/Key terms:\n.*/, "Key terms:\nConclusion: a statement that the evidence of the experiment supports.")), "q1"), []);
    assert.deepEqual(explanationProblems(row(good.replace(/Concept:\n/, "Concept:\nWhy ice floats: ice is less dense than water.\n")), "q1"), []);
});
test("R13: each picture of a question is compared, and one comparison does not undo another", async () => {
    const source = sourceWith(["GRAPH"], 10), j = await job(source), { ids } = await recordAll(j.call, j.code, ["GRAPH"]);
    const [a, b] = [linkOf(await draw(j.call, j.code, 1, ids)), linkOf(await draw(j.call, j.code, 2, ids))];
    assert.ok((await save(j.call, j.code, [mcq(1, { image_url: a, reference: source.ref(1) })])).ok);
    [...j.stored.values()][0].images = [a, b];
    assert.ok((await compare(j.call, j.code, "q1", PASS)).ok);
    assert.equal((await j.report()).data.image_coverage[0].approved, 0, "the second picture was not compared");
    assert.ok((await compare(j.call, j.code, "q1", PASS)).ok);
    assert.equal((await j.report()).data.image_coverage[0].approved, 1, "comparing the second must not undo the first");
});
