// Tag rules for questions saved through the plugin. Runs offline: the Rigorup API is faked.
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
const SUB_AIR = "33333333-3333-4333-8333-333333333333";
const SUB_PHOTO = "44444444-4444-4444-8444-444444444444";
const MICRO_AIR = "a1111111-1111-4111-8111-000000000001";
const MICRO_PHOTO = "a1111111-1111-4111-8111-000000000002";

const TABLE = "The table shows pollutant levels.\n\n| Gas | Level |\n| --- | --- |\n| $\\mathrm{SO}_{2}$ | 4 |\n\nWhich gas is highest?";

function fakeContext() {
    const sent = { imports: [], trees: [] };
    const ctx = {
        config: { env: "test", apiHost: "api.example.test", apiUrl: "https://api.example.test", supabaseUrl: "https://sb.example.test", supabaseAnonKey: "anon", stateDir: mkdtempSync(join(tmpdir(), "rigorup-tags-")) },
        session: {
            status: async () => ({ signedIn: true, profile: { userId: "u1", email: "reviewer@example.test", phone: null, role: "teacher", organizationId: "org1" } }),
        },
        api: {
            getCourseTree: async () => ({
                course_id: COURSE,
                course_name: "IGCSE Biology",
                modules: [{ id: MODULE, title: "Ecology", sub_modules: [
                    { id: SUB_AIR, title: "Air Pollution", micro_modules: [{ id: MICRO_AIR, title: "Air Pollution basics" }] },
                    { id: SUB_PHOTO, title: "Photosynthesis", micro_modules: [{ id: MICRO_PHOTO, title: "Photosynthesis basics" }] },
                ] }],
            }),
            importQuestions: async (request) => {
                sent.imports.push(request);
                return { ok: true, saved: request.questions.map((_, i) => ({ index: i, id: `id${i}`, created: true })), warnings: [] };
            },
            saveTree: async (request) => {
                sent.trees.push(request);
                return { ok: true, id: `tree${sent.trees.length}`, created: true, warnings: [] };
            },
        },
    };
    return { ctx, sent };
}

async function connect(ctx) {
    withSnapshotApi(ctx);
    const server = createServer(() => ctx, null);
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "tags-test", version: "1.0.0" });
    await client.connect(clientSide);
    return withPaperFixtures(withJobs(client));
}

const mcq = (key, extra = {}) => withExplanation({
    key,
    ...(extra.sub_module_id ? {} : { micro_module_id: MICRO_AIR }),
    title: `Question ${key}`,
    content: `Which gas causes acid rain? (${key})`,
    question_type: "multiple_choice",
    answer_options: [{ text: "Sulfur dioxide" }, { text: "Oxygen" }, { text: "Nitrogen" }, { text: "Argon" }],
    correct_answers: [0],
    difficulty: "easy",
    syllabus_point: "Air pollution: sulfur dioxide and acid rain",
    ...extra,
});

const PAPER = { kind: "mcq", month: "May/June", year: "2025", paper_number: "Paper 2", paper_code: "0610/22" };

const tree = () => ({
    type: "composite",
    title: "Plant nutrition",
    micro_module_id: MICRO_PHOTO,
    content: "",
    tags_jsonb: ["photosynthesis"],
    parts: [
        { part_label: "a", type: "open_ended", content: "State the word equation.", points: 2, tags_jsonb: ["leaf"] },
        { part_label: "b", type: "composite", content: "", parts: [{ part_label: "i", type: "open_ended", content: "Explain.", points: 3, tags_jsonb: ["x"] }] },
    ],
});

const text = (result) => result.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");

