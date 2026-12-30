import { seedPictureReceipts } from './helpers/picture-receipts.js';
// 0.9.0 Phase 2: past papers keep their format. A paper job (start_job kind "paper") records the paper's inventory,
// checked page by page against the PDF; every question is accounted for; adapted papers keep each question's parts
// and marks with an AI-drafted mark scheme; exact imports only when asked; open-ended questions are reviewed part by
// part (blind answers, then the mark scheme); comprehensive tests follow the paper's order and wait for the whole
// paper; picture and table tags reach nested parts and copied questions.
// Runs offline: the Rigorup API is faked; the papers are real PDF files in a temporary folder.
// Run from the repository root: node --test server/test/
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { UserFacingError } from "../dist/errors.js";
import { createServer } from "../dist/server.js";
import { explained } from "./helpers/explained.js";
import { writePdf } from "./helpers/pdf.js";
import { startPaperFixture } from "./helpers/paper.js";
import { findReview, letterAt, optionOrder, reviewState } from "../dist/questions/review.js";
import { questionNumberFromText, referenceAssociation } from "../dist/questions/sources.js";
import { inventoryProblems, schemeTextVerified } from "../dist/questions/papers.js";

const COURSE = "11111111-1111-4111-8111-111111111111";
const MODULE = "22222222-2222-4222-8222-222222222222";
const SUB = "33333333-3333-4333-8333-333333333333";
const MICRO = "a1111111-1111-4111-8111-000000000001";
const BIOLOGY = "British Cambridge IGCSE Biology Extended (0610)";
const STORAGE = "https://sb.example.test/storage/v1/object";
const MODULES = [{ id: MODULE, title: "Cells", sub_modules: [{ id: SUB, title: "Cell Structure", micro_modules: [{ id: MICRO, title: "Cell Structure basics" }] }] }];
const THEORY = { kind: "open_ended", month: "May/June", year: "2025", paper_number: "Paper 4", paper_code: "0610/42" };
/** A written paper that also has multiple-choice questions. */
const MIXED_PAPER = { kind: "open_ended", month: "May/June", year: "2025", paper_number: "Paper 2", paper_code: "0610/22" };

/** A written paper of 2 questions, 5 answerable parts and 9 marks; page 2 has Fig. 1.1. */
const theoryPdf = () => writePdf("0610_42.pdf", [
    ["Cambridge IGCSE Biology 0610/42", "Paper 4 Theory (Extended) May/June 2025", "The total mark for this paper is 9."],
    ["1 (a) State the function of the nucleus in a cell. [1]", "(b) Fig. 1.1 shows a plant cell seen under a light microscope.", "(i) Identify the structure labelled X in Fig. 1.1. [1]", "(ii) Explain why this structure is found only in plant cells. [2]"],
    ["2 Table 2.1 shows the rate of photosynthesis at different light intensities.", "(a) Describe the trend shown by the data in Table 2.1. [2]", "(b) Calculate the percentage increase in rate between 2 and 4 units. [3]"],
]);
/** A mixed paper of 40 questions (all but Question 30 multiple choice), ten per page after the cover. */
const mixedPdf = () => writePdf("0610_22.pdf", [
    ["Cambridge IGCSE Biology 0610/22", "Paper 2 (Extended) May/June 2025", "The total mark for this paper is 40."],
    ...[0, 1, 2, 3].map((p) => Array.from({ length: 10 }, (_, i) => `${p * 10 + i + 1} Which structure in cell number ${p * 10 + i + 1} controls the activities of the cell?`)),
]);
const THEORY_INVENTORY = [
    { number: "1", page: 2, marks: 4, parts: [{ label: "a", page: 2, marks: 1 }, { label: "b(i)", page: 2, marks: 1, diagram: true }, { label: "b(ii)", page: 2, marks: 2, diagram: true }] },
    { number: "2", page: 3, marks: 5, parts: [{ label: "a", page: 3, marks: 2 }, { label: "b", page: 3, marks: 3 }] },
];
const MIXED_INVENTORY = Array.from({ length: 40 }, (_, i) => ({ number: String(i + 1), page: Math.floor(i / 10) + 2, marks: 1, ...(i === 29 ? {} : { question_type: "multiple_choice" }) }));
/** A mark scheme PDF, as every paper job needs one. */
const schemePdf = () => writePdf("mark-scheme.pdf", [["Mark scheme"]]);

