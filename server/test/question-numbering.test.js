// Exam-question PDFs restart their numbering in every section and print numbered lists inside questions.
// References and picture counts must follow the questions, not the printed numbers. Runs offline.
import assert from "node:assert/strict";
import { test } from "node:test";
import { referenceAssociation, countPictureQuestions } from "../dist/questions/sources.js";

const OPTIONS = ["A 1 and 2 only", "B 2 and 3 only", "C 1 and 3 only", "D 1, 2 and 3"];
const LIST_PAGE = [
    "2 The following lists some features of a mammalian transport system in the body.",
    "1. The separation of the two circuits",
    "2. The structure of the veins",
    "3. The valves found inside the heart of every mammal",
    ...OPTIONS,
    "3 The following describes several properties of blood vessels in humans.",
    "Which statement is correct?",
    ...OPTIONS,
].join("\n");

test("a numbered list inside a question does not hide the real questions with the same numbers", () => {
    assert.equal(referenceAssociation(LIST_PAGE, "2", "lists some features of a mammalian transport system"), true);
    assert.equal(referenceAssociation(LIST_PAGE, "3", "describes several properties of blood vessels in humans"), true);
    const first = ["Easy Questions", "1 Arteries will resist any changes of shape caused by pressure.",
        "1 Thick layer of muscle", "2 Thick elastic layer", "3 Smooth endothelium", ...OPTIONS].join("\n");
    assert.equal(referenceAssociation(first, "1", "Arteries will resist any changes of shape"), true);
});

test("text after a list still belongs to the question that holds the list", () => {
    const page = ["9 The following statements compare the four fluids.", "1 W lacks large proteins", "2 X is at a lower pressure",
        "Which of the statements above are correct for this diagram?", ...OPTIONS, "10 Which row describes the capillaries in the lungs?"].join("\n");
    assert.equal(referenceAssociation(page, "9", "Which of the statements above are correct for this diagram"), true);
    assert.equal(referenceAssociation(page, "10", "Which of the statements above are correct for this diagram"), false);
});

test("a quote from another question or from its list is still refused", () => {
    assert.equal(referenceAssociation(LIST_PAGE, "3", "lists some features of a mammalian transport system"), false);
    assert.equal(referenceAssociation(LIST_PAGE, "3", "The valves found inside the heart of every mammal"), false);
    assert.equal(referenceAssociation(LIST_PAGE, "2", "describes several properties of blood vessels in humans"), false);
});

test("two real questions with the same number on one page stay unverified", () => {
    const page = ["1 Describe how water enters the root hair cells of plants. [2]", "2 State one use of glucose in plants. [1]",
        "Medium Questions", "1 Explain how water moves up the xylem of tall trees. [3]", "2 Name the tissue. [1]"].join("\n");
    assert.equal(referenceAssociation(page, "1", "Explain how water moves up the xylem of tall"), false);
});

const text = (pages) => new Map(pages.map((lines, i) => [i + 1, lines.join("\n")]));

test("picture questions are counted per question when each section restarts at 1", () => {
    const pages = text([
        ["Easy Questions", "1 Study the image below.", "2 State a use."],
        ["Medium Questions", "1 Study the graph below."],
        ["Hard Questions", "1 Study the micrograph below."],
    ]);
    const found = countPictureQuestions([1, 2, 3].map((page) => ({ page, questions: [1] })), pages);
    assert.deepEqual(found, [{ page: 1, question: 1 }, { page: 2, question: 1 }, { page: 3, question: 1 }]);
});

test("a question that runs over several pages is counted once, even beside a numbered list", () => {
    const pages = text([
        ["3 Study Figure 1, which shows a leaf."],
        ["1 Fatty acids", "2 Proteins", "3 Carbon dioxide", ...OPTIONS],
        ["Figure 2 shows the same leaf later."],
    ]);
    const listed = [1, 2, 3].map((page) => ({ page, questions: [3, 3] }));
    assert.deepEqual(countPictureQuestions(listed, pages), [{ page: 1, question: 3 }]);
});

test("on scanned pages a number that comes back after a gap is a new question", () => {
    const listed = [{ page: 1, questions: [1] }, { page: 2, questions: [1] }, { page: 3, questions: [] }, { page: 4, questions: [1] }];
    assert.equal(countPictureQuestions(listed, text([[], [], [], []])).length, 2);
});