test("generated MCQs get the sub-module tag in both forms, plus table and tablebasedquestion only when the content has a table", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const result = await client.callTool({ name: "save_questions", arguments: {
        course: COURSE,
        source: "ai_generated",
        questions: [
            mcq("q1", { sub_module_id: SUB_AIR, micro_module_id: MICRO_AIR, tags_jsonb: ["tablebasedquestion", "random"] }),
            mcq("q2", { sub_module_id: SUB_AIR, micro_module_id: MICRO_AIR, content: TABLE, tags_jsonb: [] }),
            mcq("q3", { sub_module_id: SUB_PHOTO, micro_module_id: MICRO_PHOTO }),
        ],
    } });
    assert.ok(!result.isError, text(result));
    const tags = sent.imports.flatMap((r) => r.questions).map((q) => q.tags_jsonb);
    assert.deepEqual(tags, [
        ["air pollution", "airpollution"],
        ["air pollution", "airpollution", "table", "tablebasedquestion"],
        ["photosynthesis"],
    ]);
});

const PICTURE = "https://sb.example.test/storage/v1/object/public/question-images/u1/drawn-1.png";

test("generated MCQs with a picture also get image and imagebasedquestion, after any table tags", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const result = await client.callTool({ name: "save_questions", arguments: {
        course: COURSE,
        source: "ai_generated",
        questions: [
            mcq("q1", { sub_module_id: SUB_AIR, micro_module_id: MICRO_AIR, image_url: PICTURE, tags_jsonb: ["imagebasedquestion", "random"] }),
            mcq("q2", { sub_module_id: SUB_AIR, micro_module_id: MICRO_AIR, image_url: PICTURE, content: TABLE }),
            mcq("q3", { sub_module_id: SUB_PHOTO, micro_module_id: MICRO_PHOTO, tags_jsonb: ["image"] }),
        ],
    } });
    assert.ok(!result.isError, text(result));
    assert.deepEqual(sent.imports.flatMap((r) => r.questions).map((q) => q.tags_jsonb), [
        ["air pollution", "airpollution", "image", "imagebasedquestion"],
        ["air pollution", "airpollution", "table", "tablebasedquestion", "image", "imagebasedquestion"],
        ["photosynthesis"],
    ]);
});

test("new MCQs from a past paper with a picture get the image tags before the paper details; copied paper questions keep the paper details, then their image tags", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const generated = await client.callTool({ name: "save_questions", arguments: {
        course: COURSE, source: "ai_generated", paper: PAPER,
        questions: [mcq("q1", { sub_module_id: SUB_PHOTO, micro_module_id: MICRO_PHOTO, image_url: PICTURE })],
    } });
    assert.ok(!generated.isError, text(generated));
    assert.deepEqual(sent.imports[0].questions[0].tags_jsonb, ["photosynthesis", "image", "imagebasedquestion", "May/June", "2025", "Paper 2", "0610/22"]);
    const copied = await client.callTool({ name: "save_questions", arguments: {
        course: COURSE, source: "pdf_mapping", paper: PAPER,
        questions: [mcq("q1", { image_url: PICTURE })],
    } });
    assert.ok(!copied.isError, text(copied));
    assert.deepEqual(sent.imports[1].questions[0].tags_jsonb, ["May/June", "2025", "Paper 2", "0610/22", "image", "imagebasedquestion"]);
});

test("generated MCQs without a sub-module are refused before anything is saved", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const result = await client.callTool({ name: "save_questions", arguments: { course: COURSE, source: "ai_generated", questions: [mcq("q1")] } });
    assert.equal(result.isError, true);
    assert.match(text(result), /sub_module_id/);
    assert.equal(sent.imports.length, 0);
});

test("a sub-module that is not in the course is refused", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const result = await client.callTool({ name: "save_questions", arguments: {
        course: COURSE, source: "ai_generated", questions: [mcq("q1", { sub_module_id: "55555555-5555-4555-8555-555555555555" })],
    } });
    assert.equal(result.isError, true);
    assert.equal(sent.imports.length, 0);
});

test("MCQ past paper questions get exactly month, year, paper number and paper code", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const result = await client.callTool({ name: "save_questions", arguments: {
        course: COURSE, source: "pdf_mapping", paper: PAPER,
        questions: [mcq("q1", { tags_jsonb: ["ecology"] }), mcq("q2")],
    } });
    assert.ok(!result.isError, text(result));
    for (const q of sent.imports[0].questions) assert.deepEqual(q.tags_jsonb, ["May/June", "2025", "Paper 2", "0610/22"]);
});