const derivedId = (uploadId, key) => {
    const h = createHash("sha256").update(`${uploadId}/${key}`).digest("hex");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

function fakeContext({ passages = [] } = {}) {
    const stored = new Map();
    const sent = { trees: [], imports: [], inserts: [], publishes: [] };
    const hooks = { failAfterTree: 0, failInsertAfter: 0 };
    let next = 0;
    const ctx = {
        config: { env: "test", apiHost: "api.example.test", apiUrl: "https://api.example.test", supabaseUrl: "https://sb.example.test", supabaseAnonKey: "anon", stateDir: mkdtempSync(join(tmpdir(), "rigorup-papers-")) },
        session: { status: async () => ({ signedIn: true, profile: { userId: "u1", email: "reviewer@example.test", phone: null, role: "teacher", organizationId: "org1" } }) },
        api: {
            getCourseTree: async () => ({ course_id: COURSE, course_name: BIOLOGY, modules: MODULES }),
            saveTree: async (request) => {
                sent.trees.push(request);
                next += 1;
                const id = `bbbbbbbb-bbbb-4bbb-8bbb-${String(next).padStart(12, "0")}`;
                stored.set(id, { id, ...structuredClone(request.tree), course_id: COURSE, module_id: request.tree.module_id ?? MODULE, created_at: new Date().toISOString() });
                if (hooks.failAfterTree > 0) {
                    hooks.failAfterTree -= 1;
                    throw new UserFacingError("Rigorup did not answer in time. Try again.");
                }
                return { ok: true, id, created: true, warnings: [] };
            },
            importQuestions: async (request) => {
                sent.imports.push(request);
                const saved = request.questions.map((row, i) => {
                    const id = derivedId(request.upload_id, row.key ?? i);
                    const created = !stored.has(id);
                    const { question_type, key: _, ...rest } = row;
                    stored.set(id, { id, type: question_type, ...rest, course_id: COURSE, module_id: MODULE, sub_module_id: row.sub_module_id ?? SUB });
                    return { index: i, id, created };
                });
                return { ok: true, saved, warnings: [] };
            },
            updateTree: async ({ tree }) => { stored.set(tree.id, { ...stored.get(tree.id), ...structuredClone(tree) }); return { ok: true, warnings: [] }; },
            findQuestions: async (_org, title) => [...stored.values()].filter((q) => q.title === title).map((q) => ({ id: q.id, title: q.title, status: "draft", question_type: q.type, course_id: COURSE, created_at: q.created_at })),
            getQuestion: async (id) => (stored.has(id) ? structuredClone(stored.get(id)) : null),
            getTrees: async (ids) => ids.map((id) => stored.get(id)).filter(Boolean),
            getQuestionRows: async (ids) => ids.filter((id) => stored.has(id)).map((id) => ({ id, course_id: COURSE, paragraph_id: passages.includes(stored.get(id).title) ? "pppppppp-pppp-4ppp-8ppp-000000000001" : null })),
            getCourseForTests: async () => ({ id: COURSE, subject: "Biology", marking_schema: null, marking_schema_id: null, course_structure: { modules: MODULES } }),
            listTests: async () => [],
            insertTest: async (row) => {
                if (hooks.failInsertAfter > 0 && sent.inserts.length === hooks.failInsertAfter) {
                    hooks.failInsertAfter = 0;
                    throw new UserFacingError("Test insert failed before Rigorup accepted it.");
                }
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
    const client = new Client({ name: "papers-test", version: "1.0.0" });
    await client.connect(clientSide);
    return client;
}
const text = (result) => result.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
const call = async (client, name, args) => {
    const result = await client.callTool({ name, arguments: args });
    return { ok: !result.isError, text: text(result) };
};
const read = (client, path, from = 1, to) => call(client, "read_pdf", { path, from_page: from, ...(to ? { to_page: to } : {}), images: false });
const jobOf = (out) => /job_code "(jb-[0-9a-f]{6})"/.exec(out)?.[1];

/** Reads the whole paper and starts a paper job; returns {job, pdf}. */
async function paperJob(client, { pdf = theoryPdf(), paper = THEORY, mode = "adapted", extra = {} } = {}) {
    const mark_scheme_pdf = extra.mark_scheme_pdf ?? schemePdf();
    for (const path of [pdf, mark_scheme_pdf])
        assert.ok((await read(client, path)).ok);
    const started = await call(client, "start_job", { course: COURSE, kind: "paper", paper_pdf: pdf, mark_scheme_pdf, paper, mode, ...extra });
    assert.ok(started.ok, started.text);
    return { job: jobOf(started.text), pdf, text: started.text };
}

const scheme = (marks, source = "ai_drafted") => ({ marking_scheme: Array.from({ length: marks }, (_, i) => ({ description: `creditworthy point ${i + 1}`, marks: 1 })), rubric_source: source });
const part = (label, points, content, extra = {}) => ({ part_label: label, type: "open_ended", content, points, rubric: scheme(points, extra.source), ...Object.fromEntries(Object.entries(extra).filter(([k]) => k !== "source")) });
/** An adapted Question 1: same parts and marks as the paper's, new wording, its own picture on part (b). */
const adaptedQ1 = (source) => ({
    key: "1",
    reference: { page: 2, question: "1", quote: "State the function of the nucleus in a cell" },
    tree: {
        type: "composite", title: "Animal cell structures", content: "", sub_module_id: SUB, micro_module_id: MICRO, difficulty: "medium",
        parts: [
            part("a", 1, "State the role of the cell membrane.", { source }),
            { part_label: "b", type: "composite", content: "Fig. 1.1 shows an animal cell seen under a light microscope.", images: [{ url: `${STORAGE}/public/question-images/u1/cell-1.png` }], parts: [
                part("i", 1, "Identify the structure labelled Y in Fig. 1.1.", { source }),
                part("ii", 2, "Explain why this structure is found in every animal cell.", { source }),
            ] },
        ],
    },
});
const adaptedQ2 = (source) => ({
    key: "2",
    reference: { page: 3, question: "2", quote: "shows the rate of photosynthesis at different light intensities" },
    tree: {
        type: "composite", title: "Light and photosynthesis", sub_module_id: SUB, micro_module_id: MICRO, difficulty: "hard",
        content: "Table 2.1 shows the rate of oxygen release by pond weed at different light intensities.\n\n| Light intensity / units | 1 | 3 | 5 |\n| --- | --- | --- | --- |\n| Rate / bubbles per minute | 4 | 10 | 13 |",
        parts: [part("a", 2, "Describe the trend shown by the data in Table 2.1.", { source }), part("b", 3, "Calculate the percentage increase in rate between 1 and 3 units.", { source })],
    },
});
const withPdf = (item, pdf) => ({ ...item, reference: item.reference && { pdf, ...item.reference } });

test("an official MCQ key is verified only for a unique matching row", () => {
    const tree = { type: "multiple_choice", correct_answers: [1] };
    const pages = new Map([[1, "Question Answer\n1 A\n2 B\n3 C"]]);
    assert.equal(schemeTextVerified(tree, "2", pages), true);
    assert.equal(schemeTextVerified(tree, "1", pages), false);
    assert.equal(schemeTextVerified(tree, "2", new Map([...pages, [2, "2 B"]])), false);
    assert.equal(schemeTextVerified(tree, "2", new Map([[1, "unreadable scan"]])), false);
    // Cambridge prints the mark after the letter.
    const marked = new Map([[1, "Question Answer Marks\n1 A 1\n2 B 1\n3 C 1"]]);
    assert.equal(schemeTextVerified(tree, "2", marked), true);
    assert.equal(schemeTextVerified(tree, "3", marked), false);
    const mixed = { type: "composite", parts: [
        { type: "multiple_choice", part_label: "a", correct_answers: [1] },
        { type: "open_ended", part_label: "b", rubric: scheme(1, "uploaded") },
    ] };
    assert.equal(schemeTextVerified(mixed, "2", pages), false);
});

test("standalone printed page numbers are not mistaken for question numbers", () => {
    const questions = Array.from({ length: 21 }, (_, i) => ({ number: String(i + 1), page: i + 1, marks: 1 }));
    const texts = new Map(questions.map((q) => [q.page, `${q.number} Question text [1]`]));
    for (let page = 22; page <= 26; page++) {
        const question = page - 6;
        texts.set(page, `${page}\nDo not write\noutside the box\n${question} A real question continues here [1]`);
    }
    const source = { page_count: 26, pages: Array.from({ length: 26 }, (_, i) => i + 1) };
    const result = inventoryProblems({ questions, total_marks: 21 }, source, texts);
    assert.deepEqual(result.problems.filter((p) => /not in the inventory/.test(p)), []);
});

test("question-number spacing and leading zeroes are normalized against the PDF", () => {
    const source = { page_count: 2, pages: [1, 2] };
    for (const printed of ["1", "01", "0 1"]) {
        const texts = new Map([
            [1, "The total mark for this paper is 1."],
            [2, `${printed} State one reason for the result. [1]`],
        ]);
        const result = inventoryProblems({
            questions: [{ number: "0 1", page: 2, marks: 1 }],
            total_marks: 1,
        }, source, texts);
        assert.deepEqual(result.problems, [], `printed question number ${printed}`);
    }
    assert.equal(questionNumberFromText("0 1(b)"), "1");
    assert.equal(questionNumberFromText("01(b)"), "1");
});

test("a question whose text opens with a quotation mark is still found by its number", () => {
    const source = { page_count: 2, pages: [1, 2] };
    for (const [open, close] of [["\u2018", "\u2019"], ["\u201C", "\u201D"], ["'", "'"], ['"', '"']]) {
        const page = [
            "1 State one role of the heart. [1]",
            `2 ${open}Heart block${close} is a disease which can lower the heart rate. [1]`,
            "4.2 1.7",
            "15 16 17 18",
        ].join("\n");
        const texts = new Map([[1, "The total mark for this paper is 2."], [2, page]]);
        const both = [{ number: "1", page: 2, marks: 1 }, { number: "2", page: 2, marks: 1 }];
        assert.deepEqual(inventoryProblems({ questions: both, total_marks: 2 }, source, texts).problems, [], `opening ${open}`);
        const missing = inventoryProblems({ questions: both.slice(0, 1), total_marks: 1 }, source, texts).problems;
        assert.ok(missing.some((p) => /question 2 is on page 2 but not in the inventory/.test(p)), `left out, opening ${open}`);
        const quote = "is a disease which can lower the heart rate";
        assert.equal(referenceAssociation(page, "2", quote), true, `reference, opening ${open}`);
        assert.equal(referenceAssociation(page, "1", quote), false, `not question 1, opening ${open}`);
    }
});

/** A paper of n one-mark questions on page 2, with the given text on its other pages. */
function paperOf(n, extra) {
    const questions = Array.from({ length: n }, (_, i) => ({ number: String(i + 1), page: 2, marks: 1 }));
    const texts = new Map([[1, "Cover"], [2, questions.map((q) => `${q.number} State one reason. [1]`).join("\n")], ...extra]);
    const page_count = Math.max(...texts.keys());
    const source = { page_count, pages: Array.from({ length: page_count }, (_, i) => i + 1) };
    return { questions, problems: (listed) => inventoryProblems({ questions: listed, total_marks: listed.length }, source, texts).problems };
}

test("the duration on the cover is not mistaken for a question left out", () => {
    const paper = paperOf(40, [[1, "Paper 1 Multiple Choice (Core)\n45 minutes\nThe total mark for this paper is 40."]]);
    assert.deepEqual(paper.problems(paper.questions), []);
});

test("measurements on a diagram are not mistaken for questions left out", () => {
    const paper = paperOf(10, [[3, "15 m\n12 m\nNOT TO SCALE"], [4, "15 cm\n11 cm B"]]);
    assert.deepEqual(paper.problems(paper.questions), []);
});

test("a number that does not continue the paper's numbering is not a question left out", () => {
    const paper = paperOf(10, [[3, "13 X"]]);
    assert.deepEqual(paper.problems(paper.questions), []);
});

test("questions really left out are still reported, in the middle and at the end of the paper", () => {
    const paper = paperOf(10, [[3, "15 m\n12 m"]]);
    const leftOut = (numbers) => paper.problems(paper.questions.filter((q) => !numbers.includes(q.number)))
        .filter((p) => /not in the inventory/.test(p));
    const reported = (numbers) => numbers.map((n) => `question ${n} is on page 2 but not in the inventory.`);
    for (const numbers of [["1"], ["5"], ["10"], ["9", "10"], ["7", "8", "9", "10"]])
        assert.deepEqual(leftOut(numbers), reported(numbers));
});

/** Problems of a paper given as page number -> text; questions as [number, page]. Every question is worth one mark. */
function problemsOf(pages, listed) {
    const texts = new Map(Object.entries(pages).map(([p, text]) => [Number(p), text]));
    const page_count = Math.max(...texts.keys());
    const source = { page_count, pages: Array.from({ length: page_count }, (_, i) => i + 1) };
    return inventoryProblems({ questions: listed.map(([number, page]) => ({ number, page, marks: 1 })), total_marks: listed.length }, source, texts).problems;
}

test("a question number printed alone, above a picture or a formula, is found on its page", () => {
    // 0580/33 June 2021 question 2 (a net above the text), 0580/32 question 7 (a graph), 0606/11 question 1 (a formula).
    const pages = {
        1: "Paper 3 (Core)\n2 hours",
        2: "2\n1 George has a cafe.",
        3: "3\n2\nMei and Jian each make a four-faced dice.",
        4: "4\n3\n8\n7\n6\n5\nThe grid shows a triangle.",
    };
    const listed = [["1", 2], ["2", 3], ["3", 4]];
    assert.deepEqual(problemsOf(pages, listed), []);
    // On a page without a printed page number, the number may equal the page's own.
    assert.deepEqual(problemsOf({ 1: "Cover", 2: "1 Name a gas.\n2\nThe diagram shows a net.", 3: "3 Name a metal." }, listed.map(([n]) => [n, n === "3" ? 3 : 2])), []);
});

test("a page footer or an algebra term on a nearby page does not move a question printed alone", () => {
    // WDM11 June 2025 prints "2 P76408A" at the foot of page 2; 0580/41 November 2024 has the term "2b 20" there.
    for (const stray of ["2 P76408A", "2b 20"])
        assert.deepEqual(problemsOf({ 1: "Cover", 2: `1 Name a gas.\n${stray}`, 3: "2.\nThe network is shown.", 4: "3 Name a metal." }, [["1", 2], ["2", 3], ["3", 4]]), [], stray);
});

test("question numbers written 1. or Question 1 are found", () => {
    assert.deepEqual(problemsOf({ 1: "Cover", 2: "1. The HCF of two numbers is 4.\n2.When did the movement start?\n3) Name a gas." }, [["1", 2], ["2", 2], ["3", 2]]), []);
    assert.deepEqual(problemsOf({ 1: "Cover", 2: "Question 1\n(a) How have humans felt about flight?", 3: "Question 2\n(a) Identify a word." }, [["1", 2], ["2", 3]]), []);
});

test("a question given the wrong page is still refused, whatever else is printed there", () => {
    const pages = {
        1: "Cover\n2 hours",
        2: "2\n1 Name a gas.",
        3: "3\n2 (a) Name a metal.",
        4: "4\n3\nThe net of a solid is shown.\n2",
        5: "5\n4 Work out.\n3.5 + 2",
    };
    assert.deepEqual(problemsOf(pages, [["1", 2], ["2", 3], ["3", 4], ["4", 5]]), []);
    const wrong = (listed, n, p) => assert.ok(problemsOf(pages, listed).some((x) => x.startsWith(`Question ${n} is not at the start of a line on page ${p}`)), `question ${n} on page ${p}`);
    wrong([["1", 2], ["2", 4], ["3", 4], ["4", 5]], 2, 4); // a stray 2 on page 4, but question 2 opens page 3
    wrong([["1", 2], ["2", 3], ["3", 3], ["4", 5]], 3, 3); // only the printed page number is 3
    wrong([["1", 2], ["2", 3], ["3", 5], ["4", 5]], 3, 5); // 3.5 is a decimal, not question 3
});

test("a table row such as 11 to 20 is not mistaken for question 11", () => {
    const table = "Number of texts Frequency\n1 to 10 4\n11 to 20 7\n21 to 30 9";
    const paper = paperOf(10, [[3, table]]);
    assert.deepEqual(paper.problems(paper.questions), []);
    const open = paperOf(10, [[3, "11 or more\n11 and over"]]);
    assert.deepEqual(open.problems(open.questions), []);
});

test("a number printed before the last question cannot be a question left out after it", () => {
    const pages = { 1: "Cover", 2: "1 Read the table.\n4 Monday\n5 Tuesday", 3: "2 Name a gas.", 4: "4 Friday\n3 Name a metal." };
    const listed = [["1", 2], ["2", 3], ["3", 4]];
    assert.deepEqual(problemsOf(pages, listed), []);
    // One that follows the last listed question is still reported, on its page or a later one.
    assert.ok(problemsOf({ ...pages, 4: `${pages[4]}\n4 Name a salt.` }, listed).includes("question 4 is on page 4 but not in the inventory."));
    assert.ok(problemsOf({ ...pages, 5: "4 Name a salt." }, listed).includes("question 4 is on page 5 but not in the inventory."));
});

test("a normalized inventory number remains the key when its paper question is saved", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const pdf = writePdf("0610_spaced_number.pdf", [
        ["Cambridge IGCSE Biology 0610/42", "The total mark for this paper is 1."],
        ["1 State one reason for the result. [1]"],
    ]);
    const mark_scheme_pdf = schemePdf();
    for (const path of [pdf, mark_scheme_pdf])
        assert.ok((await read(client, path)).ok);
    const started = await call(client, "start_job", {
        course: COURSE, kind: "paper", paper_pdf: pdf, mark_scheme_pdf, paper: THEORY, mode: "exact",
        exact_reason: "Regression fixture for normalized question numbers.",
    });
    assert.ok(started.ok, started.text);
    const job = jobOf(started.text);
    const recorded = await call(client, "record_inventory", {
        job_code: job, questions: [{ number: "0 1", page: 2, marks: 1 }], total_marks: 1,
    });
    assert.ok(recorded.ok, recorded.text);
    const saved = await call(client, "save_question_trees", {
        course: COURSE, paper: THEORY, job_code: job,
        questions: [{ key: "01", tree: { type: "open_ended", title: "Reason", micro_module_id: MICRO, content: "State one reason.", points: 1, rubric: scheme(1) } }],
    });
    assert.ok(saved.ok, saved.text);
    assert.equal(sent.trees.length, 1);
    assert.match(saved.text, /Question 1: Reason/);
});

/** A paper job with its inventory recorded and Question 1 saved, as a chat that crashed leaves it. */
async function interrupted() {
    const { ctx, sent, stored } = fakeContext();
    const client = await connect(ctx);
    const { job, pdf } = await paperJob(client);
    assert.ok((await call(client, "record_inventory", { job_code: job, questions: THEORY_INVENTORY, total_marks: 9 })).ok);
    const saved = await call(client, "save_question_trees", { course: COURSE, paper: THEORY, job_code: job, questions: [withPdf(adaptedQ1(), pdf)] });
    assert.ok(saved.ok, saved.text);
    assert.equal(sent.trees[0].tree.parts[1].images[0].url, `${STORAGE}/public/question-images/u1/cell-1.png`);
    const mark_scheme_pdf = schemePdf();
    assert.ok((await read(client, mark_scheme_pdf)).ok);
    const again = (extra = {}) => call(client, "start_job", { course: COURSE, kind: "paper", paper_pdf: pdf, mark_scheme_pdf, paper: THEORY, mode: "adapted", ...extra });
    return { client, sent, stored, job, pdf, saved: saved.text, again };
}

test("a paper whose chat was interrupted is continued under its own job, with every code a new chat needs", async () => {
    const { client, sent, job, pdf, saved, again } = await interrupted();
    const out = await again();
    assert.equal(out.ok, false, out.text);
    assert.match(out.text, new RegExp(`already has job ${job}`));
    assert.match(out.text, /1 of 2 questions of the paper saved\. Still to save: 2\./);
    for (const code of [/qs-[0-9a-f]{6}/, /rv-[0-9a-f]{6}/])
        assert.ok(out.text.includes(code.exec(saved)[0]), `${code} in ${out.text}`);
    assert.match(out.text, /review not finished/);
    // The job goes on from there: Question 2 is saved, and Question 1 is not saved twice.
    const rest = await call(client, "save_question_trees", { course: COURSE, paper: THEORY, job_code: job, questions: [withPdf(adaptedQ2(), pdf)] });
    assert.ok(rest.ok, rest.text);
    assert.equal(sent.trees.length, 2);
    assert.match((await again()).text, /Every question of the paper is saved/);
});

test("a paper is started a second time only for a reason, another mode, or once its drafts are gone", async () => {
    const { stored, job, again } = await interrupted();
    const second = await again({ again_reason: "The reviewer wants a second version." });
    assert.ok(second.ok, second.text);
    assert.notEqual(jobOf(second.text), job);
    assert.ok((await again({ mode: "exact", exact_reason: "Copy it exactly." })).ok);
    assert.equal((await again()).ok, false);
    stored.clear();
    assert.ok((await again()).ok, "its drafts were deleted in Rigorup");
});

test("a paper job with nothing recorded yet does not hold up a new one", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const pdf = theoryPdf();
    const first = await paperJob(client, { pdf });
    const second = await paperJob(client, { pdf });
    assert.notEqual(first.job, second.job);
});

test("an either-or paper inventory accounts for all printed marks and the candidate total", () => {
    const source = { page_count: 2, pages: [1, 2] };
    const texts = new Map([
        [1, "The total mark for this paper is 60."],
        [2, [
            "1 State one concept. [4]",
            "2 (a) Explain one idea. [8]",
            "(b) Explain another idea. [6]",
            "3 (a) Discuss one view. [10]",
            "(b) Discuss another view. [6]",
            "4 Write an essay about the first topic. [26]",
            "5 Write an essay about the second topic. [26]",
        ].join("\n")],
    ]);
    const questions = [
        { number: "1", page: 2, marks: 4 },
        { number: "2", page: 2, marks: 14, parts: [{ label: "a", page: 2, marks: 8 }, { label: "b", page: 2, marks: 6 }] },
        { number: "3", page: 2, marks: 16, parts: [{ label: "a", page: 2, marks: 10 }, { label: "b", page: 2, marks: 6 }] },
        { number: "4", page: 2, marks: 26 },
        { number: "5", page: 2, marks: 26 },
    ];
    const result = inventoryProblems({
        questions,
        total_marks: 60,
        choice_groups: [{ choose: 1, questions: ["4", "5"] }],
    }, source, texts);
    assert.deepEqual(result.problems, []);
    assert.equal(result.sum, 86, "all marks printed across both alternatives are accounted for");
    assert.equal(result.candidate_total, 60, "the cover total includes exactly one alternative");
});

test("choice groups that overlap, point outside the inventory, or yield different totals are refused", () => {
    const source = { page_count: 2, pages: [1, 2] };
    const texts = new Map([[1, "The total mark for this paper is 2."], [2, "1 First option. [1]\n2 Second option. [2]\n3 Required question. [1]"]]);
    const questions = [{ number: "1", page: 2, marks: 1 }, { number: "2", page: 2, marks: 2 }, { number: "3", page: 2, marks: 1 }];
    const overlap = inventoryProblems({ questions, total_marks: 2, choice_groups: [
        { choose: 1, questions: ["1", "2"] }, { choose: 1, questions: ["2", "3"] },
    ] }, source, texts);
    assert.match(overlap.problems.join("\n"), /Question 2 appears in more than one choice group/);
    const missing = inventoryProblems({ questions, total_marks: 2, choice_groups: [
        { choose: 1, questions: ["1", "4"] },
    ] }, source, texts);
    assert.match(missing.problems.join("\n"), /refers to question 4, which is not in the inventory/);
    const unequal = inventoryProblems({ questions, total_marks: 2, choice_groups: [
        { choose: 1, questions: ["1", "2"] },
    ] }, source, texts);
    assert.match(unequal.problems.join("\n"), /allow different candidate mark totals/);
});

test("a paper with an either-or section is reviewed in full and creates one draft per valid choice", async () => {
    const { ctx, sent, stored, hooks } = fakeContext();
    const client = await connect(ctx);
    const pdf = writePdf("0610_choice.pdf", [
        ["Cambridge IGCSE Biology 0610/42", "The total mark for this paper is 60."],
        [
            "Answer four questions in total. Section A: answer all questions. Section B: answer either Question 4 or Question 5.",
            "1 State one concept. [4]",
            "2 (a) Explain one idea. [8]",
            "(b) Explain another idea. [6]",
            "3 (a) Discuss one view. [10]",
            "(b) Discuss another view. [6]",
            "4 Write an essay about the first topic. [26]",
            "5 Write an essay about the second topic. [26]",
        ],
    ]);
    const mark_scheme_pdf = schemePdf();
    for (const path of [pdf, mark_scheme_pdf])
        assert.ok((await read(client, path)).ok);
    const paper = { kind: "open_ended", month: "October/November", year: "2024", paper_number: "Paper 4", paper_code: "0610/42" };
    const started = await call(client, "start_job", {
        course: COURSE, kind: "paper", paper_pdf: pdf, mark_scheme_pdf, paper, mode: "exact",
        exact_reason: "Regression fixture for the supported either-or format.",
    });
    assert.ok(started.ok, started.text);
    const job = jobOf(started.text);
    const inventory = [
        { number: "1", page: 2, marks: 4 },
        { number: "2", page: 2, marks: 14, parts: [{ label: "a", page: 2, marks: 8 }, { label: "b", page: 2, marks: 6 }] },
        { number: "3", page: 2, marks: 16, parts: [{ label: "a", page: 2, marks: 10 }, { label: "b", page: 2, marks: 6 }] },
        { number: "4", page: 2, marks: 26 },
        { number: "5", page: 2, marks: 26 },
    ];
    const recorded = await call(client, "record_inventory", {
        job_code: job, questions: inventory, total_marks: 60,
        choice_groups: [{ choose: 1, questions: ["4", "5"] }],
    });
    assert.ok(recorded.ok, recorded.text);
    assert.match(recorded.text, /86 printed marks.*60 candidate marks/i);

    const makePart = (label, points) => part(label, points, `Give a creditworthy response for ${label}.`);
    const rows = [
        { key: "1", tree: { type: "open_ended", title: "Question 1", micro_module_id: MICRO, content: "State one concept.", points: 4, rubric: scheme(4) } },
        { key: "2", tree: { type: "composite", title: "Question 2", micro_module_id: MICRO, content: "Explain the ideas.", parts: [makePart("a", 8), makePart("b", 6)] } },
        { key: "3", tree: { type: "composite", title: "Question 3", micro_module_id: MICRO, content: "Discuss both views.", parts: [makePart("a", 10), makePart("b", 6)] } },
        { key: "4", tree: { type: "open_ended", title: "Question 4", micro_module_id: MICRO, content: "Write about the first topic.", points: 26, rubric: scheme(26) } },
        { key: "5", tree: { type: "open_ended", title: "Question 5", micro_module_id: MICRO, content: "Write about the second topic.", points: 26, rubric: scheme(26) } },
    ];
    const saved = await call(client, "save_question_trees", { course: COURSE, paper, job_code: job, questions: rows });
    assert.ok(saved.ok, saved.text);
    assert.match(saved.text, /5 of 5 questions of the paper saved/);
    const reviewCode = /review_code "(rv-[0-9a-f]{6})"/.exec(saved.text)[1];
    const setCode = /"(qs-[0-9a-f]{6})"/.exec(saved.text)[1];
    await reviewPaper(client, reviewCode);

    hooks.failInsertAfter = 1;
    const interrupted = await call(client, "create_tests", { course: COURSE, set_codes: [setCode] });
    assert.equal(interrupted.ok, true);
    assert.match(interrupted.text, /could not be confirmed/);
    assert.equal(sent.inserts.length, 1, "the first choice draft saved before the simulated failure");
    const blocked = await call(client, "create_tests", { course: COURSE, set_codes: [setCode] });
    assert.equal(blocked.ok, false);
    assert.match(blocked.text, /confirm_absent/);
    assert.equal(sent.inserts.length, 1, "an unresolved insert must not be retried blindly");
    const made = await call(client, "create_tests", { course: COURSE, set_codes: [setCode], confirm_absent: true });
    assert.ok(made.ok, made.text);
    assert.equal(sent.inserts.length, 2);
    assert.match(sent.inserts[0].description, /October\/November 2024 Paper 4 0610\/42.*Q4/i);
    assert.match(sent.inserts[1].description, /October\/November 2024 Paper 4 0610\/42.*Q5/i);
    assert.deepEqual(sent.inserts.map((row) => row.test_data.totalMarks), [60, 60]);
    assert.deepEqual(sent.inserts.map((row) => row.test_data.questionOrder.length), [4, 4]);
    assert.equal(stored.size, 5, "both alternatives remain saved and reviewed");
    assert.equal(sent.publishes.length, 0, "both tests remain drafts");
});

// ── Starting a paper job and its inventory ─────────────────────────────────────────────────────────

test("a paper job keeps the paper's format: an exact copy only when the reviewer asked, and only for the course's syllabus", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const pdf = theoryPdf();
    const ms = schemePdf();
    await read(client, pdf);
    await read(client, ms);
    const exact = await call(client, "start_job", { course: COURSE, kind: "paper", paper_pdf: pdf, mark_scheme_pdf: ms, paper: THEORY, mode: "exact" });
    assert.equal(exact.ok, false);
    assert.match(exact.text, /exact_reason/);
    const other = await call(client, "start_job", { course: COURSE, kind: "paper", paper_pdf: pdf, mark_scheme_pdf: ms, paper: { ...THEORY, paper_code: "0620/42" }, mode: "adapted" });
    assert.equal(other.ok, false);
    assert.match(other.text, /0620/);
    const { text: started } = await paperJob(client, { pdf });
    assert.match(started, /adapted open-ended paper/i);
    assert.match(started, /Its test is named "May\/June 2025 Paper 4 0610\/42"/);
    assert.doesNotMatch(started, /Practice Paper/);
    assert.match(started, /record_inventory/);
});

test("the inventory is checked page by page: unread pages, a missing part, wrong totals and an unmarked figure are refused", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const pdf = theoryPdf();
    const mark_scheme_pdf = schemePdf();
    await read(client, mark_scheme_pdf);
    await read(client, pdf, 1, 2);
    const started = await call(client, "start_job", { course: COURSE, kind: "paper", paper_pdf: pdf, mark_scheme_pdf, paper: THEORY, mode: "adapted" });
    const job = jobOf(started.text);
    const inventory = (questions, total = 9) => call(client, "record_inventory", { job_code: job, questions, total_marks: total });

    const unread = await inventory(THEORY_INVENTORY);
    assert.equal(unread.ok, false);
    assert.match(unread.text, /page 3 was not read/);
    await read(client, pdf, 3, 3);

    const missing = structuredClone(THEORY_INVENTORY);
    missing[0].parts.pop();
    missing[0].marks = 2;
    const gap = await inventory(missing, 7);
    assert.equal(gap.ok, false);
    assert.match(gap.text, /page 2 shows the marks \[1\], \[1\], \[2\]; the inventory has \[1\], \[1\] there/);
    assert.match(gap.text, /the paper's total is 9; the inventory adds up to 7/);

    const sums = structuredClone(THEORY_INVENTORY);
    sums[1].marks = 6;
    assert.match((await inventory(sums, 10)).text, /Question 2: its parts add up to 5 marks, not 6/);

    const figure = structuredClone(THEORY_INVENTORY);
    figure[0].parts[1].diagram = false;
    figure[0].parts[2].diagram = false;
    assert.match((await inventory(figure)).text, /page 2 mentions Fig\. 1\.1, but no question or part on that page has diagram true/);

    const good = await inventory(THEORY_INVENTORY);
    assert.ok(good.ok, good.text);
    assert.match(good.text, /2 questions, 5 answerable parts, 9 marks/);
});

// ── Saving an adapted paper ────────────────────────────────────────────────────────────────────────

test("an adapted question keeps the paper question's parts and marks, with an AI-drafted scheme whose marks add up, mirroring that question", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const { job, pdf } = await paperJob(client);
    const save = (items) => call(client, "save_question_trees", { course: COURSE, paper: THEORY, job_code: job, questions: items.map((i) => withPdf(i, pdf)) });

    const early = await save([adaptedQ1()]);
    assert.equal(early.ok, false);
    assert.match(early.text, /record_inventory/);
    assert.ok((await call(client, "record_inventory", { job_code: job, questions: THEORY_INVENTORY, total_marks: 9 })).ok);

    const dropped = adaptedQ1();
    dropped.tree.parts[1].parts.pop();
    const lost = await save([dropped]);
    assert.equal(lost.ok, false);
    assert.match(lost.text, /Question 1: the paper has \(a\) \[1\], \(b\)\(i\) \[1\], \(b\)\(ii\) \[2\]; this question has \(a\) \[1\], \(b\)\(i\) \[1\]/);

    const official = await save([adaptedQ1("uploaded")]);
    assert.equal(official.ok, false);
    assert.match(official.text, /rubric_source "uploaded".*adapted/);

    const wrongSum = adaptedQ1();
    wrongSum.tree.parts[1].parts[1].rubric.marking_scheme.pop();
    assert.match((await save([wrongSum])).text, /part b ii: the mark scheme gives 1 mark; the part is worth 2/);

    const notMirrored = { ...adaptedQ1(), reference: { page: 3, question: "2", quote: "shows the rate of photosynthesis at different light intensities" } };
    assert.match((await save([notMirrored])).text, /Question 1: its reference is question 2/);
    const noRef = { ...adaptedQ1(), reference: undefined };
    assert.match((await save([noRef])).text, /Question 1: give reference/);
    const unknown = { ...adaptedQ2(), key: "7" };
    assert.match((await save([unknown])).text, /7 is not a question of the paper's inventory/);
    assert.equal(sent.trees.length, 0);

    const ok = await save([adaptedQ1()]);
    assert.ok(ok.ok, ok.text);
    const tags = sent.trees[0].tree.tags_jsonb;
    assert.deepEqual(tags, ["cell structure", "cellstructure", "image", "imagebasedquestion", "May/June", "2025", "Paper 4", "0610/42", "openendedquestion"]);
    assert.match(ok.text, /Job jb-[0-9a-f]{6}: 1 of 2 questions of the paper saved\. Still to save: 2/);

    const again = await save([adaptedQ1()]);
    assert.ok(again.ok, again.text);
    assert.match(again.text, /Question 1 was saved earlier in this job/);
    assert.equal(sent.trees.length, 1, "no duplicate");

    const two = await save([adaptedQ2()]);
    assert.ok(two.ok, two.text);
    assert.deepEqual(sent.trees[1].tree.tags_jsonb, ["cell structure", "cellstructure", "table", "tablebasedquestion", "May/June", "2025", "Paper 4", "0610/42", "openendedquestion"]);
});

test("a tree save that timed out is reconciled by content and registered for review", async () => {
    const { ctx, sent, hooks } = fakeContext();
    const client = await connect(ctx);
    const { job, pdf } = await paperJob(client);
    await call(client, "record_inventory", { job_code: job, questions: THEORY_INVENTORY, total_marks: 9 });
    hooks.failAfterTree = 1;
    const first = await call(client, "save_question_trees", { course: COURSE, paper: THEORY, job_code: job, questions: [withPdf(adaptedQ1(), pdf)] });
    assert.equal(first.ok, false);
    assert.match(first.text, /did not answer in time/);
    const retry = await call(client, "save_question_trees", { course: COURSE, paper: THEORY, job_code: job, questions: [withPdf(adaptedQ1(), pdf)] });
    assert.ok(retry.ok, retry.text);
    assert.match(retry.text, /Question 1 recovered/);
    assert.match(retry.text, /review_code "rv-/);
    assert.match(retry.text, /"qs-/);
    assert.equal(sent.trees.length, 1);
});

test("an unsubmitted tree requires reviewer-confirmed absence before retry", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const { job, pdf } = await paperJob(client);
    await call(client, "record_inventory", { job_code: job, questions: THEORY_INVENTORY, total_marks: 9 });
    const saveTree = ctx.api.saveTree;
    ctx.api.saveTree = async () => { throw new UserFacingError("Connection failed before submission."); };
    const args = { course: COURSE, paper: THEORY, job_code: job, questions: [withPdf(adaptedQ1(), pdf)] };
    assert.equal((await call(client, "save_question_trees", args)).ok, false);
    const status = await client.callTool({ name: "job_status", arguments: { job_code: job } });
    assert.deepEqual(status.structuredContent?.uncertain_question_keys, ["1"]);
    ctx.api.saveTree = saveTree;
    assert.equal((await call(client, "save_question_trees", args)).ok, false);
    assert.equal(sent.trees.length, 0);
    const retried = await call(client, "save_question_trees", { ...args, confirm_absent_keys: ["1"] });
    assert.ok(retried.ok, retried.text);
    assert.equal(sent.trees.length, 1);
});

test("a same-title question cannot resolve an uncertain save, and the recovered question completes review and testing", async () => {
    const { ctx, stored, sent, hooks } = fakeContext();
    const client = await connect(ctx);
    const { job, pdf } = await paperJob(client);
    await call(client, "record_inventory", { job_code: job, questions: THEORY_INVENTORY, total_marks: 9 });
    const save = (q) => call(client, "save_question_trees", { course: COURSE, paper: THEORY, job_code: job, questions: [withPdf(q, pdf)] });
    hooks.failAfterTree = 1;
    assert.equal((await save(adaptedQ1())).ok, false);
    const [id, original] = [...stored.entries()][0];
    stored.set(id, { ...original, content: "A different question with the same title." });
    const refused = await save(adaptedQ1());
    assert.equal(refused.ok, false);
    assert.match(refused.text, /uncertain.*uniquely matched/);
    const confirmed = await call(client, "save_question_trees", { course: COURSE, paper: THEORY, job_code: job,
        questions: [withPdf(adaptedQ1(), pdf)], confirm_absent_keys: ["1"] });
    assert.equal(confirmed.ok, false, "a conflicting recent title blocks even a confirmed-absent retry");
    assert.equal(sent.trees.length, 1);
    stored.set(id, original);
    stored.set("cccccccc-cccc-4ccc-8ccc-000000000001", { ...original, id: "cccccccc-cccc-4ccc-8ccc-000000000001", content: "A different question with the same title." });
    const recovered = await save(adaptedQ1());
    assert.ok(recovered.ok, recovered.text);
    const second = await save(adaptedQ2());
    assert.ok(second.ok, second.text);
    const reviewCodes = [recovered, second].map((r) => /review_code "(rv-[0-9a-f]{6})"/.exec(r.text)[1]);
    for (const code of reviewCodes) await reviewPaper(client, code);
    const codes = [recovered, second].map((r) => /"(qs-[0-9a-f]{6})"/.exec(r.text)[1]);
    const made = await call(client, "create_tests", { course: COURSE, set_codes: codes });
    assert.ok(made.ok, made.text);
    assert.equal(sent.trees.length, 2);
    assert.equal(sent.inserts.length, 1);
    assert.equal(sent.inserts[0].test_data.questionOrder[0], id);
});

test("a saved paper question with missing review registration is registered on retry without another save", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const { job, pdf } = await paperJob(client);
    await call(client, "record_inventory", { job_code: job, questions: THEORY_INVENTORY, total_marks: 9 });
    const args = { course: COURSE, paper: THEORY, job_code: job, questions: [withPdf(adaptedQ1(), pdf)] };
    const first = await call(client, "save_question_trees", args);
    assert.ok(first.ok, first.text);
    const path = join(ctx.config.stateDir, "sets.json");
    const sets = JSON.parse(readFileSync(path, "utf8"));
    for (const set of sets.sets) { set.review_code = null; set.review_codes = []; }
    writeFileSync(path, JSON.stringify(sets));
    const retry = await call(client, "save_question_trees", args);
    assert.ok(retry.ok, retry.text);
    assert.match(retry.text, /registered.*for review/);
    assert.match(retry.text, /review_code "rv-/);
    assert.equal(sent.trees.length, 1);
});

test("paper imports without a job are refused and scheme quotes cannot be borrowed from another question", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    for (const [name, args] of [
        ["save_questions", { course: COURSE, source: "pdf_mapping", paper: MIXED_PAPER, questions: [{ key: "1", title: "Question", content: "What happens?", question_type: "multiple_choice", answer_options: [], correct_answers: [] }] }],
        ["save_question_trees", { course: COURSE, paper: THEORY, questions: [{ tree: adaptedQ1().tree }] }],
    ]) {
        const result = await call(client, name, args);
        assert.equal(result.ok, false);
        assert.match(result.text, /paper job and inventory/);
    }
    assert.equal(sent.trees.length + sent.imports.length, 0);
    const page = "1 (a) Identify the cell structure that contains genetic material.\n2 (a) Explain how water moves across a partially permeable membrane.";
    assert.equal(referenceAssociation(page, "1(a)", "Explain how water moves across a partially permeable membrane"), false);
    assert.equal(referenceAssociation(page, "2(a)", "Explain how water moves across a partially permeable membrane"), true);
    const spacedNumberPage = "0 1 (a) State the function of the nucleus in a cell.";
    assert.equal(referenceAssociation(spacedNumberPage, "01(a)", "State the function of the nucleus in a cell"), true);
    assert.equal(referenceAssociation(spacedNumberPage, "0 1 (a)", "State the function of the nucleus in a cell"), true);
    const tree = { type: "open_ended", points: 1, rubric: { rubric_source: "uploaded", marking_scheme: [{ description: "Explain how water moves across a partially permeable membrane", marks: 1 }] } };
    assert.equal(schemeTextVerified(tree, "1(a)", new Map([[1, page]])), false);
    const keyed = "1 (a) Explain how water moves across a partially permeable membrane [1]";
    assert.equal(schemeTextVerified(tree, "1(a)", new Map([[1, keyed]])), true);
    assert.equal(schemeTextVerified(tree, "1(a)", new Map([[1, keyed.replace("[1]", "[2]")]])), false);
    assert.equal(schemeTextVerified(tree, "1(a)", new Map([[1, keyed.replace(" [1]", "")]])), false);
    const inventedAlternative = structuredClone(tree);
    inventedAlternative.rubric.rubric_extras = { also_accept: ["An invented alternative"] };
    assert.equal(schemeTextVerified(inventedAlternative, "1(a)", new Map([[1, keyed]])), false);
});

// ── The open-ended review, part by part ───────────────────────────────────────────────────────────

test("tree saves reject MCQ explanations that omit the teaching template and separate steps", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const tree = {
        type: "multiple_choice", title: "Stratified Sampling", content: "Which method selects proportionally from groups?",
        points: 1, difficulty: "easy", sub_module_id: SUB, micro_module_id: MICRO,
        answer_options: ["Systematic sampling", "Stratified sampling", "Quota sampling", "Opportunity sampling"].map((text) => ({ text })),
        correct_answers: [1],
        explanation: "Step 1: Recall the definition of stratified sampling. Step 2: Match the definition to the options. Therefore, the correct answer is Stratified sampling.",
    };
    const fixture = await startPaperFixture(client, COURSE, MIXED_PAPER, [{ tree }], { mode: "exact" });
    const saved = await call(client, "save_question_trees", { course: COURSE, paper: MIXED_PAPER, job_code: fixture.job, questions: [{ key: "1", tree }] });
    assert.equal(saved.ok, false, saved.text);
    assert.match(saved.text, /explanation.*Concept:|explanation.*Key terms:/i);
    assert.equal(sent.trees.length, 0);
});

