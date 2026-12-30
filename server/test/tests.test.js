// Tests made from saved questions (create_tests), by the academic team's rules:
// - a topic PDF: four Focused tests for each sub-module of its questions (Easy, Medium, Hard, Mixed);
// - a past paper on its own (55 new MCQs): one Comprehensive test "Practice Paper N (Px)";
// - a past paper with its mark scheme (copied): one Comprehensive test named "Month Year Paper N Code".
// Runs offline: the Rigorup API is faked.
// Run from the repository root: node --test server/test/
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { person } from "./helpers/person.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../dist/server.js";
import { withExplanation } from "./helpers/explained.js";
import { withJobs } from "./helpers/job.js";
import { startPaperFixture, withPaperFixtures } from "./helpers/paper.js";

const COURSE = "11111111-1111-4111-8111-111111111111";
const MODULE = "22222222-2222-4222-8222-222222222222";
const SUB = "33333333-3333-4333-8333-333333333333";
const SUB2 = "44444444-4444-4444-8444-444444444444";
const MICRO = "a1111111-1111-4111-8111-000000000001";
const MICRO2 = "a1111111-1111-4111-8111-000000000002";
const COURSE_NAME = "British Cambridge IGCSE Psychology No Tier (0266)";
const STRUCTURE = {
    modules: [{ id: MODULE, title: "Research methods", sub_modules: [
        { id: SUB, title: "Experiments", micro_modules: [{ id: MICRO, title: "Experiments basics" }] },
        { id: SUB2, title: "Case studies", micro_modules: [{ id: MICRO2, title: "Case studies basics" }] },
    ] }],
};

const uuid = (n) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;

/**
 * A fake Rigorup: it keeps saved questions, a bank of the course's older questions, the course's tests, and every test
 * written or published.
 */
function fakeContext({ bank = [], tests = [], courseName = COURSE_NAME } = {}) {
    const sent = { inserts: [], publishes: [] };
    const stored = new Map();
    for (const q of bank)
        stored.set(q.id, q);
    const courseTests = [...tests];
    let next = 1000;
    const ctx = {
        config: { env: "test", apiHost: "api.example.test", apiUrl: "https://api.example.test", supabaseUrl: "https://sb.example.test", supabaseAnonKey: "anon", stateDir: mkdtempSync(join(tmpdir(), "rigorup-tests-")) },
        session: {
            status: async () => ({ signedIn: true, profile: { userId: "u1", email: "reviewer@example.test", phone: null, role: "teacher", organizationId: "org1" } }),
        },
        api: {
            findCourses: async () => [{ id: COURSE, title: courseName }],
            getCourseTree: async () => ({ course_id: COURSE, course_name: courseName, modules: STRUCTURE.modules }),
            importQuestions: async (request) => {
                const saved = request.questions.map((row, i) => {
                    next += 1;
                    const id = uuid(next);
                    const { question_type, key, ...rest } = row;
                    stored.set(id, { id, type: question_type, ...rest, module_id: MODULE, updated_at: "2026-12-14T10:00:00Z" });
                    return { index: i, id, created: true };
                });
                return { ok: true, saved, warnings: [] };
            },
            saveTree: async (request) => {
                next += 1;
                const id = uuid(next);
                stored.set(id, { id, ...request.tree, module_id: MODULE });
                return { ok: true, id, created: true, warnings: [] };
            },
            getQuestion: async (id) => stored.get(id) ?? null,
            getTrees: async (ids) => ids.map((id) => stored.get(id)).filter(Boolean),
            getQuestionRows: async (ids) => ids.filter((id) => stored.has(id)).map((id) => ({ id, course_id: COURSE, paragraph_id: stored.get(id).paragraph_id ?? null })),
            getCourseForTests: async () => ({ id: COURSE, subject: "Psychology", marking_schema: null, marking_schema_id: null, course_structure: STRUCTURE }),
            listTests: async () => courseTests.map((t) => ({ ...t })),
            insertTest: async (row) => {
                sent.inserts.push(row);
                const id = `test-${sent.inserts.length}`;
                courseTests.push({ id, description: row.description, status: row.status });
                return { id };
            },
            publishTest: async (id, courseId) => {
                sent.publishes.push({ id, courseId });
                const t = courseTests.find((x) => x.id === id);
                if (t)
                    t.status = "published";
            },
        },
    };
    return { ctx, sent, stored };
}

/** A bank question already in Rigorup. */
let bankNext = 0;
const banked = (difficulty, sub = SUB, extra = {}) => {
    bankNext += 1;
    const answer_options = OPTIONS.map((text) => ({ text }));
    const explanation = withExplanation({ question_type: "multiple_choice", answer_options, correct_answers: [0] }).explanation;
    return { id: uuid(bankNext), type: "multiple_choice", title: `Bank ${bankNext}`, content: `Which research method controls variables most tightly? Bank ${bankNext}.`, difficulty, sub_module_id: sub, module_id: MODULE, points: 1, answer_options, correct_answers: [0], explanation, ...extra };
};
const bankOf = (easy, medium, hard, sub = SUB) => [
    ...Array.from({ length: easy }, () => banked("easy", sub)),
    ...Array.from({ length: medium }, () => banked("medium", sub)),
    ...Array.from({ length: hard }, () => banked("hard", sub)),
];

async function connect(ctx) {
    const server = createServer(() => ctx, null);
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "tests-test", version: "1.0.0" });
    await client.connect(clientSide);
    return withPaperFixtures(withJobs(client));
}

const text = (result) => result.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");