test("paper details written loosely are put in the team format", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const result = await client.callTool({ name: "save_questions", arguments: {
        course: COURSE, source: "pdf_mapping",
        paper: { kind: "mcq", month: "may/june", year: " 2025 ", paper_number: "2", paper_code: "0610 / 22" },
        questions: [mcq("q1")],
    } });
    assert.ok(!result.isError, text(result));
    assert.deepEqual(sent.imports[0].questions[0].tags_jsonb, ["May/June", "2025", "Paper 2", "0610/22"]);
});

test("past paper questions without paper details are refused", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const result = await client.callTool({ name: "save_questions", arguments: { course: COURSE, source: "pdf_mapping", questions: [mcq("q1")] } });
    assert.equal(result.isError, true);
    assert.match(text(result), /paper/);
    assert.equal(sent.imports.length, 0);
});

test("an open-ended paper cannot be converted into MCQs", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    // The source paper is open-ended, but the new questions are MCQs: no openendedquestion tag.
    const paper = { ...PAPER, kind: "open_ended", paper_number: "Paper 4", paper_code: "0610/42" };
    const result = await client.callTool({ name: "save_questions", arguments: {
        course: COURSE, source: "ai_generated", paper,
        questions: [
            mcq("q1", { sub_module_id: SUB_AIR, micro_module_id: MICRO_AIR, tags_jsonb: ["random"] }),
            mcq("q2", { sub_module_id: SUB_AIR, micro_module_id: MICRO_AIR, content: TABLE }),
            mcq("q3", { sub_module_id: SUB_PHOTO, micro_module_id: MICRO_PHOTO }),
        ],
    } });
    assert.equal(result.isError, true);
    assert.match(text(result), /preserve the source question type/);
    assert.equal(sent.imports.length, 0);
});

test("new MCQs written from a past paper still need a sub-module each", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const result = await client.callTool({ name: "save_questions", arguments: {
        course: COURSE, source: "ai_generated", paper: PAPER, questions: [mcq("q1", { sub_module_id: SUB_AIR, micro_module_id: MICRO_AIR }), mcq("q2")],
    } });
    assert.equal(result.isError, true);
    assert.match(text(result), /sub_module_id[\s\S]*(?:q2|Missing on: 2)/);
    assert.equal(sent.imports.length, 0);
});

test("wrong paper details on new MCQs written from a past paper are refused", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const result = await client.callTool({ name: "save_questions", arguments: {
        course: COURSE, source: "ai_generated", paper: { ...PAPER, year: "25" }, questions: [mcq("q1", { sub_module_id: SUB_AIR, micro_module_id: MICRO_AIR })],
    } });
    assert.equal(result.isError, true);
    assert.match(text(result), /year/);
    assert.equal(sent.imports.length, 0);
});

test("wrong paper details are refused with the reason", async () => {
    const cases = [
        [{ ...PAPER, year: "25" }, /year/],
        [{ ...PAPER, month: "Summer" }, /month/],
        [{ ...PAPER, paper_number: "Paper 4" }, /0610\/22/],
        [{ ...PAPER, paper_code: "0610" }, /paper_code/],
    ];
    for (const [paper, reason] of cases) {
        const { ctx, sent } = fakeContext();
        const client = await connect(ctx);
        const result = await client.callTool({ name: "save_questions", arguments: { course: COURSE, source: "pdf_mapping", paper, questions: [mcq("q1")] } });
        assert.equal(result.isError, true, JSON.stringify(paper));
        assert.match(text(result), reason);
        assert.equal(sent.imports.length, 0);
    }
});

// A specimen paper is a past paper: its session is "Specimen", and a Cambridge specimen code such as 0266/02 is Paper 2.
const SPECIMEN = { kind: "open_ended", month: "Specimen", year: "2027", paper_number: "Paper 2", paper_code: "0266/02" };

