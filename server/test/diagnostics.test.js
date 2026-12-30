// Diagnostic workflow and guardrails. All Rigorup calls are faked.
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
import { diagnosticProblems, diagnosticSetProblems } from "../dist/questions/diagnostics.js";
import { letterAt, optionOrder } from "../dist/questions/review.js";
import { explained } from "./helpers/explained.js";
import { person } from "./helpers/person.js";
import { writePdf } from "./helpers/pdf.js";

const COURSE = "11111111-1111-4111-8111-111111111111";
const MODULES = [
    { id: "22222222-2222-4222-8222-222222222222", title: "Cells", sub_modules: [{ id: "33333333-3333-4333-8333-333333333333", title: "Cell biology", micro_modules: [{ id: "a1111111-1111-4111-8111-000000000001", title: "Cell basics" }] }] },
    { id: "44444444-4444-4444-8444-444444444444", title: "Organisms", sub_modules: [{ id: "55555555-5555-4555-8555-555555555555", title: "Organism biology", micro_modules: [{ id: "a1111111-1111-4111-8111-000000000002", title: "Organism basics" }] }] },
];
const TOPICS = [
    "Cell membrane transport", "Enzyme temperature", "Water movement by osmosis", "Photosynthetic light absorption",
    "Aerobic respiration", "Protein synthesis", "Chromosome inheritance", "Mitosis and growth",
    "Human digestion", "Blood oxygen transport", "Plant mineral uptake", "Transpiration in leaves",
    "Kidney filtration", "Nervous coordination", "Hormonal feedback", "Plant reproduction",
    "Population growth", "Food web interactions", "Natural selection", "Genetic variation",
];
const STEMS = [
    ["A cell gains water from a dilute solution. Which property of the membrane allows this movement?", "Partial permeability"],
    ["An enzyme loses its activity after prolonged heating. Which change best explains the loss?", "Its active site changes shape"],
    ["Two solutions are separated by a membrane permeable only to water. Where is the higher water potential?", "In the more dilute solution"],
    ["A leaf is exposed to red light. Which pigment absorbs much of this light?", "Chlorophyll"],
    ["During aerobic respiration, which gas acts as the final acceptor in the electron transport chain?", "Oxygen"],
    ["A ribosome reaches a stop codon. What happens to the growing protein?", "It is released"],
    ["A child inherits one allele from each parent. Which cell division produces gametes?", "Meiosis"],
    ["A wound heals as new body cells form. Which division increases cell number while retaining chromosome number?", "Mitosis"],
    ["A meal contains starch. Which enzyme begins its digestion in the mouth?", "Amylase"],
    ["Blood passes from the lungs to the heart. Which vessel carries it?", "Pulmonary vein"],
    ["A plant has yellow leaves after nitrate shortage. Which major molecule needs nitrogen?", "Amino acids"],
    ["Wind increases around a leaf. What happens to the moist air near its stomata?", "It is removed more rapidly"],
    ["Blood enters a kidney. Which structure filters small molecules into the nephron?", "Glomerulus"],
    ["A motor neurone carries an impulse. Which direction does the impulse travel?", "From the central nervous system to an effector"],
    ["Blood glucose rises after a meal. Which hormone helps lower it?", "Insulin"],
    ["A pollen grain lands on a compatible stigma. Which process allows male nuclei to reach the ovule?", "Pollen tube growth"],
    ["A population exceeds the available food supply. Which factor limits its growth?", "Competition for food"],
    ["A predator eats herbivores in a food web. What is the predator's trophic role?", "A secondary consumer"],
    ["An inherited trait helps insects survive a pesticide. Which process can increase its frequency?", "Natural selection"],
    ["Two siblings have different combinations of parental alleles. Which process contributes to this variation?", "Independent assortment"],
];
const distractors = ["An unrelated process", "A different mechanism", "A change in the opposite direction"];
function rows() {
    return STEMS.map(([content, correct], i) => {
        const answer = i % 4;
        const options = [...distractors];
        options.splice(answer, 0, correct);
        let explanation = explained(options, [answer]);
        if (i >= 8) explanation = explanation.replace("Therefore, The correct answer is", "Step 3: Verify the conclusion follows from the definition.\n\nTherefore, The correct answer is");
        return {
            key: `q${i + 1}`, title: TOPICS[i], content, question_type: "multiple_choice",
            difficulty: i < 8 ? "medium" : "hard", answer_options: options.map((text) => ({ text })),
            correct_answers: [answer], sub_module_id: MODULES[i < 8 ? 0 : 1].sub_modules[0].id,
            micro_module_id: MODULES[i < 8 ? 0 : 1].sub_modules[0].micro_modules[0].id,
            syllabus_point: TOPICS[i],
            explanation,
        };
    });
}
function fake() {
    const stored = new Map(), sent = { tests: [], published: [], imports: [] };
    const hooks = { orgType: "coaching", timeout: false };
    const ctx = {
        config: { env: "test", apiHost: "api.example.test", apiUrl: "https://api.example.test", supabaseUrl: "https://sb.example.test", stateDir: mkdtempSync(join(tmpdir(), "rigorup-diagnostic-")) },
        session: { status: async () => ({ signedIn: true, profile: { userId: "user1", organizationId: "org1" } }) },
        api: {
            getDiagnosticOrgType: async () => hooks.orgType,
            getCourseTree: async () => ({ course_id: COURSE, course_name: "Cambridge IGCSE Biology Extended (0610)", modules: MODULES }),
            importQuestions: async (request) => {
                sent.imports.push(request);
                const saved = request.questions.map(({ question_type, key, ...q }, index) => {
                    const hash = createHash("sha256").update(`${request.upload_id}/${key}`).digest("hex");
                    const id = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
                    const created = !stored.has(id);
                    stored.set(id, { ...q, id, type: question_type, course_id: COURSE, updated_at: "2026-12-20T10:00:00Z" });
                    return { id, index, created };
                });
                if (hooks.timeout) { hooks.timeout = false; throw new UserFacingError("Timed out after save."); }
                return { ok: true, saved, warnings: [] };
            },
            getQuestion: async (id) => stored.has(id) ? structuredClone(stored.get(id)) : null,
            getTrees: async (ids) => ids.map((id) => stored.get(id)).filter(Boolean).map((q) => structuredClone(q)),
            getQuestionRows: async (ids) => ids.filter((id) => stored.has(id)).map((id) => ({ id, course_id: COURSE, paragraph_id: null })),
            editParts: async (id, { parts }) => {
                for (const { id: partId, ...changes } of parts) if (partId === id)
                    Object.assign(stored.get(id), changes, { updated_at: "2026-12-20T11:00:00Z" });
                return { ok: true, warnings: [] };
            },
            updateTree: async ({ tree }) => { stored.set(tree.id, tree); return { ok: true, warnings: [] }; },
            getCourseForTests: async () => ({ id: COURSE, subject: "Biology", course_structure: { modules: MODULES } }),
            listTests: async () => sent.tests.map((t, i) => ({ id: `test-${i + 1}`, description: t.description, status: t.status })),
            getTestEvidence: async (_course, ids) => sent.tests.map((t, i) => ({ ...t, id: `test-${i + 1}` })).filter((t) => ids.includes(t.id)),
            insertTest: async (row) => { sent.tests.push(row); return { id: `test-${sent.tests.length}` }; },
            publishTest: async (id) => { sent.published.push(id); },
        },
    };
    return { ctx, stored, sent, hooks };
}
const text = (r) => r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
async function connect(ctx) {
    const server = createServer(() => ctx, null);
    const [s, c] = InMemoryTransport.createLinkedPair();
    await server.connect(s);
    const client = new Client({ name: "diagnostic-test", version: "1.0.0" });
    await client.connect(c);
    return client;
}
const call = async (client, name, args) => {
    const r = await client.callTool({ name, arguments: args });
    return { ok: !r.isError, text: text(r) };
};
async function setup(client, { flat = false } = {}) {
    const paper = writePdf("paper.pdf", [["Cambridge Biology 0610/22", "Examination paper"]]);
    const quote = "Cambridge IGCSE Biology 0610 Extended 2026-2028 AO1 Knowledge";
    const syllabus = writePdf("syllabus.pdf", [[quote, ...TOPICS.map((t) => `Section: ${t} is included in this syllabus`)]]);
    for (const path of [paper, syllabus]) assert.ok((await call(client, "read_pdf", { path, images: false })).ok);
    const start = await call(client, "start_diagnostic_job", { course: COURSE, paper_pdf: paper, syllabus_pdf: syllabus });
    assert.ok(start.ok, start.text);
    const job = /job_code "(jb-[0-9a-f]{6})"/.exec(start.text)[1];
    const identity = { board: "Cambridge", qualification: "IGCSE", subject: "Biology", code: "0610", tier: "Extended", exam_years: "2026-2028", assessment_objectives: "AO1 Knowledge" };
    const identityEvidence = Object.keys(identity).map((field) => ({ field, page: 1, quote }));
    const questions = rows().map((q) => ({ key: q.key, sub_module_id: q.sub_module_id, syllabus_point: q.syllabus_point,
        evidence: { page: 1, quote: `Section: ${q.syllabus_point} is included in this syllabus` } }));
    let blueprint;
    if (flat) {
        const malformed = await call(client, "record_diagnostic_blueprint", {
            job_code: job, identity: null, identity_evidence: null, questions: null, blueprint_json: "{x",
        });
        assert.equal(malformed.ok, false);
        assert.match(malformed.text, /blueprint_json must contain valid JSON/);
        blueprint = await call(client, "record_diagnostic_blueprint", {
            job_code: job, identity: null, identity_evidence: null, questions: null,
            blueprint_json: JSON.stringify({ identity, identity_evidence: identityEvidence, questions }),
        });
    }
    else {
        blueprint = await call(client, "record_diagnostic_blueprint", { job_code: job, identity, identity_evidence: identityEvidence, questions });
    }
    assert.ok(blueprint.ok, blueprint.text);
    return job;
}
test("diagnostic formatting checks the shared explanation template, steps, Unicode and text-only content", () => {
    const row = rows()[0];
    assert.deepEqual(diagnosticProblems(row, "q1"), []);
    for (const content of ["x^2", "$x^2$", "x = 5", "A force of 5 N acts.", "\\frac{1}{2}", "$x", "`x`", "<math>x</math>", "�", "| a | b |\n| --- | --- |"])
        assert.ok(diagnosticProblems({ ...row, content }, "q1").length, content);
    assert.ok(diagnosticProblems({ ...row, image_url: "https://example.test/image.png" }, "q1").length);
    assert.ok(diagnosticProblems({ ...row, explanation: row.explanation.replace("Therefore, The correct answer is A.", "Therefore, The correct answer is B.") }, "q1").length);
    assert.ok(diagnosticProblems({ ...row, explanation: row.explanation.replace("Step 2:", "Option A is correct. Step 2:") }, "q1").length);
    assert.ok(diagnosticProblems({ ...row, correct_answers: [] }, "q1").length);
    assert.ok(diagnosticProblems({ ...row, answer_options: [{ text: "same" }, { text: "same" }] }, "q1").length);
});

