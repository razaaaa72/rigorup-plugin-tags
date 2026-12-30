import { seedPictureReceipts } from './helpers/picture-receipts.js';
// 0.9.0 Phase 1: jobs (the 14/16/20 split, pictures, tables and the 60% rule across every save of a job), verified
// references, safe retries, the stricter explanation checks, literal \n, lone $, duplicates across saves,
// inherited module ids, fix_question re-checks and review invalidation, and the second review stage.
// Runs offline: the Rigorup API is faked; reference PDFs are real files in a temporary folder.
// Run from the repository root: node --test server/test/
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { UserFacingError } from "../dist/errors.js";
import { createServer } from "../dist/server.js";
import { explained } from "./helpers/explained.js";
import { referencePdf, referenceTo, referenceWords, startTestJob, notesPdf } from "./helpers/job.js";
import { writePdf } from "./helpers/pdf.js";
import { letterAt, optionOrder } from "../dist/questions/review.js";

const COURSE = "11111111-1111-4111-8111-111111111111";
const MODULE = "22222222-2222-4222-8222-222222222222";
const SUB = "33333333-3333-4333-8333-333333333333";
const SUB2 = "44444444-4444-4444-8444-444444444444";
const MICRO = "55555555-5555-4555-8555-555555555555";
const MODULE2 = "77777777-7777-4777-8777-777777777777";
const SUB3 = "88888888-8888-4888-8888-888888888888";
const MICRO2 = "a1111111-1111-4111-8111-000000000002";
const MICRO3 = "a1111111-1111-4111-8111-000000000003";
const BIOLOGY = "British Cambridge IGCSE Biology Extended (0610)";
const STORAGE = "https://sb.example.test/storage/v1/object";
const MODULES = [
    { id: MODULE, title: "Ecology", sub_modules: [
        { id: SUB, title: "Air Pollution", micro_modules: [{ id: MICRO, title: "Acid rain" }] },
        { id: SUB2, title: "Water Pollution", micro_modules: [{ id: MICRO2, title: "Water Pollution basics" }] },
    ] },
    { id: MODULE2, title: "Cells", sub_modules: [{ id: SUB3, title: "Cell structure", micro_modules: [{ id: MICRO3, title: "Cell structure basics" }] }] },
];

/** The backend's derived id: the same upload_id and key always give the same question (a re-send updates it). */
const derivedId = (uploadId, key) => {
    const h = createHash("sha256").update(`${uploadId}/${key}`).digest("hex");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

/** A fake Rigorup that keeps what it saves, like the backend: ids derived from upload_id and key. */
function fakeContext() {
    const stored = new Map();
    const sent = { imports: [], edits: [], trees: [], inserts: [], publishes: [] };
    const hooks = { failAfterSave: 0 };
    const ctx = {
        config: { env: "test", apiHost: "api.example.test", apiUrl: "https://api.example.test", supabaseUrl: "https://sb.example.test", supabaseAnonKey: "anon", stateDir: mkdtempSync(join(tmpdir(), "rigorup-standards-")) },
        session: { status: async () => ({ signedIn: true, profile: { userId: "u1", email: "reviewer@example.test", phone: null, role: "teacher", organizationId: "org1" } }) },
        api: {
            getCourseTree: async () => ({ course_id: COURSE, course_name: BIOLOGY, modules: MODULES }),
            importQuestions: async (request) => {
                sent.imports.push(request);
                const saved = request.questions.map((row, i) => {
                    const id = derivedId(request.upload_id, row.key ?? i);
                    const created = !stored.has(id);
                    const { question_type, key: _, ...rest } = row;
                    stored.set(id, { id, type: question_type, ...rest, course_id: COURSE, module_id: MODULE, updated_at: "2026-12-20T10:00:00Z" });
                    return { index: i, id, created };
                });
                if (hooks.failAfterSave > 0) {
                    hooks.failAfterSave -= 1;
                    throw new UserFacingError("Rigorup did not answer in time. Try again.");
                }
                return { ok: true, saved, warnings: [] };
            },
            getQuestion: async (id) => (stored.has(id) ? structuredClone(stored.get(id)) : null),
            editParts: async (id, request) => {
                sent.edits.push({ id, request });
                const q = stored.get(id);
                for (const p of request.parts)
                    if (p.id === id)
                        Object.assign(q, Object.fromEntries(Object.entries(p).filter(([k]) => k !== "id")));
                return { ok: true, warnings: [] };
            },
            updateTree: async (request) => {
                sent.trees.push(request);
                stored.set(request.tree.id, { ...request.tree });
                return { ok: true, warnings: [] };
            },
            getTrees: async (ids) => ids.map((id) => stored.get(id)).filter(Boolean),
            getQuestionRows: async (ids) => ids.filter((id) => stored.has(id)).map((id) => ({ id, course_id: COURSE, paragraph_id: null })),
            getCourseForTests: async () => ({ id: COURSE, subject: "Biology", marking_schema: null, marking_schema_id: null, course_structure: { modules: MODULES } }),
            listTests: async () => [],
            insertTest: async (row) => {
                sent.inserts.push(row);
                return { id: `test-${sent.inserts.length}` };
            },
            publishTest: async (id) => {
                sent.publishes.push(id);
            },
            downloadPicture: async () => {
                throw new UserFacingError("no pictures in this test");
            },
        },
    };
    return { ctx, sent, stored, hooks };
}

async function connect(ctx) {
    await seedPictureReceipts(ctx);
    const server = createServer(() => ctx, null);
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "standards-test", version: "1.0.0" });
    await client.connect(clientSide);
    return client;
}

