// 0.16.0: questions for one sub-module from a textbook. Everything outside this computer is faked.
import assert from "node:assert/strict";
import { test } from "node:test";
import { matchSubModule, printedQuestion, searchPages, subModuleOnPage } from "../dist/questions/textbook.js";
import { recogniseRequest, routingMessage } from "../dist/routing.js";
import { COURSE, compare, draw, figurePdf, graphArt, linkOf, mcq, open, photo, review, world } from "./helpers/figures.js";
import { notesPdf, referencePdf } from "./helpers/job.js";
import { writePdf } from "./helpers/pdf.js";

const ids = (n) => `${String(n).repeat(8)}-0000-4000-8000-${String(n).repeat(12)}`;
const MOMENTUM = ids(2), MICRO = ids(3);
const TREE = [{ id: ids(1), title: "Mechanics", sub_modules: [
    { id: MOMENTUM, title: "Momentum and impulse", micro_modules: [{ id: MICRO, title: "Impulse" }] },
    { id: ids(4), title: "Energy stores", micro_modules: [{ id: ids(5), title: "Stores" }] },
    { id: ids(6), title: "Kinetic energy", micro_modules: [] }] },
    { id: ids(7), title: "Waves", sub_modules: [{ id: ids(8), title: "Kinetic energy", micro_modules: [] }] }];
const EXERCISE = ["A loaded trolley rolls along a smooth bench and strikes a spring buffer before coming to rest",
    "A tennis racket stays in contact with an arriving ball for a short interval and sends it back",
    "Two skaters stand still on smooth ice and then push away from one another strongly",
    "A railway wagon couples with a stationary wagon and both move off joined as one",
    "A lorry and a bicycle travel at equal speed and must both be stopped by brakes",
    "A gymnast bends both knees when landing on a hard floor from a high bar"];
const head = (n) => `${n} MECHANICS 7 MOMENTUM AND IMPULSE`;
/** A book of 9 pages: contents, a chapter on energy, the chapter on momentum with an example, a figure and exercises. */
export function textbook() {
    return figurePdf("physics-student-book.pdf", [
        { lines: ["CONTENTS", "1 Forces 4", "2 Motion 9", "3 Moments 14", "4 Pressure 20", "5 Density 25", "6 Energy stores 31", "7 Momentum and impulse 40", "8 Waves 52", "9 Sound 60"] },
        { lines: ["2 MECHANICS 6 ENERGY STORES", "6 ENERGY STORES", "Energy is stored and transferred between stores."] },
        { lines: ["3 MECHANICS 6 ENERGY STORES", "CHAPTER QUESTIONS", "1 Describe how a stretched spring stores energy before it is released by hand. [2]"] },
        { lines: [head(4), "7 MOMENTUM AND IMPULSE", "Momentum is mass times velocity. Impulse is force times time."] },
        { lines: [head(5), "Worked example 1", "A ball of mass 2 kg moves at 3 m/s towards a wall. Find the momentum of the ball.", "Momentum is 6 kg m/s."] },
        { lines: [head(6), "CHAPTER QUESTIONS", `1 ${EXERCISE[0]}. Explain the impulse on it. [2]`], art: [{ canvas: photo(7) }] },
        { lines: [head(7), ...EXERCISE.slice(1).map((t, i) => `${i + 2} ${t}. Explain the impulse on it. [2]`)] },
        { lines: ["8 WAVES 8 WAVES", "8 WAVES", "A wave transfers energy."], art: [{ canvas: graphArt(2) }] },
        { lines: ["INDEX", ...Array.from({ length: 12 }, (_, i) => `term ${i} ${i + 3}`)] },
    ]);
}
const resource = (first) => writePdf("resource.pdf", [first, ["More notes"]]);
const ref = (book, n) => ({ pdf: book, page: n === 1 ? 6 : 7, question: String(n), quote: EXERCISE[n - 1] });
const STEMS = ["Which change makes a cricket ball exert less force on a fielder's hands", "What decides the total momentum just after two dodgem cars bounce apart", "Why does a thick crash mat protect a climber who falls off a wall",
    "Which statement describes a hovercraft that throws a parcel backwards", "How is the size of an impulse found from a force and time graph", "What happens to a rocket's momentum as its gas streams downwards",
    "Which vehicle needs the largest braking impulse on a level street", "Why must a goalkeeper draw both arms back while catching a shot", "What is conserved when a dart sticks inside a hanging target block", "Which quantity equals the rate of change of momentum of a sled"];