/** The error text of a refused call, whether it comes back as a result or is thrown; null when it was not refused. */
async function refusal(client, name, args) {
    try {
        const result = await client.callTool({ name, arguments: args });
        return result.isError ? text(result) : null;
    }
    catch (error) {
        return String(error?.message ?? error);
    }
}

const OPTIONS = ["A laboratory experiment", "A case study", "An interview", "A questionnaire"];
const mcq = (key, extra = {}) => withExplanation({
    key,
    title: `Research method ${key}`,
    content: `Which research method controls variables most tightly? (${key})`,
    question_type: "multiple_choice",
    answer_options: OPTIONS.map((t) => ({ text: t })),
    correct_answers: [0],
    difficulty: "easy",
    sub_module_id: SUB, micro_module_id: MICRO,
    syllabus_point: "1.1 Experiments: laboratory experiments and the control of variables",
    reference: `Exam questions Q${key.slice(1)}`,
    ...extra,
});
const PAPER = { kind: "open_ended", month: "May/June", year: "2025", paper_number: "Paper 2", paper_code: "0266/22" };
const openTree = (title, parts) => ({
    type: "open_ended",
    title,
    content: `${title}: read the source and answer.`,
    sub_module_id: SUB, micro_module_id: MICRO,
    parts: parts.map(([label, points, source = "uploaded"]) => ({
        type: "open_ended",
        part_label: label,
        content: `Part ${label}`,
        points,
        rubric: { marking_scheme: [{ description: "One point", marks: points }], rubric_source: source },
    })),
});

/** The letter each review number shows for an option text, read from review_questions' text. */
function lettersFor(sheet, optionText) {
    const letters = {};
    for (const block of sheet.split(/\n(?=Review \d+\.)/)) {
        const number = /^Review (\d+)\./.exec(block)?.[1];
        const letter = new RegExp(`^([P-Z])\\) ${optionText}$`, "m").exec(block)?.[1];
        if (number && letter)
            letters[number] = letter;
    }
    return letters;
}