const text = (result) => result.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
const call = async (client, name, args) => {
    const result = await client.callTool({ name, arguments: args });
    return { ok: !result.isError, text: text(result) };
};
const OPTIONS = ["Sulfur dioxide", "Oxygen", "Argon", "Helium"];

/** A new multiple-choice question n with a template explanation; options and stem made distinct by n. */
function mcq(n, extra = {}) {
    const options = OPTIONS.map((o) => `${o} sample ${n}`);
    return {
        key: `q${n}`,
        title: `Acid rain gas ${n}`,
        content: `Which gas released by burning fuel in town number ${n} is the main cause of acid rain in its ${["rivers", "forests", "lakes", "soils", "buildings"][n % 5]}?`,
        question_type: "multiple_choice",
        difficulty: "easy",
        answer_options: options.map((t) => ({ text: t })),
        correct_answers: [0],
        explanation: explained(options, [0]),
        sub_module_id: SUB, micro_module_id: MICRO,
        syllabus_point: `1.${n} Air pollution: sources of sulfur dioxide`,
        ...extra,
    };
}
/** Questions from..to (inclusive), each mirroring reference question n of the job's PDF unless noRef lists it. */
const batch = (job, from, to, { difficulty = "easy", noRef = [] } = {}) => Array.from({ length: to - from + 1 }, (_, i) => {
    const n = from + i;
    return mcq(n, { difficulty, ...(noRef.includes(n) ? {} : { reference: job.ref(n) }) });
});
const SMALL = { count: 10, easy: 10, medium: 0, hard: 0, images: 0, tables: 0, plan_reason: "test plan" };

// ── The explanation, newline and maths checks (quality.js) ────────────────────────────────────────

test("explanation headings must be in order, not empty, and the steps numbered on their own lines", async () => {
    const { explanationProblems } = await import("../dist/questions/quality.js");
    const row = (explanation) => ({ question_type: "multiple_choice", answer_options: OPTIONS.map((t) => ({ text: t })), correct_answers: [1], explanation });
    const good = explained(OPTIONS, [1]);
    assert.deepEqual(explanationProblems(row(good), "q1"), []);
    assert.deepEqual(explanationProblems(row(good.replace("Key terms:", "Key terms and formulas:")), "q1"), []);

    const conceptEnd = good.indexOf("\n\nKey terms:");
    const termsEnd = good.indexOf("\n\nHow to approach:");
    const concept = good.slice(0, conceptEnd);
    const keyTerms = good.slice(conceptEnd + 2, termsEnd);
    const swapped = `${keyTerms}\n\n${concept}\n\n${good.slice(termsEnd + 2)}`;
    assert.match(explanationProblems(row(swapped), "q1").join("\n"), /q1: .*order/);

    const empty = good.replace(/^Given:\n[^\n]*$/m, "Given:");
    assert.match(explanationProblems(row(empty), "q1").join("\n"), /q1: .*Given: is empty/);
    const filler = good.replace(/^Given:\n[^\n]*$/m, "Given:\nN/A");
    assert.match(explanationProblems(row(filler), "q1").join("\n"), /Given: is empty/);

    const merged = good.replace("\nStep 2:", " Step 2:");
    assert.match(explanationProblems(row(merged), "q1").join("\n"), /Step 2: .*own line/);
    const skipped = good.replace("Step 2:", "Step 3:");
    assert.match(explanationProblems(row(skipped), "q1").join("\n"), /Step 3: comes after Step 1/);
});

test("MCQ explanations put each section heading on its own line and separate sections with blank lines", async () => {
    const { explanationProblems } = await import("../dist/questions/quality.js");
    const row = (explanation) => ({ question_type: "multiple_choice", answer_options: OPTIONS.map((text) => ({ text })), correct_answers: [1], explanation });
    const spaced = explained(OPTIONS, [1]);
    const compressed = spaced.replaceAll("\n\n", "\n");

    assert.deepEqual(explanationProblems(row(spaced), "q1"), []);
    assert.match(explanationProblems(row(compressed), "q1").join("\n"), /blank line/);
    assert.match(explanationProblems(row(spaced.replace("Concept:\n", "Concept: The idea is that\n")), "q1").join("\n"), /Concept: on its own line/);
    assert.match(explanationProblems(row(spaced.replace("\n\nKey terms:", "\nKey terms:")), "q1").join("\n"), /blank line/);
});

test('the last line is exactly "Therefore, The correct answer is B." and multi-select letters are read only from the list', async () => {
    const { explanationProblems } = await import("../dist/questions/quality.js");
    const row = (explanation, type = "multiple_choice", correct = [1]) => ({ question_type: type, answer_options: OPTIONS.map((t) => ({ text: t })), correct_answers: correct, explanation });
    const body = explained(OPTIONS, [1]).split("\n").slice(0, -1).join("\n");
    assert.deepEqual(explanationProblems(row(`${body}\nTherefore, The correct answer is B.`), "q1"), []);
    assert.match(explanationProblems(row(`${body}\nTherefore, the correct answer is B.`), "q1").join("\n"), /must be exactly "Therefore, The correct answer is B\."/);
    assert.match(explanationProblems(row(`${body}\n**Therefore, The correct answer is B.**`), "q1").join("\n"), /must be exactly "Therefore, The correct answer is B\."/);
    const withText = explanationProblems(row(`${body}\nTherefore, the correct answer is B. Oxygen`), "q1").join("\n");
    assert.match(withText, /must be exactly "Therefore, The correct answer is B\."/);
    assert.match(explanationProblems(row(`${body}\nTherefore, The correct answer is b.`), "q1").join("\n"), /capital letter/);
    assert.match(explanationProblems(row(`${body}\nTherefore, The correct answer is C.`), "q1").join("\n"), /gives C; the answer key is B/);

    const multi = (last) => explanationProblems(row(`${body}\n${last}`, "multi_select", [0, 2]), "q2").join("\n");
    assert.equal(multi("Therefore, The correct answers are A and C."), "");
    assert.equal(multi("Therefore, The correct answers are A, C."), "");
    assert.match(multi("Therefore, The correct answers are A and C (see Table I)."), /must be exactly "Therefore, The correct answers are A and C\."/);
    assert.match(multi("Therefore, The correct answers are A and D."), /gives A, D; the answer key is A, C/);
});

