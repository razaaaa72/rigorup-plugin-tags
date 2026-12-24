// The Question Bank Quality Standards (0.8.0): reference material and the 60% rule, the 50 / 3 / 3 distribution,
// the beginner-friendly explanation template, and the checks made in code before anything is saved
// (explanations, answer-explanation match, duplicates, maths markers, module mapping).
// Runs offline: the Rigorup API is faked.
// Run from the repository root: node --test server/test/
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { skillMarkdown } from "../dist/guidance.js";
import { createServer } from "../dist/server.js";
import { explained } from "./helpers/explained.js";
import { startTestJob, withJobs } from "./helpers/job.js";
import { withPaperFixtures } from "./helpers/paper.js";
import { withSnapshotApi } from "./helpers/snapshots.js";

const COURSE = "11111111-1111-4111-8111-111111111111";
const MODULE = "22222222-2222-4222-8222-222222222222";
const SUB = "33333333-3333-4333-8333-333333333333";
const SUB2 = "44444444-4444-4444-8444-444444444444";
const MICRO = "55555555-5555-4555-8555-555555555555";
const MICRO2 = "66666666-6666-4666-8666-666666666666";
const MODULE2 = "77777777-7777-4777-8777-777777777777";
const SUB3 = "88888888-8888-4888-8888-888888888888";
const MICRO3 = "a1111111-1111-4111-8111-000000000003";
const BIOLOGY = "British Cambridge IGCSE Biology Extended (0610)";

