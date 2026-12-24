// Every question must be assigned a micro-module (the user's rule, 2026-12-24): new or copied, single or with parts.
// Saving without one is refused, tests are not made from questions without one, and the QA audit reports them.
// Runs offline: the Rigorup API is faked. Run from the repository root: node --test server/test/
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { autoFindings, courseIndex } from "../dist/qa/checks.js";
import { skillMarkdown } from "../dist/guidance.js";
import { courseMap, microModuleProblems } from "../dist/questions/quality.js";
import { recordSet } from "../dist/questions/sets.js";
import { createServer } from "../dist/server.js";
import { explained } from "./helpers/explained.js";
import { startPaperFixture } from "./helpers/paper.js";

const COURSE = "11111111-1111-4111-8111-111111111111";
const MODULE = "22222222-2222-4222-8222-222222222222";
const SUB = "33333333-3333-4333-8333-333333333333";
const BARE = "44444444-4444-4444-8444-444444444444";
const MICRO = "55555555-5555-4555-8555-555555555555";
const TREE = { course_id: COURSE, course_name: "British Cambridge IGCSE Biology Extended (0610)", modules: [{ id: MODULE, title: "Ecology", sub_modules: [
    { id: SUB, title: "Air Pollution", micro_modules: [{ id: MICRO, title: "Acid rain" }] },
    { id: BARE, title: "Water Pollution", micro_modules: [] },
] }] };
const WRITTEN = { kind: "open_ended", month: "May/June", year: "2025", paper_number: "Paper 4", paper_code: "0610/42" };
const MIXED_PAPER = { kind: "open_ended", month: "May/June", year: "2025", paper_number: "Paper 2", paper_code: "0610/22" };
const OPTIONS = ["Sulfur dioxide", "Oxygen", "Argon", "Helium"];
const row = (extra = {}) => ({ key: "1", title: "Acid rain gas", content: "Which gas is the main cause of acid rain?", question_type: "multiple_choice", difficulty: "easy",
    answer_options: OPTIONS.map((t) => ({ text: t })), correct_answers: [0], explanation: explained(OPTIONS, [0]), sub_module_id: SUB, ...extra });
const rubric = (marks) => ({ marking_scheme: Array.from({ length: marks }, (_, i) => ({ description: `point ${i + 1}`, marks: 1 })), rubric_source: "ai_drafted" });
const parted = (extra = {}, part = {}) => ({ type: "composite", title: "Acid rain", content: "", sub_module_id: SUB, difficulty: "easy", ...extra, parts: [
    { part_label: "a", type: "open_ended", content: "Name one gas.", points: 1, rubric: rubric(1), ...part },
    { part_label: "b", type: "open_ended", content: "Explain one effect.", points: 2, rubric: rubric(2) },
] });