const LEVELS = ["easy", "easy", "easy", "medium", "medium", "medium", "hard", "hard", "hard", "hard"];
const question = (n, extra = {}) => ({ ...mcq(n, { difficulty: LEVELS[n - 1] }), content: `${STEMS[n - 1]}?${n === 9 ? "\n\n| Time (s) | Force (N) |\n| --- | --- |\n| 1 | 4 |\n| 2 | 8 |" : ""}`, title: STEMS[n - 1].slice(0, 60), syllabus_point: `5.${n} Momentum`, module_id: ids(1), sub_module_id: MOMENTUM, micro_module_id: MICRO, ...extra });
async function setup({ sub_module, first, count = 10, record = true } = {}) {
    const w = world(), { call } = await open(w.ctx), book = textbook();
    w.ctx.api.getCourseTree = async () => ({ course_id: COURSE, course_name: "British Edexcel GCSE Physics Foundation", modules: TREE });
    await call("read_pdf", { path: book, from_page: 1, to_page: 1, images: false });
    let resource_pdf;
    if (first) { resource_pdf = resource(first); await call("read_pdf", { path: resource_pdf, images: false }); }
    const started = await call("start_job", { course: COURSE, kind: "textbook", textbook_pdf: book, count, ...(resource_pdf ? { resource_pdf } : {}), ...(sub_module ? { sub_module } : {}) });
    const code = /job_code "(jb-[0-9a-f]{6})"/.exec(started.text)?.[1];
    const sections = [{ kind: "chapter", title: "7 MOMENTUM AND IMPULSE", from_page: 4, to_page: 5 }, { kind: "examples", title: "Worked example 1", from_page: 5, to_page: 5 }, { kind: "exercises", title: "CHAPTER QUESTIONS", from_page: 6, to_page: 7 }];
    const read = async () => { await call("read_pdf", { path: book, from_page: 2, to_page: 5, images: true }); await call("read_pdf", { path: book, from_page: 6, to_page: 9, images: true }); };
    const put = (list = sections, more = {}) => call("record_textbook_sections", { job_code: code, sections: list, ...more });
    if (code && record) { await read(); const r = await put(); assert.ok(r.ok, r.text); }
    const save = (questions) => call("save_questions", { course: COURSE, source: "ai_generated", job_code: code, questions });
    return { ...w, call, book, started, code, sections, read, put, save };
}

test("the sub-module named in chat goes before the one on the resource PDF", async () => {
    const t = await setup({ sub_module: "momentum & impulse", first: ["Sub-Module: Energy stores"], record: false });
    assert.match(t.started.text, /Sub-module: "Momentum and impulse".*from chat/);
    assert.match(t.started.text, /Page 1 of the resource PDF names another sub-module, "Energy stores"/);
});

test("without a name in chat, page 1 of the resource PDF decides, labelled or not", async () => {
    for (const first of [["**Sub-Module: Momentum and impulse**", "Q1. Question"], ["Your notes", "Momentum and impulse", "Contents"], ["Sub Module - Momentum and", "impulse"]]) {
        const t = await setup({ first, record: false });
        assert.match(t.started.text, /Sub-module: "Momentum and impulse".*page 1 of the resource PDF/, t.started.text);
    }
});

test("an unknown, ambiguous or missing sub-module is refused with the choices, never guessed", async () => {
    const tree = { modules: TREE };
    assert.throws(() => matchSubModule(tree, "Momentum", "chat"), /closest titles[\s\S]*Momentum and impulse/);
    assert.throws(() => matchSubModule(tree, "Kinetic energy", "chat"), /title of 2 sub-modules[\s\S]*Mechanics[\s\S]*Waves/);
    assert.equal(matchSubModule(tree, ids(8), "chat").module, "Waves");
    assert.equal(matchSubModule(tree, "7.2 Momentum and Impulse", "chat").id, MOMENTUM);
    assert.throws(() => subModuleOnPage(tree, "Momentum and impulse\nEnergy stores"), /names 2 sub-modules/);
    assert.throws(() => subModuleOnPage(tree, "Physics notes"), /names no sub-module/);
    assert.throws(() => subModuleOnPage(tree, "Sub-Module: Photosynthesis\nEnergy stores"), /"Photosynthesis".*is not a sub-module/, "a printed name is not replaced by another one on the page");
    assert.match((await setup({})).started.text, /sub_module.*or resource_pdf/);
    assert.match((await setup({ first: [] })).started.text, /has no text \(a scan\)/);
});

