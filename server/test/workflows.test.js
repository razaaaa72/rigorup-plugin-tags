// Which PDFs each job needs, and what is no longer made: multiple-choice questions or Practice Paper tests from a
// past paper. Runs offline. Run from the repository root: node --test server/test/
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { diagnosticPrompt, createQuestionsPrompt, importExamPrompt } from "../dist/guidance.js";
import { AUDIT_RULES, qaCoursePrompt } from "../dist/qa/guidance.js";
import { findJob, saveJob } from "../dist/questions/jobs.js";
import { recordSet } from "../dist/questions/sets.js";
import { isMcqPaper, isPastPaper } from "../dist/questions/sources.js";
import { createServer } from "../dist/server.js";
import { notesPdf, referencePdf } from "./helpers/job.js";
import { startPaperFixture } from "./helpers/paper.js";
import { writePdf } from "./helpers/pdf.js";
import * as qa from "./qa/fake.js";

const COURSE = "11111111-1111-4111-8111-111111111111";
const TREE = { course_id: COURSE, course_name: "British Cambridge IGCSE Biology Extended (0610)", modules: [] };
const WRITTEN = { kind: "open_ended", month: "May/June", year: "2025", paper_number: "Paper 4", paper_code: "0610/42" };
const MCQ = { ...WRITTEN, kind: "mcq", paper_number: "Paper 2", paper_code: "0610/22" };
const NO_MCQ = /makes no multiple-choice questions or Practice Paper tests from a past paper/;

