import { comparable, pageText } from "./sources.js";
import { explanationProblems, mathsProblems, questionExplanation } from "./quality.js";

export const DIAGNOSTIC_COUNT = 20;
export const DIAGNOSTIC_MINUTES = 30;
export const diagnosticPlan = () => ({ count: 20, easy: 0, medium: 8, hard: 12, images: 0, tables: 0, references: 0, exam_images: 0, reason: null });
export const diagnosticNumber = (key) => /^q([1-9]|1\d|20)$/.exec(String(key))?.[1] * 1 || null;
export const diagnosticDifficulty = (n) => n <= 8 ? "medium" : "hard";

/** Validate decoded strings. JSON escape sequences used to encode real newlines are fine. */
export function diagnosticProblems(row, key) {
    const out = [];
    const n = diagnosticNumber(key);
    if (!n) return [`${key}: diagnostic keys must be q1 through q20.`];
    if ((row.question_type ?? row.type) !== "multiple_choice") out.push(`${key}: use a single-answer MCQ.`);
    if (row.difficulty !== diagnosticDifficulty(n)) out.push(`${key}: difficulty must be ${diagnosticDifficulty(n)}.`);
    if (!String(row.title ?? "").trim() || !String(row.content ?? "").trim())
        out.push(`${key}: title and question text must be nonempty.`);
    const options = Array.isArray(row.answer_options) ? row.answer_options.map((o) => String(o?.text ?? "")) : [];
    if (options.length !== 4 || options.some((s) => !s.trim()) || new Set(options.map((s) => s.trim().toLowerCase())).size !== 4)
        out.push(`${key}: give four distinct, nonempty options.`);
    const answers = row.correct_answers ?? [];
    const correct = answers[0];
    if (answers.length !== 1 || !Number.isInteger(correct) || correct < 0 || correct > 3)
        out.push(`${key}: give exactly one valid correct answer.`);
    const explanation = questionExplanation(row);
    const texts = [row.title ?? "", row.content ?? "", ...options, explanation];
    for (const s of texts) {
        // Maths goes in $...$, checked by the same rule as every other question; the rest is plain text.
        const prose = String(s).replace(/\$[^$\n]*\$/g, " ");
        if (typeof s !== "string" || /`|\uFFFD|\u0000|[\uD800-\uDFFF]|!\[[^\]]*\]\(|\|\s*:?-{3,}/u.test(s) || /<\/?[a-z][^>]*>/i.test(prose))
            out.push(`${key}: use readable text without HTML, code marks, broken characters, images or tables.`);
    }
    out.push(...mathsProblems(row.title, `${key} title`), ...mathsProblems(row.content, `${key} content`),
        ...options.flatMap((o, i) => mathsProblems(o, `${key} option ${String.fromCharCode(65 + i)}`)),
        ...mathsProblems(explanation, `${key} explanation`));
    if (row.image_url || row.images?.length || row.passage_key || row.paragraph_id ||
        texts.some((s) => /\b(?:figure|diagram|graph|chart|table|map)\s+(?:above|below|shown|[0-9])\b/i.test(String(s))))
        out.push(`${key}: diagnostic questions must be self-contained text without images or passages.`);
    if (options.some((s) => /\b(?:all|none) of the above\b/i.test(s)))
        out.push(`${key}: do not use all or none of the above.`);
    const lines = explanation.trim().split(/\r?\n/);
    out.push(...explanationProblems({ ...row, explanation, question_type: "multiple_choice" }, key));
    const steps = lines.filter((l) => /^\s*Step\s+\d+\s*:/i.test(l));
    if (steps.length < (n <= 8 ? 2 : 3) || steps.some((s, i) => !new RegExp(`^\\s*Step\\s+${i + 1}\\s*:\\s*\\S`, "i").test(s)))
        out.push(`${key}: number the explanation steps in sequence on separate lines, with content.`);
    if (/\S[ \t]+Step\s+\d+\s*:/i.test(explanation))
        out.push(`${key}: start each step on its own line.`);
    if (!lines[0]?.trim() || /^\s*Step\s+\d+\s*:/i.test(lines[0]))
        out.push(`${key}: begin the explanation with a concept paragraph.`);
    const body = lines.slice(0, -1).join("\n");
    if (/\b(?:option|answer|choice)\s+(?:is\s+)?[A-D]\b|\b[A-D]\s+is\s+(?:the\s+)?(?:correct|right)\b|\b(?:first|second|third|fourth)\s+(?:option|answer|choice)\b|why (?:the )?other options|\\n(?![a-z])/i.test(body))
        out.push(`${key}: remove option-position references, wrong-option sections and literal newline escapes.`);
    return [...new Set(out)];
}

/** Check the plan against the actual stored questions in their intended order. */
export function diagnosticSetProblems(trees) {
    const problems = [];
    if (trees.length !== 20 || new Set(trees.map((t) => t.id)).size !== 20) problems.push("Exactly 20 unique questions are required.");
    const counts = [0, 0, 0, 0];
    let previous = -1;
    for (const [i, tree] of trees.entries()) {
        const row = { ...tree, question_type: tree.type ?? tree.question_type };
        problems.push(...diagnosticProblems(row, `q${i + 1}`));
        const answer = row.correct_answers?.[0];
        if (Number.isInteger(answer) && answer >= 0 && answer < 4) counts[answer]++;
        if (answer === previous) problems.push(`q${i + 1}: consecutive correct answer positions must differ.`);
        previous = answer;
    }
    if (counts.some((n) => n !== 5)) problems.push("Each answer position must be correct exactly five times.");
    return problems;
}

/** Check that cited syllabus text exists on a page. This cannot verify its academic interpretation. */
export async function diagnosticEvidence(stateDir, syllabusPdf, evidence, findSource) {
    if (!syllabusPdf || !evidence) return false;
    const source = await findSource(stateDir, syllabusPdf);
    if (!source?.pages.includes(evidence.page)) return false;
    const quote = comparable(evidence.quote);
    if (quote.split(" ").filter(Boolean).length < 4) return false;
    try { return ` ${comparable(await pageText(syllabusPdf, evidence.page))} `.includes(` ${quote} `); }
    catch { return false; }
}