/** The open-ended review of a save's questions: every part answered blind, then every mark scheme agreed. */
async function reviewWritten(client, saved) {
    const rv = /review_code "(rv-[0-9a-f]{6})"/.exec(saved)?.[1];
    assert.ok(rv, saved);
    const sheet = text(await client.callTool({ name: "review_questions", arguments: { review_code: rv } }));
    const questions = sheet.split(/\n(?=Review \d+\.)/).map((b) => ({ number: Number(/^Review (\d+)\./.exec(b)?.[1]), parts: [...b.matchAll(/^Part (\S+) \[\d+\]/gm)].map((m) => m[1]) })).filter((q) => q.number);
    const answered = await client.callTool({ name: "answer_parts", arguments: { review_code: rv, answers: questions.map((q) => ({ number: q.number, syllabus: "in", parts: q.parts.map((part) => ({ part, answer: "worked answer" })) })) } });
    assert.ok(!answered.isError, text(answered));
    const checked = await client.callTool({ name: "check_marking", arguments: { review_code: rv, checks: questions.map((q) => ({ number: q.number, parts: q.parts.map((part) => ({ part, verdict: "agree" })) })) } });
    assert.match(text(checked), /Review finished\. Nothing flagged\./);
}
const setCode = (out) => /set_code(?:s)? \["?(qs-[0-9a-f]{6})/.exec(out)?.[1] ?? /"(qs-[0-9a-f]{6})"/.exec(out)?.[1];
const reviewCode = (out) => /review_code "(rv-[0-9a-f]{6})"/.exec(out)?.[1];

/** Saves the questions, runs the whole review (every answer agrees and is in syllabus unless wrong lists numbers; every explanation and reference checked), and returns the set code. */
async function saveAndReview(client, args, { wrong = [] } = {}) {
    const result = await client.callTool({ name: "save_questions", arguments: { course: COURSE, ...args } });
    assert.equal(result.structuredContent?.status, "COMPLETED",text(result));
    assert.equal(result.structuredContent?.confirmed_count, args.questions.length);
    assert.equal(result.structuredContent?.confirmed_ids.length, args.questions.length);
    const saved = text(result);
    const code = setCode(saved);
    assert.ok(code, saved);
    const rv = reviewCode(saved);
    assert.ok(rv, saved);
    const count = args.questions.length;
    for (let from = 1; from <= count; from += 8) {
        const sheet = text(await client.callTool({ name: "review_questions", arguments: { review_code: rv, from } }));
        const right = lettersFor(sheet, OPTIONS[0]);
        const answers = Object.entries(right).map(([n, letter]) => wrong.includes(Number(n))
            ? { number: Number(n), choice: letter === "P" ? "Q" : "P", syllabus: "in", note: "Another option fits better." }
            : { number: Number(n), choice: letter, syllabus: "in" });
        const checked = await client.callTool({ name: "check_review_answers", arguments: { review_code: rv, answers } });
        assert.ok(!checked.isError, text(checked));
    }
    // Stage 2: every explanation consistent and every question like its reference (each has one).
    const checks = Array.from({ length: count }, (_, i) => ({ number: i + 1, explanation: "consistent", reference: "similar", same_as: [] }));
    const explained = await client.callTool({ name: "check_explanations", arguments: { review_code: rv, checks } });
    assert.ok(!explained.isError, text(explained));
    return code;
}

/** A topic job's questions, keyed q1, q2... in saved order: easy, then medium, then hard. */
const topicJob = (easy, medium, hard, extra = {}) => [["easy", easy], ["medium", medium], ["hard", hard]]
    .flatMap(([difficulty, n]) => Array.from({ length: n }, () => ({ difficulty, ...extra })))
    .map((row, i) => mcq(`q${i + 1}`, row));
/** The ids of the job's questions of one difficulty, in saved order. */
const idsOf = (stored, difficulty) => [...stored.values()].filter((q) => /^Research method q/.test(q.title) && q.difficulty === difficulty).map((q) => q.id);

// ── Names, settings and the test's data, as the Teacher dashboard saves them ──────────────────────

test("the focused tests are the team's four, with its question counts, durations and names", async () => {
    const { FOCUSED_TESTS, focusedName, pastPaperName, COMPREHENSIVE_MINUTES } = await import("../dist/questions/tests.js");
    assert.deepEqual(FOCUSED_TESTS.map((t) => [t.level, t.easy, t.medium, t.hard, t.minutes]), [
        ["Easy", 10, 0, 0, 5],
        ["Medium", 0, 10, 0, 10],
        ["Hard", 0, 0, 10, 20],
        ["Mixed", 4, 6, 10, 35],
    ]);
    assert.equal(focusedName("Easy", "Opportunity Cost"), "Easy - Opportunity Cost - Sub Module");
    assert.equal(pastPaperName(["May/June", "2025", "Paper 2", "0610/22"]), "May/June 2025 Paper 2 0610/22");
    assert.equal(COMPREHENSIVE_MINUTES, 60);
});

test("a test's data lists its questions by topic with their marks, as the Teacher dashboard saves it", async () => {
    const { buildTestData, courseNodes } = await import("../dist/questions/tests.js");
    const trees = [
        { id: "q1", type: "multiple_choice", difficulty: "easy", module_id: MODULE, sub_module_id: SUB, micro_module_id: MICRO, points: 1 },
        { id: "q2", type: "open_ended", difficulty: "hard", module_id: MODULE, sub_module_id: SUB2, micro_module_id: MICRO2, parts: [{ id: "p1", points: 2 }, { id: "p2", own_points: 1, parts: [{ id: "p3", points: 3 }] }] },
        { id: "q3", type: "multiple_choice", module_id: MODULE, sub_module_id: SUB, micro_module_id: MICRO },
    ];
    const data = buildTestData(trees, COURSE);
    assert.equal(data.version, 2);
    assert.equal(data.courseId, COURSE);
    assert.deepEqual(data.questionOrder, ["q1", "q2", "q3"]);
    assert.deepEqual(data.questionAssignments, { [MICRO]: ["q1", "q3"], [MICRO2]: ["q2"] });
    assert.deepEqual(data.nodeMetadata, {
        [MICRO]: { marksAllocated: 2, mode: "manual", randomCount: null },
        [MICRO2]: { marksAllocated: 6, mode: "manual", randomCount: null },
    });
    assert.equal(data.totalMarks, 8);
    assert.deepEqual(data.questionGroups, []);
    assert.deepEqual(data.analytics, {
        questionCount: 3,
        moduleBreakdown: { [MICRO]: { questionCount: 2, totalMarks: 2 }, [MICRO2]: { questionCount: 1, totalMarks: 6 } },
        difficultyDistribution: { easy: 1, medium: 1, hard: 1 },
    });
    assert.deepEqual(courseNodes(STRUCTURE).map((n) => [n.type, n.title, n.parentId, n.orderIndex]), [
        ["module", "Research methods", null, 0],
        ["sub_module", "Experiments", MODULE, 0],
        ["micro_module", "Experiments basics", SUB, 0],
        ["sub_module", "Case studies", MODULE, 1],
        ["micro_module", "Case studies basics", SUB2, 0],
    ]);
    assert.deepEqual(courseNodes({ nodes: [{ id: "n" }] }), [{ id: "n" }]);
});

test("paper choice groups produce paper-ordered, mutually exclusive test variants", async () => {
    const { paperChoiceVariants } = await import("../dist/questions/tests.js");
    const questions = ["1", "2", "3", "4", "5"].map((number) => ({ number }));
    assert.deepEqual(paperChoiceVariants(questions, [{ choose: 1, questions: ["4", "5"] }]), [
        { questionNumbers: ["1", "2", "3", "4"], optionLabel: "Q4" },
        { questionNumbers: ["1", "2", "3", "5"], optionLabel: "Q5" },
    ]);
    assert.throws(() => paperChoiceVariants(questions, [{ choose: 1, questions: ["4", "5"] }], 1), /more than 1 possible choice variants/);
    assert.throws(() => paperChoiceVariants(questions, null), /choice_groups must be a list/);
});

// ── Topic PDF: four focused tests ─────────────────────────────────────────────────────────────

test("Biology 9700 archived course workflow uses real MCP calls and reports only mocked writes", async () => {
    const courseName = "British Cambridge A Level Biology No Tier (9700)(archived)";
    const { ctx, sent, stored } = fakeContext({ courseName });
    const client = await connect(ctx);
    const call = async (name, args) => client.callTool({ name, arguments: args });
    try {
        assert.match(client.getInstructions(), /question server.*advertises whoami, read_pdf and create_tests/i);
        assert.match(text(await call("whoami", {})), /0\.16\.0/);
        assert.match(text(await call("find_course", { name: courseName })), /Biology No Tier \(9700\)\(archived\)/);
        assert.match(text(await call("get_course_tree", { course: COURSE })), /Experiments/);
        assert.ok(!(await call("workflow_guide", { workflow: "topic" })).isError);
        const rejected = await call("save_questions", { course: COURSE, payload_json: "{invalid" });
        assert.equal(rejected.isError, true);
        assert.equal(stored.size, 0);
        assert.equal(sent.inserts.length, 0);
        const questions = topicJob(14, 16, 20).map((q) => ({
            ...q, content: "In an enzyme experiment, " + q.content,
        }));
        const code = await saveAndReview(client, { questions });
        assert.equal(stored.size, 50);
        const made = await call("create_tests", { course: COURSE, set_codes_json: JSON.stringify([code]) });
        assert.ok(!made.isError, text(made));
        assert.equal(sent.inserts.length, 4);
        assert.equal(sent.publishes.length, 0);
        assert.match(text(made), /Draft \(not published\)/);
    } finally { await client.close(); }
});

test("create_tests accepts a flat JSON list and rejects ambiguous or invalid lists before writes", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const code = await saveAndReview(client, { questions: topicJob(14, 16, 20) });
    const call = (args) => client.callTool({ name: "create_tests", arguments: { course: COURSE, ...args } });
    try {
        const both = await call({ set_codes: [code], set_codes_json: JSON.stringify([code]) });
        assert.equal(both.isError, true);
        assert.match(text(both), /either.*set_codes_json/i);
        const invalid = await call({ set_codes_json: "[invalid" });
        assert.equal(invalid.isError, true);
        assert.match(text(invalid), /valid JSON/);
        const wrong = await call({ set_codes_json: '["not-a-code"]' });
        assert.equal(wrong.isError, true);
        assert.equal(sent.inserts.length, 0);
        const made = await call({ set_codes_json: JSON.stringify([code]) });
        assert.ok(!made.isError, text(made));
        assert.equal(sent.inserts.length, 4);
        assert.equal(sent.publishes.length, 0);
    } finally { await client.close(); }
});