test("an explanation that contradicts its key, or discusses wrong options, is refused", async () => {
    const { explanationProblems } = await import("../dist/questions/quality.js");
    const row = (explanation) => ({ question_type: "multiple_choice", answer_options: OPTIONS.map((t) => ({ text: t })), correct_answers: [1], explanation });
    const good = explained(OPTIONS, [1]);
    const contradicts = good.replace(/^Step 2: .*$/m, "Step 2: Comparing the options with the definition, so the answer is C, which matches every part of it.");
    assert.match(explanationProblems(row(contradicts), "q1").join("\n"), /q1: .*Step 2.* names C as the answer; the key is B/);
    const wrongOption = good.replace(/^Step 2: .*$/m, "Step 2: Compare the options with the definition. C is wrong because argon is a noble gas and does not react.");
    assert.match(explanationProblems(row(wrongOption), "q1").join("\n"), /discusses the wrong options/);
    const agrees = good.replace(/^Step 2: .*$/m, "Step 2: Compare each option with the definition, so the answer is B because only oxygen agrees with every part of it.");
    assert.deepEqual(explanationProblems(row(agrees), "q1"), []);
});

test("a literal \\n is refused in every text, while LaTeX commands such as \\nu, \\neq and \\nabla are kept", async () => {
    const { literalNewlineProblems, rowTextProblems } = await import("../dist/questions/quality.js");
    assert.match(literalNewlineProblems("Step 1: add.\\nStep 2: divide.", "q1 explanation").join(), /q1 explanation: .*literal \\n/);
    assert.match(literalNewlineProblems("Table:\\n| a | b |", "q1 content").join(), /literal \\n/);
    for (const ok of ["\\(\\nu = 5\\)", "\\(a \\neq b\\)", "\\(\\nabla f\\)", "\\(x \\not\\in A\\)", "\\(\\neg p\\)", "Two lines\nreal newline", "\\(\\notin\\)"])
        assert.deepEqual(literalNewlineProblems(ok, "q1"), [], ok);
    const row = { question_type: "multiple_choice", content: "Which?\\nChoose one.", answer_options: [{ text: "A\\n" }, { text: "B" }], correct_answers: [0], explanation: "x" };
    const found = rowTextProblems(row, "q9").join("\n");
    assert.match(found, /q9 content/);
    assert.match(found, /q9 option A/);
});

test("a lone $ that opens maths and never closes is refused; money and closed maths are not", async () => {
    const { mathsProblems } = await import("../dist/questions/quality.js");
    assert.match(mathsProblems("Find $x^2 when x = 3.", "q1 content").join(), /q1 content: a \$ is not closed/);
    for (const ok of ["It costs $5 and $10.", "It costs \\$5.", "Find $x^{2}$ when $x = 3$.", "$240$ apples", "Price: $3.50", "The bar is $3.6\\text{ cm}$ long."])
        assert.deepEqual(mathsProblems(ok, "q1"), [], ok);
});

test("math expressions use one KaTeX-checked dollar span and raw expressions are refused", async () => {
    const { mathsProblems } = await import("../dist/questions/quality.js");
    for (const raw of ["Calculate 5^2.", "Find x^3 when x is known.", "Calculate 3x + 2.", "Evaluate sqrt(25).", "Calculate 5 + 3.", "Find the difference 5 - 3.", "Calculate 5-3.", "Use \\frac{1}{2}.", "Use \\(x^2\\).", "Use $$x^2$$.", "Evaluate $\\notARealKaTeXCommand{x}$.", "Evaluate $\\frac{1}{2$."]) {
        assert.notDeepEqual(mathsProblems(raw, "q1 content"), [], raw);
    }
    for (const valid of [
        "Calculate $5^{2}$.",
        "Find $x^{3}$ when $x$ is known.",
        "Evaluate $\\sqrt{25}$.",
        "Use $\\frac{1}{2}$.",
        "Calculate $5 \\times 3$.",
        "The experiment costs $5 and the second costs $10.",
        "A filter costs $5. Which gas does it remove? $\\mathrm{SO}_{2}$.",
        "Step 1 - and then repeat the measurement.",
        "The interval runs from 3–5 days.",
        "Plain prose with no mathematical expression.",
    ]) {
        assert.deepEqual(mathsProblems(valid, "q1 content"), [], valid);
    }
});

test("math validation reaches nested question parts and marking-scheme text", async () => {
    const { treeMathsProblems } = await import("../dist/questions/quality.js");
    const problems = treeMathsProblems({
        type: "open_ended",
        rubric: { model_answer: "Calculate 2^3 to obtain the answer." },
        parts: [{ part_label: "a", content: "Evaluate sqrt(16)." }],
    }, "question 1");
    assert.match(problems.join("\n"), /rubric model_answer/);
    assert.match(problems.join("\n"), /part a content/);
});