test("a specimen paper copied with its mark scheme is tagged Specimen, its year, paper number, code and openendedquestion", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const result = await client.callTool({ name: "save_question_trees", arguments: { course: COURSE, paper: SPECIMEN, questions: [{ tree: tree() }] } });
    assert.ok(!result.isError, text(result));
    assert.deepEqual(sent.trees[0].tree.tags_jsonb, ["Specimen", "2027", "Paper 2", "0266/02", "openendedquestion"]);
});

test("new MCQs written from a specimen paper on its own get their sub-module tags and the specimen's details", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const result = await client.callTool({ name: "save_questions", arguments: {
        course: COURSE, source: "ai_generated", paper: { ...SPECIMEN, kind: "mcq", month: "SPECIMEN PAPER" },
        questions: [mcq("q1", { sub_module_id: SUB_AIR, micro_module_id: MICRO_AIR })],
    } });
    assert.ok(!result.isError, text(result));
    assert.deepEqual(sent.imports[0].questions[0].tags_jsonb, ["air pollution", "airpollution", "Specimen", "2027", "Paper 2", "0266/02"]);
});

test("specimen paper details that do not match are still refused", async () => {
    const cases = [
        // 0266/02 is Paper 2, not Paper 3.
        [{ ...SPECIMEN, paper_number: "Paper 3" }, /that code is Paper 2/],
        // A code like 0266/02 with an exam session is a specimen code: the AI is told to send month "Specimen".
        [{ ...SPECIMEN, month: "May/June" }, /"Specimen"/],
    ];
    for (const [paper, reason] of cases) {
        const { ctx, sent } = fakeContext();
        const client = await connect(ctx);
        const result = await client.callTool({ name: "save_question_trees", arguments: { course: COURSE, paper, questions: [{ tree: tree() }] } });
        assert.equal(result.isError, true, JSON.stringify(paper));
        assert.match(text(result), reason);
        assert.equal(sent.trees.length, 0);
    }
});

test("open-ended paper questions get the five tags on the question, and parts carry no tags", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const result = await client.callTool({ name: "save_question_trees", arguments: {
        course: COURSE,
        paper: { ...PAPER, kind: "open_ended", paper_number: "Paper 4", paper_code: "0610/42" },
        questions: [{ tree: tree() }, { tree: tree() }],
    } });
    assert.ok(!result.isError, text(result));
    assert.equal(sent.trees.length, 2);
    for (const { tree: saved } of sent.trees) {
        assert.deepEqual(saved.tags_jsonb, ["May/June", "2025", "Paper 4", "0610/42", "openendedquestion"]);
        assert.equal(saved.parts[0].tags_jsonb, undefined);
        assert.equal(saved.parts[1].parts[0].tags_jsonb, undefined);
    }
});

test("an open-ended paper question saved as a single question also gets openendedquestion", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const result = await client.callTool({ name: "save_questions", arguments: {
        course: COURSE, source: "pdf_mapping", paper: { ...PAPER, kind: "open_ended" },
        questions: [{ key: "q1", title: "Define osmosis", micro_module_id: MICRO_PHOTO, content: "Define osmosis.", question_type: "open_ended", answer_options: [], points: 2 }],
    } });
    assert.ok(!result.isError, text(result));
    assert.deepEqual(sent.imports[0].questions[0].tags_jsonb, ["May/June", "2025", "Paper 2", "0610/22", "openendedquestion"]);
});

test("questions with parts without paper details are refused", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const result = await client.callTool({ name: "save_question_trees", arguments: { course: COURSE, questions: [{ tree: tree() }] } });
    assert.equal(result.isError, true);
    assert.match(text(result), /paper/);
    assert.equal(sent.trees.length, 0);
});

test("both save tools show the paper details in their input", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const { tools } = await client.listTools();
    for (const name of ["save_questions", "save_question_trees"]) {
        const tool = tools.find((t) => t.name === name);
        assert.ok(tool.inputSchema.properties.paper, `${name} has no paper input`);
    }
});