test("search finds the chapter, its examples and its end-of-chapter exercises, not the contents or another chapter", async () => {
    const t = await setup({ sub_module: "Momentum and impulse", record: false });
    const { data } = await t.call("search_textbook", { job_code: t.code });
    assert.deepEqual([data.ranges[0].from_page, data.ranges[0].to_page], [4, 7]);
    assert.equal(data.ranges.length, 1);
    assert.deepEqual(data.ranges[0].exercises, [{ page: 6, text: "CHAPTER QUESTIONS" }]);
    assert.deepEqual(data.ranges[0].worked_examples, [{ page: 5, text: "Worked example 1" }]);
    assert.deepEqual(data.contents_or_index_pages, [1]);
    assert.deepEqual(searchPages(["nothing here"], "Momentum and impulse").ranges, []);
});

test("sections are checked in the book: read, printed titles, real questions, relevance, exercises present", async () => {
    const t = await setup({ sub_module: "Momentum and impulse", record: false }), [chapter, examples, exercises] = t.sections;
    assert.match((await t.put()).text, /were not read/);
    await t.read();
    assert.match((await t.put([chapter, examples])).text, /end-of-chapter questions too/);
    assert.match((await t.put([chapter, { ...exercises, title: "Practice paper" }])).text, /title is not printed on page 6/);
    assert.match((await t.put([chapter, { ...exercises, from_page: 4, to_page: 4, title: "7 MOMENTUM AND IMPULSE" }])).text, /no numbered question/);
    assert.match((await t.put([chapter, { ...exercises, from_page: 3, to_page: 3 }])).text, /do not use the words/);
    assert.match((await t.save([question(1)])).text, /Record the textbook's sections/);
    const doubtful = await t.put([...t.sections, { kind: "exercises", title: "CHAPTER QUESTIONS", from_page: 3, to_page: 3, why_relevant: "A released spring gives an impulse." }]);
    assert.match(doubtful.text, /Relevance not confirmed/);
    assert.ok((await t.put()).ok);
    assert.deepEqual((await t.call("scan_source_figures", { job_code: t.code })).data.regions.map((r) => r.page), [6], "figures of other chapters are not the job's");
});

test("questions stay in the sub-module and the recorded pages, and are never the book's own with new numbers", async () => {
    const t = await setup({ sub_module: "Momentum and impulse" }), good = question(2, { reference: ref(t.book, 2) });
    const bad = async (change, pattern) => assert.match((await t.save([{ ...good, ...change }])).text, pattern);
    await bad({ sub_module_id: ids(4), micro_module_id: ids(5) }, /only for the sub-module "Momentum and impulse"/);
    await bad({ reference: { pdf: t.book, page: 3, question: "1", quote: "Describe how a stretched spring stores energy before" } }, /outside the sections recorded/);
    await bad({ content: `${EXERCISE[1]}. Explain the impulse on it.` }, /textbook's own question/);
    await bad({ content: `At a summer club in the town park, ${EXERCISE[1].toLowerCase()}, as a coach watches from the side. What acts on the ball while they touch?` }, /repeats 12 or more words/);
    const example = { pdf: t.book, page: 5, question: "Worked example 1", quote: "A ball of mass 2 kg moves at 3 m/s" };
    await bad({ content: "A ball of mass $5\\ \\text{kg}$ moves at $8\\ \\text{m s}^{-1}$ towards a wall. Find the momentum of the ball.", reference: example }, /textbook's own question/);
    const saved = await t.save([good, question(3, { reference: example })]);
    assert.ok(saved.ok, saved.text);
    assert.match(saved.text, /references 2\/6/);
    const id = [...t.stored.keys()][0], tree = t.stored.get(id);
    const moved = await t.call("fix_question", { question: id, if_updated_at: tree.updated_at, parts: [{ id, content: `${EXERCISE[1]}. Explain the impulse on it.` }] });
    assert.match(moved.text, /textbook's own question/, "a correction cannot do what a save cannot");
});

test("ten questions: figures only where a question mirrors one, four-way comparison, and an honest COMPLETED", async () => {
    const t = await setup({ sub_module: "Momentum and impulse" }), { call, code } = t;
    const scan = await call("scan_source_figures", { job_code: code });
    const recorded = await call("record_source_figures", { job_code: code, figures: [{ region: scan.data.regions[0].id, question: "1", category: "PHOTO", description: "Photograph of laboratory objects on a bench", assessment_purpose: "Read the photograph", essential: true, confidence: "high" }] });
    assert.ok(recorded.ok, recorded.text);
    const drawing = await draw(call, code, 1, null);
    const rows = Array.from({ length: 10 }, (_, i) => question(i + 1, i >= 1 && i <= 5 ? { reference: ref(t.book, i + 1) } : i === 6 ? { reference: ref(t.book, 2) } : i === 7 ? { image_url: linkOf(drawing) } : {}));
    const saved = await t.save(rows);
    assert.ok(saved.ok, saved.text);
    assert.equal((await t.save([question(11 - 1), { ...question(1), key: "q11" }])).ok, false, "never more than the count asked for");
    let review_code;
    await review(call, saved, { checks: (c) => (review_code = c) });
    const sheet = (await call("review_questions", { review_code, from: 1 })).text;
    assert.match(sheet, /send matches/);
    const all = { concept: true, structure: true, difficulty: true, assessment: true };
    const check = (over = {}) => call("check_explanations", { review_code, checks: Array.from({ length: 10 }, (_, i) => ({ number: i + 1, explanation: "consistent", reference: i >= 1 && i <= 6 ? "similar" : "none", same_as: [], ...(i >= 1 && i <= 6 ? { matches: all } : {}), ...(over[i + 1] ?? {}) })) });
    assert.match((await check({ 3: { matches: undefined } })).text, /needs matches/);
    assert.match((await check({ 3: { matches: { ...all, structure: false } } })).text, /send "not_similar"/);
    const passed = await check();
    assert.ok(passed.ok, passed.text);
    for (const f of (await call("job_status", { job_code: code })).data.questions_flagged_as_alike) await call("resolve_quality_flag", { job_code: code, key: f.split(" ")[0], decision: "distinct", note: "Read both: they test different things." });
    const report = await call("quality_report", { job_code: code });
    assert.equal(report.data.quality_status, "COMPLETED", report.text);
    assert.equal(report.data.mode, "textbook");
    assert.equal(report.data.verified_references, 6);
    assert.match(report.text, /Textbook job for "Momentum and impulse" \(from chat\)/);
    assert.match(report.text, /too small for: Easy, Medium, Hard, Mixed/);
    // The same question mirrored with the photograph: now its picture is owed.
    const fixed = await call("fix_question", { question: report.data ? [...t.stored.keys()][8] : "", if_updated_at: "2026-12-30T10:00:00Z", parts: [{ id: [...t.stored.keys()][8], title: "Dart and block" }], reference: ref(t.book, 1) });
    assert.ok(fixed.ok, fixed.text);
    const owed = await call("quality_report", { job_code: code });
    assert.deepEqual(owed.data.image_coverage.map((c) => [c.category, c.pending]), [["PHOTO", 1]]);
    assert.notEqual(owed.data.quality_status, "COMPLETED");
    // A reference that does not fit can be taken away again, and its figure with it.
    const without = await call("fix_question", { question: [...t.stored.keys()][8], if_updated_at: "2026-12-30T10:00:00Z", parts: [{ id: [...t.stored.keys()][8], title: "Dart in a block" }], reference: null });
    assert.ok(without.ok, without.text);
    assert.deepEqual((await call("quality_report", { job_code: code })).data.image_coverage, []);
    assert.doesNotMatch((await call("review_questions", { review_code, from: 9 })).text, /spring buffer/);
    const malformed = await t.save([question(10, { reference: { pdf: t.book, page: 7, question: 2 } })]);
    assert.match(malformed.text, /send reference as \{"pdf", "page", "question", "quote"\}/);
});

test("the same sub-module of the same book continues its job; another sub-module starts one", async () => {
    const t = await setup({ sub_module: "Momentum and impulse" });
    assert.ok((await t.save([question(2, { reference: ref(t.book, 2) })])).ok);
    const start = (sub_module) => t.call("start_job", { course: COURSE, kind: "textbook", textbook_pdf: t.book, sub_module, count: 10 });
    assert.match((await start("Momentum and impulse")).text, new RegExp(`already has job ${t.code}`));
    assert.ok((await start("Energy stores")).ok);
});

test("exam mode knows nothing of textbooks: a small exam PDF asks for no exercises, and textbook tools refuse its job", async () => {
    const w = world(), { call } = await open(w.ctx), pdf = referencePdf(4), notes = notesPdf();
    for (const path of [pdf, notes]) await call("read_pdf", { path, images: false });
    const started = await call("start_job", { course: COURSE, exam_questions_pdf: pdf, revision_notes_pdf: notes, count: 50 });
    assert.ok(started.ok, started.text);
    assert.doesNotMatch(started.text, /textbook|end-of-chapter|exercise/i);
    const job_code = /job_code "(jb-[0-9a-f]{6})"/.exec(started.text)[1];
    for (const [name, args] of [["search_textbook", {}], ["record_textbook_sections", { sections: [{ kind: "chapter", title: "x1", from_page: 1, to_page: 1 }] }]])
        assert.match((await call(name, { job_code, ...args })).text, /not a textbook job. It needs no textbook sections or exercises/);
    const status = await call("quality_report", { job_code });
    assert.doesNotMatch(status.text, /textbook|end-of-chapter/i);
    const guide = await call("workflow_guide", { workflow: "topic" });
    assert.doesNotMatch(guide.text, /textbook_pdf|search_textbook|record_textbook/);
    assert.match((await call("start_job", { course: COURSE, exam_questions_pdf: pdf, revision_notes_pdf: notes, textbook_pdf: pdf })).text, /needs no textbook/);
    assert.match((await call("start_job", { course: COURSE, kind: "textbook", textbook_pdf: pdf, exam_questions_pdf: pdf, sub_module: "Basics" })).text, /takes its reference questions from the textbook/);
});

test("a book's own numbering is found: decorated, dotted, examples, and the right one of two question 1s", () => {
    const page = ["Activity 1", "1 What do you see in the photograph of the port", "MULTIPLE-CHOICE QUESTIONS", "▶▲ 1 Which of these is a need and not a want", "A Shelter", "▶▲ 2 Which of these is scarce in most countries today", "2.4 Find the speed of the cart on its way down", "Example 3 A car brakes evenly to a stop"].join("\n");
    assert.match(printedQuestion(page, "1", "Which of these is a need"), /Shelter/);
    assert.match(printedQuestion(page, "Q1", "What do you see in"), /port/);
    assert.match(printedQuestion(page, "2.4", "Find the speed of the cart"), /cart/);
    assert.match(printedQuestion(page, "Example 3", "A car brakes evenly"), /stop/);
    assert.equal(printedQuestion(page, "2", "Which of these is a need"), null);
    assert.equal(printedQuestion(page, "3", "A car brakes evenly to"), null);
});

test("a message with a textbook is routed to textbook work, exam questions with notes are not", () => {
    const course = "British Edexcel GCSE Physics Foundation (1PH0)(draft)";
    const book = recogniseRequest(`${course}\nMomentum and impulse\nTextbook: "/Users/x/Physics Student Book.pdf"\nResource: "/Users/x/r.pdf"\n10 questions`);
    assert.equal(book.workflow, "textbook");
    assert.match(routingMessage(book), /workflow_guide \{"workflow":"textbook"\}/);
    assert.equal(recogniseRequest(`${course}\nexam questions "/Users/x/a.pdf"\nrevision notes "/Users/x/textbook notes.pdf"`).workflow, "topic");
});