/** The write calls all fail the test: nothing here may reach Rigorup. */
async function setup() {
    const never = (name) => async () => assert.fail(`${name} must not be called`);
    const ctx = {
        config: { env: "test", apiHost: "api.example.test", apiUrl: "https://api.example.test", supabaseUrl: "https://sb.example.test", supabaseAnonKey: "anon", stateDir: mkdtempSync(join(tmpdir(), "rigorup-workflows-")) },
        session: { status: async () => ({ signedIn: true, profile: { userId: "u1", email: "reviewer@example.test", phone: null, role: "teacher", organizationId: "org1" } }) },
        api: { getCourseTree: async () => TREE, getCourseForTests: async () => ({ id: COURSE, title: "Biology" }), getDiagnosticOrgType: async () => "publisher", listTests: async () => [], getTrees: async () => [], importQuestions: never("importQuestions"), saveTree: never("saveTree"), insertTest: never("insertTest") },
    };
    const server = createServer(() => ctx, null);
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const client = new Client({ name: "workflows-test", version: "1.0.0" });
    await client.connect(b);
    const call = async (name, args) => {
        const r = await client.callTool({ name, arguments: args });
        return { ok: !r.isError, text: r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n") };
    };
    const read = async (...paths) => { for (const path of paths) assert.ok((await call("read_pdf", { path, images: false })).ok); };
    return { ctx, client, call, read };
}
const paperPdf = (name = "0610_22.pdf") => writePdf(name, [["Cambridge IGCSE Biology 0610/22", "The total mark for this paper is 40."], ["1 Which gas do plants take in?"]]);
const refused = (result, pattern) => { assert.equal(result.ok, false, result.text); assert.match(result.text, pattern); };

test("new MCQs need both the exam questions and the revision notes, and nothing else", async () => {
    const { call, read } = await setup();
    const exam = referencePdf(5);
    const notes = notesPdf();
    await read(exam, notes);
    refused(await call("start_job", { course: COURSE }), /send exam_questions_pdf and revision_notes_pdf too/);
    refused(await call("start_job", { course: COURSE, exam_questions_pdf: exam }), /send revision_notes_pdf too/);
    refused(await call("start_job", { course: COURSE, revision_notes_pdf: notes }), /send exam_questions_pdf too/);
    refused(await call("start_job", { course: COURSE, exam_questions_pdf: exam, revision_notes_pdf: exam }), /same file/);
    const started = await call("start_job", { course: COURSE, exam_questions_pdf: exam, revision_notes_pdf: notes });
    assert.ok(started.ok, started.text);
    assert.match(started.text, /50 questions/);
});

test("a past paper is refused as the source of new MCQs, in any of the inputs", async () => {
    const { call, read } = await setup();
    const exam = referencePdf(5);
    const notes = notesPdf();
    const paper = paperPdf();
    await read(exam, notes, paper);
    for (const pdfs of [{ exam_questions_pdf: paper, revision_notes_pdf: notes }, { exam_questions_pdf: exam, revision_notes_pdf: paper }, { exam_questions_pdf: exam, revision_notes_pdf: notes, reference_pdfs: [paper] }])
        refused(await call("start_job", { course: COURSE, ...pdfs }), /is a past paper: the plugin makes no multiple-choice questions from past papers/);
});

test("a past paper is told from exam questions, notes and a specification by its cover", async () => {
    for (const line of ["The total mark for this paper is 80.", "The maximum mark for this paper is 100", "The total number of marks for this paper is 60"])
        assert.equal(await isPastPaper(writePdf("cover.pdf", [["INFORMATION", line]])), true, line);
    assert.equal(await isPastPaper(writePdf("cbse.pdf", [["Time: 3 hours", "Maximum Marks: 80", "General Instructions"]])), true);
    for (const lines of [["Quadratics", "Exam questions", "1 Solve the equation. [3 marks]", "Total marks 12"], ["Your notes", "Total marks are earned by showing working."], ["Syllabus 0610", "Paper 4 has 80 marks."]])
        assert.equal(await isPastPaper(writePdf("study.pdf", [lines])), false, lines[0]);
    assert.equal(await isPastPaper("/no/such/file.pdf"), false);
});

test("a multiple-choice paper starts no job, and one labelled as written is stopped at its inventory", async () => {
    const { call, read } = await setup();
    const paper = paperPdf();
    const scheme = writePdf("ms.pdf", [["Mark scheme"]]);
    await read(paper, scheme);
    const start = (extra) => call("start_job", { course: COURSE, kind: "paper", paper_pdf: paper, mark_scheme_pdf: scheme, ...extra });
    refused(await start({ paper: MCQ }), NO_MCQ);
    const job = /job_code "(jb-[0-9a-f]{6})"/.exec((await start({ paper: { ...MCQ, kind: "open_ended" } })).text)[1];
    refused(await call("record_inventory", { job_code: job, total_marks: 40, questions: [{ number: "1", page: 2, marks: 40, question_type: "multiple_choice" }] }), NO_MCQ);
});

/** A Cambridge multiple-choice cover, as printed on 0972/11. */
const MCQ_COVER = ["Cambridge IGCSE (9-1)", "PHYSICS 0972/11", "Paper 1 Multiple Choice (Core) May/June 2023", "You must answer on the multiple choice answer sheet.", "The total mark for this paper is 40."];

test("a multiple-choice paper is told from a written one by its cover, never by its paper number", async () => {
    const cover = (...lines) => isMcqPaper(writePdf("cover.pdf", [lines]));
    assert.equal(await cover(...MCQ_COVER), true);
    assert.equal(await cover("BIOLOGY 9700/11", "Paper 1 Multiple Choice", "The total mark for this paper is 40."), true);
    assert.equal(await cover("MATHEMATICS 0580/11", "Paper 1 (Core)", "The total mark for this paper is 56."), false, "a written Paper 1");
    assert.equal(await cover("ECONOMICS", "Paper 1", "Section A has multiple choice questions. Section B has written questions.", "The total mark for this paper is 80."), false, "a mixed paper");
    assert.equal(await cover("Revision notes", "Paper 1 Multiple Choice tips"), false, "not an exam paper");
    assert.equal(await isMcqPaper("/no/such/file.pdf"), false);
});

test("reading a multiple-choice paper's cover says at once to use the written paper instead", async () => {
    const { call } = await setup();
    const mcq = writePdf("0972_11.pdf", [MCQ_COVER, ["1 Which quantity is a vector?"]]);
    const first = await call("read_pdf", { path: mcq, images: false });
    assert.ok(first.ok, first.text);
    const [notice] = first.text.split("--- Page 1 ---");
    assert.match(notice, /This is a multiple-choice paper/);
    assert.match(notice, /stop here: do not read its other pages, its mark scheme or a specification/);
    assert.match(notice, /written \(theory\) paper of the same session and tier, with its mark scheme/);
    assert.match(notice, /one yes\/no question/);
    assert.match(notice, /Diagnostic Test[^\n]*carry on/);
    // The rest of the paper, and any written paper, are read as before.
    assert.doesNotMatch((await call("read_pdf", { path: mcq, from_page: 2, images: false })).text, /This is a multiple-choice paper/);
    const written = writePdf("0972_31.pdf", [["PHYSICS 0972/31", "Paper 3 Theory (Core)", "The total mark for this paper is 80."]]);
    assert.doesNotMatch((await call("read_pdf", { path: written, images: false })).text, /This is a multiple-choice paper/);
});

test("the refusal of a multiple-choice paper names the one thing to do next", async () => {
    const { call, read } = await setup();
    const paper = paperPdf();
    const scheme = writePdf("ms.pdf", [["Mark scheme"]]);
    await read(paper, scheme);
    const out = await call("start_job", { course: COURSE, kind: "paper", paper_pdf: paper, mark_scheme_pdf: scheme, paper: MCQ });
    refused(out, /written \(theory\) paper of the same session and tier, with its mark scheme/);
    assert.doesNotMatch(out.text, /Diagnostic/);
});

test("open-ended questions need the past paper's mark scheme", async () => {
    const { call, read } = await setup();
    const paper = paperPdf("0610_42.pdf");
    await read(paper);
    const start = (extra) => call("start_job", { course: COURSE, kind: "paper", paper_pdf: paper, paper: WRITTEN, ...extra });
    refused(await start(), /its mark scheme: send mark_scheme_pdf too/);
    refused(await start({ mark_scheme_pdf: paper }), /is the question paper itself/);
    refused(await start({ mark_scheme_pdf: writePdf("unread.pdf", [["Mark scheme"]]) }), /read_pdf/);
});

test("a multiple-choice paper job begun in an older version saves nothing and makes no test", async () => {
    const { ctx, client, call } = await setup();
    const { job } = await startPaperFixture(client, COURSE, WRITTEN, [{}]);
    const stored = await findJob(ctx.config.stateDir, job);
    await saveJob(ctx.config.stateDir, { ...stored, paper_kind: "mcq" });
    const row = { key: "1", title: "Gas", content: "Which gas?", question_type: "multiple_choice", answer_options: [{ text: "Oxygen" }, { text: "Argon" }], correct_answers: [0] };
    refused(await call("save_questions", { course: COURSE, source: "pdf_mapping", paper: WRITTEN, job_code: job, questions: [row] }), NO_MCQ);
    refused(await call("save_questions", { course: COURSE, source: "pdf_mapping", paper: MCQ, questions: [row] }), NO_MCQ);
    refused(await call("save_question_trees", { course: COURSE, paper: WRITTEN, job_code: job, questions: [{ key: "1", tree: { type: "multiple_choice", content: "Which gas?" } }] }), NO_MCQ);
    const set = await recordSet(ctx.config.stateDir, { courseId: COURSE, kind: "practice", paper: ["May/June", "2025", "Paper 2", "0610/22"], ids: ["q1"], reviewCode: null, aiDrafted: [], subModules: [], jobCode: job });
    refused(await call("create_tests", { course: COURSE, set_codes: [set] }), NO_MCQ);
});

test("a diagnostic test starts from the past paper alone, and does not wait for a specification", async () => {
    const { call, read } = await setup();
    const paper = paperPdf();
    await read(paper);
    const started = await call("start_diagnostic_job", { course: COURSE, paper_pdf: paper });
    assert.ok(started.ok, started.text);
    assert.match(started.text, /No specification was given, and none is needed/);
    assert.match(diagnosticPrompt({ paper }), /Specification \(optional\): none, unless my message names one; do not ask for it/);
});

test("a QA audit starts only with the specification and the course structure, both read in full", async () => {
    const { api } = qa.fakeRigorup({ tree: TREE, questions: [{ id: "q1", course_id: COURSE, question_type: "open_ended", status: "draft", content: "Name a gas.", tags_jsonb: [], created_at: "2026-01-01T00:00:01Z" }] });
    const { call } = await qa.connect(qa.fakeContext(api));
    const syllabus_pdf = writePdf("spec.pdf", [["Specification"], ["Page two"]]);
    const course_structure_pdf = writePdf("structure.pdf", [["Course structure"]]);
    const start = async (args) => { const r = await call("start_audit", { course: COURSE, ...args }); return { ok: !r.isError, text: r.text }; };
    refused(await start({}), /ask the reviewer for the specification and the course structure PDF/);
    refused(await start({ syllabus_pdf }), /ask the reviewer for the course structure PDF/);
    refused(await start({ course_structure_pdf }), /ask the reviewer for the specification PDF/);
    await call("read_pdf", { path: course_structure_pdf, images: false });
    await call("read_pdf", { path: syllabus_pdf, from_page: 1, to_page: 1, images: false });
    refused(await start({ syllabus_pdf, course_structure_pdf }), /Read every page of .*spec\.pdf/);
    await call("read_pdf", { path: syllabus_pdf, images: false });
    const started = await start({ syllabus_pdf, course_structure_pdf });
    assert.ok(started.ok, started.text);
    assert.match(started.text, /Course structure PDF: .*structure\.pdf/);
    refused(await start({}), /unfinished audit of this course is already on this computer/);
    assert.match(AUDIT_RULES, /micro-module of the question that the course structure PDF does not have/);
    const prompt = qaCoursePrompt({ course: "Biology", syllabus: "/s.pdf", course_structure: "/c.pdf" });
    assert.match(prompt, /PDF: \/s\.pdf\.\nCourse structure PDF: \/c\.pdf\./);
    assert.match(prompt, /Check every question the course has on the platform/);
});

test("the prompts name the PDFs each job needs, and never ask for a specification", () => {
    const mcqs = createQuestionsPrompt({ exam_questions: "/e.pdf", pdf: "/n.pdf" });
    assert.match(mcqs, /Exam questions PDF: \/e\.pdf\.\nRevision notes PDF: \/n\.pdf\./);
    assert.match(importExamPrompt({ paper: "/p.pdf", mark_scheme: "/m.pdf" }), /Mark scheme: \/m\.pdf\./);
    for (const text of [mcqs, importExamPrompt({}), diagnosticPrompt({})])
        assert.match(text, /do not ask for it/);
});