// Rule changed on 2026-12-30 (0.16.0): until then the paper's test was made as a draft.
test("a legacy saved MCQ with a malformed explanation is reported, and its paper test is not made", async () => {
    const { ctx, sent, stored } = fakeContext();
    const client = await connect(ctx);
    const tree = {
        type: "multiple_choice", title: "Stratified Sampling", content: "Which method selects proportionally from groups?",
        points: 1, difficulty: "easy", sub_module_id: SUB, micro_module_id: MICRO,
        answer_options: ["Systematic sampling", "Stratified sampling", "Quota sampling", "Opportunity sampling"].map((text) => ({ text })),
        correct_answers: [1], explanation: explained(["one", "two", "three", "four"], [1]),
    };
    const written = { type: "open_ended", title: "Reason", micro_module_id: MICRO, content: "State one reason.", points: 1, rubric: scheme(1) };
    const fixture = await startPaperFixture(client, COURSE, MIXED_PAPER, [{ tree }, { tree: written }], { mode: "exact" });
    const saved = await call(client, "save_question_trees", { course: COURSE, paper: MIXED_PAPER, job_code: fixture.job, questions: [{ key: "1", tree }] });
    assert.ok(saved.ok, saved.text);
    const reviewCode = /review_code "(rv-[0-9a-f]{6})"/.exec(saved.text)[1];
    const setCode = /"(qs-[0-9a-f]{6})"/.exec(saved.text)[1];
    const id = [...stored.keys()][0];
    const second = await call(client, "save_question_trees", { course: COURSE, paper: MIXED_PAPER, job_code: fixture.job, questions: [{ key: "2", tree: written }] });
    await reviewPaper(client, /review_code "(rv-[0-9a-f]{6})"/.exec(second.text)[1]);
    stored.get(id).explanation = "Step 1: Recall the definition. Step 2: Match the definition to the options. Therefore, the correct answer is Stratified sampling.";
    const answered = await call(client, "check_review_answers", { review_code: reviewCode, answers: [{ number: 1, choice: letterAt(optionOrder(id, 4).indexOf(1)), syllabus: "in" }] });
    assert.ok(answered.ok, answered.text);
    const checked = await call(client, "check_explanations", { review_code: reviewCode, checks: [{ number: 1, explanation: "consistent", reference: "none", same_as: [] }] });
    assert.ok(checked.ok, checked.text);
    const made = await call(client, "create_tests", { course: COURSE, set_codes: [setCode, /"(qs-[0-9a-f]{6})"/.exec(second.text)[1]], publish: true });
    assert.equal(made.ok, false, made.text);
    assert.equal(sent.inserts.length, 0);
    assert.equal(sent.publishes.length, 0);
    assert.match(made.text, /explanation that fails the required format/);
    assert.match(made.text, /Stratified Sampling/);
    assert.match(stored.get(id).explanation, /^Step 1: Recall the definition\. Step 2/, "the saved question is left as it was");
});

