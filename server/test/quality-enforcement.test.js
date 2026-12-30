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
import { qualityStatus } from "../dist/questions/ledger.js";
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

// ── Explanations, maths, tables ───────────────────────────────────────────────────────────────

const OPTS = ["12 m/s", "4 m/s", "8 m/s", "2 m/s"];
const row = (explanation) => ({ question_type: "multiple_choice", content: "How fast?", answer_options: OPTS.map((text) => ({ text })), correct_answers: [0], explanation });
const good = explained(OPTS);
test("19, 20, 21: a missing, misplaced or extra explanation section is named", () => {
    assert.deepEqual(explanationProblems(row(good), "q"), []);
    assert.match(explanationProblems(row(good.replace(/Given:\n[^\n]*\n\n/, "")), "q").join(), /Given/);
    const [a, b, ...rest] = good.split("\n\n");
    assert.match(explanationProblems(row([b, a, ...rest].join("\n\n")), "q").join(), /order/);
    for (const extra of ["Common mistakes:\nForgetting the unit.", "Why the other options are wrong:\nThey are not right.", "Summary: speed is distance over time."])
        assert.match(explanationProblems(row(good.replace("\n\nStep 1:", `\n\n${extra}\n\nStep 1:`)), "q").join(), /template does not have/, extra);
});
test("22: a calculated answer the steps never reach is flagged, not refused", () => {
    assert.match(reasoningFlags(row(good), "q").join(), /never reach the correct option's value \(12\)/);
    assert.deepEqual(reasoningFlags(row(good.replace("Step 2:", "Step 2: The speed is $\\frac{24}{2} = 12$ m/s.")), "q"), []);
});
test("23, 24, 25: invalid KaTeX is refused; delimiters and percent signs are repaired without touching prose", () => {
    assert.ok(mathsProblems("Find $\\frac{1}{$.", "q").length);
    assert.ok(mathsProblems("Find $\\frac{1}$.", "q").length);
    const fix = (content) => repairQuestion({ content }, "q").question.content;
    assert.equal(fix("The efficiency is \\(20\\%\\)."), "The efficiency is $20\\%$.");
    const percent = fix("The value is $x = 20%$ here.");
    assert.deepEqual(mathsProblems(percent, "q"), []);
    for (const prose of ["On 12/06/2025 the ratio was 3:2, see https://example.test/a_b.", "It costs 20% more."]) assert.equal(fix(prose), prose);
    // A broken fraction has no safe repair: it goes back to the writer as it was.
    assert.equal(fix("Find $\\frac{1}{$."), "Find $\\frac{1}{$.");
});
const TABLE = "| Time (s) | Speed (m/s) |\n| --- | --- |\n| 1 | 2 |";
test("26, 27: table tags are added once, for tables in the stem, an option or a part, never for one in the explanation", () => {
    const tagged = (r) => generatedTags(r, "Motion");
    for (const r of [{ content: TABLE }, { content: "x", answer_options: [{ text: TABLE }] }]) {
        const tags = tagged(r);
        assert.equal(tags.filter((t) => t === "table").length, 1);
        assert.equal(tags.filter((t) => t === "tablebasedquestion").length, 1);
    }
    assert.ok(!tagged({ content: "x", explanation: TABLE }).includes("table"));
});
test("28: a table that would not show is named, in any part", () => {
    assert.deepEqual(tableProblems(TABLE, "q"), []);
    assert.match(tableProblems("| a | b |\n| 1 | 2 |", "q").join(), /no \| --- \| line/);
    assert.match(tableProblems("| a | b |\n| --- | --- |\n| 1 |", "q").join(), /1 cells; the heading row has 2/);
    assert.deepEqual(tableProblems("| $|x|$ | b |\n| --- | --- |\n| 1 | 2 |", "q"), []);
    assert.match(treeTableProblems({ content: "x", parts: [{ part_label: "b", content: "| a |\n| --- |" }] }, "Question 1").join(), /Question 1 part b content: a table has a heading row and no data/);
});
test("auto_repair fixes layout before saving, says so, and keeps the answer", async () => {
    const j = await job(["GRAPH"]), q = j.q(3);
    const broken = { ...q, explanation: q.explanation.replaceAll("\n\n", "\n") };
    assert.equal((await save(j.call, j.code, [broken])).ok, false);
    const r = await save(j.call, j.code, [broken], { auto_repair: true });
    assert.ok(r.ok, r.text);
    assert.match(r.text, /Repaired before saving \(layout only\): q3 explanation layout/);
    const wrong = { ...q, explanation: q.explanation.replace("answer is A.", "answer is B.") };
    assert.equal((await save(j.call, j.code, [wrong], { auto_repair: true })).ok, false, "a disagreement is not a layout fault");
});

// ── Answers, repeats, references, metadata, topics ────────────────────────────────────────────

test("29, 30: a wrong answer, or two right ones, found in the blind review keeps the job from its tests", async () => {
    const j = await job(["GRAPH"]);
    const link = linkOf(await draw(j.call, j.code, 1, j.ids));
    const saved = await save(j.call, j.code, Array.from({ length: 10 }, (_, i) => j.q(i + 1, i ? {} : { image_url: link })));
    assert.ok(saved.ok, saved.text);
    await compare(j.call, j.code, "q1");
    const set = await review(j.call, saved, { wrong: [1] });
    const made = await j.call("create_tests", { course: COURSE, set_codes: [set] });
    assert.equal(made.ok, false);
    assert.match(made.text, /flagged|review/i);
    assert.equal(j.inserts.length, 0);
});
test("31, 32: an exact repeat is refused; a question that may ask the same is flagged until someone decides", async () => {
    const j = await job(["GRAPH"]);
    const again = await save(j.call, j.code, [j.q(3), { ...j.q(3), key: "q4", reference: j.source.ref(4) }]);
    assert.match(again.text, /the same question as q3/);
    const a = j.q(3), b = { ...j.q(4), answer_options: a.answer_options, explanation: a.explanation, content: a.content.replace("explains this", "best accounts for this") + " Choose one." };
    assert.deepEqual(similarQuestions([a, b], (r) => r.key), [{ key: "q4", with: "q3" }]);
    const r = await save(j.call, j.code, [a, b]);
    assert.ok(r.ok, r.text);
    assert.match(r.text, /q4 and q3/);
    const open = async () => (await j.call("job_status", { job_code: j.code })).data.questions_flagged_as_alike;
    assert.deepEqual(await open(), ["q4 and q3"]);
    await j.call("resolve_quality_flag", { job_code: j.code, key: "q4", decision: "distinct", note: "One tests recall, the other application." });
    assert.deepEqual(await open(), []);
});
test("33, 34: a reference counts on the page its question runs over to, and only for that question", async () => {
    const w = world(), pdf = writePdf("runs-over.pdf", [
        ["1 State one unit of speed used in the laboratory. [1]", "2 A lorry travels along a level road at a steady rate. [4]"],
        ["Calculate the distance the lorry covers during the whole journey shown", "3 Define the word acceleration in your own words for a friend. [1]"],
        ["Table of the masses measured for every one of the seven trolleys"],
    ]);
    await recordRead(w.ctx.config.stateDir, pdf, 3, [1, 2, 3].map((number) => ({ number, text: "text" })));
    const check = (page, question, quote) => checkReference(w.ctx.config.stateDir, { pdf, page, question, quote }, [pdfKey(pdf)]);
    const quote = "Calculate the distance the lorry covers during the whole journey shown";
    const ok = await check(2, "2", quote);
    assert.equal(ok.verified, true, JSON.stringify(ok));
    assert.equal(ok.ref.continued_from, 1);
    for (const [page, question, q] of [[2, "1", quote], [2, "3", quote], [2, "2", "Calculate the energy the lorry uses during the whole journey shown"], [3, "2", "Table of the masses measured for every one of the seven trolleys"]])
        assert.notEqual((await check(page, question, q)).verified, true, `${page} ${question}`);
});
test("a question printed in a few words can be quoted whole, and only whole", async () => {
    const w = world(), pdf = writePdf("short.pdf", [["1 How do needs differ from wants in the two pictures?", "2 Why are resources finite?"]]);
    await recordRead(w.ctx.config.stateDir, pdf, 1, [{ number: 1, text: "text" }]);
    const check = (question, quote) => checkReference(w.ctx.config.stateDir, { pdf, page: 1, question, quote }, [pdfKey(pdf)]);
    assert.equal((await check("2", "Why are resources finite?")).verified, true);
    for (const [question, quote] of [["2", "Why are resources"], ["1", "Why are resources finite?"], ["1", "in the two pictures?"]])
        assert.match((await check(question, quote)).problem, /at least 6 words/);
});
test("a footer printed over the last question does not hide its number", async () => {
    const w = world(), pdf = writePdf("stamped.pdf", [["2 Are there enough of these resources in the world today?", "Uncorrected proof, not for resale or circulation in any form. 2019", "\r3 Draw up a list of measures that your government might take."]]);
    await recordRead(w.ctx.config.stateDir, pdf, 1, [{ number: 1, text: "text" }]);
    const got = await checkReference(w.ctx.config.stateDir, { pdf, page: 1, question: "3", quote: "Draw up a list of measures that your government might take" }, [pdfKey(pdf)]);
    assert.equal(got.verified, true, JSON.stringify(got));
});
test("a job with too few verified references is not called complete", () => {
    const saved = { q1: { id: "a", verified: true }, q2: { id: "b" } };
    const at = (references) => qualityStatus({ job: { started_version: "0.16.0", kind: "new_mcqs", plan: { references }, saved }, progress: { missing_operations: [], saved_count: 2 }, gate: null, ledgers: {}, flags: [] });
    assert.deepEqual([at(1), at(2)], ["COMPLETED", "PARTIALLY_COMPLETED"]);
});
test("35: a paper started with details its cover contradicts is refused", async () => {
    const w = world(), { call } = await open(w.ctx);
    const pdf = writePdf("1PH0_paper.pdf", [["Cambridge IGCSE Physics 0625/42 May/June 2025", "The total mark for this paper is 4."], ["1 State one unit of speed. [2]", "2 State one unit of mass. [2]"]]);
    const ms = writePdf("ms.pdf", [["Mark scheme 0625/42 May/June 2025", "1 m/s [2]", "2 kg [2]"]]);
    for (const path of [pdf, ms]) await call("read_pdf", { path });
    const start = (paper) => call("start_job", { course: COURSE, kind: "paper", paper_pdf: pdf, mark_scheme_pdf: ms, paper: { kind: "open_ended", month: "May/June", year: "2025", paper_number: "Paper 4", paper_code: "0625/42", ...paper } });
    assert.match((await start({ year: "2023" })).text, /cover prints 2025, not 2023/);
    assert.match((await start({ paper_code: "0625/41" })).text, /cover prints 0625\/42, not 0625\/41/);
    const ok = await start({});
    assert.ok(ok.ok, ok.text);
});
test("36: a topic id that is not in the course is refused", async () => {
    const j = await job(["GRAPH"]);
    const r = await save(j.call, j.code, [j.q(3, { micro_module_id: "99999999-9999-4999-8999-999999999999" })]);
    assert.equal(r.ok, false);
    assert.match(r.text, /micro/i);
});

// ── No way round ──────────────────────────────────────────────────────────────────────────────

test("37, 38: before the figures are recorded no picture is saved, alone or in a batch, and the inventory cannot be called complete", async () => {
    const w = world(), { call } = await open(w.ctx), source = sourceWith(["GRAPH", "PHOTO"], 10);
    const { code, text } = await startJob(call, source, { ...PLAN, images: 2 });
    assert.match(text, /2 possible figures found in the source PDF/);
    const link = linkOf(await draw(call, code, 1, null));
    for (const rows of [[mcq(1, { reference: source.ref(1), image_url: link })], [mcq(3, { reference: source.ref(3) }), mcq(1, { reference: source.ref(1), image_url: link })]]) {
        const r = await save(call, code, rows);
        assert.equal(r.data.code, "SOURCE_INVENTORY_INCOMPLETE", r.text);
    }
    assert.equal(w.stored.size, 0);
    // With the only open region put to a person, the draft is saved and the job stays open.
    const regions = (await call("scan_source_figures", { job_code: code })).data.regions.map((r) => r.id);
    assert.ok((await call("record_source_figures", { job_code: code, figures: [{ region: regions[0], question: "1", category: "GRAPH", description: "A line graph of speed against time", assessment_purpose: "Read a value from the graph" }], not_figures: [{ region: regions[1], reason: "decoration", note: "A logo.", ask_person: true }] })).ok);
    const held = await save(call, code, [mcq(1, { reference: source.ref(1), image_url: linkOf(await draw(call, code, 1, null)) })]);
    assert.notEqual(held.data?.code, "SOURCE_INVENTORY_INCOMPLETE", held.text);
    assert.equal((await call("quality_report", { job_code: code })).data.inventory_complete, false);
    const some = await call("record_source_figures", { job_code: code, figures: [{ region: "p1-1", question: "1", category: "GRAPH", description: "A line graph of speed", assessment_purpose: "Read a value." }] });
    assert.equal(some.data.inventory_status, "INCOMPLETE");
});
test("39: fix_question cannot swap in a drawing, by tree or by parts", async () => {
    const j = await job(["PHOTO", "GRAPH"]);
    const q = { ...j.q(1), content: `The picture is computer-generated. ${j.q(1).content}` }, c = await candidate(j.call, j.source, j.code, 1, photo(700), { question: q });
    assert.ok((await save(j.call, j.code, [{ ...q, image_url: c.url }])).ok);
    const link = linkOf(await draw(j.call, j.code, 4, null)), [id, tree] = [...j.stored.entries()][0];
    const stamp = tree.updated_at;
    mismatch(await j.call("fix_question", { question: id, if_updated_at: stamp, tree: { ...tree, image_url: link } }), "PHOTO");
    // parts has no picture field: one sent there is not passed on.
    await j.call("fix_question", { question: id, if_updated_at: stamp, parts: [{ id, image_url: link }] });
    assert.equal(j.stored.get(id).image_url, c.url);
    const status = async () => (await j.call("job_status", { job_code: j.code })).data.source_pictures;
    // Taking the picture away leaves the figure open: it is never settled as text only.
    await compare(j.call, j.code, "q1");
    assert.equal((await status()).verified, 1);
    j.stored.get(id).image_url = null;
    assert.equal((await status()).verified, 0);
});
test("40, 41: tests and COMPLETED wait for the comparison; a waived figure is reported as partially completed", async () => {
    const j = await job(["GRAPH", "PHOTO"]);
    const link = linkOf(await draw(j.call, j.code, 1, [j.ids[0]])), q = { ...j.q(2), content: `The picture is computer-generated. ${j.q(2).content}` };
    const c = await candidate(j.call, j.source, j.code, 2, photo(800), { question: q });
    const saved = await save(j.call, j.code, Array.from({ length: 10 }, (_, i) => i === 0 ? j.q(1, { image_url: link }) : i === 1 ? { ...q, image_url: c.url } : j.q(i + 1)));
    assert.ok(saved.ok, saved.text);
    const set = await review(j.call, saved), make = () => j.call("create_tests", { course: COURSE, set_codes: [set] });
    assert.equal((await make()).data.code, "IMAGE_COVERAGE_INCOMPLETE");
    assert.equal((await j.call("job_status", { job_code: j.code })).data.quality_status, "PENDING_IMAGE_REVIEW");
    await compare(j.call, j.code, "q1");
    assert.equal((await make()).ok, false);
    const waive = { job_code: j.code, figure_id: j.ids[1], decision: "waive" };
    assert.equal((await j.call("review_source_figure", waive)).ok, false);
    assert.ok((await j.call("review_source_figure", { ...waive, reviewer: "A. Teacher", note: "No suitable photograph is available.", confirmed_human_decision: true })).ok);
    assert.equal((await make()).ok, false, "asked, not decided");
    await j.call.human.approve(j.call);
    assert.ok((await make()).ok);
    const report = await j.call("quality_report", { job_code: j.code });
    assert.notEqual(report.data.quality_status, "COMPLETED");
    assert.match(report.text, /waive by teacher@example\.test/);
});
test("a question refused again and again for the same fault stops at the limit, for the reviewer", async () => {
    const j = await job(["GRAPH"]), bad = j.q(3, { explanation: "Because." });
    for (let i = 0; i < 3; i++) assert.equal((await save(j.call, j.code, [bad])).data?.code, undefined);
    const r = await save(j.call, j.code, [bad]);
    assert.equal(r.data.code, "REPAIR_LIMIT_REACHED", r.text);
    assert.ok((await save(j.call, j.code, [j.q(4)])).ok, "the other questions go on");
    assert.equal((await j.call("resolve_quality_flag", { job_code: j.code, key: "q3", decision: "retry", note: "Too short." })).ok, false);
    assert.match((await j.call("resolve_quality_flag", { job_code: j.code, key: "q3", decision: "retry", note: "Write the explanation again in full.", reviewer: "A. Teacher" })).text, /Nothing is decided yet/);
    assert.equal((await save(j.call, j.code, [j.q(3)])).data.code, "REPAIR_LIMIT_REACHED");
    await j.call.human.approve(j.call);
    assert.ok((await save(j.call, j.code, [j.q(3)])).ok);
});

// ── Resume, earlier jobs, sign-in ─────────────────────────────────────────────────────────────

test("42: after a restart the figures, reviews and questions are still there and nothing is saved twice", async () => {
    const j = await job(["GRAPH"]);
    const link = linkOf(await draw(j.call, j.code, 1, j.ids)), rows = [j.q(1, { image_url: link }), j.q(2)];
    await save(j.call, j.code, rows);
    await compare(j.call, j.code, "q1");
    const later = await open(j.ctx);
    assert.ok((await save(later.call, j.code, rows)).ok);
    assert.equal(j.stored.size, 2);
    const report = await later.call("quality_report", { job_code: j.code });
    assert.equal(report.data.image_coverage[0].approved, 1);
    assert.equal(report.data.saved_questions, 2);
});

test("a chat that stopped between a save and its review leaves the review code to the next chat", async () => {
    const j = await job(["GRAPH"]);
    const link = linkOf(await draw(j.call, j.code, 1, j.ids));
    const code = /review_code "(rv-\w+)"/.exec((await save(j.call, j.code, [j.q(1, { image_url: link }), j.q(2)])).text)[1];
    const later = await open(j.ctx);
    const state = (await later.call("job_status", { job_code: j.code })).text, report = (await later.call("quality_report", { job_code: j.code })).text;
    assert.ok(state.includes(`"open_review_codes":["${code}"]`), state);
    assert.ok(report.includes(`review not finished: call review_questions with review_code ${code}`), report);
});
test("43: a job started with an earlier release keeps its data and its rules, and is not called verified", async () => {
    const j = await job(["PHOTO"]);
    const old = await findJob(j.ctx.config.stateDir, j.code);
    old.started_version = "0.15.0";
    for (const k of ["figures", "figure_scan"]) delete old[k];
    await saveJob(j.ctx.config.stateDir, old);
    const link = linkOf(await draw(j.call, j.code, 1, null));
    assert.ok((await save(j.call, j.code, [j.q(1, { image_url: link })])).ok);
    const after = await findJob(j.ctx.config.stateDir, j.code);
    assert.equal(after.started_version, "0.15.0");
    const report = await j.call("quality_report", { job_code: j.code });
    assert.equal(report.data.image_enforcement, "LEGACY_JOB_NOT_VERIFIED");
    assert.match(report.text, /NOT verified against their sources/);
    assert.notEqual(report.data.quality_status, "COMPLETED");
});
test("44: a source without figures asks for nothing new", async () => {
    const w = world(), { call } = await open(w.ctx), source = sourceWith([], 10);
    const { code, text } = await startJob(call, source, { ...PLAN, images: 0 });
    assert.match(text, /found no figure/);
    const saved = await save(call, code, Array.from({ length: 10 }, (_, i) => mcq(i + 1, { reference: source.ref(i + 1) })));
    const set = await review(call, saved), made = await call("create_tests", { course: COURSE, set_codes: [set] });
    assert.ok(made.ok, made.text);
});
test("45: the figure tools and the report never touch the sign-in or its files", async () => {
    const j = await job(["GRAPH"]), file = join(j.ctx.config.stateDir, "session.json");
    writeFileSync(file, '{"kept":true}');
    j.ctx.session.status = async () => ({ signedIn: false });
    await j.call("scan_source_figures", { job_code: j.code });
    assert.ok(existsSync(file));
    assert.equal(readFileSync(file, "utf8"), '{"kept":true}');
});

