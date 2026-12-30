import { seedPictureReceipts } from './helpers/picture-receipts.js';
// The review after saving: the AI solves each saved multiple-choice question again without its answer key,
// and the server compares the answers with the key. Runs offline: the Rigorup API is faked.
// Run from the repository root: node --test server/test/
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../dist/server.js";
import { explanationSheet } from "../dist/questions/review.js";
import { withExplanation } from "./helpers/explained.js";
import { withJobs } from "./helpers/job.js";
import { withPaperFixtures } from "./helpers/paper.js";
import { withSnapshotApi } from "./helpers/snapshots.js";

const COURSE = "11111111-1111-4111-8111-111111111111";
const MODULE = "22222222-2222-4222-8222-222222222222";
const SUB = "33333333-3333-4333-8333-333333333333";
const MICRO = "a1111111-1111-4111-8111-000000000001";
const PICTURE = "https://sb.example.test/storage/v1/object/public/question-images/u1/graph.png";

function smallPng() {
    const canvas = createCanvas(40, 30);
    const g = canvas.getContext("2d");
    g.fillStyle = "white";
    g.fillRect(0, 0, 40, 30);
    g.fillStyle = "black";
    g.fillRect(5, 5, 20, 10);
    return canvas.encodeSync("png");
}

/** A fake Rigorup that keeps what was saved, so the review can open it again. */
function fakeContext() {
    const stored = new Map();
    let next = 0;
    const ctx = {
        config: { env: "test", apiHost: "api.example.test", apiUrl: "https://api.example.test", supabaseUrl: "https://sb.example.test", supabaseAnonKey: "anon", stateDir: mkdtempSync(join(tmpdir(), "rigorup-review-")) },
        session: {
            status: async () => ({ signedIn: true, profile: { userId: "u1", email: "reviewer@example.test", phone: null, role: "teacher", organizationId: "org1" } }),
        },
        api: {
            getCourseTree: async () => ({
                course_id: COURSE,
                course_name: "IGCSE Biology",
                modules: [{ id: MODULE, title: "Ecology", sub_modules: [{ id: SUB, title: "Air Pollution", micro_modules: [{ id: MICRO, title: "Air Pollution basics" }] }] }],
            }),
            importQuestions: async (request) => {
                const saved = request.questions.map((row, i) => {
                    next += 1;
                    const id = `aaaaaaaa-aaaa-4aaa-8aaa-${String(next).padStart(12, "0")}`;
                    const { image_url, question_type, key, ...rest } = row;
                    stored.set(id, { id, type: question_type, ...rest, ...(image_url ? { images: [{ url: image_url }] } : {}), updated_at: "2026-12-13T10:00:00Z" });
                    return { index: i, id, created: true };
                });
                return { ok: true, saved, warnings: [] };
            },
            getQuestion: async (id) => stored.get(id) ?? null,
            downloadPicture: async (url) => {
                assert.equal(url, PICTURE);
                return smallPng();
            },
        },
    };
    return { ctx, stored };
}

async function connect(ctx) {
    await seedPictureReceipts(ctx);
    withSnapshotApi(ctx);
    const server = createServer(() => ctx, null);
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "review-test", version: "1.0.0" });
    await client.connect(clientSide);
    return withPaperFixtures(withJobs(client));
}

const text = (result) => result.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");

const OPTIONS = ["Sulfur dioxide", "Oxygen", "Nitrogen", "Argon"];
const mcq = (key, extra = {}) => withExplanation({
    key,
    title: `Acid rain ${key}`,
    content: `Which gas causes acid rain? (${key})`,
    question_type: "multiple_choice",
    answer_options: OPTIONS.map((t) => ({ text: t })),
    correct_answers: [0],
    difficulty: "easy",
    sub_module_id: SUB, micro_module_id: MICRO,
    syllabus_point: "Air pollution: sulfur dioxide and acid rain",
    ...extra,
}, "SECRET-EXPLANATION");
const openEnded = {
    key: "q9",
    title: "Explain acid rain",
    content: "Explain how acid rain forms.",
    question_type: "open_ended",
    answer_options: [],
    points: 2,
    sub_module_id: SUB, micro_module_id: MICRO,
    syllabus_point: "Air pollution: sulfur dioxide and acid rain",
};