test("math inside KaTeX uses braced powers and subscripts, fractions and times commands", async () => {
    const { mathsProblems } = await import("../dist/questions/quality.js");
    for (const raw of ["Calculate $x^2$.", "Name $H_2O$.", "Evaluate $1/2$.", "Calculate $5 * 3$.", "Calculate $5 × 3$."]) {
        assert.notDeepEqual(mathsProblems(raw, "q1"), [], raw);
    }
    for (const valid of ["Calculate $x^{2}$.", "Name $H_{2}O$.", "Evaluate $\\frac{1}{2}$.", "Calculate $5 \\times 3$."]) {
        assert.deepEqual(mathsProblems(valid, "q1"), [], valid);
    }
});

test("numbers-only repeats are duplicates only with the same syllabus point and difficulty; near-identical rewording is caught", async () => {
    const { duplicateProblems } = await import("../dist/questions/quality.js");
    const keyOf = (row, i) => row.key ?? `q${i + 1}`;
    const q = (key, content, extra = {}) => ({ key, content, answer_options: [{ text: "1" }, { text: "2" }, { text: "3" }, { text: "4" }], difficulty: "easy", syllabus_point: "2.1 Speed", ...extra });
    assert.deepEqual(duplicateProblems([q("a", "A car travels 20 m in 4 s. Find its speed."), q("b", "A car travels 30 m in 5 s. Find its speed.", { difficulty: "hard" })], keyOf), []);
    assert.match(duplicateProblems([q("a", "A car travels 20 m in 4 s. Find its speed."), q("b", "A car travels 30 m in 5 s. Find its speed.")], keyOf).join(), /b: the same question as a with only the numbers changed/);
    const near = duplicateProblems([
        q("a", "A small toy car travels along a straight track for 20 m in 4 s at a steady pace. Find its average speed."),
        q("b", "A small toy car moves along a straight track for 20 m in 4 s at a steady pace. Find its average speed."),
    ], keyOf).join();
    assert.match(near, /b: nearly the same question as a/);
    const table = "| Time / s | 0 | 1 | 2 |\n| --- | --- | --- | --- |\n| Distance / m | 0 | 5 | 10 |";
    assert.deepEqual(duplicateProblems([q("a", `${table}\nWhat is the speed?`), q("b", `${table}\nHow far did it go in the first second?`)], keyOf), []);
    const earlier = [{ key: "old1", text: "a car travels 20 m in 4 s. find its speed. | 1 | 2 | 3 | 4", content: "A car travels 20 m in 4 s. Find its speed.", difficulty: "easy", point: "2.1 speed" }];
    assert.match(duplicateProblems([q("c", "A car travels 20 m in 4 s. Find its speed.")], keyOf, earlier).join(), /c: the same question as old1, saved earlier in this job/);
});

test("module ids are checked as the parts inherit them from the question", async () => {
    const { courseMap, treeMappingProblems } = await import("../dist/questions/quality.js");
    const map = courseMap({ modules: MODULES });
    assert.deepEqual(treeMappingProblems(map, { module_id: MODULE, sub_module_id: SUB, parts: [{ part_label: "(a)", micro_module_id: MICRO }] }, "Q1"), []);
    assert.match(treeMappingProblems(map, { module_id: MODULE2, parts: [{ part_label: "(a)", sub_module_id: SUB }] }, "Q2").join(), /Q2 part \(a\): sub_module_id is not under module_id .*inherited from the question/);
    assert.match(treeMappingProblems(map, { module_id: MODULE, sub_module_id: SUB2, parts: [{ part_label: "(b)", micro_module_id: MICRO }] }, "Q3").join(), /Q3 part \(b\): micro_module_id is not under sub_module_id .*inherited/);
});

// ── Jobs: the whole job's plan, across every save ─────────────────────────────────────────────────

test("new questions need a job; start_job sets the standard plan of 50 (14/16/20, 3 pictures, 3 tables, 30 references)", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const none = await call(client, "save_questions", { course: COURSE, questions: [mcq(1)] });
    assert.equal(none.ok, false);
    assert.match(none.text, /start_job/);

    const job = await startTestJob(client, COURSE);
    assert.match(job.text, /50 questions: 14 easy, 16 medium, 20 hard/);
    assert.match(job.text, /at least 3 picture questions, at least 3 table questions/);
    assert.match(job.text, /at least 30 questions mirror a verified reference question/);

    const more = await startTestJob(client, COURSE, { exam_images: 5 });
    assert.match(more.text, /at least 5 picture questions \(the exam questions PDF has 5\)/);
    const noPdf = await call(client, "start_job", { course: COURSE, exam_questions_pdf: referencePdf(5, "unread.pdf"), revision_notes_pdf: notesPdf() });
    assert.equal(noPdf.ok, false);
    assert.match(noPdf.text, /read it with read_pdf first/);
});

test("the 60% rule holds across small saves: a save that leaves too few questions for the references is refused", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const job = await startTestJob(client, COURSE, SMALL);
    assert.match(job.text, /at least 6 questions mirror a verified reference/);
    // 5 without references would leave 5 questions for the 6 references still needed.
    const five = await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: batch(job, 1, 5, { noRef: [1, 2, 3, 4, 5] }) });
    assert.equal(five.ok, false);
    assert.match(five.text, /Nothing saved\. .*6 more questions with a verified reference are needed, but only 5 would be left/);
    assert.equal(sent.imports.length, 0);
    const four = await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: batch(job, 1, 4, { noRef: [1, 2, 3, 4] }) });
    assert.ok(four.ok, four.text);
    assert.match(four.text, /Job jb-[0-9a-f]{6}: 4 of 10 saved\. easy 4\/10.*references 0\/6/);
    const rest = await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: batch(job, 5, 10, { noRef: [5] }) });
    assert.equal(rest.ok, false);
    assert.match(rest.text, /1 more question with a verified reference is needed, but only 0 would be left/);
    const done = await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: batch(job, 5, 10) });
    assert.ok(done.ok, done.text);
    assert.match(done.text, /10 of 10 saved.*complete/s);
});