/** Answers every part of every question blind, then checks the marking (verdicts: {number: {part: verdict}}). */
async function reviewPaper(client, rv, verdicts = {}) {
    const sheet = await call(client, "review_questions", { review_code: rv });
    const answers = [];
    for (const block of sheet.text.split(/\n(?=Review \d+\.)/)) {
        const number = Number(/^Review (\d+)\./.exec(block)?.[1]);
        if (!number)
            continue;
        const parts = [...block.matchAll(/^Part (\S+) \[\d+\]/gm)].map((m) => ({ part: m[1], answer: `My answer to ${m[1]}` }));
        answers.push({ number, syllabus: "in", parts });
    }
    const answered = await call(client, "answer_parts", { review_code: rv, answers });
    assert.ok(answered.ok, answered.text);
    const marking = await call(client, "review_questions", { review_code: rv });
    const checks = answers.map((a) => ({ number: a.number, ...(marking.text.includes("Reference: question") ? { reference: "similar" } : {}), parts: a.parts.map((p) => {
        const verdict = verdicts[a.number]?.[p.part] ?? "agree";
        return { part: p.part, verdict, ...(verdict === "agree" ? {} : { note: "The scheme misses the second marking point." }) };
    }) }));
    const checked = await call(client, "check_marking", { review_code: rv, checks });
    assert.ok(checked.ok, checked.text);
    return { sheet, marking, checked };
}