async function setup() {
    const stored = new Map();
    const sent = { imports: [], trees: [], edits: [], inserts: [] };
    const ctx = {
        config: { env: "test", apiHost: "api.example.test", apiUrl: "https://api.example.test", supabaseUrl: "https://sb.example.test", supabaseAnonKey: "anon", stateDir: mkdtempSync(join(tmpdir(), "rigorup-micro-")) },
        session: { status: async () => ({ signedIn: true, profile: { userId: "u1", email: "reviewer@example.test", phone: null, role: "teacher", organizationId: "org1" } }) },
        api: {
            getCourseTree: async () => TREE,
            importQuestions: async (request) => {
                sent.imports.push(request);
                return { ok: true, warnings: [], saved: request.questions.map(({ question_type, key: _, ...row }, index) => {
                    const id = `aaaaaaaa-aaaa-4aaa-8aaa-${String(sent.imports.length * 100 + index).padStart(12, "0")}`;
                    stored.set(id, { id, type: question_type, ...row, course_id: COURSE });
                    return { index, id, created: true };
                }) };
            },
            saveTree: async (request) => {
                sent.trees.push(request);
                const id = `bbbbbbbb-bbbb-4bbb-8bbb-${String(sent.trees.length).padStart(12, "0")}`;
                stored.set(id, { id, ...structuredClone(request.tree), course_id: COURSE });
                return { ok: true, id, created: true, warnings: [] };
            },
            getQuestion: async (id) => structuredClone(stored.get(id) ?? null),
            getTrees: async (ids) => ids.map((id) => stored.get(id)).filter(Boolean),
            editParts: async (id, request) => { sent.edits.push(request); return { ok: true, warnings: [] }; },
            updateTree: async (request) => { sent.edits.push(request); return { ok: true, warnings: [] }; },
            insertTest: async (r) => { sent.inserts.push(r); return { id: "t1" }; },
        },
    };
    const server = createServer(() => ctx, null);
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const client = new Client({ name: "micro-test", version: "1.0.0" });
    await client.connect(b);
    const call = async (name, args) => {
        const r = await client.callTool({ name, arguments: args });
        return { ok: !r.isError, text: r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n") };
    };
    return { ctx, client, call, stored, sent };
}

test("a question, and every part that moves elsewhere, needs its own micro-module", () => {
    const map = courseMap(TREE);
    assert.deepEqual(microModuleProblems(map, { sub_module_id: SUB, micro_module_id: MICRO, parts: [{ part_label: "a" }] }, "Q1"), [], "parts take the question's");
    assert.match(microModuleProblems(map, { sub_module_id: SUB, parts: [{ part_label: "a" }, { part_label: "b" }] }, "Q1").join("\n"), /^Q1: give micro_module_id[^\n]*$/, "said once, for the question");
    assert.match(microModuleProblems(map, { sub_module_id: SUB, micro_module_id: MICRO, parts: [{ part_label: "b", sub_module_id: BARE }] }, "Q1").join("\n"), /^Q1 part b: .*no micro-modules/);
    assert.match(microModuleProblems(map, { sub_module_id: BARE }, "Q2").join("\n"), /^Q2: its sub-module has no micro-modules.*ask the reviewer to add one to it in Teacher/);
});

test("copied and adapted single questions are refused without a micro-module, and saved with one", async () => {
    for (const mode of ["exact", "adapted"]) {
        const { client, call, sent } = await setup();
        const { job, reference } = await startPaperFixture(client, COURSE, MIXED_PAPER, [{ question_type: "multiple_choice" }], { mode });
        const save = (extra) => call("save_questions", { course: COURSE, paper: MIXED_PAPER, job_code: job, source: mode === "exact" ? "pdf_mapping" : "ai_generated",
            questions: [row({ ...(mode === "adapted" ? { reference: reference(1), syllabus_point: "1.1 Acid rain" } : {}), ...extra })] });
        const without = await save({});
        assert.equal(without.ok, false, mode);
        assert.match(without.text, /Nothing saved[\s\S]*1: give micro_module_id/);
        assert.equal(sent.imports.length, 0);
        const saved = await save({ micro_module_id: MICRO });
        assert.ok(saved.ok, saved.text);
        assert.equal(sent.imports[0].questions[0].micro_module_id, MICRO);
    }
});

test("questions with parts are refused without a micro-module, and saved with one", async () => {
    const { client, call, sent } = await setup();
    const { job } = await startPaperFixture(client, COURSE, WRITTEN, [{ tree: parted() }]);
    const save = (tree) => call("save_question_trees", { course: COURSE, paper: WRITTEN, job_code: job, questions: [{ key: "1", tree }] });
    for (const tree of [parted(), parted({ sub_module_id: undefined }), parted({ sub_module_id: undefined }, { micro_module_id: MICRO })]) {
        const refused = await save(tree);
        assert.equal(refused.ok, false);
        assert.match(refused.text, /Nothing saved[\s\S]*give micro_module_id/);
    }
    assert.equal(sent.trees.length, 0);
    const saved = await save(parted({ micro_module_id: MICRO }));
    assert.ok(saved.ok, saved.text);
});

test("a fix of the whole question needs the micro-module; a fix of its text says when it is missing", async () => {
    const { call, stored, sent } = await setup();
    const id = "cccccccc-cccc-4ccc-8ccc-000000000001";
    const { key: _, question_type: type, ...rest } = row();
    const saved = { id, type, ...rest, points: 1, course_id: COURSE, module_id: MODULE, updated_at: "u1", status: "draft" };
    stored.set(id, saved);
    const refused = await call("fix_question", { question: id, if_updated_at: "u1", tree: saved });
    assert.equal(refused.ok, false);
    assert.match(refused.text, /give micro_module_id/);
    assert.equal(sent.edits.length, 0);
    const textOnly = await call("fix_question", { question: id, if_updated_at: "u1", parts: [{ id, content: "Which gas causes acid rain?" }] });
    assert.ok(textOnly.ok, textOnly.text);
    assert.match(textOnly.text, /still has no micro-module/);
    const fixed = await call("fix_question", { question: id, if_updated_at: "u1", tree: { ...saved, micro_module_id: MICRO } });
    assert.ok(fixed.ok, fixed.text);
    assert.doesNotMatch(fixed.text, /no micro-module/);
});

test("no test is made from saved questions that have no micro-module", async () => {
    const { ctx, call, stored, sent } = await setup();
    const id = "cccccccc-cccc-4ccc-8ccc-000000000002";
    stored.set(id, { id, type: "multiple_choice", title: "Old draft", content: "Q", course_id: COURSE, module_id: MODULE, sub_module_id: SUB });
    const code = await recordSet(ctx.config.stateDir, { courseId: COURSE, kind: "topic", ids: [id], reviewCode: "rv-000001", subModules: [SUB] });
    const made = await call("create_tests", { course: COURSE, set_codes: [code] });
    assert.equal(made.ok, false);
    assert.match(made.text, /Nothing made[\s\S]*fix_question[\s\S]*"Old draft" \[cccccccc/);
    assert.equal(sent.inserts.length, 0);
});

test("the QA audit reports a question without a micro-module", () => {
    const index = courseIndex(TREE);
    const found = (extra) => autoFindings({ id: "x", ...row(extra), module_id: MODULE, tags_jsonb: [] }, index).map((f) => f.issue);
    assert.ok(found({}).some((i) => /no micro-module/.test(i)));
    assert.ok(!found({ micro_module_id: MICRO }).some((i) => /micro-module/.test(i)));
});

test("the instructions say every question needs a micro-module", () => {
    assert.match(skillMarkdown(), /Every question must have micro_module_id/);
    assert.doesNotMatch(skillMarkdown(), /micro-module, if one fits/);
});