test("create_tests leaves the four Focused tests as drafts unless publication is explicitly requested", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const code = await saveAndReview(client, { questions: topicJob(14, 16, 20) });
    const out = text(await client.callTool({ name: "create_tests", arguments: { course: COURSE, set_codes: [code] } }));
    assert.equal(sent.inserts.length, 4);
    assert.equal(sent.publishes.length, 0);
    assert.equal(sent.inserts.every((row) => row.status === "draft"), true);
    assert.match(out, /Draft \(not published\): Easy - Experiments - Sub Module/);
    assert.match(out, /publication was not requested/);
});

test("the four focused tests use only the job's own questions, and a standard job of 50 uses each one once", async () => {
    // The course already has plenty of older questions in the same sub-module: none of them may be picked.
    const { ctx, sent, stored } = fakeContext({ bank: bankOf(15, 18, 22) });
    const client = await connect(ctx);
    const code = await saveAndReview(client, { questions: topicJob(14, 16, 20) });
    const result = await client.callTool({ name: "create_tests", arguments: { course: COURSE, set_codes: [code], publish: true } });
    const out = text(result);
    assert.ok(!result.isError, out);
    assert.deepEqual(sent.inserts.map((r) => [r.description, r.type, r.time_limit_minutes, r.test_data.questionOrder.length]), [
        ["Easy - Experiments - Sub Module", "focused", 5, 10],
        ["Medium - Experiments - Sub Module", "focused", 10, 10],
        ["Hard - Experiments - Sub Module", "focused", 20, 10],
        ["Mixed - Experiments - Sub Module", "focused", 35, 20],
    ]);
    const [easy, medium, hard] = ["easy", "medium", "hard"].map((d) => idsOf(stored, d));
    assert.deepEqual(sent.inserts.map((r) => r.test_data.questionOrder), [
        easy.slice(0, 10), medium.slice(0, 10), hard.slice(0, 10), [...easy.slice(10), ...medium.slice(10), ...hard.slice(10)],
    ]);
    assert.deepEqual(sent.inserts[3].test_data.analytics.difficultyDistribution, { easy: 4, medium: 6, hard: 10 });
    assert.equal(sent.publishes.length, 4);
    assert.match(out, /Published: Easy - Experiments - Sub Module \(10 questions, 5 minutes\)/);
    assert.match(out, /Published: Mixed - Experiments - Sub Module \(20 questions, 35 minutes\)/);
});

// Rule changed on 2026-12-30 (0.16.0): until then the test was made as a draft. A draft is no longer a way around the format.
test("a question whose explanation fails the format is reported, and no test is made, not even a draft", async () => {
    const { ctx, sent, stored } = fakeContext();
    const quality = await import("../dist/questions/quality.js");
    const client = await connect(ctx);
    const code = await saveAndReview(client, { questions: topicJob(10, 10, 10) });
    // A question saved under an older format: the review's version check still matches it.
    const broken = stored.get(idsOf(stored, "easy")[0]);
    const getTrees = ctx.api.getTrees;
    ctx.api.getTrees = async (ids) => (await getTrees(ids)).map((q) => (q.id === broken.id ? { ...q, explanation: "It is A." } : q));
    assert.ok(quality.treeExplanationProblems({ ...broken, explanation: "It is A." }, "Question 1").length);
    const result = await client.callTool({ name: "create_tests", arguments: { course: COURSE, set_codes: [code], publish: true } });
    const out = text(result);
    assert.ok(result.isError, out);
    assert.equal(sent.inserts.length, 0);
    assert.equal(sent.publishes.length, 0);
    assert.match(out, /Nothing made, not even a draft\. 1 question has an explanation that fails/);
    assert.match(out, /Research method q1/);
    assert.equal(result.structuredContent.code, "EXPLANATION_FORMAT_FAILED");
    assert.deepEqual(result.structuredContent.questions.map((q) => [q.question_id, q.status, q.layout_only]), [[broken.id, "PENDING_REVIEW", false]]);
});