test("diagnostic questions take maths in dollar signs, units and money, as every other question does", () => {
    const maths = rows().map((row, i) => ({ ...row,
        content: `Case ${i + 1}: ${row.content} Use $x^{2} - 5x + 6 = 0$, $a<b$, $c>d$, $\\frac{1}{2}$ and a force of $5\\ \\text{N}$. The kit costs $12 today.`,
        answer_options: ["2", "3", "5", "6"].map((n) => ({ text: `$x = ${n}$` })),
        explanation: row.explanation.replace("Step 2:", "Step 2: Since $x \\neq 0$, divide by $x^{2}$.\nStep 3:").replace(/Step 3: (Verify)/, "Step 4: $1") }));
    for (const row of maths)
        assert.deepEqual(diagnosticProblems(row, row.key), []);
});

test("diagnostic validation reads stored explanations from rubric.model_answer", () => {
    const trees = rows().map(({ key, question_type, explanation, ...row }) => ({
        ...row,
        id: key,
        type: question_type,
        rubric: { model_answer: explanation },
    }));
    assert.deepEqual(diagnosticSetProblems(trees), []);
});

test("diagnostic explanations use the full MCQ template and reject the compact screenshot format", () => {
    const row = rows()[0];
    const compact = {
        ...row,
        explanation: "Step 1: Identify the sampling method. Step 2: People are selected because they are available. Therefore, the correct answer is: Opportunity sampling.",
    };
    const problems = diagnosticProblems(compact, "q1").join("\n");
    assert.match(problems, /Concept:/);
    assert.match(problems, /each step on its own line/);
    assert.match(problems, /at least 60/);
    assert.match(problems, /last line must be exactly/);
    assert.deepEqual(diagnosticProblems(row, "q1"), []);
});

