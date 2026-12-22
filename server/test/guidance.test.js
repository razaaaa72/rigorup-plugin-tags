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

test("a past paper keeps its own format: create_questions is for resource PDFs, import_exam_questions for every past paper", () => {
    assert.match(SERVER_INSTRUCTIONS, /resource PDF[^\n]*create_questions/);
    assert.match(SERVER_INSTRUCTIONS, /past paper, kept in its own format \(prompt import_exam_questions\)/);
    assert.match(SERVER_INSTRUCTIONS, /never turned into 50 multiple-choice questions/);
    assert.match(SERVER_INSTRUCTIONS, /a multiple-choice paper stays multiple choice unless the reviewer agrees/);
});

test("import_exam_questions adapts the paper by default, with or without its mark scheme, and never writes 50 new MCQs", async () => {
    for (const text of [await prompt("import_exam_questions"), await prompt("import_exam_questions", { mark_scheme: "/papers/0610_s25_ms_22.pdf" })]) {
        assert.match(text, /Make an adapted version of the past paper/);
        assert.match(text, /start_job mode "adapted"/);
        assert.match(text, /record_inventory/);
        assert.match(text, /Practice Paper N \(Px\)/);
        assert.match(text, /rubric_source "ai_drafted"/);
        assert.match(text, /never present it, or the adapted scheme, as official|write each scheme from the syllabus/);
        assert.doesNotMatch(text, /50 new multiple-choice questions/);
        assert.doesNotMatch(text, /## Solve first/);
    }
});

test("import_exam_questions makes an exact copy only when the reviewer asked for one", async () => {
    const text = await prompt("import_exam_questions", { mark_scheme: "/papers/0610_s25_ms_22.pdf", exact: "yes" });
    assert.match(text, /Copy the past paper/);
    assert.match(text, /mode "exact", exact_reason: my request/);
    assert.match(text, /exactly as printed/);
    assert.match(text, /rubric_source "uploaded"/);
    assert.match(text, /crop_pdf_picture/);
});

test("create_questions is for a resource PDF: a past paper goes to import_exam_questions", async () => {
    const text = await prompt("create_questions");
    assert.match(text, /If it is a past paper instead/);
    assert.match(text, /do not write new multiple-choice questions from it/);
    assert.match(text, /Use the import_exam_questions prompt instead/);
    assert.match(text, /Call start_job/);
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

test("new MCQs include picture questions, with Google generation reserved for approved source photos", async () => {
    for (const text of [await prompt("create_questions")]) {
        assert.match(text, /At least 3 of the 50 questions are picture questions/);
        assert.match(text, /draw_picture/);
        assert.match(text, /"Image 1", "Image 2", "Image 3", "Image 4"/);
        assert.match(text, /Never put the original source crop in an adapted question/);
        assert.match(text, /generate_similar_picture/);
        assert.match(text, /reviewer approval for Google processing/);
        assert.doesNotMatch(text, /No questions that need a diagram/);
    }
    assert.match(await prompt("create_questions", { count: "20" }), /At least 1 of the 20 questions is a picture question/);
    // An adapted paper redraws its own pictures; an exact copy crops them.
    const paper = await prompt("import_exam_questions");
    assert.match(paper, /use draw_picture for graphs and simple diagrams/);
    assert.match(paper, /generate_similar_picture for source photos or photomicrographs/);
});

test("all question workflows require the same global single-dollar KaTeX format and spaced explanations", async () => {
    const all = [
        await prompt("create_questions"),
        await prompt("import_exam_questions"),
        await prompt("import_exam_questions", { mark_scheme: "/ms.pdf" }),
        await prompt("create_diagnostic_test"),
        skillMarkdown(),
    ];
    for (const text of all) {
        assert.match(text, /Mathematical formatting for every course/);
        assert.match(text, /exactly one pair of single dollar signs/);
        assert.match(text, /Never leave mathematical notation raw outside delimiters/);
        assert.match(text, /all nested parts/);
        assert.match(text, /Use only KaTeX-compatible commands/);
        assert.match(text, /blank line between every section/);
    }
    const diagnostic = all[3];
    assert.doesNotMatch(diagnostic, /Reject dollar signs, raw carets, backslashes, LaTeX/);
});

test("global math rules appear before Antigravity's 24 KB skill loading limit", () => {
    const text = skillMarkdown();
    const mathStart = text.indexOf("Mathematical formatting for every course");
    const mathEnd = text.indexOf("Fix every reported issue before uploading.") + "Fix every reported issue before uploading.".length;
    const spacing = text.indexOf("Put each heading alone on its own line");
    const mathEndByte = Buffer.byteLength(text.slice(0, mathEnd));
    const spacingByte = Buffer.byteLength(text.slice(0, spacing));
    assert.ok(mathStart >= 0 && mathEnd > mathStart && mathEndByte < 24_000, `complete math rules end at byte ${mathEndByte}`);
    assert.ok(spacing >= 0 && spacingByte < 24_000, `explanation spacing rules begin at byte ${spacingByte}`);
});

test("every save of multiple-choice questions is followed by the review in the same chat", async () => {
    for (const text of [await prompt("create_questions"), await prompt("import_exam_questions"), await prompt("import_exam_questions", { mark_scheme: "/ms.pdf" })]) {
        assert.match(text, /## Review after saving/);
        assert.match(text, /review_questions/);
        assert.match(text, /check_review_answers/);
        assert.match(text, /check_explanations/);
        assert.match(text, /answer_parts/);
        assert.match(text, /check_marking/);
        assert.match(text, /never change a copied question to match your answer/);
    }
    assert.match(SERVER_INSTRUCTIONS, /review_code/);
});

test("test publication requires an explicit request and explanation checks can be reopened safely", () => {
    assert.match(SERVER_INSTRUCTIONS, /publication is explicitly requested with publish:true/);
    assert.match(skillMarkdown(), /reopen_explanation_review/);
    assert.match(skillMarkdown(), /Only set publish:true when publication was explicitly requested/);
    assert.match(skillMarkdown(), /unresolved review, inventory, or scheme issues stays a draft/);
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