function fakeContext() {
    const sent = { imports: [], trees: [] };
    let next = 0;
    const ctx = {
        config: { env: "test", apiHost: "api.example.test", apiUrl: "https://api.example.test", supabaseUrl: "https://sb.example.test", supabaseAnonKey: "anon", stateDir: mkdtempSync(join(tmpdir(), "rigorup-quality-")) },
        session: {
            status: async () => ({ signedIn: true, profile: { userId: "u1", email: "reviewer@example.test", phone: null, role: "teacher", organizationId: "org1" } }),
        },
        api: {
            getCourseTree: async () => ({
                course_id: COURSE,
                course_name: BIOLOGY,
                modules: [
                    {
                        id: MODULE,
                        title: "Ecology",
                        sub_modules: [
                            { id: SUB, title: "Air Pollution", micro_modules: [{ id: MICRO, title: "Acid rain" }] },
                            { id: SUB2, title: "Water Pollution", micro_modules: [{ id: MICRO2, title: "Eutrophication" }] },
                        ],
                    },
                    { id: MODULE2, title: "Cells", sub_modules: [{ id: SUB3, title: "Cell structure", micro_modules: [{ id: MICRO3, title: "Cell structure basics" }] }] },
                ],
            }),
            importQuestions: async (request) => {
                sent.imports.push(request);
                return { ok: true, saved: request.questions.map((_, i) => ({ index: i, id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(++next).padStart(12, "0")}`, created: true })), warnings: [] };
            },
            saveTree: async (request) => {
                sent.trees.push(request);
                return { ok: true, id: `bbbbbbbb-bbbb-4bbb-8bbb-${String(++next).padStart(12, "0")}`, created: true, warnings: [] };
            },
            getQuestion: async () => null,
        },
    };
    return { ctx, sent };
}

async function connect(ctx) {
    withSnapshotApi(ctx);
    const server = createServer(() => ctx, null);
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "quality-test", version: "1.0.0" });
    await client.connect(clientSide);
    return withPaperFixtures(withJobs(client));
}

async function prompt(name, args = {}) {
    const client = await connect(fakeContext().ctx);
    const { messages } = await client.getPrompt({ name, arguments: args });
    return messages.map((m) => m.content.text).join("\n");
}

const text = (result) => result.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");

async function refusal(client, name, args) {
    try {
        const result = await client.callTool({ name, arguments: args });
        return result.isError ? text(result) : null;
    }
    catch (error) {
        return String(error?.message ?? error);
    }
}

const OPTIONS = ["Sulfur dioxide", "Oxygen", "Nitrogen", "Argon"];
const mcq = (key, extra = {}) => ({
    key,
    title: `Acid rain ${key}`,
    content: `Which gas released by burning coal causes acid rain? (${key})`,
    question_type: "multiple_choice",
    answer_options: OPTIONS.map((t) => ({ text: t })),
    correct_answers: [0],
    difficulty: "easy",
    explanation: explained(OPTIONS, [0]),
    sub_module_id: SUB, micro_module_id: MICRO,
    syllabus_point: "Air pollution: sulfur dioxide and acid rain",
    ...extra,
});
const PAPER = { kind: "mcq", month: "May/June", year: "2025", paper_number: "Paper 2", paper_code: "0610/22" };

// ---------- Prompts ----------

test("new MCQs default to 50: 14 easy, 16 medium, 20 hard, with at least 3 picture and 3 table questions", async () => {
    for (const text of [await prompt("create_questions")]) {
        assert.match(text, /Generate exactly 50 unique questions/);
        assert.match(text, /Totals: 14 easy, 16 medium, 20 hard/);
        assert.match(text, /At least 3 of the 50 questions are picture questions/);
        assert.match(text, /At least 3 of the 50 questions use a table/);
        assert.doesNotMatch(text, /About 8 of the 55/);
    }
    const twenty = await prompt("create_questions", { count: "20" });
    assert.match(twenty, /Generate exactly 20 unique questions/);
    assert.match(twenty, /At least 1 of the 20 questions is a picture question/);
    assert.match(twenty, /At least 12 of the 20 questions/);
});

test("new MCQs use the exam questions PDF, the revision notes and an optional textbook, with at least 60% mirroring a reference question", async () => {
    const text = await prompt("create_questions", { pdf: "/notes/air.pdf", exam_questions: "/exam/air-questions.pdf", textbook: "/books/biology.pdf" });
    assert.match(text, /Exam questions PDF: \/exam\/air-questions\.pdf/);
    assert.match(text, /Textbook: \/books\/biology\.pdf/);
    assert.match(text, /## Reference material/);
    assert.match(text, /At least 30 of the 50 questions \(60%\) closely mirror one reference question/);
    assert.match(text, /same concept, structure, difficulty and assessment approach/);
    assert.match(text, /end-of-chapter exercises/);
    assert.match(text, /The 60% holds when the reference questions come from the textbook/);
    assert.match(text, /"quote": "<at least 6 of its words, exactly as printed>"/);
    assert.match(text, /The server checks each reference in the PDF itself/);
    const none = await prompt("create_questions");
    assert.match(none, /If I gave no exam questions PDF, ask me once/);
});

test("picture questions redraw a reference picture with small changes, never an identical copy", async () => {
    for (const text of [await prompt("create_questions")]) {
        assert.match(text, /preserve the relevant subject, scientific stage or phenomenon/i);
        assert.match(text, /original, visibly different image/);
        assert.match(text, /match the number of picture questions in the exam questions PDF/);
        assert.match(text, /Never put the original source crop in an adapted question/);
        assert.match(text, /Never replace a photo or micrograph with a schematic/);
    }
});

test("a past paper is never turned into 50 new MCQs: an adapted paper keeps every question, part and mark", async () => {
    for (const text of [await prompt("import_exam_questions"), await prompt("import_exam_questions", { mark_scheme: "/ms.pdf" }), skillMarkdown()]) {
        assert.match(text, /It is never turned into 50 multiple-choice questions, and a multiple-choice paper stays multiple choice: ask me before changing a paper into another format/);
        assert.match(text, /Every question and part in the same order, with the same marks/);
        assert.match(text, /Never present an adapted paper or its scheme as the official one/);
        assert.match(text, /never invented/);
        assert.doesNotMatch(text, /write 50 new multiple-choice questions from it instead/);
    }
});

test("every prompt and the skill carry the beginner-friendly explanation template, without the wrong-options section", async () => {
    const all = [
        await prompt("create_questions"),
        await prompt("import_exam_questions"),
        await prompt("import_exam_questions", { mark_scheme: "/ms.pdf" }),
        await prompt("fix_question"),
        await prompt("create_diagnostic_test"),
        skillMarkdown(),
    ];
    for (const text of all) {
        assert.match(text, /## Explanations/);
        assert.match(text, /knows nothing about the topic/);
        for (const heading of ["Concept:", "Key terms:", "How to approach:", "Given:", "To find:", "Step 1:"])
            assert.ok(text.includes(heading), `has ${heading}`);
        assert.match(text, /"Therefore, The correct answer is A\." with the correct letter and a full stop, nothing after it/);
        assert.match(text, /every step on its own line/);
        assert.match(text, /never type a backslash and n into the text/i);
        assert.match(text, /Never add a "Why other options are incorrect" section/);
        assert.doesNotMatch(text, /^2\. "Why other options are incorrect:"/m);
        assert.doesNotMatch(text, /Option A is incorrect because/);
    }
});

test("diagnostic MCQs use the same full explanation format as the other MCQs", async () => {
    const text = await prompt("create_diagnostic_test");
    for (const heading of ["Concept:", "Key terms:", "How to approach:", "Given:", "To find:"])
        assert.ok(text.includes(heading), `has ${heading}`);
    assert.match(text, /at least 60 words/);
    assert.match(text, /every step on its own line/);
    assert.match(text, /final line is exactly "Therefore, The correct answer is A\."/);
    assert.doesNotMatch(text, /exact correct option text/);
});

test("the syllabus PDF's version is checked: its exam years must cover the session", async () => {
    for (const text of [await prompt("create_questions"), await prompt("import_exam_questions", { mark_scheme: "/ms.pdf" }), skillMarkdown()]) {
        assert.match(text, /exam years on its cover must include/);
        assert.match(text, /old syllabus: stop and ask the reviewer/);
    }
});

// ---------- Checks in code ----------

test("the quality checks are exported for unit use", async () => {
    const quality = await import("../dist/questions/quality.js");
    for (const name of ["explanationProblems", "treeExplanationProblems", "mathsProblems", "literalNewlineProblems", "rowTextProblems", "duplicateProblems", "fingerprint", "distributionLine", "mappingProblems", "treeMappingProblems"])
        assert.equal(typeof quality[name], "function", name);
});

test("tree explanation checks reach nested MCQs and read rubric.model_answer", async () => {
    const { treeExplanationProblems } = await import("../dist/questions/quality.js");
    const nested = {
        type: "composite", title: "Question 1", parts: [{
            part_label: "b", type: "multiple_choice", answer_options: ["one", "two", "three", "four"].map((text) => ({ text })),
            correct_answers: [1], rubric: { model_answer: "Step 1: Recall the definition. Step 2: Match it to the options. Therefore, the correct answer is Stratified sampling." },
        }],
    };
    const problems = treeExplanationProblems(nested, "Question 1");
    assert.ok(problems.some((problem) => /Question 1 part b: the explanation misses Concept:/.test(problem)), problems.join("\n"));
    assert.ok(problems.some((problem) => /Step 2: is in the middle of a line/.test(problem)), problems.join("\n"));
});

test("an MCQ explanation that misses a heading, is too short or discusses the wrong options is refused, new or copied", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const oldFormat = [
        "Step 1: Sulfur dioxide dissolves in rain water and forms an acid.",
        "Why other options are incorrect:",
        "Option B is incorrect because oxygen does not form an acid.",
        "Option C is incorrect because nitrogen is unreactive.",
        "Option D is incorrect because argon is a noble gas.",
        "Therefore, the correct answer is A. Sulfur dioxide",
    ].join("\n");
    const noGiven = explained(OPTIONS, [0]).replace(/^Given:.*\n/m, "");
    for (const source of ["ai_generated", "pdf_mapping"]) {
        const message = await refusal(client, "save_questions", {
            course: COURSE,
            source,
            paper: source === "pdf_mapping" ? PAPER : undefined,
            questions: [mcq("q1", { explanation: oldFormat }), mcq("q2", { explanation: noGiven }), mcq("q3", { explanation: undefined })],
        });
        assert.ok(message, `refused (${source})`);
        assert.match(message, /Nothing saved/);
        assert.match(message, /q?1: the explanation discusses the wrong options/);
        assert.match(message, /q?1: the explanation misses Concept:/);
        assert.match(message, /q?1: the explanation has \d+ words; it needs at least 60/);
        assert.match(message, /q?2: the explanation misses Given:/);
        assert.match(message, /q?3: the explanation is missing/);
    }
    assert.equal(sent.imports.length, 0);
});

test("an explanation whose last line contradicts the answer key is refused", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const wrongLetter = explained(OPTIONS, [2]);
    const wrongText = explained(OPTIONS, [0]).replace(/is A\.$/, "is A. Nitrogen dioxide");
    const noLast = explained(OPTIONS, [0]).replace(/\nTherefore.*$/, "");
    const message = await refusal(client, "save_questions", {
        course: COURSE,
        questions: [mcq("q1", { explanation: wrongLetter }), mcq("q2", { explanation: wrongText }), mcq("q3", { explanation: noLast })],
    });
    assert.ok(message, "refused");
    assert.match(message, /q1: the explanation's last line gives C; the answer key is A\./);
    assert.match(message, /q2: the explanation's last line must be exactly "Therefore, The correct answer is A\." \(the letter and a full stop, nothing after it\)/);
    assert.match(message, /q3: the explanation's last line must be exactly "Therefore, The correct answer is A\."/);
    assert.equal(sent.imports.length, 0);
});

test("a multi-select explanation names every correct letter; open-ended rows need no MCQ explanation", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const multi = mcq("q1", { question_type: "multi_select", correct_answers: [0, 2], explanation: explained(OPTIONS, [0, 2]) });
    const open = { key: "q2", title: "Acid rain damage", content: "Explain how acid rain damages trees.", question_type: "open_ended", answer_options: [], points: 2, sub_module_id: SUB, micro_module_id: MICRO, syllabus_point: "Air pollution: acid rain", reference: "Exam questions p.2 Q3" };
    const result = await client.callTool({ name: "save_questions", arguments: { course: COURSE, questions: [multi, open] } });
    assert.ok(!result.isError, text(result));
    const wrong = await refusal(client, "save_questions", { course: COURSE, questions: [{ ...multi, explanation: explained(OPTIONS, [0, 3]) }] });
    assert.match(wrong ?? "", /q1: the explanation's last line gives A, D; the answer key is A, C/);
    assert.equal(sent.imports.length, 1);
});

test("exact and numbers-only duplicates among new questions are refused; copied questions are not checked for repeats", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const calc = (key, value) => mcq(key, { content: `A lake has a pH of ${value}. Which gas most likely lowered it?` });
    const message = await refusal(client, "save_questions", {
        course: COURSE,
        questions: [calc("q1", "5.2"), calc("q2", "5.2"), calc("q3", "4.8"), mcq("q4")],
    });
    assert.ok(message, "refused");
    assert.match(message, /q2: the same question as q1/);
    assert.match(message, /q3: the same question as q1 with only the numbers changed/);
    assert.doesNotMatch(message, /q4:/);
    const copied = await client.callTool({ name: "save_questions", arguments: { course: COURSE, source: "pdf_mapping", paper: PAPER, questions: [calc("q1", "5.2"), calc("q2", "5.2")] } });
    assert.ok(!copied.isError, text(copied));
    assert.equal(sent.imports.length, 1);
});

test("broken maths markers are refused before saving; a lone dollar sign for money is allowed", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const message = await refusal(client, "save_questions", {
        course: COURSE,
        questions: [
            mcq("q1", { content: "What is \\( 2 + 2 ?" }),
            mcq("q2", { content: "Which is $$ x^2 + 1 ?" }),
            mcq("q3", { content: "Evaluate $\\(x^2\\)$ when x = 3." }),
            mcq("q4", { content: "Read the table.\n\n\\begin{tabular}{cc} a & b \\end{tabular}" }),
            mcq("q5", { answer_options: [{ text: "SO\uFFFD" }, { text: "$O_{2}$" }, { text: "$N_{2}$" }, { text: "Ar" }], explanation: explained(["SO\uFFFD", "$O_{2}$", "$N_{2}$", "Ar"], [0]) }),
            mcq("q6", { content: "A filter costs $5. Which gas does it remove? $\\mathrm{SO}_{2}$ or others?" }),
        ],
    });
    assert.ok(message, "refused");
    assert.match(message, /q1 content: use one pair of single dollar signs for maths, not \\\(/);
    assert.match(message, /q2 content: display maths must use one pair of single dollar signs/);
    assert.match(message, /q3 content: the expression inside \$\.\.\.\$ is not valid KaTeX/);
    assert.match(message, /q4 content: \\begin\{tabular\}/);
    assert.match(message, /q5 option A: a broken character/);
    assert.doesNotMatch(message, /q6/);
    assert.equal(sent.imports.length, 0);
});

test("the 60% rule is the job's: 5 verified references of 10 is refused, 6 is saved, and reference is never sent to Rigorup", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const job = await startTestJob(client, COURSE, { count: 10, easy: 10, medium: 0, hard: 0, images: 0, tables: 0, plan_reason: "test plan" });
    const ten = (withRef) => Array.from({ length: 10 }, (_, i) => mcq(`q${i + 1}`, i < withRef ? { reference: job.ref(i + 1) } : {}));
    const message = await refusal(client, "save_questions", { course: COURSE, job_code: job.code, questions: ten(5) });
    assert.ok(message, "refused");
    assert.match(message, /Nothing saved/);
    assert.match(message, /1 more question with a verified reference is needed, but only 0 would be left/);
    assert.equal(sent.imports.length, 0);

    const saved = await client.callTool({ name: "save_questions", arguments: { course: COURSE, job_code: job.code, questions: ten(6) } });
    assert.ok(!saved.isError, text(saved));
    assert.match(text(saved), /This save: 10 new questions: 10 easy, 0 medium, 0 hard; 0 picture; 0 table; 6 with a verified reference \(60%\)/);
    // A small save after the job is full is no longer let through uncounted: the job has no room for it.
    const small = await refusal(client, "save_questions", { course: COURSE, job_code: job.code, questions: [mcq("q11"), mcq("q12")] });
    assert.match(small, /would make 12 questions; the job has 10/);
    for (const request of sent.imports)
        for (const row of request.questions)
            assert.ok(!("reference" in row), "reference is not sent to Rigorup");
});

test("module and micro-module ids must match the sub-module's place in the course, for rows and trees", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const message = await refusal(client, "save_questions", {
        course: COURSE,
        questions: [
            mcq("q1", { module_id: MODULE2 }),
            mcq("q2", { micro_module_id: MICRO2 }),
            mcq("q3", { micro_module_id: "99999999-9999-4999-8999-999999999999" }),
            mcq("q4", { module_id: MODULE, micro_module_id: MICRO }),
        ],
    });
    assert.ok(message, "refused");
    assert.match(message, /q1: module_id is not the module of its sub-module/);
    assert.match(message, /q2: micro_module_id is not under its sub-module/);
    assert.match(message, /q3: micro_module_id is not a micro-module of this course/);
    assert.doesNotMatch(message, /q4:/);
    assert.equal(sent.imports.length, 0);

    const tree = { type: "composite", title: "Pollution", content: "", sub_module_id: SUB, parts: [{ part_label: "a", type: "open_ended", content: "Name one gas.", points: 1, sub_module_id: SUB3, micro_module_id: MICRO, rubric: { marking_scheme: [{ description: "sulfur dioxide", marks: 1 }], rubric_source: "uploaded" } }] };
    const treeMessage = await refusal(client, "save_question_trees", { course: COURSE, paper: { ...PAPER, kind: "open_ended" }, questions: [{ tree }] });
    assert.ok(treeMessage, "tree refused");
    assert.match(treeMessage, /Pollution part a: micro_module_id is not under its sub-module/);
    assert.equal(sent.trees.length, 0);

    const good = await client.callTool({ name: "save_questions", arguments: { course: COURSE, questions: [mcq("q4", { module_id: MODULE, micro_module_id: MICRO })] } });
    assert.ok(!good.isError, text(good));
});