test("diagnostics enforce the complete blueprint and reject ineligible organisations", async () => {
    const { ctx, hooks, stored } = fake();
    const client = await connect(ctx);
    hooks.orgType = "school";
    const denied = await call(client, "start_diagnostic_job", { course: COURSE, paper_pdf: "/unused.pdf" });
    assert.equal(denied.ok, false);
    assert.match(denied.text, /Coaching and Publisher/);
    hooks.orgType = "publisher";
    const job = await setup(client);
    const screenshotStyle = await call(client, "save_questions", {
        course: COURSE, job_code: job,
        questions: [{ ...rows()[0], explanation: "Step 1: Identify the sampling method. Step 2: People are selected because they are available. Therefore, the correct answer is: Opportunity sampling." }],
    });
    assert.equal(screenshotStyle.ok, false);
    assert.match(screenshotStyle.text, /explanation misses Concept:/);
    assert.match(screenshotStyle.text, /explanation has \d+ words; it needs at least 60/);
    assert.equal(stored.size, 0);
    const noBlueprintMatch = await call(client, "save_questions", { course: COURSE, job_code: job, questions: [{ ...rows()[0], syllabus_point: "Invented point" }] });
    assert.equal(noBlueprintMatch.ok, false);
    assert.match(noBlueprintMatch.text, /recorded blueprint/);
    assert.equal((await call(client, "create_diagnostic_test", { job_code: job })).ok, false);
});