test("open-ended questions are reviewed part by part: blind answers first, then each part's mark scheme beside them", async () => {
    const { ctx, sent, stored } = fakeContext();
    const client = await connect(ctx);
    const started = await paperJob(client);
    const { job, pdf } = started;
    assert.match(started.text, /Its test is named "May\/June 2025 Paper 4 0610\/42"/);
    await call(client, "record_inventory", { job_code: job, questions: THEORY_INVENTORY, total_marks: 9 });
    // Saved out of order: the test still follows the paper.
    const second = await call(client, "save_question_trees", { course: COURSE, paper: THEORY, job_code: job, questions: [withPdf(adaptedQ2(), pdf)] });
    const firstSave = await call(client, "save_question_trees", { course: COURSE, paper: THEORY, job_code: job, questions: [withPdf(adaptedQ1(), pdf)] });
    assert.match(firstSave.text, /comprehensive test, named by its month, year, paper number and code/);
    const codes = [second, firstSave].map((r) => /"(qs-[0-9a-f]{6})"/.exec(r.text)[1]);
    const reviews = [second, firstSave].map((r) => /review_code "(rv-[0-9a-f]{6})"/.exec(r.text)[1]);

    const blind = await call(client, "review_questions", { review_code: reviews[1] });
    assert.match(blind.text, /Mark schemes and model answers are hidden/);
    assert.match(blind.text, /Part \(b\)\(ii\) \[2\] Explain why this structure is found in every animal cell\./);
    assert.doesNotMatch(blind.text, /creditworthy point/);
    const partial = await call(client, "answer_parts", { review_code: reviews[1], answers: [{ number: 1, syllabus: "in", parts: [{ part: "(a)", answer: "It controls what enters." }] }] });
    assert.equal(partial.ok, false);
    assert.match(partial.text, /Review 1: answer every part: \(b\)\(i\), \(b\)\(ii\) missing/);
    const mcqTool = await call(client, "check_review_answers", { review_code: reviews[1], answers: [{ number: 1, choice: "P", syllabus: "in" }] });
    assert.equal(mcqTool.ok, false);
    assert.match(mcqTool.text, /answer_parts/);

    const early = await call(client, "create_tests", { course: COURSE, set_codes: codes });
    assert.equal(early.ok, false);
    assert.match(early.text, /Finish the review first/);

    const { marking, checked } = await reviewPaper(client, reviews[1], { 1: { "(b)(ii)": "disagree" } });
    assert.match(marking.text, /Marking check/);
    assert.match(marking.text, /Mark scheme: creditworthy point 1 \[1\]; creditworthy point 2 \[1\]/);
    assert.match(marking.text, /Your blind answer: My answer to \(b\)\(ii\)/);
    assert.match(checked.text, /Review 1 part \(b\)\(ii\): disagree/);
    assert.match(checked.text, /Review finished\. Flagged: Review 1/);
    await reviewPaper(client, reviews[0]);

    // Rule changed on 2026-12-30 (0.16.0): a flagged question stops the test; it used to make it a draft.
    const flagged = await call(client, "create_tests", { course: COURSE, set_codes: codes });
    assert.equal(flagged.ok, false);
    assert.match(flagged.text, /The review flagged Review 1/);
    assert.equal(sent.inserts.length, 0);
    // The flagged question is corrected, and its corrected version reviewed.
    const flaggedTree = structuredClone(stored.get(/\[(b{8}-[^\]]+)\]/.exec(firstSave.text)[1]));
    flaggedTree.title = `${flaggedTree.title} (corrected)`;
    const corrected = await call(client, "fix_question", { question: flaggedTree.id, if_updated_at: "v1", tree: flaggedTree });
    assert.ok(corrected.ok, corrected.text);
    await reviewPaper(client, reviews[1]);
    const made = await call(client, "create_tests", { course: COURSE, set_codes: codes });
    assert.ok(made.ok, made.text);
    assert.match(made.text, /May\/June 2025 Paper 4 0610\/42/);
    assert.match(made.text, /Draft \(not published\)/);
    assert.match(made.text, /AI-drafted mark scheme/);
    const data = sent.inserts[0].test_data;
    assert.equal(data.questionOrder.length, 2);
    const firstId = /\[(b{8}-[^\]]+)\]/.exec(firstSave.text)[1];
    assert.equal(data.questionOrder[0], firstId, "Question 1 comes first, as on the paper");
    assert.equal(data.totalMarks, 9);
});

