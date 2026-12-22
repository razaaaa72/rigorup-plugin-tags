// A teaching explanation in the Quality Standards template, for test questions. Not a test file itself.

/**
 * An explanation with every heading in order, each step on its own line, enough words and the exact last line
 * ("Therefore, The correct answer is B.").
 * options: the option texts in A, B, C, D order; correct: the positions of the correct options (from 0).
 * marker: extra text put in the Concept paragraph, e.g. to check that the review hides the explanation.
 */
export function explained(options, correct = [0], marker = "") {
    const letters = correct.map((i) => String.fromCharCode(65 + i));
    const last = correct.length === 1
        ? `Therefore, The correct answer is ${letters[0]}.`
        : `Therefore, The correct answers are ${letters.slice(0, -1).join(", ")} and ${letters.at(-1)}.`;
    return [
        "Concept:",
        `${marker ? `${marker} ` : ""}This question tests one basic idea of the topic, explained from the very beginning so that a student who has never met it can follow every part of the reasoning.`,
        "",
        "Key terms:",
        "Each technical word in the question is defined here in simple language before it is used in the working below.",
        "",
        "How to approach:",
        "Read the question slowly, note exactly what it describes, and decide which idea from the topic applies to it.",
        "",
        "Given:",
        "The question describes the situation in its stem and lists four possible answers.",
        "",
        "To find:",
        "Which option matches the idea that the question is testing.",
        "",
        "Step 1: Recall the definition of the idea, because the correct option must agree with that definition.",
        "Step 2: Compare each option with the definition and keep the one that agrees with it completely.",
        "",
        last,
    ].join("\n");
}

/** The row with a template explanation for its answer key, unless it is not multiple choice or already has one. */
export function withExplanation(row, marker = "") {
    if (row.explanation !== undefined || !["multiple_choice", "multi_select"].includes(row.question_type))
        return row;
    return { ...row, explanation: explained(row.answer_options.map((o) => o.text), row.correct_answers ?? [0], marker) };
}