test("every test row has the fields the dashboard writes, and is saved as a draft before it is published", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const code = await saveAndReview(client, { questions: topicJob(10, 10, 10) });
    await client.callTool({ name: "create_tests", arguments: { course: COURSE, set_codes: [code], publish: true } });
    const row = sent.inserts[0];
    assert.equal(row.course_id, COURSE);
    assert.equal(row.mode, "normal");
    assert.equal(row.status, "draft");
    assert.equal(row.subject, "Psychology");
    assert.equal(row.marking_schema, "mastery");
    assert.equal(row.marking_schema_id, null);
    assert.equal(row.organization_id, "org1");
    assert.equal(row.created_by, "u1");
    assert.equal(row.test_structure_snapshot.version, 2);
    assert.equal(row.test_structure_snapshot.nodes.length, 5);
    assert.deepEqual(row.metadata, {
        description: "Easy - Experiments - Sub Module",
        duration_minutes: 5,
        totalMarks: 10,
        total_marks: 10,
        questionCount: 10,
        difficultyDistribution: { easy: 10, medium: 0, hard: 0 },
        creation_pending: false,
    });
    assert.deepEqual(sent.publishes[0], { id: "test-1", courseId: COURSE });
});

test("a focused test the job's questions cannot fill is not made, whatever else the course has", async () => {
    const { ctx, sent } = fakeContext({ bank: bankOf(12, 10, 15) });
    const client = await connect(ctx);
    const code = await saveAndReview(client, { questions: topicJob(12, 10, 7) });
    const out = text(await client.callTool({ name: "create_tests", arguments: { course: COURSE, set_codes: [code] } }));
    assert.deepEqual(sent.inserts.map((r) => r.description), ["Easy - Experiments - Sub Module", "Medium - Experiments - Sub Module"]);
    assert.match(out, /Not made: Hard - Experiments - Sub Module: it needs 10 hard questions; this job has 7/);
    assert.match(out, /Not made: Mixed - Experiments - Sub Module: it needs 10 hard questions; this job has 7/);
});

test("a focused test that already exists is skipped, and each sub-module's tests hold only its own questions", async () => {
    const { ctx, sent, stored } = fakeContext({ tests: [{ id: "old", description: "Easy - Experiments - Sub Module", status: "published" }] });
    const client = await connect(ctx);
    const questions = [...topicJob(10, 10, 0), ...topicJob(0, 0, 10, { sub_module_id: SUB2, micro_module_id: MICRO2 })].map((q, i) => mcq(`q${i + 1}`, { difficulty: q.difficulty, sub_module_id: q.sub_module_id, micro_module_id: q.micro_module_id ?? MICRO }));
    const code = await saveAndReview(client, { questions });
    const out = text(await client.callTool({ name: "create_tests", arguments: { course: COURSE, set_codes: [code] } }));
    assert.match(out, /Skipped: Easy - Experiments - Sub Module already exists/);
    assert.deepEqual(sent.inserts.map((r) => r.description), ["Medium - Experiments - Sub Module", "Hard - Case studies - Sub Module"]);
    assert.ok(sent.inserts[1].test_data.questionOrder.every((id) => stored.get(id).sub_module_id === SUB2));
    assert.match(out, /Not made: Hard - Experiments - Sub Module: it needs 10 hard questions; this job has 0/);
});

test("focused tests wait until the review is finished with nothing flagged", async () => {
    const { ctx, sent } = fakeContext({ bank: bankOf(10, 10, 10) });
    const client = await connect(ctx);
    const saved = text(await client.callTool({ name: "save_questions", arguments: { course: COURSE, questions: [mcq("q1"), mcq("q2")] } }));
    const code = setCode(saved);
    const unfinished = await refusal(client, "create_tests", { course: COURSE, set_codes: [code] });
    assert.match(unfinished ?? "", /Finish the review first/);
    const flaggedCode = await saveAndReview(client, { questions: [mcq("q3"), mcq("q4")] }, { wrong: [2] });
    const flagged = await refusal(client, "create_tests", { course: COURSE, set_codes: [flaggedCode] });
    assert.match(flagged ?? "", /flagged.*Review 2/s);
    assert.equal(sent.inserts.length, 0);
});

// ── Past paper with its mark scheme: one comprehensive test named by its details ──────────────────

test("a copied past paper saved in two calls gives one comprehensive test named Month Year Paper N Code, in paper order", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const questions = [{ tree: openTree("Question 1", [["a", 2], ["b", 3]]) }, { tree: openTree("Question 2", [["a", 4]]) }];
    const fixture = await startPaperFixture(client, COURSE, PAPER, questions, { scheme: true });
    assert.ok(fixture.job);
    const first = text(await client.callTool({ name: "save_question_trees", arguments: { course: COURSE, paper: PAPER, job_code: fixture.job, questions: [{ ...questions[0], key: "1" }] } }));
    const second = text(await client.callTool({ name: "save_question_trees", arguments: { course: COURSE, paper: PAPER, job_code: fixture.job, questions: [{ ...questions[1], key: "2" }] } }));
    const codes = [setCode(first), setCode(second)];
    assert.ok(codes.every(Boolean), `${first}\n${second}`);
    // Copied open-ended questions are reviewed part by part before their test is made.
    assert.match(await refusal(client, "create_tests", { course: COURSE, set_codes: codes }) ?? "", /Finish the review first/);
    await reviewWritten(client, first);
    await reviewWritten(client, second);
    const out = text(await client.callTool({ name: "create_tests", arguments: { course: COURSE, set_codes: codes, publish: true } }));
    assert.equal(sent.inserts.length, 1);
    const row = sent.inserts[0];
    assert.equal(row.description, "May/June 2025 Paper 2 0266/22");
    assert.equal(row.type, "comprehensive");
    assert.equal(row.time_limit_minutes, 60);
    assert.equal(row.test_data.questionOrder.length, 2);
    assert.equal(row.test_data.totalMarks, 9);
    assert.equal(sent.publishes.length, 1);
    assert.match(out, /Published: May\/June 2025 Paper 2 0266\/22 \(2 questions, 60 minutes\)/);
});