test("written reviews require reference judgments and keep unclear blind answers flagged", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const { job, pdf } = await paperJob(client);
    await call(client, "record_inventory", { job_code: job, questions: THEORY_INVENTORY, total_marks: 9 });
    const saved = await call(client, "save_question_trees", { course: COURSE, paper: THEORY, job_code: job,
        questions: [withPdf(adaptedQ1(), pdf), withPdf(adaptedQ2(), pdf)] });
    assert.ok(saved.ok, saved.text);
    const rv = /review_code "(rv-[0-9a-f]{6})"/.exec(saved.text)[1];
    const set = /"(qs-[0-9a-f]{6})"/.exec(saved.text)[1];
    const parts = ["(a)", "(b)(i)", "(b)(ii)"];
    const answers = parts.map((part, i) => ({ part, answer: i ? "A worked answer." : "unclear: missing information" }));
    assert.ok((await call(client, "answer_parts", { review_code: rv, answers: [
        { number: 1, syllabus: "in", parts: answers },
        { number: 2, syllabus: "in", parts: ["(a)", "(b)"].map((part) => ({ part, answer: "A worked answer." })) },
    ] })).ok);
    assert.match((await call(client, "review_questions", { review_code: rv })).text, /Reference: question 1, page 2/);
    const check = { number: 1, parts: parts.map((part) => ({ part, verdict: "agree" })) };
    assert.match((await call(client, "check_marking", { review_code: rv, checks: [check] })).text, /judge the reference/);
    assert.ok((await call(client, "check_marking", { review_code: rv, checks: [{ ...check, reference: "similar" }] })).ok);
    assert.deepEqual(reviewState(await findReview(ctx.config.stateDir, rv)).flagged, [1]);
    assert.ok((await call(client, "check_marking", { review_code: rv, checks: [{ ...check, reference: "not_similar", note: "The method differs." }] })).ok);
    assert.deepEqual(reviewState(await findReview(ctx.config.stateDir, rv)).flagged, [1]);
    assert.equal((await call(client, "create_tests", { course: COURSE, set_codes: [set] })).ok, false);
});

test("a paper test is not made until every question of the inventory is saved", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const { job, pdf } = await paperJob(client);
    await call(client, "record_inventory", { job_code: job, questions: THEORY_INVENTORY, total_marks: 9 });
    const saved = await call(client, "save_question_trees", { course: COURSE, paper: THEORY, job_code: job, questions: [withPdf(adaptedQ1(), pdf)] });
    const rv = /review_code "(rv-[0-9a-f]{6})"/.exec(saved.text)[1];
    await reviewPaper(client, rv);
    const made = await call(client, "create_tests", { course: COURSE, set_codes: [/"(qs-[0-9a-f]{6})"/.exec(saved.text)[1]] });
    assert.equal(made.ok, false);
    assert.match(made.text, /accounts for 1 of the paper's 2 questions: not saved: 2/);
});

// ── Exact imports, and multiple-choice questions in a written paper ─────────────────────────────────────────────────────

test("an exact import marks a scheme official only when the mark scheme PDF has it, and is reviewed before its test is published", async () => {
    const { ctx, sent } = fakeContext({ passages: ["Light and photosynthesis"] });
    const client = await connect(ctx);
    const pdf = theoryPdf();
    const scheme = writePdf("0610_42_ms.pdf", [["Mark scheme 0610/42",
        "1 (a) creditworthy point 1 [1]", "1 (b)", "(i) creditworthy point 1 [1]",
        "(ii) creditworthy point 1 [1]", "creditworthy point 2 [1]",
        "2 (a) creditworthy point 1 [1]", "creditworthy point 2 [1]",
        "(b) creditworthy point 1 [1]", "creditworthy point 2 [1]", "creditworthy point 3 [1]"]]);
    await read(client, scheme);
    const { job } = await paperJob(client, { pdf, mode: "exact", extra: { exact_reason: "The reviewer asked to copy the paper exactly.", mark_scheme_pdf: scheme } });
    await call(client, "record_inventory", { job_code: job, questions: THEORY_INVENTORY, total_marks: 9 });
    const saved = await call(client, "save_question_trees", { course: COURSE, paper: THEORY, job_code: job, questions: [{ key: "1", tree: adaptedQ1("uploaded").tree }, { key: "2", tree: adaptedQ2("uploaded").tree, passage: { content: "Pond weed releases oxygen in light." } }] });
    assert.ok(saved.ok, saved.text);
    const rv = /review_code "(rv-[0-9a-f]{6})"/.exec(saved.text)[1];
    const set = /"(qs-[0-9a-f]{6})"/.exec(saved.text)[1];
    const unreviewed = await call(client, "create_tests", { course: COURSE, set_codes: [set] });
    assert.equal(unreviewed.ok, false);
    assert.match(unreviewed.text, /Finish the review first/);
    await reviewPaper(client, rv);
    const made = await call(client, "create_tests", { course: COURSE, set_codes: [set], publish: true });
    assert.ok(made.ok, made.text);
    assert.match(made.text, /Published: May\/June 2025 Paper 4 0610\/42/, "a passage question no longer stops the test");
    assert.equal(sent.publishes.length, 1);
});