test("every question of a planned job needs a difficulty, or the split could be dodged", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const job = await startTestJob(client, COURSE, SMALL);
    const { difficulty: _, ...row } = mcq(1, { reference: job.ref(1) });
    const refused = await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: [row] });
    assert.equal(refused.ok, false);
    assert.match(refused.text, /difficulty .*q1/);
    assert.equal(sent.imports.length, 0);
});

test("a save beyond the job's difficulty plan, or beyond its size, is refused", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const job = await startTestJob(client, COURSE, { count: 10 });
    assert.match(job.text, /10 questions: 3 easy, 3 medium, 4 hard/);
    const easy = await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: batch(job, 1, 4) });
    assert.equal(easy.ok, false);
    assert.match(easy.text, /4 easy questions would make 4; the plan has 3/);
    const pictures = await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: [...batch(job, 1, 3), ...batch(job, 4, 6, { difficulty: "medium" }), ...batch(job, 7, 10, { difficulty: "hard" })] });
    assert.equal(pictures.ok, false);
    assert.match(pictures.text, /1 more picture question is needed, but only 0 would be left/);
});

test("references are verified against the PDF itself: unread, missing page, wrong words and other PDFs are refused; a scanned page does not count", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const job = await startTestJob(client, COURSE, SMALL);
    const save = (reference) => call(client, "save_questions", { course: COURSE, job_code: job.code, questions: [mcq(1, { reference })] });

    const page = await save({ ...job.ref(1), page: 40 });
    assert.equal(page.ok, false);
    assert.match(page.text, /q1 reference: .*has 6 pages/);
    const words = await save({ ...job.ref(1), quote: "Describe the structure of a plant cell wall and its function" });
    assert.equal(words.ok, false);
    assert.match(words.text, /q1 reference: the quote is not on page 1/);
    const label = await save({ ...job.ref(1), question: "99" });
    assert.equal(label.ok, true);
    assert.match(label.text, /could not be uniquely associated with question 99/);
    assert.match(label.text, /references 0\/6/);
    const other = referencePdf(10, "other.pdf");
    await client.callTool({ name: "read_pdf", arguments: { path: other, images: false } });
    const elsewhere = await save(referenceTo(other, 1));
    assert.equal(elsewhere.ok, false);
    assert.match(elsewhere.text, /not one of this job's reference PDFs/);
    const typed = await save("Exam questions p.3 Q4(b)");
    assert.equal(typed.ok, false);
    assert.match(typed.text, /\{pdf, page, question, quote\}/);

    // A scan: the page has no text, so the reference cannot be checked in code and does not count.
    const scanned = writePdf("scan.pdf", [[]]);
    const { ctx: ctx2 } = fakeContext();
    const client2 = await connect(ctx2);
    const job2 = await startTestJob(client2, COURSE, { ...SMALL, count: 3, easy: 3 }, { pdf: scanned });
    const unread = await call(client2, "save_questions", { course: COURSE, job_code: job2.code, questions: [mcq(1, { reference: { pdf: scanned, page: 1, question: "1", quote: referenceWords(1) } })] });
    assert.ok(unread.ok, unread.text);
    assert.match(unread.text, /page 1 of scan\.pdf has no text \(a scan\)/);
    assert.match(unread.text, /does not count as a verified reference/);
    assert.match(unread.text, /references 0\/2/);
});

test("a retry after a save that timed out updates the same drafts instead of making new ones", async () => {
    const { ctx, stored, hooks } = fakeContext();
    const client = await connect(ctx);
    const job = await startTestJob(client, COURSE, SMALL);
    hooks.failAfterSave = 1; // the backend saves, then the answer is lost
    const first = await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: batch(job, 1, 6) });
    assert.equal(first.ok, false);
    assert.match(first.text, /did not answer in time/);
    assert.equal(stored.size, 6);
    const again = await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: batch(job, 1, 6) });
    assert.ok(again.ok, again.text);
    assert.equal(stored.size, 6, "no duplicate drafts");
    assert.match(again.text, /6 updated an earlier draft/);
    assert.match(again.text, /6 of 10 saved/);
    const twice = await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: batch(job, 1, 6) });
    assert.ok(twice.ok, twice.text);
    assert.match(twice.text, /6 of 10 saved/);
    assert.doesNotMatch(twice.text, /review_code/, "questions already in a review are not reviewed twice");

    const reused = await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: [mcq(1, { content: "Describe the main stages in the life cycle of a flowering plant from seed to fruit.", reference: job.ref(1) })] });
    assert.equal(reused.ok, false);
    assert.match(reused.text, /q1: this key is an earlier question of this job/);
});

test("a duplicate of a question saved earlier in the job is refused", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const job = await startTestJob(client, COURSE, SMALL);
    assert.ok((await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: batch(job, 1, 4) })).ok);
    const copy = { ...mcq(2), key: "q20", reference: job.ref(5) };
    const dup = await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: [copy] });
    assert.equal(dup.ok, false);
    assert.match(dup.text, /q20: the same question as q2, saved earlier in this job/);
});

// ── fix_question re-checks, and a fix makes the earlier review results void ───────────────────────