test("20 reviewed questions create one draft diagnostic with correct contract; edits require re-review", async () => {
    const { ctx, stored, sent, hooks } = fake();
    const client = await connect(ctx);
    const job = await setup(client);
    const save = (questions) => call(client, "save_questions", { course: COURSE, job_code: job, questions });
    const bare = await save(rows().slice(0, 10).map(({ micro_module_id: _, ...q }) => q));
    assert.equal(bare.ok, false);
    assert.match(bare.text, /q1: give micro_module_id/);
    hooks.timeout = true;
    assert.equal((await save(rows().slice(0, 10))).ok, false);
    const first = await save(rows().slice(0, 10));
    assert.ok(first.ok, first.text);
    assert.equal(stored.size, 10);
    const second = await save(rows().slice(10));
    assert.ok(second.ok, second.text);
    assert.equal(stored.size, 20);
    assert.match((await call(client, "create_diagnostic_test", { job_code: job })).text, /current, clean/);
    // Review the two independent save batches.
    const reviewBatch = async (saved, ids, unclear = false) => {
        const code = /review_code "(rv-[0-9a-f]{6})"/.exec(saved.text)[1];
        const answers = ids.map((id, i) => ({ number: i + 1, choice: unclear && i === 0 ? "unclear" : letterAt(optionOrder(id, 4).indexOf(stored.get(id).correct_answers[0])), syllabus: "in", ...(unclear && i === 0 ? { note: "Unclear." } : {}) }));
        assert.ok((await call(client, "review_questions", { review_code: code })).ok);
        const answerCheck = await call(client, "check_review_answers", { review_code: code, answers });
        assert.ok(answerCheck.ok, answerCheck.text);
        assert.ok((await call(client, "check_explanations", { review_code: code, checks: ids.map((_, i) => ({ number: i + 1, explanation: "consistent", reference: "none", same_as: [] })) })).ok);
        return code;
    };
    const ids = [...stored.keys()];
    await reviewBatch(first, ids.slice(0, 10), true);
    await reviewBatch(second, ids.slice(10));
    assert.match((await call(client, "create_diagnostic_test", { job_code: job })).text, /current, clean/);
    await reviewBatch(first, ids.slice(0, 10));
    assert.match((await call(client, "create_diagnostic_test", { job_code: job })).text, /syllabus coverage/);
    assert.ok((await call(client, "get_diagnostic_blueprint", { job_code: job })).ok);
    // The assistant's word that a reviewer confirmed the source is not a confirmation: a person signs it.
    const confirm = { job_code: job, identity: "matches", coverage: "adequate", official_source: "confirmed_by_reviewer", note: "The reviewer confirmed it in chat." };
    const claimed = await call(client, "check_diagnostic_blueprint", confirm);
    assert.equal(claimed.ok, false);
    assert.match(claimed.text, /counts only when a person signs it/);
    assert.match((await call(client, "quality_report", { job_code: job })).text, /official specification: NOT VERIFIED/);
    const human = person(ctx);
    assert.equal((await human.approve((name, args) => call(client, name, args))).status, 200);
    const signedReport = (await call(client, "quality_report", { job_code: job })).text;
    assert.match(signedReport, /official specification: YES: .*20 of 20 syllabus points/);
    assert.match(signedReport, /specification approved by .* on \d{4}-\d\d-\d\d/);
    const coverage = await call(client, "check_diagnostic_blueprint", { job_code: job, identity: "matches", coverage: "adequate",
        official_source: "confirmed_by_reviewer", note: "Reviewed identity and the coverage of all 20 questions against the supplied official syllabus." });
    assert.ok(coverage.ok, coverage.text);
    const id = ids[0];
    const q = stored.get(id);
    const edited = await call(client, "fix_question", { question: id, if_updated_at: q.updated_at, parts: [{ id, explanation: q.explanation.replace("relevant principle", "biological principle") }] });
    assert.ok(edited.ok, edited.text);
    assert.match((await call(client, "create_diagnostic_test", { job_code: job })).text, /current, clean/);
    await reviewBatch(first, ids.slice(0, 10));
    assert.match((await call(client, "create_diagnostic_test", { job_code: job })).text, /syllabus coverage/);
    assert.ok((await call(client, "check_diagnostic_blueprint", { job_code: job, identity: "matches", coverage: "adequate",
        official_source: "confirmed_by_reviewer", note: "Rechecked coverage after the edit." })).ok);
    // A draft with no micro-module, reviewed like any other, still stops the test (drafts saved before the rule).
    const recheck = async () => {
        await reviewBatch(first, ids.slice(0, 10));
        await call(client, "create_diagnostic_test", { job_code: job });
        const again = await call(client, "check_diagnostic_blueprint", { job_code: job, identity: "matches", coverage: "adequate",
            official_source: "confirmed_by_reviewer", note: "Rechecked coverage after the micro-module changed." });
        assert.ok(again.ok, again.text);
    };
    const micro = stored.get(id).micro_module_id;
    stored.get(id).micro_module_id = null;
    await recheck();
    const unassigned = await call(client, "create_diagnostic_test", { job_code: job });
    assert.equal(unassigned.ok, false);
    assert.match(unassigned.text, /Nothing made[\s\S]*q1: give micro_module_id/);
    assert.equal(sent.tests.length, 0);
    stored.get(id).micro_module_id = micro;
    await recheck();
    const { findJob, saveJob } = await import("../dist/questions/jobs.js");
    const pending = await findJob(ctx.config.stateDir, job);
    pending.diagnostic_test_pending = true;
    await saveJob(ctx.config.stateDir, pending);
    const blocked = await call(client, "create_diagnostic_test", { job_code: job });
    assert.equal(blocked.ok, false);
    assert.equal(sent.tests.length, 0);
    const made = await call(client, "create_diagnostic_test", { job_code: job, confirm_absent: true });
    assert.ok(made.ok, made.text);
    const row = sent.tests[0];
    assert.equal(row.is_diagnostic, true);
    assert.equal(row.status, "draft");
    assert.equal(row.description, "Diagnostic Test");
    assert.equal(row.time_limit_minutes, 30);
    assert.equal(row.organization_id, "org1");
    assert.equal(row.created_by, "user1");
    assert.equal(row.course_id, COURSE);
    assert.equal(row.test_data.questionOrder.length, 20);
    assert.deepEqual(row.test_data.analytics.difficultyDistribution, { easy: 0, medium: 8, hard: 12 });
    assert.equal(row.metadata.questionCount, 20);
    assert.equal(sent.published.length, 0);
    const status = await client.callTool({ name: "job_status", arguments: { job_code: job.toUpperCase() } });
    assert.equal(status.structuredContent?.status, "COMPLETED");
    assert.equal(status.structuredContent?.actual_test_count, 1);
    sent.tests[0].status = "archived";
    const archived = await client.callTool({ name: "job_status", arguments: { job_code: job } });
    assert.equal(archived.structuredContent?.actual_test_count, 0);
    sent.tests[0].status = "draft";
    sent.tests[0].test_data.questionOrder.reverse();
    const changed = await client.callTool({ name: "job_status", arguments: { job_code: job } });
    assert.equal(changed.structuredContent?.status, "BLOCKED");
    assert.equal(changed.structuredContent?.next_action, "verify_tests_in_dashboard");
    sent.tests[0].test_data.questionOrder.reverse();
    assert.match((await call(client, "create_diagnostic_test", { job_code: job })).text, /already created/);
    assert.equal(sent.tests.length, 1);
    assert.equal((await call(client, "create_tests", { course: COURSE, set_codes: [/"(qs-[0-9a-f]{6})"/.exec(first.text)[1]] })).ok, false);
});