test("a copied paper with an AI-drafted mark scheme is saved as a draft, and the same paper is never made twice", async () => {
    const { ctx, sent } = fakeContext({ tests: [{ id: "x", description: "May/June 2025 Paper 2 0266/22", status: "published" }] });
    const client = await connect(ctx);
    const saved = text(await client.callTool({ name: "save_question_trees", arguments: { course: COURSE, paper: PAPER, questions: [{ tree: openTree("Question 1", [["a", 2]]) }] } }));
    await reviewWritten(client, saved);
    const twice = await refusal(client, "create_tests", { course: COURSE, set_codes: [setCode(saved)] });
    assert.match(twice ?? "", /already exists/);
    const { ctx: ctx2, sent: sent2 } = fakeContext();
    const client2 = await connect(ctx2);
    const drafted = text(await client2.callTool({ name: "save_question_trees", arguments: { course: COURSE, paper: PAPER, questions: [{ tree: openTree("Question 1", [["a", 2], ["b", 2, "ai_drafted"]]) }] } }));
    await reviewWritten(client2, drafted);
    const out = text(await client2.callTool({ name: "create_tests", arguments: { course: COURSE, set_codes: [setCode(drafted)] } }));
    assert.equal(sent.inserts.length, 0);
    assert.equal(sent2.inserts.length, 1);
    assert.equal(sent2.publishes.length, 0);
    assert.match(out, /Draft \(not published\): May\/June 2025 Paper 2 0266\/22[\s\S]*AI-drafted mark scheme/);
});

test("sets of different kinds, papers or unknown codes are refused before anything is written", async () => {
    const { ctx, sent } = fakeContext({ bank: bankOf(10, 10, 10) });
    const client = await connect(ctx);
    const topic = await saveAndReview(client, { questions: [mcq("q1")] });
    const practice = await saveAndReview(client, { questions: [mcq("q2")], paper: PAPER });
    const otherPaper = await saveAndReview(client, { questions: [mcq("q3")], paper: { ...PAPER, paper_code: "0266/12", paper_number: "Paper 1" } });
    assert.match(await refusal(client, "create_tests", { course: COURSE, set_codes: [topic, practice] }) ?? "", /same kind/);
    assert.match(await refusal(client, "create_tests", { course: COURSE, set_codes: [practice, otherPaper] }) ?? "", /same paper/);
    assert.match(await refusal(client, "create_tests", { course: COURSE, set_codes: ["qs-000000"] }) ?? "", /No question set qs-000000/);
    assert.equal(sent.inserts.length, 0);
});

test("sets without paper details, or new questions with no review, are not turned into published tests", async () => {
    const { writeFileSync } = await import("node:fs");
    const { ctx, sent } = fakeContext({ bank: bankOf(10, 10, 10) });
    const client = await connect(ctx);
    const base = { created_at: "2026-12-14T10:00:00Z", course_id: COURSE, ids: [], ai_drafted: [], sub_modules: [SUB], tests: [] };
    const stored = text(await client.callTool({ name: "save_questions", arguments: { course: COURSE, questions: [mcq("q1")], paper: PAPER } }));
    const id = /\[([0-9a-f-]{36})\]/.exec(stored)?.[1] ?? uuid(1001);
    writeFileSync(join(ctx.config.stateDir, "sets.json"), JSON.stringify({ sets: [
        { ...base, code: "qs-00000a", kind: "past_paper", paper: null, ids: [id], review_code: null },
        { ...base, code: "qs-00000b", kind: "topic", paper: null, ids: [id], review_code: null },
        { ...base, code: "qs-00000c", kind: "practice", paper: ["May/June", "2025", "Paper 2", "0266/22"], ids: [id], review_code: null },
    ] }));
    assert.match(await refusal(client, "create_tests", { course: COURSE, set_codes: ["qs-00000a"] }) ?? "", /no paper details/);
    assert.match(await refusal(client, "create_tests", { course: COURSE, set_codes: ["qs-00000b"] }) ?? "", /were not reviewed/);
    assert.equal(sent.inserts.length, 0);
    const out = text(await client.callTool({ name: "create_tests", arguments: { course: COURSE, set_codes: ["qs-00000c"] } }));
    assert.equal(sent.inserts.length, 0);
    assert.equal(sent.publishes.length, 0);
    assert.match(out, /recorded paper job and inventory/);
});

// ── The Rigorup calls ───────────────────────────────────────────────────────────────────────