test("fix_question checks what it changes, and a fix voids the question's review results", async () => {
    const { ctx, stored, sent } = fakeContext();
    const client = await connect(ctx);
    const job = await startTestJob(client, COURSE, { ...SMALL, count: 1, easy: 1 });
    const saved = await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: batch(job, 1, 1) });
    const rv = /review_code "(rv-[0-9a-f]{6})"/.exec(saved.text)[1];
    const id = [...stored.keys()][0];
    await reviewAll(client, rv, stored);
    assert.ok((await call(client, "check_explanations", { review_code: rv, checks: [{ number: 1, explanation: "consistent", reference: "similar", same_as: [] }] })).ok);
    assert.match((await call(client, "review_questions", { review_code: rv })).text, /is finished: nothing is left to check/);

    const newline = await call(client, "fix_question", { question: id, if_updated_at: "x", parts: [{ id, content: "Which gas?\\nChoose one." }] });
    assert.equal(newline.ok, false);
    assert.match(newline.text, /literal \\n/);
    const badLast = await call(client, "fix_question", { question: id, if_updated_at: "x", parts: [{ id, explanation: explained(OPTIONS, [0]).replace("is A.", "is A. Sulfur dioxide") }] });
    assert.equal(badLast.ok, false);
    assert.match(badLast.text, /must be exactly "Therefore, The correct answer is A\."/);
    assert.equal(sent.edits.length, 0);

    const fixed = await call(client, "fix_question", { question: id, if_updated_at: "x", parts: [{ id, content: "Which gas released by burning coal is the main cause of acid rain?" }] });
    assert.ok(fixed.ok, fixed.text);
    assert.match(fixed.text, /Review 1 of rv-[0-9a-f]{6} must be checked again/);
    const again = await call(client, "review_questions", { review_code: rv });
    assert.match(again.text, /Review 1\./);
    assert.match(again.text, /Answer keys and explanations are hidden/);
});

test("fix_question checks malformed MCQ explanations inside a whole question tree", async () => {
    const { ctx, stored, sent } = fakeContext();
    const id = "cccccccc-cccc-4ccc-8ccc-000000000002";
    const tree = {
        id, type: "composite", title: "Grouped question", content: "Choose the correct method.",
        module_id: MODULE, sub_module_id: SUB, micro_module_id: MICRO, updated_at: "x", course_id: COURSE,
        parts: [{ id: "dddddddd-dddd-4ddd-8ddd-000000000002", part_label: "a", type: "multiple_choice", content: "Which method?", points: 1,
            answer_options: OPTIONS.map((text) => ({ text })), correct_answers: [0], explanation: explained(OPTIONS, [0]) }],
    };
    stored.set(id, structuredClone(tree));
    const client = await connect(ctx);
    const edited = structuredClone(tree);
    edited.parts[0].explanation = "Step 1: Recall the definition. Step 2: Match it to the options. Therefore, the correct answer is A.";
    const result = await call(client, "fix_question", { question: id, if_updated_at: "x", tree: edited });
    assert.equal(result.ok, false, result.text);
    assert.match(result.text, /question part a: the explanation misses Concept:/i);
    assert.equal(sent.trees.length, 0);
});

test("fix_question on an older question changes its text without demanding the new explanation format", async () => {
    const { ctx, stored } = fakeContext();
    const id = "cccccccc-cccc-4ccc-8ccc-000000000001";
    stored.set(id, { id, type: "multiple_choice", title: "Old", content: "Old text", answer_options: [{ text: "a" }, { text: "b" }], correct_answers: [0], explanation: "Because a.", updated_at: "x" });
    const client = await connect(ctx);
    const fixed = await call(client, "fix_question", { question: id, if_updated_at: "x", parts: [{ id, content: "New text" }] });
    assert.ok(fixed.ok, fixed.text);
});

// ── The second review stage: the explanation and the reference ────────────────────────────────────

/** Stage 1 for every question of a review: answers that agree with the key, all in syllabus. */
async function reviewAll(client, rv, stored) {
    for (let from = 1; ; from += 8) {
        const sheet = await call(client, "review_questions", { review_code: rv, from });
        if (!/Answer keys and explanations are hidden/.test(sheet.text))
            return sheet;
        const answers = [];
        for (const block of sheet.text.split(/\n(?=Review \d+\.)/)) {
            const number = Number(/^Review (\d+)\./.exec(block)?.[1]);
            if (!number)
                continue;
            const letter = /^([P-Z])\) Sulfur dioxide/m.exec(block)?.[1];
            answers.push({ number, choice: letter, syllabus: "in" });
        }
        const checked = await call(client, "check_review_answers", { review_code: rv, answers });
        assert.ok(checked.ok, checked.text);
        if (!/Still to check/.test(checked.text))
            return checked;
    }
}