test("a 40-question mixed paper is accounted for question by question, and an adapted question mirrors its own number", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const pdf = mixedPdf();
    const { job } = await paperJob(client, { pdf, paper: MIXED_PAPER, mode: "exact", extra: { exact_reason: "Copy the paper exactly, as the reviewer asked." } });
    const short = await call(client, "record_inventory", { job_code: job, questions: MIXED_INVENTORY.slice(0, 39), total_marks: 39 });
    assert.equal(short.ok, false);
    assert.match(short.text, /the paper's total is 40; the inventory adds up to 39/);
    assert.match(short.text, /question 40 is on page 5 but not in the inventory/);
    assert.ok((await call(client, "record_inventory", { job_code: job, questions: MIXED_INVENTORY, total_marks: 40 })).ok);
    const row = (n) => {
        const options = ["Nucleus", "Cell wall", "Vacuole", "Chloroplast"].map((o) => `${o} ${n}`);
        return { key: String(n), title: `Cell control ${n}`, micro_module_id: MICRO, content: `Which structure in cell number ${n} controls the activities of the cell?`, question_type: "multiple_choice", difficulty: "easy", answer_options: options.map((t) => ({ text: t })), correct_answers: [0], explanation: explained(options, [0]) };
    };
    const half = await call(client, "save_questions", { course: COURSE, source: "pdf_mapping", paper: MIXED_PAPER, job_code: job, questions: Array.from({ length: 20 }, (_, i) => row(i + 1)) });
    assert.ok(half.ok, half.text);
    assert.match(half.text, /20 of 40 questions of the paper saved/);
    const set = /"(qs-[0-9a-f]{6})"/.exec(half.text)[1];
    const early = await call(client, "create_tests", { course: COURSE, set_codes: [set] });
    assert.match(early.text, /accounts for 20 of the paper's 40 questions: not saved: 21–40/);

    const adapted = await paperJob(client, { pdf, paper: MIXED_PAPER });
    await call(client, "record_inventory", { job_code: adapted.job, questions: MIXED_INVENTORY, total_marks: 40 });
    const wrong = await call(client, "save_questions", { course: COURSE, paper: MIXED_PAPER, job_code: adapted.job, questions: [{ ...row(3), sub_module_id: SUB, syllabus_point: "2.1 Cell structure", reference: { pdf, page: 2, question: "4", quote: "Which structure in cell number 4 controls" } }] });
    assert.equal(wrong.ok, false);
    assert.match(wrong.text, /Question 3: its reference is question 4/);
});

/** A wholly multiple-choice paper of 4 questions, its answer key as Cambridge prints it, and its inventory. */
const MCQ_PAPER = { kind: "open_ended", month: "May/June", year: "2025", paper_number: "Paper 2", paper_code: "0610/22" };
const mcqPdf = () => writePdf("0610_22_mcq.pdf", [["BIOLOGY 0610/22", "Paper 2 Multiple Choice (Extended) May/June 2025", "The total mark for this paper is 4."],
    [1, 2, 3, 4].map((n) => `${n} Which structure in cell number ${n} controls the activities of the cell?`)]);
const mcqKeyPdf = () => writePdf("0610_22_ms.pdf", [["0610/22 Mark Scheme May/June 2025", "Question Answer Marks", "1 A 1", "2 B 1", "3 C 1", "4 D 1"]]);

for (const mode of ["adapted", "exact"])
  for (const input of ["direct", "json", "legacy", "resume"])
    test(`a multiple-choice paper makes one Comprehensive test (${mode}, ${input})`, async () => {
        const { ctx, sent } = fakeContext();
        const client = await connect(ctx);
        const pdf = mcqPdf();
        const mark_scheme_pdf = mcqKeyPdf();
        await read(client, mark_scheme_pdf);
        const { job } = await paperJob(client, { pdf, paper: MCQ_PAPER, mode, extra: { mark_scheme_pdf, ...(mode === "exact" ? { exact_reason: "Copy the paper exactly, as the reviewer asked." } : {}) } });
        // No question_type is given: on a multiple-choice paper every question is one unless the inventory says otherwise.
        const inventory = await call(client, "record_inventory", { job_code: job, questions: [1, 2, 3, 4].map((n) => ({ number: String(n), page: 2, marks: 1 })), total_marks: 4 });
        assert.ok(inventory.ok, inventory.text);
        const themes = ["nucleus of an onion", "membrane around yeast", "chloroplast inside moss", "vacuole within a beetroot"];
        const questions = [1, 2, 3, 4].map((n) => {
            const options = ["Nucleus", "Cell wall", "Vacuole", "Chloroplast"].map((o) => `${o} ${n}`);
            return { key: String(n), title: `Cell control ${n}`, sub_module_id: SUB, micro_module_id: MICRO, difficulty: "easy", question_type: "multiple_choice",
                content: mode === "exact" ? `Which structure in cell number ${n} controls the activities of the cell?` : `A student looks at the ${themes[n - 1]}. What does part ${n} do?`,
                answer_options: options.map((t) => ({ text: t })), correct_answers: [n - 1], explanation: explained(options, [n - 1]),
                ...(mode === "exact" ? {} : { syllabus_point: "2.1 Cell structure", reference: { pdf, page: 2, question: String(n), quote: `Which structure in cell number ${n} controls` } }) };
        });
        const saved = await call(client, "save_questions", { course: COURSE, source: mode === "exact" ? "pdf_mapping" : "ai_generated", job_code: job,
            ...(input === "json" ? { payload_json: JSON.stringify({ paper: MCQ_PAPER, questions }) }
                : input === "resume" ? { questions } : { paper: MCQ_PAPER, questions }) });
        assert.ok(saved.ok, saved.text);
        for (const q of sent.imports[0].questions) {
            assert.equal(q.question_type, "multiple_choice");
            assert.ok(q.tags_jsonb.includes("openendedquestion"));
        }
        const rv = /review_code "(rv-[0-9a-f]{6})"/.exec(saved.text)[1];
        const set = /"(qs-[0-9a-f]{6})"/.exec(saved.text)[1];
        const progress = await client.callTool({ name: "job_status", arguments: { job_code: job } });
        assert.equal(progress.structuredContent?.saved_count, 4);
        assert.equal(progress.structuredContent?.expected_question_count, 4);
        assert.equal(progress.structuredContent?.status, "REVIEW_PENDING");
        const review = await findReview(ctx.config.stateDir, rv);
        const answers = [];
        for (const [i, id] of review.ids.entries()) {
            const q = await ctx.api.getQuestion(id);
            answers.push({ number: i + 1, choice: letterAt(optionOrder(id, 4).indexOf(q.correct_answers[0])), syllabus: "in" });
        }
        await call(client, "review_questions", { review_code: rv });
        const checked = await call(client, "check_review_answers", { review_code: rv, answers });
        assert.ok(checked.ok, checked.text);
        await call(client, "review_questions", { review_code: rv });
        const explanations = await call(client, "check_explanations", { review_code: rv, checks: answers.map(({ number }) => ({ number, explanation: "consistent", reference: mode === "exact" ? "none" : "similar", same_as: [] })) });
        assert.ok(explanations.ok, explanations.text);
        if (input === "legacy") {
            const { writeFileSync } = await import("node:fs");
            const file = join(ctx.config.stateDir, "sets.json");
            const data = JSON.parse(readFileSync(file, "utf8"));
            const record = data.sets.find((s) => s.code === set);
            record.kind = "topic";
            record.paper = null;
            record.inventory = false;
            writeFileSync(file, JSON.stringify(data));
            const getRows = ctx.api.getQuestionRows;
            ctx.api.getQuestionRows = async (ids) => (await getRows(ids)).map((r) => ({ ...r, course_id: "another-course" }));
            const refused = await call(client, "recover_paper_job", { job_code: job });
            assert.equal(refused.ok, false);
            assert.equal(JSON.parse(readFileSync(file, "utf8")).sets.find((s) => s.code === set).kind, "topic");
            assert.equal(sent.inserts.length, 0);
            ctx.api.getQuestionRows = getRows;
        }
        ctx.api.getTestEvidence = async (_course, ids) => sent.inserts.map((row, i) => ({ ...row, id: `test-${i + 1}` })).filter((row) => ids.includes(row.id));
        const attempts = await Promise.all([1, 2].map(() => call(client, "create_tests", { course: COURSE, set_codes: [set], publish: true })));
        const made = attempts.find((r) => r.ok);
        assert.ok(made, JSON.stringify(attempts));
        const completed = await client.callTool({ name: "job_status", arguments: { job_code: job.toUpperCase() } });
        assert.equal(completed.structuredContent?.status, "COMPLETED");
        assert.equal(completed.structuredContent?.actual_test_count, 1);
        // Nothing holds it back as a draft: the answer key was matched to the mark scheme's own rows.
        assert.match(made.text, /Published: May\/June 2025 Paper 2 0610\/22 \(4 questions/);
        assert.equal(sent.inserts.length, 1);
    });

test("0972/11 recovers four reviewed JSON batches after restart without re-importing or publishing", async (t) => {
    const { ctx, sent, stored } = fakeContext();
    const subs = Array.from({ length: 35 }, (_, i) => ({
        id: SUB.slice(0, -12) + String(i + 1).padStart(12, "0"), title: "Physics topic " + (i + 1),
        micro_modules: [{ id: MICRO.slice(0, -12) + String(i + 1).padStart(12, "0"), title: "Measurement " + (i + 1) }],
    }));
    const modules = [{ id: MODULE, title: "Physics", sub_modules: subs }];
    ctx.api.getCourseTree = async () => ({ course_id: COURSE, course_name: "British Cambridge IGCSE Physics Core (0625 and 0972)", modules });
    ctx.api.getCourseForTests = async () => ({ id: COURSE, subject: "Physics", course_structure: { modules } });
    const paper = { kind: "mcq", month: "May/June", year: "2023", paper_number: "Paper 1", paper_code: "0972/11" };
    const items = Array.from({ length: 40 }, (_, i) => ({ number: String(i + 1), page: 2 + Math.floor(i / 10), marks: 1 }));
    const movers = [
        "tortoise", "toddler", "dog", "cat", "cyclist", "runner", "badger", "kayak", "skater", "horse",
        "truck", "deer", "fox", "taxi", "tram", "scooter", "motorcycle", "hawk", "bus", "train",
        "speedboat", "car", "falcon", "van", "cheetah", "lorry", "sailplane", "drone", "glider", "bobsled",
        "helicopter", "sprinter on skis", "hydrofoil", "rally driver", "locomotive", "powerboat", "jet", "shuttle", "plane", "rocket",
    ];
    const quote = (n) => "What is the speed of trolley number " + n + " on the track?";
    const pdf = writePdf("0972_s23_qp_11.pdf", [
        ["Cambridge IGCSE Physics 0972/11", "Paper 1 Multiple Choice (Core) May/June 2023", "The total mark for this paper is 40."],
        ...[2, 3, 4, 5].map((p) => items.filter((q) => q.page === p).map((q) => q.number + " " + quote(q.number))),
    ]);
    const mark_scheme_pdf = writePdf("0972_s23_ms_11.pdf", [
        ["0972/11 Mark Scheme May/June 2023", "Question Answer Marks", ...items.map(({ number }) => number + " A 1")],
    ]);
    const client = await connect(ctx);
    const { job } = await paperJob(client, { pdf, paper, extra: { mark_scheme_pdf } });
    const inventory = await call(client, "record_inventory", { job_code: job, questions: items, total_marks: 40 });
    assert.ok(inventory.ok, inventory.text);
    const ids = [];
    const codes = [];
    for (const page of [2, 3, 4, 5]) {
        const questions = items.filter((q) => q.page === page).map(({ number }) => {
            const n = Number(number);
            const sub = subs[(n - 1) % subs.length];
            const options = [n, n + 1, n + 2, n + 3].map((v) => v + " metres per second");
            return { key: number, title: "Speed trial " + n, micro_module_id: sub.micro_modules[0].id, sub_module_id: sub.id,
                difficulty: "easy", question_type: "multiple_choice", syllabus_point: "1.2 Speed",
                content: "A " + movers[n - 1] + " travels " + (n * 5) + " metres in 5 seconds. What is the average speed?",
                answer_options: options.map((text) => ({ text })), correct_answers: [0], explanation: explained(options),
                reference: { pdf, page, question: number, quote: quote(number) } };
        });
        const saved = await call(client, "save_questions", { course: COURSE, source: "ai_generated", job_code: job,
            payload_json: JSON.stringify({ paper, questions }), questions: null, paper: null });
        assert.ok(saved.ok, saved.text);
        assert.match(saved.text, /comprehensive test/i);
        codes.push(/"(qs-[0-9a-f]{6})"/.exec(saved.text)[1]);
        const review_code = /review_code "(rv-[0-9a-f]{6})"/.exec(saved.text)[1];
        const review = await findReview(ctx.config.stateDir, review_code);
        assert.equal(review.ids.length, 10);
        ids.push(...review.ids);
        const answers = review.ids.map((id, i) => ({ number: i + 1, choice: letterAt(optionOrder(id, 4).indexOf(0)), syllabus: "in" }));
        for (const from of [1, 9]) {
            const sheet = await call(client, "review_questions", { review_code, from });
            assert.ok(sheet.ok, sheet.text);
            const checked = await call(client, "check_review_answers", { review_code, answers_json: JSON.stringify(answers.slice(from - 1, from + 7)) });
            assert.ok(checked.ok, checked.text);
        }
        for (const from of [1, 9]) {
            const sheet = await call(client, "review_questions", { review_code, from });
            assert.ok(sheet.ok, sheet.text);
        }
        const checks = answers.map(({ number }) => ({ number, explanation: "consistent", reference: "similar", same_as: [] }));
        const done = await call(client, "check_explanations", { review_code, checks_json: JSON.stringify(checks) });
        assert.ok(done.ok, done.text);
        assert.match(done.text, /Nothing flagged/);
    }
    await client.close();
    const path = join(ctx.config.stateDir, "sets.json");
    const data = JSON.parse(readFileSync(path, "utf8"));
    assert.deepEqual(data.sets.map((s) => s.code), codes);
    assert.equal(new Set(data.sets.flatMap((s) => s.sub_modules)).size, 35);
    for (const set of data.sets) {
        assert.equal(set.kind, "practice");
        assert.deepEqual(set.paper, ["May/June", "2023", "Paper 1", "0972/11"]);
        // Reproduce the two bad fields left on disk by the old JSON path.
        set.kind = "topic";
        set.paper = null;
    }
    writeFileSync(path, JSON.stringify(data));
    const resumed = await connect(ctx);
    t.after(() => resumed.close());
    const make = (set_codes) => call(resumed, "create_tests", { course: COURSE, set_codes, publish: false });
    const incomplete = await make(codes.slice(0, 3));
    assert.equal(incomplete.ok, false);
    assert.equal(sent.inserts.length, 0);
    const made = await make([...codes].reverse());
    assert.ok(made.ok, made.text);
    assert.match(made.text, /Draft \(not published\)/);
    assert.equal(sent.inserts.length, 1);
    const row = sent.inserts[0];
    assert.equal(row.type, "comprehensive");
    assert.equal(row.status, "draft");
    assert.equal(row.description, "May/June 2023 Paper 1 0972/11");
    assert.equal(row.test_data.totalMarks, 40);
    assert.deepEqual(row.test_data.questionOrder, ids);
    const retry = await make(codes);
    assert.equal(retry.ok, false);
    assert.match(retry.text, /already made|already recorded/i);
    assert.equal(sent.inserts.length, 1);
    assert.equal(sent.imports.length, 4);
    assert.equal(stored.size, 40);
    assert.equal(sent.publishes.length, 0);
});


test("a 55-question paper saved one question per call still gets its one test", async () => {
    const { ctx } = fakeContext();
    const client = await connect(ctx);
    const items = Array.from({ length: 55 }, () => ({ tree: { type: "open_ended", title: "Reason", micro_module_id: MICRO, content: "State one reason.", points: 1, rubric: scheme(1) } }));
    const fixture = await startPaperFixture(client, COURSE, THEORY, items);
    assert.ok(fixture.job, fixture.error?.content?.[0]?.text);
    const codes = [];
    const reviews = [];
    for (let n = 1; n <= 55; n++) {
        const saved = await call(client, "save_question_trees", { course: COURSE, paper: THEORY, job_code: fixture.job,
            questions: [{ key: String(n), tree: { ...items[n - 1].tree, title: `Reason ${n}`, content: `State reason ${n}.` } }] });
        assert.ok(saved.ok, saved.text);
        codes.push(/"(qs-[0-9a-f]{6})"/.exec(saved.text)[1]);
        reviews.push(/review_code "(rv-[0-9a-f]{6})"/.exec(saved.text)[1]);
    }
    for (const review of reviews)
        await reviewPaper(client, review);
    const made = await call(client, "create_tests", { course: COURSE, set_codes: codes });
    assert.ok(made.ok, made.text);
    assert.match(made.text, /May\/June 2025 Paper 4 0610\/42.*55 questions/);
});

test("copied questions get picture and table tags too, after the paper's details", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const options = ["A", "B", "C", "D"];
    const fixture = await startPaperFixture(client, COURSE, MIXED_PAPER, [{ question_type: "multiple_choice" }]);
    assert.ok(fixture.job);
    const saved = await call(client, "save_questions", { course: COURSE, source: "pdf_mapping", paper: MIXED_PAPER, job_code: fixture.job, questions: [{ key: "1", title: "Graph", micro_module_id: MICRO, content: "Which line shows the rate?", image_url: `${STORAGE}/public/question-images/u1/graph.png`, question_type: "multiple_choice", answer_options: options.map((t) => ({ text: t })), correct_answers: [0], explanation: explained(options, [0]) }] });
    assert.ok(saved.ok, saved.text);
    assert.deepEqual(sent.imports[0].questions[0].tags_jsonb, ["May/June", "2025", "Paper 2", "0610/22", "openendedquestion", "image", "imagebasedquestion"]);
    assert.equal(sent.imports[0].questions[0].image_url, `${STORAGE}/public/question-images/u1/graph.png`);
});

test("a fix to a paper question keeps its parts and marks, and a mark scheme that adds up", async () => {
    const { ctx, stored } = fakeContext();
    const client = await connect(ctx);
    const { job, pdf } = await paperJob(client);
    await call(client, "record_inventory", { job_code: job, questions: THEORY_INVENTORY, total_marks: 9 });
    const saved = await call(client, "save_question_trees", { course: COURSE, paper: THEORY, job_code: job, questions: [withPdf(adaptedQ1(), pdf)] });
    const id = /\[(b{8}-[^\]]+)\]/.exec(saved.text)[1];
    const tree = structuredClone(stored.get(id));
    tree.parts[1].parts.pop();
    const lost = await call(client, "fix_question", { question: id, if_updated_at: "2026-12-20T00:00:00Z", tree });
    assert.equal(lost.ok, false);
    assert.match(lost.text, /the paper has \(a\) \[1\], \(b\)\(i\) \[1\], \(b\)\(ii\) \[2\]/);
    const official = structuredClone(stored.get(id));
    official.parts[0].rubric.rubric_source = "uploaded";
    assert.match((await call(client, "fix_question", { question: id, if_updated_at: "2026-12-20T00:00:00Z", tree: official })).text, /rubric_source "uploaded".*adapted/);
    // A part's new mark scheme must add up to the part's marks, in any question.
    const node = stored.get(id);
    node.parts[1].parts[1].id = "pppp-2";
    const short = await call(client, "fix_question", { question: id, if_updated_at: "2026-12-20T00:00:00Z", parts: [{ id: "pppp-2", marking_scheme: [{ description: "one point", marks: 1 }] }] });
    assert.equal(short.ok, false);
    assert.match(short.text, /part ii: the mark scheme gives 1 mark; the part is worth 2/);
});

test("paper trees accept a validated JSON fallback and reject conflicting input", async () => {
    const { ctx, sent } = fakeContext();
    const client = await connect(ctx);
    const { job, pdf } = await paperJob(client);
    assert.ok((await call(client, "record_inventory", { job_code: job, questions: THEORY_INVENTORY, total_marks: 9 })).ok);
    const payload = { paper: THEORY, questions: [withPdf(adaptedQ1(), pdf)] };
    const bad = await call(client, "save_question_trees", { course: COURSE, job_code: job, ...payload, payload_json: JSON.stringify(payload) });
    assert.equal(bad.ok, false);
    const saved = await call(client, "save_question_trees", { course: COURSE, job_code: job, payload_json: JSON.stringify(payload) });
    assert.ok(saved.ok, saved.text);
    assert.equal(sent.trees.length, 1);
});