async function saveThree(client) {
    const saved = await client.callTool({
        name: "save_questions",
        arguments: { course: COURSE, questions: [mcq("q1"), mcq("q2", { image_url: PICTURE }), mcq("q3"), openEnded] },
    });
    const out = text(saved);
    const code = /review_code "(rv-[0-9a-f]{6})"/.exec(out)?.[1];
    return { out, code };
}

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

test("saving multiple-choice questions gives a review code for them, not for open-ended ones", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const { out, code } = await saveThree(client);
    assert.ok(code, out);
    assert.match(out, /3 multiple-choice questions/);
});

test("review_questions hides the answer key and explanation, shuffles the options and shows the saved picture", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const { code } = await saveThree(client);
    const review = await client.callTool({ name: "review_questions", arguments: { review_code: code } });
    const sheet = text(review);
    assert.ok(!review.isError, sheet);
    assert.doesNotMatch(sheet, /SECRET-EXPLANATION/);
    assert.doesNotMatch(sheet, /correct_answers/);
    assert.match(sheet, /Review 1\.[\s\S]*Review 2\.[\s\S]*Review 3\./);
    for (const block of sheet.split(/\n(?=Review \d+\.)/).slice(1)) {
        const shown = [...block.matchAll(/^[P-Z]\) (.+)$/gm)].map((m) => m[1]);
        assert.equal(shown.length, 4);
        assert.notDeepEqual(shown, OPTIONS, "the options are not in their saved order");
    }
    assert.equal(review.content.filter((c) => c.type === "image").length, 1, "the saved picture is shown");
});

test("explanation review displays the stored rubric.model_answer field", () => {
    const row = mcq("q1");
    const { explanation, ...stored } = row;
    stored.rubric = { model_answer: explanation };
    const sheet = explanationSheet(stored, 1);
    assert.match(sheet, /Explanation:\nConcept:/);
    assert.doesNotMatch(sheet, /\(no explanation saved\)/);
});

test("the two-stage review reads rubric.model_answer without invalidating its saved version", async () => {
    const { ctx, stored } = fakeContext();
    const client = await connect(ctx);
    const { code } = await saveThree(client);
    for (const tree of stored.values()) {
        if (tree.type !== "multiple_choice") continue;
        tree.rubric = { model_answer: tree.explanation };
        delete tree.explanation;
    }
    const blind = text(await client.callTool({ name: "review_questions", arguments: { review_code: code } }));
    const right = lettersFor(blind, "Sulfur dioxide");
    const answers = [1, 2, 3].map((number) => ({ number, choice: right[number], syllabus: "in" }));
    const answered = await client.callTool({ name: "check_review_answers", arguments: { review_code: code, answers } });
    assert.ok(!answered.isError, text(answered));
    const explanationReview = text(await client.callTool({ name: "review_questions", arguments: { review_code: code } }));
    assert.match(explanationReview, /Explanation:\nConcept:/);
    assert.doesNotMatch(explanationReview, /\(no explanation saved\)/);
    const checked = await client.callTool({
        name: "check_explanations",
        arguments: { review_code: code, checks: [1, 2, 3].map((number) => ({ number, explanation: "consistent", reference: "similar", same_as: [] })) },
    });
    assert.ok(!checked.isError, text(checked));
});

test("a completed multiple-choice explanation review can be reopened and reads the current saved explanation", async () => {
    const { ctx, stored } = fakeContext();
    const client = await connect(ctx);
    const { code } = await saveThree(client);
    for (const tree of stored.values()) {
        if (tree.type !== "multiple_choice") continue;
        tree.rubric = { model_answer: tree.explanation };
        delete tree.explanation;
    }
    const blind = text(await client.callTool({ name: "review_questions", arguments: { review_code: code } }));
    const right = lettersFor(blind, "Sulfur dioxide");
    const answers = [1, 2, 3].map((number) => ({ number, choice: right[number], syllabus: "in" }));
    await client.callTool({ name: "check_review_answers", arguments: { review_code: code, answers } });
    await client.callTool({
        name: "check_explanations",
        arguments: { review_code: code, checks: [1, 2, 3].map((number) => ({ number, explanation: "consistent", reference: "similar", same_as: [] })) },
    });

    const reopened = await client.callTool({ name: "reopen_explanation_review", arguments: { review_code: code } });
    assert.ok(!reopened.isError, text(reopened));
    assert.match(text(reopened), /Stage 2.*reopened/i);
    const sheet = text(await client.callTool({ name: "review_questions", arguments: { review_code: code } }));
    assert.match(sheet, /Explanation:\nConcept:/);
    assert.doesNotMatch(sheet, /Review .* is finished/);
    const checked = await client.callTool({
        name: "check_explanations",
        arguments: { review_code: code, checks: [1, 2, 3].map((number) => ({ number, explanation: "consistent", reference: "similar", same_as: [] })) },
    });
    assert.ok(!checked.isError, text(checked));
    assert.match(text(checked), /Review finished/);
});