test("after the answers, the review shows each key, explanation and reference page for a second check; its flags block publication", async () => {
    const { ctx, stored, sent } = fakeContext();
    const client = await connect(ctx);
    const job = await startTestJob(client, COURSE, { ...SMALL, count: 2, easy: 2 });
    const saved = await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: batch(job, 1, 2) });
    assert.ok(saved.ok, saved.text);
    const rv = /review_code "(rv-[0-9a-f]{6})"/.exec(saved.text)[1];
    const set = /"(qs-[0-9a-f]{6})"/.exec(saved.text)[1];
    const stage1 = await reviewAll(client, rv, stored);
    assert.match(stage1.text, /check_explanations/);

    const early = await call(client, "create_tests", { course: COURSE, set_codes: [set] });
    assert.equal(early.ok, false);
    assert.match(early.text, /Finish the review first/);

    const sheet = await call(client, "review_questions", { review_code: rv });
    assert.match(sheet.text, /Explanation check/);
    assert.match(sheet.text, /Answer key: A\) Sulfur dioxide sample 1/);
    assert.match(sheet.text, /Therefore, The correct answer is A\./);
    assert.match(sheet.text, /Reference: question 1, page 1 of .*exam-questions\.pdf/);
    assert.match(sheet.text, new RegExp(referenceWords(1)));
    assert.match(sheet.text, /How to approach:/);

    const missingNote = await call(client, "check_explanations", { review_code: rv, checks: [{ number: 1, explanation: "inconsistent", reference: "similar", same_as: [] }] });
    assert.equal(missingNote.ok, false);
    assert.match(missingNote.text, /note/);
    const noneButHasRef = await call(client, "check_explanations", { review_code: rv, checks: [{ number: 1, explanation: "consistent", reference: "none", same_as: [] }] });
    assert.equal(noneButHasRef.ok, false);
    assert.match(noneButHasRef.text, /has a reference/);

    const checks = await call(client, "check_explanations", { review_code: rv, checks: [
        { number: 1, explanation: "consistent", reference: "similar", same_as: [] },
        { number: 2, explanation: "consistent", reference: "not_similar", same_as: [], note: "The reference asks about rates; this question asks about a gas." },
    ] });
    assert.ok(checks.ok, checks.text);
    assert.match(checks.text, /Review 2.*not similar/);
    assert.match(checks.text, /Review finished\. Flagged: Review 2/);

    const made = await call(client, "create_tests", { course: COURSE, set_codes: [set] });
    assert.equal(made.ok, false);
    assert.match(made.text, /review flagged Review 2/);
    assert.equal(sent.publishes.length, 0);
});

test("removing an image invalidates the old review and the job's image count", async () => {
    const { ctx, stored, sent } = fakeContext();
    const client = await connect(ctx);
    const job = await startTestJob(client, COURSE, { ...SMALL, count: 2, easy: 2, images: 1 });
    const questions = batch(job, 1, 2);
    questions[0].image_url = "https://sb.example.test/storage/v1/object/public/question-images/u1/diagram.png";
    const saved = await call(client, "save_questions", { course: COURSE, job_code: job.code, questions });
    assert.ok(saved.ok, saved.text);
    const rv = /review_code "(rv-[0-9a-f]{6})"/.exec(saved.text)[1];
    const set = /"(qs-[0-9a-f]{6})"/.exec(saved.text)[1];
    await reviewAll(client, rv, stored);
    const checks = [1, 2].map((number) => ({ number, explanation: "consistent", reference: "similar", same_as: [] }));
    assert.ok((await call(client, "check_explanations", { review_code: rv, checks })).ok);
    const [id, question] = [...stored.entries()][0];
    delete question.image_url;
    question.updated_at = "2026-12-20T12:00:00Z";
    const create = () => call(client, "create_tests", { course: COURSE, set_codes: [set] });
    assert.match((await create()).text, /changed or has no saved version/);
    const answer = { number: 1, choice: letterAt(optionOrder(id, 4).indexOf(0)), syllabus: "in" };
    assert.ok((await call(client, "check_review_answers", { review_code: rv, answers: [answer] })).ok);
    assert.match((await create()).text, /Finish the review first/, "the old explanation check must be cleared");
    assert.ok((await call(client, "check_explanations", { review_code: rv, checks: [checks[0]] })).ok);
    assert.match((await create()).text, /0 of 1 picture questions/);
    assert.equal(sent.inserts.length, 0);
});

test("exam picture references raise the image target and uncertain visual counts are flagged", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const pdf = writePdf("exam-with-figures.pdf", [[
        "1 Study Fig. 1 for the first experiment.", "2 Use Fig. 2 for the second experiment.",
        "3 Compare the graph with the data.", "4 Describe the diagram in Fig. 4.",
    ]]);
    const notes = notesPdf();
    for (const path of [pdf, notes])
        assert.ok((await call(client, "read_pdf", { path, images: false })).ok);
    const started = await call(client, "start_job", { course: COURSE, exam_questions_pdf: pdf, revision_notes_pdf: notes,
        ...SMALL, exam_images: 1 });
    assert.ok(started.ok, started.text);
    assert.match(started.text, /at least 4 picture questions/);
    assert.match(started.text, /needs visual confirmation/);
    const code = /job_code "(jb-[0-9a-f]{6})"/.exec(started.text)[1];
    const review = { job_code: code, pages: [{ page: 1, questions: [1, 2, 3, 4] }], note: "Checked the page picture." };
    assert.match((await call(client, "record_exam_image_count", review)).text, /images true/);
    assert.ok((await call(client, "read_pdf", { path: pdf, images: true })).ok);
    assert.match((await call(client, "record_exam_image_count", { ...review, pages: [{ page: 1, questions: [1, 2, 3] }] })).text, /below the previously detected/);
    assert.match((await call(client, "record_exam_image_count", review)).text, /Recorded a visual review of 4 picture questions/);
});

test("focused tests are not made while the job is incomplete", async () => {
    const { ctx, stored } = fakeContext();
    const client = await connect(ctx);
    const job = await startTestJob(client, COURSE, { ...SMALL, count: 4, easy: 4 });
    const saved = await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: batch(job, 1, 3) });
    const rv = /review_code "(rv-[0-9a-f]{6})"/.exec(saved.text)[1];
    const set = /"(qs-[0-9a-f]{6})"/.exec(saved.text)[1];
    await reviewAll(client, rv, stored);
    await call(client, "check_explanations", { review_code: rv, checks: [1, 2, 3].map((number) => ({ number, explanation: "consistent", reference: "similar", same_as: [] })) });
    const made = await call(client, "create_tests", { course: COURSE, set_codes: [set] });
    assert.equal(made.ok, false);
    assert.match(made.text, /job jb-[0-9a-f]{6} is not complete: 3 of 4 saved/);
});