test("flat JSON payloads support diagnostic blueprint, save and both review stages", async () => {
    const { ctx, stored, sent } = fake();
    const client = await connect(ctx);
    const job = await setup(client, { flat: true });
    const malformed = await call(client, "save_questions", {
        course: COURSE, job_code: job, questions: null, payload_json: JSON.stringify({ questions: [] }),
    });
    assert.equal(malformed.ok, false);
    assert.match(malformed.text, /Invalid save_questions payload/);
    assert.equal(stored.size, 0);
    const saved = await call(client, "save_questions", {
        course: COURSE, job_code: job, questions: null, passages: null, paper: null,
        payload_json: JSON.stringify({ questions: rows() }),
    });
    assert.ok(saved.ok, saved.text);
    assert.equal(stored.size, 20);
    const reviewCode = /review_code "(rv-[0-9a-f]{6})"/.exec(saved.text)[1];
    assert.ok((await call(client, "review_questions", { review_code: reviewCode })).ok);
    const ids = [...stored.keys()];
    const answers = ids.map((id, i) => ({
        number: i + 1,
        choice: letterAt(optionOrder(id, 4).indexOf(stored.get(id).correct_answers[0])),
        syllabus: "in",
    }));
    const malformedAnswers = await call(client, "check_review_answers", {
        review_code: reviewCode, answers: null, answers_json: "[x",
    });
    assert.equal(malformedAnswers.ok, false);
    assert.match(malformedAnswers.text, /answers_json must contain valid JSON/);
    const answered = await call(client, "check_review_answers", {
        review_code: reviewCode, answers: null, answers_json: JSON.stringify(answers),
    });
    assert.ok(answered.ok, answered.text);
    const malformedChecks = await call(client, "check_explanations", {
        review_code: reviewCode, checks: null, checks_json: "[]",
    });
    assert.equal(malformedChecks.ok, false);
    assert.match(malformedChecks.text, /Invalid explanation checks/);
    const explained = await call(client, "check_explanations", {
        review_code: reviewCode, checks: null,
        checks_json: JSON.stringify(ids.map((_, i) => ({ number: i + 1, explanation: "consistent", reference: "none", same_as: [] }))),
    });
    assert.ok(explained.ok, explained.text);
    await call(client, "check_diagnostic_blueprint", { job_code: job, identity: "matches", coverage: "adequate", official_source: "confirmed_by_reviewer", note: "Asks a person." });
    await person(ctx).approve((name, args) => call(client, name, args));
    const coverage = await call(client, "check_diagnostic_blueprint", {
        job_code: job, identity: "matches", coverage: "adequate", official_source: "confirmed_by_reviewer",
        note: "Reviewed identity and coverage against the supplied official syllabus.",
    });
    assert.ok(coverage.ok, coverage.text);
    const created = await call(client, "create_diagnostic_test", { job_code: job, name: "Biology Initial Assessment" });
    assert.ok(created.ok, created.text);
    assert.equal(sent.tests.length, 1);
    assert.equal(sent.tests[0].description, "Diagnostic Test");
    assert.equal(sent.tests[0].time_limit_minutes, 30);
    assert.equal(sent.tests[0].test_data.questionOrder.length, 20);
});