test("the API client reads and writes tests with the reviewer's own sign-in, like the dashboard", async () => {
    const { ApiClient } = await import("../dist/api/client.js");
    const calls = [];
    const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    const api = new ApiClient({
        config: { apiUrl: "https://api.example.test", supabaseUrl: "https://sb.example.test", supabaseAnonKey: "anon" },
        session: { getAccessToken: async () => "tok", forceRefresh: async () => "tok2", expire: async () => {} },
        fetch: async (url, init) => {
            calls.push({ url: String(url), method: init.method, headers: init.headers, body: init.body });
            if (String(url).includes("/api/questions/trees"))
                return reply(200, []);
            if (init.method === "POST")
                return reply(201, [{ id: "t1" }]);
            if (init.method === "PATCH")
                return reply(200, [{ id: "t1", status: "published" }]);
            return reply(200, []);
        },
    });
    const ids = Array.from({ length: 150 }, (_, i) => uuid(i + 1));
    await api.getTrees(ids);
    assert.equal(await api.insertTest({ description: "T" }).then((r) => r.id), "t1");
    await api.publishTest("t1", COURSE);
    const [trees1, trees2, insert, publish] = calls;
    assert.match(trees1.url, /^https:\/\/api\.example\.test\/api\/questions\/trees\?ids=/);
    assert.equal(decodeURIComponent(trees1.url.split("ids=")[1]).split(",").length, 100);
    assert.equal(decodeURIComponent(trees2.url.split("ids=")[1]).split(",").length, 50);
    assert.equal(insert.url, "https://sb.example.test/rest/v1/test_papers_v2");
    assert.equal(insert.method, "POST");
    assert.equal(insert.headers.apikey, "anon");
    assert.equal(insert.headers.Prefer, "return=representation");
    assert.match(publish.url, /^https:\/\/sb\.example\.test\/rest\/v1\/test_papers_v2\?id=eq\.t1&course_id=eq\./);
    assert.equal(publish.method, "PATCH");
    assert.equal(JSON.parse(publish.body).status, "published");
});

test("a publish that changes no row is an error, so the test is reported as a draft", async () => {
    const { ApiClient } = await import("../dist/api/client.js");
    const api = new ApiClient({
        config: { apiUrl: "https://api.example.test", supabaseUrl: "https://sb.example.test", supabaseAnonKey: "anon" },
        session: { getAccessToken: async () => "tok", forceRefresh: async () => "tok", expire: async () => {} },
        fetch: async () => new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } }),
    });
    await assert.rejects(api.publishTest("t1", COURSE), /could not be published/);
});

test("every test of a course is read when the database caps a page, so a used name or number is never missed", async () => {
    const { ApiClient } = await import("../dist/api/client.js");
    const all = Array.from({ length: 1230 }, (_, i) => ({ id: `t${i}`, description: `Practice Paper ${i + 1} (P1)`, status: "draft" }));
    const urls = [];
    const api = new ApiClient({
        config: { apiUrl: "https://api.example.test", supabaseUrl: "https://sb.example.test", supabaseAnonKey: "anon" },
        session: { getAccessToken: async () => "tok", forceRefresh: async () => "tok", expire: async () => {} },
        fetch: async (url) => {
            const query = new URL(url).searchParams;
            urls.push(query);
            const offset = Number(query.get("offset") ?? 0);
            return new Response(JSON.stringify(all.slice(offset, offset + 500)), { status: 200, headers: { "Content-Type": "application/json" } });
        },
    });
    const tests = await api.listTests(COURSE);
    assert.equal(tests.length, 1230);
    assert.equal(tests.at(-1).description, "Practice Paper 1230 (P1)");
    assert.ok(urls.every((q) => q.get("order") === "id.asc"), "pages need a fixed order, or a row can be skipped");
});

test("an uncertain publication is reported as unknown until the backend confirms it", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const code = await saveAndReview(client, { questions: topicJob(10, 10, 10) });
    ctx.api.publishTest = async () => { throw new Error("timeout"); };
    ctx.api.listTests = async () => [];
    const result = await client.callTool({ name: "create_tests", arguments: { course: COURSE, set_codes: [code], publish: true } });
    assert.equal(result.structuredContent.status, "PARTIALLY_COMPLETED");
    assert.equal(result.structuredContent.created_count, 4);
    assert.ok(result.structuredContent.tests.every((t) => t.status === "unknown"));
    assert.equal(sent.inserts.length, 4);
    assert.match(text(result), /Publication unconfirmed/);
});

test("job status checks focused test composition and reports unfillable requested tests", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const code = await saveAndReview(client, { questions: topicJob(10, 10, 0) });
    const created = await client.callTool({ name: "create_tests", arguments: { course: COURSE, set_codes: [code] } });
    assert.equal(created.structuredContent.created_count, 2);
    // Read the job code from its persisted set, as a resumed client would.
    const { findSets } = await import("../dist/questions/sets.js");
    const job = (await findSets(ctx.config.stateDir, [code]))[0].job_code;
    ctx.api.getTestEvidence = async (_course, ids) => sent.inserts.map((row, i) => ({ ...row, id: `test-${i + 1}` })).filter((row) => ids.includes(row.id));
    const status = await client.callTool({ name: "job_status", arguments: { job_code: job } });
    assert.equal(status.structuredContent.status, "PARTIALLY_COMPLETED");
    assert.equal(status.structuredContent.expected_test_count, 4);
    assert.ok(status.structuredContent.focused_eligibility_issues.length);
    sent.inserts[0].test_data.questionOrder.pop();
    const changed = await client.callTool({ name: "job_status", arguments: { job_code: job } });
    assert.equal(changed.structuredContent.status, "BLOCKED");
    assert.equal(changed.structuredContent.actual_test_count, 1);
});

test("an uncertain insert is reconciled by backend membership before another test is created", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const code = await saveAndReview(client, { questions: topicJob(10, 10, 10) });
    const insert = ctx.api.insertTest;
    let timeout = true;
    ctx.api.insertTest = async (row) => {
        const result = await insert(row);
        if (timeout) { timeout = false; throw new Error("timeout after insert"); }
        return result;
    };
    ctx.api.getTestEvidence = async (_course, ids) => sent.inserts.map((row, i) => ({ ...row, id: `test-${i + 1}` })).filter((row) => ids.includes(row.id));
    const first = await client.callTool({ name: "create_tests", arguments: { course: COURSE, set_codes: [code] } });
    assert.equal(first.isError, true);
    assert.equal(sent.inserts.length, 1);
    const resumed = await client.callTool({ name: "create_tests", arguments: { course: COURSE, set_codes: [code] } });
    assert.equal(resumed.isError, undefined, text(resumed));
    assert.equal(sent.inserts.length, 4);
    assert.equal(new Set(sent.inserts.map((t) => t.description)).size, 4);
});