test("reopening an explanation review refuses questions changed since their saved review", async () => {
    const { ctx, stored } = fakeContext();
    const client = await connect(ctx);
    const { code } = await saveThree(client);
    const blind = text(await client.callTool({ name: "review_questions", arguments: { review_code: code } }));
    const right = lettersFor(blind, "Sulfur dioxide");
    const answers = [1, 2, 3].map((number) => ({ number, choice: right[number], syllabus: "in" }));
    await client.callTool({ name: "check_review_answers", arguments: { review_code: code, answers } });
    await client.callTool({
        name: "check_explanations",
        arguments: { review_code: code, checks: [1, 2, 3].map((number) => ({ number, explanation: "consistent", reference: "similar", same_as: [] })) },
    });
    const first = [...stored.values()].find((tree) => tree.type === "multiple_choice");
    first.rubric = { model_answer: "Changed after review" };

    const reopened = await client.callTool({ name: "reopen_explanation_review", arguments: { review_code: code } });
    assert.ok(reopened.isError, text(reopened));
    assert.match(text(reopened), /changed since.*review|review.*again/i);
});

test("check_review_answers compares each answer with the key and flags disagreements and unclear questions", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const { code } = await saveThree(client);
    const sheet = text(await client.callTool({ name: "review_questions", arguments: { review_code: code } }));
    const right = lettersFor(sheet, "Sulfur dioxide");
    const wrong = lettersFor(sheet, "Oxygen");
    const result = await client.callTool({
        name: "check_review_answers",
        arguments: {
            review_code: code,
            answers: [
                { number: 1, choice: right[1], syllabus: "in" },
                { number: 2, choice: wrong[2], syllabus: "in", note: "The graph suggests oxygen." },
                { number: 3, choice: "unclear", syllabus: "in", note: "Two options could be right." },
            ],
        },
    });
    const out = text(result);
    assert.ok(!result.isError, out);
    assert.match(out, /1 agree/);
    assert.match(out, /1 disagree/);
    assert.match(out, /1 unclear/);
    assert.match(out, /Review 2: Acid rain q2[\s\S]*Oxygen[\s\S]*Sulfur dioxide/);
    assert.match(out, /Review 3: Acid rain q3[\s\S]*Two options could be right/);
    assert.match(out, /Answers checked\. Next, the explanation check/);
    // Stage 2: the explanation and reference check; the review then finishes with the stage-1 flags kept.
    const checks = await client.callTool({ name: "check_explanations", arguments: { review_code: code, checks: [1, 2, 3].map((number) => ({ number, explanation: "consistent", reference: "similar", same_as: [] })) } });
    assert.ok(!checks.isError, text(checks));
    assert.match(text(checks), /Review finished\. Flagged: Review 2, Review 3\./);
});

test("an unknown review code or option letter is refused", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const { code } = await saveThree(client);
    let result = await client.callTool({ name: "review_questions", arguments: { review_code: "rv-000000" } });
    assert.ok(result.isError);
    assert.match(text(result), /No review/);
    result = await client.callTool({ name: "check_review_answers", arguments: { review_code: code, answers: [{ number: 1, choice: "B", syllabus: "in" }] } });
    assert.ok(result.isError);
    assert.match(text(result), /letter/);
});

test("multiple-choice questions copied from a written paper are reviewed too", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const paper = { kind: "open_ended", month: "May/June", year: "2025", paper_number: "Paper 2", paper_code: "0610/22" };
    const saved = await client.callTool({
        name: "save_questions",
        arguments: { course: COURSE, source: "pdf_mapping", paper, questions: [mcq("q1", { sub_module_id: undefined })] },
    });
    assert.match(text(saved), /review_code "rv-[0-9a-f]{6}"/);
});
