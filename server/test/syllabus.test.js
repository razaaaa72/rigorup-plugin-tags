// The syllabus guards: a past paper must be for the course's own syllabus code, every new question names the
// syllabus point it tests, and the review judges every saved multiple-choice question against the course's syllabus.
// Runs offline: the Rigorup API is faked.
// Run from the repository root: node --test server/test/
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../dist/server.js";
import { withExplanation } from "./helpers/explained.js";
import { withJobs } from "./helpers/job.js";
import { withPaperFixtures } from "./helpers/paper.js";
import { withSnapshotApi } from "./helpers/snapshots.js";

const COURSE = "11111111-1111-4111-8111-111111111111";
const MODULE = "22222222-2222-4222-8222-222222222222";
const SUB = "33333333-3333-4333-8333-333333333333";
const MICRO = "a1111111-1111-4111-8111-000000000001";
const PSYCHOLOGY = "British Cambridge IGCSE Psychology No Tier (0266)";

/** A fake Rigorup that keeps what was saved, so the review can open it again. */
function fakeContext(courseName = PSYCHOLOGY) {
    const sent = { imports: [], trees: [] };
    const stored = new Map();
    let next = 0;
    const ctx = {
        config: { env: "test", apiHost: "api.example.test", apiUrl: "https://api.example.test", supabaseUrl: "https://sb.example.test", supabaseAnonKey: "anon", stateDir: mkdtempSync(join(tmpdir(), "rigorup-syllabus-")) },
        session: {
            status: async () => ({ signedIn: true, profile: { userId: "u1", email: "reviewer@example.test", phone: null, role: "teacher", organizationId: "org1" } }),
        },
        api: {
            getCourseTree: async () => ({
                course_id: COURSE,
                course_name: courseName,
                modules: [{ id: MODULE, title: "Research methods", sub_modules: [{ id: SUB, title: "Experiments", micro_modules: [{ id: MICRO, title: "Experiments basics" }] }] }],
            }),
            importQuestions: async (request) => {
                sent.imports.push(request);
                const saved = request.questions.map((row, i) => {
                    next += 1;
                    const id = `aaaaaaaa-aaaa-4aaa-8aaa-${String(next).padStart(12, "0")}`;
                    const { question_type, key, ...rest } = row;
                    stored.set(id, { id, type: question_type, ...rest, updated_at: "2026-12-13T10:00:00Z" });
                    return { index: i, id, created: true };
                });
                return { ok: true, saved, warnings: [] };
            },
            saveTree: async (request) => {
                sent.trees.push(request);
                return { ok: true, id: `tree${sent.trees.length}`, created: true, warnings: [] };
            },
            getQuestion: async (id) => stored.get(id) ?? null,
        },
    };
    return { ctx, sent };
}

async function connect(ctx) {
    withSnapshotApi(ctx);
    const server = createServer(() => ctx, null);
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "syllabus-test", version: "1.0.0" });
    await client.connect(clientSide);
    return withPaperFixtures(withJobs(client));
}

const text = (result) => result.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");

/** The error text of a refused call, whether the refusal comes back as a result or is thrown; null when it was not refused. */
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
    ...extra,
});
const tree = () => ({ type: "open_ended", title: "Laboratory experiments", micro_module_id: MICRO, content: "Explain one strength of a laboratory experiment.", points: 2 });

const OWN = { kind: "mcq", month: "May/June", year: "2025", paper_number: "Paper 2", paper_code: "0266/22" };
const OTHER = { ...OWN, paper_code: "0610/22" };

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

test("the syllabus codes of a course are the codes in its name's brackets", async () => {
    const { courseCodes } = await import("../dist/questions/syllabus.js");
    assert.deepEqual(courseCodes(PSYCHOLOGY), ["0266"]);
    assert.deepEqual(courseCodes("Pearson Edexcel International GCSE Physics (4PH1)"), ["4PH1"]);
    assert.deepEqual(courseCodes("Cambridge IGCSE Mathematics (0580/0980)"), ["0580", "0980"]);
    assert.deepEqual(courseCodes("Cambridge IGCSE (9-1) Biology No Tier"), []);
    assert.deepEqual(courseCodes("IGCSE Biology"), []);
});

test("a past paper for another syllabus than the course is refused before anything is saved", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const refusals = [
        await refusal(client, "save_questions", { course: COURSE, source: "pdf_mapping", paper: OTHER, questions: [mcq("q1")] }),
        await refusal(client, "save_questions", { course: COURSE, paper: OTHER, questions: [mcq("q1")] }),
        await refusal(client, "save_question_trees", { course: COURSE, paper: { ...OTHER, kind: "open_ended" }, questions: [{ tree: tree() }] }),
    ];
    for (const message of refusals) {
        assert.ok(message, "the save is refused");
        assert.match(message, /Nothing saved/);
        assert.match(message, /0610\/22 is for syllabus 0610/);
        assert.match(message, /course "British Cambridge IGCSE Psychology No Tier \(0266\)" is for syllabus 0266/);
    }
    assert.equal(sent.imports.length, 0);
    assert.equal(sent.trees.length, 0);
});