test("mocked five-question local workflow reviews two image attachments and one table", async () => {
    const {createCanvas}=await import('@napi-rs/canvas');
    const {CandidateStore}=await import('../dist/pictures/workflow.js');
    const {ctx,sent,stored}=fakeContext();
    let uploads=0;
    ctx.api.uploadPicture=async()=>`https://sb.example.test/storage/v1/object/public/question-images/mock-${++uploads}.png`;
    const human=person(ctx);
    const client=await connect(ctx), call=(name,args)=>client.callTool({name,arguments:args});
    try {
        const questions=topicJob(2,2,1), store=new CandidateStore(ctx.config.stateDir);
        for(let i=0;i<2;i++) {
            const a=createCanvas(48,48), b=createCanvas(48,48), g=b.getContext('2d');
            g.fillStyle='#486b40';g.fillRect(4+i,4,20,30);
            const {record}=await store.create({sourcePng:await a.encode('png'),image:await b.encode('png'),
                provenance:{reference_kind:'biological_specimen',provider:'mock'}});
            const identity={candidate_id:record.candidate_id,sha256:record.sha256},q=questions[i];
            const review=await call('review_picture_candidate',{...identity,assessed_features_preserved:true,labels_correct:true,scale_accurate:true,
                answer_consistent:true,question_text:q.content,expected_answer:q.explanation,notes:'Mock review only.'});
            assert.ok(!review.isError,text(review));
            await human.approve(call);
            const upload=await call('upload_picture_candidate',{...identity,confirmed_upload:true});
            assert.ok(!upload.isError,text(upload));q.image_url=upload.structuredContent.url;
        }
        questions[2].content+='\n\n| Condition | Score |\n| --- | --- |\n| A | 4 |\n| B | 2 |';
        await saveAndReview(client,{questions});
        assert.equal(stored.size,5);
        assert.equal([...stored.values()].filter(q=>q.image_url).length,2);
        assert.equal([...stored.values()].filter(q=>q.content.includes('| --- |')).length,1);
        assert.equal(sent.inserts.length,0);
    } finally {await client.close();}
});

test("mocked mixed 50-question batch reviews three images and tables before four draft tests", async () => {
    const {createCanvas} = await import("@napi-rs/canvas");
    const {CandidateStore} = await import("../dist/pictures/workflow.js");
    const {ctx,sent,stored}=fakeContext();
    let uploads=0;
    ctx.api.uploadPicture=async()=>`https://sb.example.test/storage/v1/object/public/question-images/mock-${++uploads}.png`;
    const human=person(ctx);
    const client=await connect(ctx);
    const call=(name,args)=>client.callTool({name,arguments:args});
    try {
        const questions=topicJob(14,16,20);
        const store=new CandidateStore(ctx.config.stateDir);
        for(let i=0;i<3;i++) {
            const source=createCanvas(48,48), image=createCanvas(48,48);
            const s=source.getContext("2d"),g=image.getContext("2d");
            s.fillStyle="#ffffff";s.fillRect(0,0,48,48);
            g.fillStyle="#486b40";g.fillRect(4+i,4,20,30);
            const {record}=await store.create({sourcePng:await source.encode("png"),image:await image.encode("png"),
                provenance:{reference_kind:"biological_specimen",provider:"mock"}});
            const identity={candidate_id:record.candidate_id,sha256:record.sha256};
            const q=questions[i];
            const review=await call("review_picture_candidate",{...identity,assessed_features_preserved:true,labels_correct:true,
                scale_accurate:true,answer_consistent:true,question_text:q.content,expected_answer:q.explanation,
                notes:"Synthetic reviewer attestation for offline test."});
            assert.ok(!review.isError,text(review));
            await human.approve(call);
            const upload=await call("upload_picture_candidate",{...identity,confirmed_upload:true});
            assert.ok(!upload.isError,text(upload));
            q.image_url=upload.structuredContent?.url ?? JSON.parse(text(upload).split("\n").at(-1)).url;
        }
        const tables=[
            "A memory experiment records recall scores. Which condition has the highest mean?\n\n| Condition | Score |\n| --- | --- |\n| Sleep | 4 |\n| Awake | 2 |",
            "An observer counts social interactions in a playground. Which behaviour occurred most often?\n\n| Behaviour | Count |\n| --- | --- |\n| Talking | 8 |\n| Walking | 3 |",
            "A survey records preferred research settings. How many respondents chose a laboratory?\n\n| Setting | People |\n| --- | --- |\n| Laboratory | 12 |\n| Home | 6 |"
        ];
        tables.forEach((content,i)=>questions[i+3].content=content);
        const code=await saveAndReview(client,{questions});
        assert.equal(stored.size,50);
        assert.equal([...stored.values()].filter(q=>q.image_url).length,3);
        assert.equal([...stored.values()].filter(q=>q.content.includes("| --- |")).length,3);
        const made=await call("create_tests",{course:COURSE,set_codes:[code]});
        assert.ok(!made.isError,text(made));
        assert.equal(sent.inserts.length,4);
        assert.equal(sent.publishes.length,0);
        assert.equal(uploads,3);
    } finally {await client.close();}
});
