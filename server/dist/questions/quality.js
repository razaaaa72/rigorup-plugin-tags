import { hasMarkdownTable } from "./tags.js";
/**
 * The Question Bank Quality Standards checks made in code before a save (save_questions, save_question_trees).
 * Each returns problem lines; the save tools refuse the whole call, with every line, before anything is sent.
 *
 * - explanationProblems: every multiple-choice explanation follows the teaching template (headings in order of
 *   need, at least MIN_EXPLANATION_WORDS words, no wrong-options section) and its last line gives the answer key.
 * - mathsProblems: KaTeX markers that cannot render (an unclosed \( \[ $$, maths marked twice, \begin{tabular},
 *   the replacement character). A single $ is left alone: money is written with it.
 * - duplicateProblems: new questions that repeat another of the same save exactly, or with only its numbers changed.
 * - referenceCheck: at least REFERENCE_SHARE of a save of REFERENCE_MIN_SAVE or more new questions name the
 *   reference question they mirror. Smaller saves (re-sending refused questions) are only counted.
 * - distributionLine: the counts the reviewer checks against the plan (difficulty, picture, table, reference).
 * - mappingProblems: module_id and micro_module_id agree with the sub-module's place in the course tree.
 */
export const EXPLANATION_HEADINGS = ["Concept:", "Key terms:", "How to approach:", "Given:", "To find:", "Step 1:"];
export const MIN_EXPLANATION_WORDS = 60;
export const REFERENCE_SHARE = 0.6;
export const REFERENCE_MIN_SAVE = 10;
const MCQ_TYPES = new Set(["multiple_choice", "multi_select"]);
const letter = (position) => String.fromCharCode(65 + position);
/** A line without Markdown emphasis or list marks around it, e.g. "**Concept:** ..." -> "Concept: ...". */
const plainLine = (line) => line.replace(/[*_`]/g, "").replace(/^[\s#>-]+/, "").trim();
/** Option text as compared with the last line: no Markdown emphasis, spaces collapsed, no closing full stop, any case. */
const plainText = (value) => String(value ?? "").replace(/[*_`]/g, "").replace(/\s+/g, " ").trim().replace(/\.$/, "").trim().toLowerCase();
const hasHeading = (lines, heading) => lines.some((line) => line.toLowerCase().startsWith(heading.toLowerCase()));
/** The problems of one multiple-choice row's explanation; [] for other question types. */
export function explanationProblems(row, who) {
    if (!MCQ_TYPES.has(row.question_type))
        return [];
    const explanation = typeof row.explanation === "string" ? row.explanation.trim() : "";
    if (!explanation)
        return [`${who}: the explanation is missing. Every multiple-choice question needs one in the format under "Explanations".`];
    const lines = explanation.split(/\r?\n/).map(plainLine).filter(Boolean);
    const out = [];
    if (/why (the )?other options/i.test(explanation) || lines.some((line) => /^option [a-z]\b.*\b(is|are) (incorrect|wrong)\b/i.test(line)))
        out.push(`${who}: the explanation discusses the wrong options; remove that section (the standard has no "Why other options are incorrect").`);
    const missing = EXPLANATION_HEADINGS.filter((h) => !hasHeading(lines, h));
    if (missing.length)
        out.push(`${who}: the explanation misses ${missing.join(", ")} (each heading starts its own line).`);
    const words = explanation.split(/\s+/).filter(Boolean).length;
    if (words < MIN_EXPLANATION_WORDS)
        out.push(`${who}: the explanation has ${words} words; it needs at least ${MIN_EXPLANATION_WORDS}, teaching the idea to a student who knows nothing about the topic.`);
    out.push(...lastLineProblems(row, lines.at(-1) ?? "", who));
    return out;
}
/** The last line must give the answer key: "Therefore, the correct answer is B. <text>" or "... answers are A and C." */
function lastLineProblems(row, last, who) {
    const options = Array.isArray(row.answer_options) ? row.answer_options.map((o) => String(o?.text ?? "")) : [];
    const key = Array.isArray(row.correct_answers) ? [...new Set(row.correct_answers)].filter((i) => Number.isInteger(i) && i >= 0 && i < options.length).sort((a, b) => a - b) : [];
    if (!key.length)
        return []; // no usable answer key: the backend refuses the row and says why
    if (row.question_type === "multiple_choice") {
        const want = `Therefore, the correct answer is ${letter(key[0])}. ${options[key[0]]}`;
        const m = /^therefore,? the correct answer is\s+(?:option\s+)?([A-Z])\b[.:)]?\s*(.*)$/i.exec(last);
        if (!m)
            return [`${who}: the explanation's last line must be "${want}".`];
        const given = m[1].toUpperCase();
        if (given !== letter(key[0]))
            return [`${who}: the explanation's last line gives ${given}; the answer key is ${letter(key[0])}. ${options[key[0]]}`];
        if (plainText(m[2]) !== plainText(options[key[0]]))
            return [`${who}: the explanation's last line gives the text "${m[2].trim()}"; option ${letter(key[0])} is "${options[key[0]]}".`];
        return [];
    }
    const m = /^therefore,? the correct answers are\s+(?:options\s+)?(.+)$/i.exec(last);
    const keyLetters = key.map(letter);
    if (!m)
        return [`${who}: the explanation's last line must be "Therefore, the correct answers are ${keyLetters.slice(0, -1).join(", ")} and ${keyLetters.at(-1)}."`];
    const given = [...new Set([...m[1].matchAll(/\b([A-Z])\b/g)].map((x) => x[1]))].sort();
    if (given.join() !== keyLetters.join())
        return [`${who}: the explanation's last line gives ${given.join(", ") || "no letters"}; the answer key is ${keyLetters.join(", ")}.`];
    return [];
}
/** The problems of one text's maths markers, e.g. "q3 content: a \( is not closed". */
export function mathsProblems(text, where) {
    if (typeof text !== "string" || !text)
        return [];
    const out = [];
    if (text.includes("\uFFFD"))
        out.push(`${where}: a broken character (\uFFFD); write the character itself.`);
    if (/\\begin\{tabular\}/.test(text))
        out.push(`${where}: \\begin{tabular} does not render; use a Markdown table or \\begin{array}.`);
    if (/\$\\[([]|\\[)\]]\$/.test(text))
        out.push(`${where}: maths is marked twice (e.g. $\\(x\\)$); use one kind of marker per expression.`);
    // One pass over the markers: \\ is a LaTeX line break, not a marker; other \x pairs are commands.
    let open = null;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === "\\") {
            const n = text[i + 1];
            if (n === "(" || n === "[") {
                if (open) {
                    out.push(`${where}: a \\${n} opens inside ${open}, which is not closed first.`);
                    return out;
                }
                open = `\\${n}`;
            }
            else if (n === ")" || n === "]") {
                const want = n === ")" ? "\\(" : "\\[";
                if (open !== want) {
                    out.push(`${where}: a \\${n} has no matching ${want} before it.`);
                    return out;
                }
                open = null;
            }
            i++;
            continue;
        }
        if (c === "$" && text[i + 1] === "$") {
            if (open === "$$")
                open = null;
            else if (!open)
                open = "$$";
            i++;
        }
    }
    if (open)
        out.push(`${where}: a ${open} is not closed.`);
    return out;
}
/** Maths problems of a row's content, options and explanation. */
export function rowMathsProblems(row, who) {
    const options = Array.isArray(row.answer_options) ? row.answer_options : [];
    return [
        ...mathsProblems(row.content, `${who} content`),
        ...options.flatMap((o, i) => mathsProblems(o?.text, `${who} option ${letter(i)}`)),
        ...mathsProblems(row.explanation, `${who} explanation`),
    ];
}
/** Maths problems of every text of a question tree. */
export function treeMathsProblems(node, where) {
    if (!node || typeof node !== "object")
        return [];
    const label = typeof node.part_label === "string" && node.part_label.trim() ? `${where} part ${node.part_label.trim()}` : where;
    const options = Array.isArray(node.answer_options) ? node.answer_options : [];
    return [
        ...mathsProblems(node.content, `${label} content`),
        ...options.flatMap((o, i) => mathsProblems(o?.text, `${label} option ${letter(i)}`)),
        ...mathsProblems(node.explanation, `${label} explanation`),
        ...(Array.isArray(node.parts) ? node.parts.flatMap((p) => treeMathsProblems(p, label)) : []),
    ];
}
const normalised = (row) => [row.content, ...(Array.isArray(row.answer_options) ? row.answer_options.map((o) => o?.text) : [])]
    .map((t) => String(t ?? "").toLowerCase().replace(/[*_`]/g, "").replace(/[^\p{L}\p{N}.,%\s]/gu, " ").replace(/\s+/g, " ").trim())
    .join(" | ");
/** Numbers that stand on their own ("5.2", "1,000", "25%"); a number inside a word ("q1", "H2O") is kept. */
const withoutNumbers = (text) => text.replace(/(?<![\p{L}\p{N}])\d+(?:[.,]\d+)*(?![\p{L}\p{N}])/gu, "#");
/** New questions of one save that repeat an earlier one exactly, or with only its numbers changed. */
export function duplicateProblems(rows, keyOf) {
    const exact = new Map();
    const loose = new Map();
    const out = [];
    rows.forEach((row, i) => {
        const who = keyOf(row, i);
        const text = normalised(row);
        const masked = withoutNumbers(text);
        if (exact.has(text))
            out.push(`${who}: the same question as ${exact.get(text)}; write a question on another concept or variation.`);
        else if (loose.has(masked))
            out.push(`${who}: the same question as ${loose.get(masked)} with only the numbers changed; test another concept or variation.`);
        if (!exact.has(text))
            exact.set(text, who);
        if (!loose.has(masked))
            loose.set(masked, who);
    });
    return out;
}
const hasReference = (row) => typeof row.reference === "string" && row.reference.trim() !== "" && !/^(none|new|n\/a|-)$/i.test(row.reference.trim());
const percent = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);
/** The 60% rule for a save of new questions: {aligned, total, problem}. problem is null when the save may go ahead. */
export function referenceCheck(rows) {
    const total = rows.length;
    const aligned = rows.filter(hasReference).length;
    const need = Math.ceil(total * REFERENCE_SHARE);
    const problem = total >= REFERENCE_MIN_SAVE && aligned < need
        ? `Nothing saved. Only ${aligned} of the ${total} new questions (${percent(aligned, total)}%) give reference, the reference question each one closely mirrors; the standard is at least 60% (${need} of ${total}). Write more questions that mirror a question of the exam questions PDF, the textbook's end-of-chapter exercises or the notes' worked examples (same concept, structure, difficulty and approach, new values and wording), give each its reference, and send the save again.`
        : null;
    return { aligned, total, problem };
}
/** "Distribution of the 50 new questions: 14 easy, 16 medium, 20 hard; 3 picture; 3 table; 31 reference-aligned (62%)." */
export function distributionLine(rows) {
    const count = (test) => rows.filter(test).length;
    const aligned = count(hasReference);
    return `Distribution of the ${rows.length} new questions: ${count((r) => r.difficulty === "easy")} easy, ${count((r) => r.difficulty === "medium")} medium, ${count((r) => r.difficulty === "hard")} hard; ${count((r) => typeof r.image_url === "string" && r.image_url.trim())} picture; ${count((r) => hasMarkdownTable(String(r.content ?? "")))} table; ${aligned} reference-aligned (${percent(aligned, rows.length)}%). Check it against the plan (50 questions: 3 picture, 3 table, at least 60% reference-aligned, unless the reviewer asked for other numbers).`;
}
/** Which module each sub-module is under, and which sub-module each micro-module is under, from get_course_tree. */
export function courseMap(courseTree) {
    const modules = new Set();
    const subParent = new Map();
    const microParent = new Map();
    for (const m of courseTree?.modules ?? []) {
        modules.add(String(m.id).toLowerCase());
        for (const s of m.sub_modules ?? []) {
            subParent.set(String(s.id).toLowerCase(), String(m.id).toLowerCase());
            for (const t of s.micro_modules ?? [])
                microParent.set(String(t.id).toLowerCase(), String(s.id).toLowerCase());
        }
    }
    return { modules, subParent, microParent };
}
const idOf = (value) => (typeof value === "string" && value.trim() ? value.trim().toLowerCase() : null);
/** The module ids one question (or part) sets itself must agree with each other and with the course tree. */
export function mappingProblems(map, node, who) {
    const mod = idOf(node.module_id);
    const sub = idOf(node.sub_module_id);
    const micro = idOf(node.micro_module_id);
    const out = [];
    if (mod && !map.modules.has(mod))
        out.push(`${who}: module_id is not a module of this course (check get_course_tree).`);
    if (sub && !map.subParent.has(sub))
        out.push(`${who}: sub_module_id is not a sub-module of this course (check get_course_tree).`);
    if (micro && !map.microParent.has(micro))
        out.push(`${who}: micro_module_id is not a micro-module of this course (check get_course_tree).`);
    if (out.length)
        return out;
    if (mod && sub && map.subParent.get(sub) !== mod)
        out.push(`${who}: module_id is not the module of its sub-module (check get_course_tree).`);
    if (micro && sub && map.microParent.get(micro) !== sub)
        out.push(`${who}: micro_module_id is not under its sub-module (check get_course_tree).`);
    else if (micro && mod && !sub && map.subParent.get(map.microParent.get(micro)) !== mod)
        out.push(`${who}: micro_module_id is not under its module (check get_course_tree).`);
    return out;
}
/** mappingProblems for a question tree and every part that sets its own ids. */
export function treeMappingProblems(map, node, where) {
    if (!node || typeof node !== "object")
        return [];
    const label = typeof node.part_label === "string" && node.part_label.trim() ? `${where} part ${node.part_label.trim()}` : where;
    return [...mappingProblems(map, node, label), ...(Array.isArray(node.parts) ? node.parts.flatMap((p) => treeMappingProblems(map, p, label)) : [])];
}