test("a past paper for the course's own syllabus is saved, and the report says the code was checked", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const specimen = { kind: "open_ended", month: "Specimen", year: "2027", paper_number: "Paper 2", paper_code: "0266/02" };
    const results = [
        await client.callTool({ name: "save_questions", arguments: { course: COURSE, source: "pdf_mapping", paper: OWN, questions: [mcq("q1", { syllabus_point: undefined })] } }),
        await client.callTool({ name: "save_questions", arguments: { course: COURSE, paper: OWN, questions: [mcq("q1")] } }),
        await client.callTool({ name: "save_question_trees", arguments: { course: COURSE, paper: specimen, questions: [{ tree: tree() }] } }),
    ];
    for (const result of results) {
        assert.ok(!result.isError, text(result));
        assert.match(text(result), /Course code check: paper 0266\/(22|02) is for syllabus 0266, the course's own/);
    }
    assert.equal(sent.imports.length, 2);
    assert.equal(sent.trees.length, 1);
});

test("a course name without a syllabus code skips the code check and says so", async () => {
    const { ctx, sent } = fakeContext("IGCSE Psychology");
    const client = await connect(ctx);
    const result = await client.callTool({ name: "save_questions", arguments: { course: COURSE, source: "pdf_mapping", paper: OTHER, questions: [mcq("q1")] } });
    assert.ok(!result.isError, text(result));
    assert.match(text(result), /Course code check: skipped/);
    assert.equal(sent.imports.length, 1);
});

test("every new question needs syllabus_point, which is kept out of what Rigorup saves", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const message = await refusal(client, "save_questions", { course: COURSE, questions: [mcq("q1"), mcq("q2", { syllabus_point: " " }), mcq("q3", { syllabus_point: undefined })] });
    assert.ok(message, "the save is refused");
    assert.match(message, /Nothing saved/);
    assert.match(message, /syllabus_point/);
    assert.match(message, /Missing on: q2, q3/);
    assert.equal(sent.imports.length, 0);

    const saved = await client.callTool({ name: "save_questions", arguments: { course: COURSE, questions: [mcq("q1")] } });
    assert.ok(!saved.isError, text(saved));
    const copied = await client.callTool({ name: "save_questions", arguments: { course: COURSE, source: "pdf_mapping", paper: OWN, questions: [mcq("q1")] } });
    assert.ok(!copied.isError, text(copied));
    for (const request of sent.imports)
        assert.ok(!("syllabus_point" in request.questions[0]), "syllabus_point is not sent to Rigorup");
});

test("the review shows the course and each question's syllabus point, and flags a question judged out of syllabus", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const saved = text(await client.callTool({
        name: "save_questions",
        arguments: { course: COURSE, questions: [mcq("q1"), mcq("q2"), mcq("q3", { syllabus_point: "1.2 Case studies" })] },
    }));
    const code = /review_code "(rv-[0-9a-f]{6})"/.exec(saved)?.[1];
    assert.ok(code, saved);
    const sheet = text(await client.callTool({ name: "review_questions", arguments: { review_code: code } }));
    assert.match(sheet, /Course: British Cambridge IGCSE Psychology No Tier \(0266\)/);
    assert.match(sheet, /judge the syllabus/);
    assert.match(sheet, /Review 3\.[\s\S]*Syllabus point given when it was written: "1\.2 Case studies"/);
    const right = lettersFor(sheet, OPTIONS[0]);
    const result = await client.callTool({
        name: "check_review_answers",
        arguments: {
            review_code: code,
            answers: [
                { number: 1, choice: right[1], syllabus: "in" },
                { number: 2, choice: right[2], syllabus: "in" },
                { number: 3, choice: right[3], syllabus: "out", note: "It needs demand characteristics, which this syllabus does not list." },
            ],
        },
    });
    const out = text(result);
    assert.ok(!result.isError, out);
    assert.match(out, /3 agree/);
    assert.match(out, /Syllabus: 2 in, 1 out/);
    assert.match(out, /Review 3: Research method q3[\s\S]*outside the syllabus[\s\S]*demand characteristics/);
    assert.match(out, /Answers checked\. Next, the explanation check/);
    const checks = await client.callTool({ name: "check_explanations", arguments: { review_code: code, checks: [1, 2, 3].map((number) => ({ number, explanation: "consistent", reference: "similar" })) } });
    assert.ok(!checks.isError, text(checks));
    assert.match(text(checks), /Review finished\. Flagged: Review 3\./);
});

test("a review answer without a syllabus verdict, or judged out of syllabus without a note, is refused", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const saved = text(await client.callTool({ name: "save_questions", arguments: { course: COURSE, questions: [mcq("q1")] } }));
    const code = /review_code "(rv-[0-9a-f]{6})"/.exec(saved)?.[1];
    const right = lettersFor(text(await client.callTool({ name: "review_questions", arguments: { review_code: code } })), OPTIONS[0]);
    const missing = await refusal(client, "check_review_answers", { review_code: code, answers: [{ number: 1, choice: right[1] }] });
    assert.ok(missing, "an answer without syllabus is refused");
    assert.match(missing, /syllabus/);
    const noNote = await refusal(client, "check_review_answers", { review_code: code, answers: [{ number: 1, choice: right[1], syllabus: "out" }] });
    assert.ok(noNote, "out of syllabus without a note is refused");
    assert.match(noNote, /note/);
});