test("the past paper alone is enough: no specification, uncertain coverage, and the draft test is still made", async () => {
    const { ctx, stored, sent } = fake();
    const client = await connect(ctx);
    const paper = writePdf("paper.pdf", [["Cambridge Biology 0610/22", "Examination paper"]]);
    assert.ok((await call(client, "read_pdf", { path: paper, images: false })).ok);
    const start = await call(client, "start_diagnostic_job", { course: COURSE, paper_pdf: paper });
    assert.ok(start.ok, start.text);
    const job = /job_code "(jb-[0-9a-f]{6})"/.exec(start.text)[1];
    const blueprint = await call(client, "record_diagnostic_blueprint", { job_code: job, identity_evidence: [],
        identity: { board: "Cambridge", qualification: "IGCSE", subject: "Biology", code: "0610", tier: "not stated", exam_years: "not stated", assessment_objectives: "not stated" },
        questions: rows().map((q) => ({ key: q.key, sub_module_id: q.sub_module_id, syllabus_point: q.syllabus_point })) });
    assert.ok(blueprint.ok, blueprint.text);
    const saved = await call(client, "save_questions", { course: COURSE, job_code: job, questions: rows() });
    assert.ok(saved.ok, saved.text);
    const review_code = /review_code "(rv-[0-9a-f]{6})"/.exec(saved.text)[1];
    const ids = [...stored.keys()];
    assert.ok((await call(client, "check_review_answers", { review_code, answers: ids.map((id, i) => ({ number: i + 1, choice: letterAt(optionOrder(id, 4).indexOf(stored.get(id).correct_answers[0])), syllabus: "in" })) })).ok);
    assert.ok((await call(client, "check_explanations", { review_code, checks: ids.map((_, i) => ({ number: i + 1, explanation: "consistent", reference: "none", same_as: [] })) })).ok);
    const coverage = await call(client, "check_diagnostic_blueprint", { job_code: job, identity: "uncertain", coverage: "uncertain", official_source: "unverified", note: "No specification was given." });
    assert.ok(coverage.ok, coverage.text);
    const made = await call(client, "create_diagnostic_test", { job_code: job });
    assert.ok(made.ok, made.text);
    assert.match(made.text, /Curriculum review remains uncertain/);
    assert.equal(sent.tests.length, 1);
    assert.equal(sent.tests[0].status, "draft");
});

test("stored diagnostic distribution checks unique IDs, ordered difficulty and answer balance", () => {
    const trees = rows().map((q, i) => ({ ...q, id: String(i), type: q.question_type }));
    assert.deepEqual(diagnosticSetProblems(trees), []);
    trees[1].correct_answers = [0];
    assert.ok(diagnosticSetProblems(trees).some((p) => /consecutive/.test(p)));
    trees[0].difficulty = "hard";
    trees[1].id = trees[0].id;
    assert.ok(diagnosticSetProblems(trees).length >= 3);
});