test("the picture count follows the questions of each section and names what is missing or too low", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const pdf = writePdf("sections.pdf", [
        ["Easy Questions", "1 Study the image of the leaf below."], ["Medium Questions", "1 Study the graph below."],
        ["Hard Questions", "1 Study the micrograph below.", "2 State one use of glucose."],
    ]);
    const notes = notesPdf();
    for (const path of [pdf, notes])
        assert.ok((await call(client, "read_pdf", { path, images: true })).ok);
    const started = await call(client, "start_job", { course: COURSE, exam_questions_pdf: pdf, revision_notes_pdf: notes, ...SMALL, exam_images: 3 });
    const job_code = /job_code "(jb-[0-9a-f]{6})"/.exec(started.text)[1];
    const pages = [1, 2, 3].map((page) => ({ page, questions: [1] }));
    const record = (list) => call(client, "record_exam_image_count", { job_code, pages: list, note: "Looked at every page." });
    assert.match((await record(pages.slice(0, 1))).text, /Missing pages: 2, 3/);
    assert.match((await record([pages[0], pages[1], { page: 3, questions: [] }])).text, /counted 2[^\n]*p\.1 Q1, p\.2 Q1[\s\S]*below the previously detected/);
    assert.match((await record(pages)).text, /Recorded a visual review of 3 picture questions/);
});

const jobEntry = async (ctx, code, key) => {
    const { readFile } = await import("node:fs/promises");
    return JSON.parse(await readFile(join(ctx.config.stateDir, "jobs.json"), "utf8")).jobs.find((j) => j.code === code).saved[key];
};

test("a fixed question keeps its verified reference, is reviewed again, and can be given a new reference", async () => {
    const { ctx, stored } = fakeContext();
    const client = await connect(ctx);
    const job = await startTestJob(client, COURSE, { ...SMALL, count: 1, easy: 1 });
    const saved = await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: batch(job, 1, 1) });
    const rv = /review_code "(rv-[0-9a-f]{6})"/.exec(saved.text)[1];
    const id = [...stored.keys()][0];
    await reviewAll(client, rv, stored);
    const fix = (extra) => call(client, "fix_question", { question: id, if_updated_at: "x", parts: [{ id, content: "Which gas released by burning coal is the main cause of acid rain?" }], ...extra });

    const fixed = await fix();
    assert.ok(fixed.ok, fixed.text);
    assert.match(fixed.text, /must be checked again/);
    assert.match(fixed.text, /reference[^\n]*still counts/i);
    assert.equal((await jobEntry(ctx, job.code, "q1")).verified, true);
    assert.equal((await jobEntry(ctx, job.code, "q1")).reference_verified, true);

    const wrong = await fix({ reference: { ...job.ref(2), quote: "Words that are certainly not printed on this page" } });
    assert.equal(wrong.ok, false);
    assert.match(wrong.text, /Not saved[\s\S]*the quote is not on page/);
    const changed = await fix({ reference: job.ref(3) });
    assert.ok(changed.ok, changed.text);
    assert.equal((await jobEntry(ctx, job.code, "q1")).reference.question, "3");
    await reviewAll(client, rv, stored);
    const sheet = await call(client, "review_questions", { review_code: rv });
    assert.match(sheet.text, /process number 3/, "the review shows the new reference");
});

test("a fixed question from an earlier release finds its reference in its review; one without any does not count", async () => {
    const { readFile, writeFile } = await import("node:fs/promises");
    const { ctx, stored } = fakeContext();
    const client = await connect(ctx);
    const job = await startTestJob(client, COURSE, { ...SMALL, count: 1, easy: 1 });
    await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: batch(job, 1, 1) });
    const id = [...stored.keys()][0];
    const forget = async (name, change) => {
        const file = join(ctx.config.stateDir, name);
        const data = JSON.parse(await readFile(file, "utf8"));
        change(data);
        await writeFile(file, JSON.stringify(data));
    };
    const fix = (word) => call(client, "fix_question", { question: id, if_updated_at: "x", parts: [{ id, content: `Which gas released by burning ${word} is the main cause of acid rain?` }] });
    await forget("jobs.json", (d) => { delete d.jobs[0].saved.q1.reference; });
    assert.ok((await fix("coal")).ok);
    assert.equal((await jobEntry(ctx, job.code, "q1")).verified, true);
    await forget("jobs.json", (d) => { delete d.jobs[0].saved.q1.reference; });
    await forget("reviews.json", (d) => { d.reviews[0].refs = [null]; });
    const lost = await fix("oil");
    assert.match(lost.text, /no verified reference/i);
    assert.equal((await jobEntry(ctx, job.code, "q1")).verified, false);
});

test("continuing a job counts references an earlier release wrongly rejected, and only those that check out", async () => {
    const { readFile, writeFile } = await import("node:fs/promises");
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const job = await startTestJob(client, COURSE, { ...SMALL, count: 4, easy: 4 });
    await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: batch(job, 1, 2) });
    const file = join(ctx.config.stateDir, "jobs.json");
    const data = JSON.parse(await readFile(file, "utf8"));
    for (const q of Object.values(data.jobs[0].saved)) {
        q.verified = q.reference_verified = false;
        delete q.reference;
    }
    data.jobs[0].plugin_version = "0.14.0";
    data.jobs[0].saved.q2.reference = { ...job.ref(2), question: "9" };
    await writeFile(file, JSON.stringify(data));
    const saved = await call(client, "save_questions", { course: COURSE, job_code: job.code, questions: batch(job, 3, 3) });
    assert.ok(saved.ok, saved.text);
    assert.equal((await jobEntry(ctx, job.code, "q1")).verified, true);
    assert.equal((await jobEntry(ctx, job.code, "q2")).verified, false);
    assert.match(saved.text, /references 2\/3/);
});
