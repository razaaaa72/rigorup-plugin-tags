// What the AI is told to do with a past paper. Runs offline.
// Run from the repository root: node --test server/test/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { SERVER_INSTRUCTIONS, skillMarkdown } from "../dist/guidance.js";
import { createServer } from "../dist/server.js";

async function prompt(name, args = {}) {
    const server = createServer(() => null, null);
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "guidance-test", version: "1.0.0" });
    await client.connect(clientSide);
    const { messages } = await client.getPrompt({ name, arguments: args });
    return messages.map((m) => m.content.text).join("\n");
}

test("the AI is told that a past paper without its mark scheme becomes new MCQs, and with it an exact copy", () => {
    assert.match(SERVER_INSTRUCTIONS, /without its mark scheme[^\n]*create_questions/);
    assert.match(SERVER_INSTRUCTIONS, /with its mark scheme[^\n]*import_exam_questions/);
});

test("import_exam_questions with no mark scheme given carries the steps and team rules for 50 new MCQs", async () => {
    const text = await prompt("import_exam_questions");
    assert.match(text, /50 new multiple-choice questions/);
    assert.match(text, /## Solve first/);
    assert.match(text, /source "ai_generated"/);
    // The exact-copy steps stay for a paper that does come with its mark scheme.
    assert.match(text, /exactly as printed/);
});

test("import_exam_questions with a mark scheme given only copies the paper", async () => {
    const text = await prompt("import_exam_questions", { mark_scheme: "/papers/0610_s25_ms_22.pdf" });
    assert.match(text, /exactly as printed/);
    assert.doesNotMatch(text, /50 new multiple-choice questions/);
    assert.doesNotMatch(text, /## Solve first/);
});

test("create_questions also handles a past paper: topics spread over sub-modules, paper details on every save", async () => {
    const text = await prompt("create_questions");
    assert.match(text, /If the PDF is a past paper/);
    assert.match(text, /send paper on every save_questions call, with kind "mcq" even when the paper has written answers/);
    assert.match(text, /Generate exactly 50 unique questions/);
});

test("a specimen paper is treated as a past paper, with Specimen as its month", async () => {
    for (const text of [await prompt("create_questions"), await prompt("import_exam_questions"), await prompt("import_exam_questions", { mark_scheme: "/ms.pdf" })]) {
        assert.match(text, /A specimen paper is a past paper/);
        assert.match(text, /month "Specimen"/);
        assert.match(text, /For examination from 2027/);
    }
});

test("a copied paper whose options are pictures is cropped as one picture with the printed letters as options", async () => {
    const text = await prompt("import_exam_questions", { mark_scheme: "/papers/0610_s25_ms_22.pdf" });
    assert.match(text, /options A–D are pictures/);
    assert.match(text, /crop one box that holds all four pictures with their printed letters/);
    assert.match(text, /"A", "B", "C", "D"/);
});

test("new MCQs include exactly 3 picture questions of 50, drawn with draw_picture, never copied from the PDF", async () => {
    for (const text of [await prompt("create_questions"), await prompt("import_exam_questions")]) {
        assert.match(text, /Exactly 3 of the 50 questions are picture questions/);
        assert.match(text, /draw_picture/);
        assert.match(text, /"Image 1", "Image 2", "Image 3", "Image 4"/);
        assert.match(text, /Never crop or reuse/);
        assert.doesNotMatch(text, /No questions that need a diagram/);
    }
    assert.match(await prompt("create_questions", { count: "20" }), /Exactly 1 of the 20 questions is a picture question/);
});

test("every save of multiple-choice questions is followed by the review in the same chat", async () => {
    for (const text of [await prompt("create_questions"), await prompt("import_exam_questions"), await prompt("import_exam_questions", { mark_scheme: "/ms.pdf" })]) {
        assert.match(text, /## Review after saving/);
        assert.match(text, /review_questions/);
        assert.match(text, /check_review_answers/);
        assert.match(text, /never change a copied question to match your answer/);
    }
    assert.match(SERVER_INSTRUCTIONS, /review_code/);
});

test("every question must be inside the exact course's syllabus, checked against the syllabus PDF when one is given", async () => {
    const all = [await prompt("create_questions"), await prompt("import_exam_questions"), await prompt("import_exam_questions", { mark_scheme: "/ms.pdf" }), skillMarkdown()];
    for (const text of all) {
        assert.match(text, /## Syllabus/);
        assert.match(text, /syllabus PDF/);
        assert.match(text, /another board/);
        assert.match(text, /stop and ask the reviewer/);
        assert.match(text, /syllabus_point/);
        assert.match(text, /"out"/);
    }
    for (const text of [await prompt("create_questions"), await prompt("import_exam_questions")])
        assert.match(text, /never from content beyond the syllabus/);
    assert.match(SERVER_INSTRUCTIONS, /syllabus/);
    assert.match(await prompt("create_questions", { syllabus: "/specs/0266.pdf" }), /Syllabus PDF: \/specs\/0266\.pdf/);
    assert.match(await prompt("import_exam_questions", { syllabus: "/specs/0266.pdf", mark_scheme: "/ms.pdf" }), /Syllabus PDF: \/specs\/0266\.pdf/);
});

test("SKILL.md is in step with the guidance", () => {
    const file = readFileSync(new URL("../../skills/rigorup-questions/SKILL.md", import.meta.url), "utf8");
    assert.equal(file, skillMarkdown());
});
