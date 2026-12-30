import { hasMarkdownTable } from "./tags.js";
import katex from "../vendor/katex.cjs";
import frontendKatex from "../vendor/katex-frontend.cjs";
/**
 * The Question Bank Quality Standards checks made in code before a save (save_questions, save_question_trees,
 * fix_question). Each returns problem lines; the tools refuse the whole call, with every line, before anything is sent.
 *
 * - explanationProblems: every multiple-choice explanation follows the teaching template: the headings in order and
 *   none empty, the steps numbered in order on their own lines, at least MIN_EXPLANATION_WORDS words, no wrong-options
 *   discussion, working that never names another letter as the answer, and the exact last line
 *   "Therefore, The correct answer is B." (multi-select: "Therefore, The correct answers are A and C.").
 * - literalNewlineProblems: a typed backslash-n where a line break was meant (LaTeX \nu, \neq, \nabla… are kept).
 * - mathsProblems: KaTeX markers that cannot render (an unclosed \( \[ $$ or $, maths marked twice,
 *   \begin{tabular}, the replacement character). Money ($5, \$5) is left alone, as the Teacher dashboard reads it.
 * - duplicateProblems: new questions that repeat another of the same save or job exactly, with only the numbers
 *   changed (same syllabus point and difficulty), or reworded only slightly.
 * - distributionLine: the counts of one save (difficulty, picture, table, verified reference).
 * - mappingProblems / treeMappingProblems: module ids agree with the course tree, parts as they inherit them.
 */
export const EXPLANATION_HEADINGS = ["Concept:", "Key terms:", "How to approach:", "Given:", "To find:", "Step 1:"];
export const MIN_EXPLANATION_WORDS = 60;
export const REFERENCE_SHARE = 0.6;
const MCQ_TYPES = new Set(["multiple_choice", "multi_select"]);
const letter = (position) => String.fromCharCode(65 + position);
/** Pictures and tables in a job of n questions: 3 in the standard 50, else about 6% (at least 1). */
export function featureCount(n) {
    return n === 50 ? 3 : Math.max(1, Math.round(n * 0.06));
}
/** A line without Markdown emphasis or list marks around it, e.g. "**Concept:** ..." -> "Concept: ...". */
const plainLine = (line) => line.replace(/[*_`]/g, "").replace(/^[\s#>-]+/, "").trim();
const HEADINGS = [
    { name: "Concept:", re: /^concept\s*:/i },
    { name: "Key terms:", re: /^key terms(?: and (?:formulas|formulae))?\s*:/i },
    { name: "How to approach:", re: /^how to approach\s*:/i },
    { name: "Given:", re: /^given\s*:/i },
    { name: "To find:", re: /^to find\s*:/i },
];
const STEP = /^step\s+(\d+)\s*:/i;
/** Sections other templates have and this one does not. */
const EXTRA_SECTION = /^(summary|conclusion|final answer|common (?:mistakes?|errors?|misconceptions?)|exam(?:iner'?s?)? tips?|tips?|distractor analysis|distractors?|(?:about |on )?(?:the )?other options|incorrect options|why [^:]{3,60})\s*:\s*/i;
const FILLER = /^(n\/?a|none|nil|nothing|not applicable|-+|\.+|…|tbd|todo|see above|as above)\.?$/i;
const ORDER_HINT = "Concept:, Key terms:, How to approach:, Given:, To find:, then Step 1:, Step 2: …";
/** Rigorup stores a question's explanation in rubric.model_answer on loaded trees. */
export function questionExplanation(node) {
    const direct = typeof node?.explanation === "string" ? node.explanation : "";
    if (direct.trim())
        return direct;
    const modelAnswer = node?.rubric?.model_answer;
    return typeof modelAnswer === "string" ? modelAnswer : direct;
}
/** The explanation split into its headed sections, in the order written. */
function sections(lines) {
    const out = [];
    for (const line of lines) {
        const heading = HEADINGS.find((h) => h.re.test(line));
        const step = STEP.exec(line);
        if (heading)
            out.push({ name: heading.name, step: null, text: line.replace(heading.re, "").trim() });
        else if (step)
            out.push({ name: `Step ${Number(step[1])}:`, step: Number(step[1]), text: line.replace(STEP, "").trim() });
        else if (out.length)
            out.at(-1).text += ` ${line}`;
        else
            out.push({ name: null, step: null, text: line });
    }
    return out;
}
/**
 * A calculated answer the working never reaches: the correct option is a number the steps do not contain. Said as a
 * point to check, not refused: the number may be written another way.
 */
export function reasoningFlags(row, who) {
    if (!MCQ_TYPES.has(row.question_type ?? row.type)) return [];
    const steps = sections(questionExplanation(row).split(/\r?\n/).map(plainLine).filter((l) => l && !/^therefore\b/i.test(l))).filter((p) => p.step !== null);
    const said = steps.map((s) => s.text).join(" ").replace(/[\s,{}\\$]/g, "");
    const out = [];
    const plain = steps.map((s) => clean(s.text));
    if (plain.some((t, i) => t && plain.indexOf(t) !== i)) out.push(`${who}: two steps say the same; each step must move the reasoning on.`);
    if (steps.length && steps.every((s) => s.text.split(/\s+/).filter(Boolean).length < 5)) out.push(`${who}: no step explains anything; say what is done in each one and why.`);
    if (row.difficulty === "hard" && steps.length === 1) out.push(`${who}: a hard question is explained in a single step; show the stages of the reasoning.`);
    for (const i of [...new Set(row.correct_answers ?? [])]) {
        const number = /^\s*\$?\s*(-?\d[\d,]*(?:\.\d+)?)/.exec(String(row.answer_options?.[i]?.text ?? ""))?.[1]?.replace(/,/g, "");
        if (number && !said.includes(number)) out.push(`${who}: the steps never reach the correct option's value (${number}); show how it is obtained.`);
    }
    return out;
}
/** Letters the working names as the answer, e.g. "so the answer is C" or "option C is correct". */
function namedAnswers(text) {
    const found = [];
    for (const re of [/\b[Aa]nswer\s+(?:is|=|would be|must be)\s+(?:[Oo]ption\s+)?\(?([A-H])\)?(?=[\s.,;:!)]|$)/g, /\b[Oo]ption\s+([A-H])\s+(?:is|must be)\s+(?:the\s+)?(?:correct|right|answer)\b/g])
        for (const m of text.matchAll(re))
            found.push(m[1]);
    return found;
}
const WRONG_OPTION = /(?:^|[\s(])(?:[Oo]ption\s+)?([A-H])\)?\s+(?:is|are)\s+(?:incorrect|wrong|not (?:correct|right|the answer))\b/;
/** The problems of one multiple-choice row's explanation; [] for other question types. */
export function explanationProblems(row, who) {
    if (!MCQ_TYPES.has(row.question_type))
        return [];
    const explanation = questionExplanation(row).trim();
    if (!explanation)
        return [`${who}: the explanation is missing. Every multiple-choice question needs one in the format under "Explanations".`];
    const raw = explanation.split(/\r?\n/);
    const lines = raw.map(plainLine).filter(Boolean);
    const last = lines.at(-1) ?? "";
    const rawLast = raw.at(-1)?.trim() ?? "";
    const body = /^therefore\b/i.test(last) ? lines.slice(0, -1) : lines;
    const out = [];
    let sawSection = false;
    for (let i = 0; i < raw.length; i++) {
        const line = plainLine(raw[i]);
        const heading = HEADINGS.find((h) => h.re.test(line));
        const step = STEP.exec(line);
        const isFinal = /^therefore,?\s+the correct answers? (?:is|are)\b/i.test(line);
        if (heading) {
            if (line.replace(heading.re, "").trim())
                out.push(`${who}: put ${heading.name} on its own line, then start its content on the next line.`);
            if (sawSection && raw[i - 1]?.trim() !== "")
                out.push(`${who}: separate ${heading.name} from the previous section with a blank line.`);
            sawSection = true;
        }
        else if ((step?.[1] === "1" || isFinal) && raw[i - 1]?.trim() !== "") {
            out.push(`${who}: separate ${isFinal ? "the final answer" : "Step 1:"} from the previous section with a blank line.`);
        }
    }
    if (/why (the )?other options/i.test(explanation) || body.some((line) => /^option [a-z]\b.*\b(is|are) (incorrect|wrong)\b/i.test(line) || WRONG_OPTION.test(line)))
        out.push(`${who}: the explanation discusses the wrong options; remove that (the standard has no "Why other options are incorrect").`);
    let inTerms = false;
    for (const line of lines) {
        const heading = HEADINGS.find((h) => h.re.test(line));
        if (heading || STEP.test(line)) inTerms = heading?.name === "Key terms:";
        const extra = EXTRA_SECTION.exec(line);
        // A term being defined, or a sentence with a colon, is not a section.
        if (extra && (!inTerms || !line.slice(extra[0].length).trim()) && (!/^why /i.test(line) || !line.slice(extra[0].length).trim()))
            out.push(`${who}: the explanation has a section the template does not have ("${extra[1].trim()}"); move what is needed into the template's sections and remove it.`);
    }
    const parts = sections(body);
    const missing = [...HEADINGS.map((h) => h.name), "Step 1:"].filter((name) => !parts.some((p) => p.name === name));
    if (missing.length)
        out.push(`${who}: the explanation misses ${missing.join(", ")} (each heading starts its own line).`);
    // The headings in order, and the steps after "To find:".
    const firstAt = (name) => parts.findIndex((p) => p.name === name);
    const order = [...HEADINGS.map((h) => firstAt(h.name)), parts.findIndex((p) => p.step !== null)].filter((i) => i >= 0);
    if (order.some((at, i) => i > 0 && at < order[i - 1]))
        out.push(`${who}: the explanation's headings are out of order; use ${ORDER_HINT}`);
    for (const p of parts.filter((x) => x.name)) {
        const words = p.text.split(/\s+/).filter(Boolean);
        if (words.length < 2 || FILLER.test(p.text.trim()))
            out.push(`${who}: ${p.name} is empty; write what it asks for (no filler such as "N/A").`);
    }
    // Steps numbered 1, 2, 3 … each on its own line; the last line on its own too.
    let previous = 0;
    for (const p of parts.filter((x) => x.step !== null)) {
        if (p.step !== previous + 1) {
            out.push(`${who}: Step ${p.step}: comes after Step ${previous}; number the steps 1, 2, 3 … in order.`);
            break;
        }
        previous = p.step;
    }
    for (const line of raw) {
        const inside = [...line.matchAll(/\S\s*\b(step\s+(\d+)\s*:)/gi)];
        if (inside.length)
            out.push(`${who}: Step ${inside[0][2]}: is in the middle of a line; start each step on its own line (a real line break, never a typed \\n).`);
        if (/\S\s*\btherefore,?\s+the correct answers? (?:is|are)\b/i.test(line.replace(/^[\s*_#>-]+/, "")))
            out.push(`${who}: the final answer is in the middle of a line; put "Therefore, The correct answer is …" on a line of its own at the end.`);
    }
    // The working must lead to the key: no step names another letter as the answer.
    const options = Array.isArray(row.answer_options) ? row.answer_options : [];
    const key = Array.isArray(row.correct_answers) ? [...new Set(row.correct_answers)].filter((i) => Number.isInteger(i) && i >= 0 && i < options.length).sort((a, b) => a - b) : [];
    if (key.length) {
        const keyLetters = key.map(letter);
        for (const p of parts) {
            const other = namedAnswers(p.text).find((l) => !keyLetters.includes(l));
            if (other) {
                out.push(`${who}: ${p.name ?? "the explanation"} names ${other} as the answer; the key is ${keyLetters.join(", ")}. The working must lead to the key: correct the working or the key.`);
                break;
            }
        }
    }
    const words = explanation.split(/\s+/).filter(Boolean).length;
    if (words < MIN_EXPLANATION_WORDS)
        out.push(`${who}: the explanation has ${words} words; it needs at least ${MIN_EXPLANATION_WORDS}, teaching the idea to a student who knows nothing about the topic.`);
    out.push(...lastLineProblems(row, key, last, rawLast, who));
    return out;
}
/** "A and C", "A, B and D". */
const letterList = (letters) => (letters.length === 1 ? letters[0] : `${letters.slice(0, -1).join(", ")} and ${letters.at(-1)}`);
/** The last line must be exactly "Therefore, The correct answer is B." (multi-select "... answers are A and C."). */
function lastLineProblems(row, key, last, rawLast, who) {
    if (!key.length)
        return []; // no usable answer key: the backend refuses the row and says why
    if (row.question_type === "multiple_choice") {
        const want = `Therefore, The correct answer is ${letter(key[0])}.`;
        const exact = /^Therefore, The correct answer is ([A-Z])\.$/.exec(rawLast);
        if (exact)
            return exact[1] === letter(key[0]) ? [] : [`${who}: the explanation's last line gives ${exact[1]}; the answer key is ${letter(key[0])}. Make the working, the last line and the key agree.`];
        const loose = /^therefore,?\s+the correct answer is\s+(?:option\s+)?(.*)$/i.exec(last);
        if (loose && /^[a-z]\.?$/.test(loose[1].trim()))
            return [`${who}: the explanation's last line must use the capital letter: "${want}"`];
        const given = loose ? /^\(?([A-Z])\b/.exec(loose[1].trim())?.[1] : null;
        if (given && given !== letter(key[0]))
            return [`${who}: the explanation's last line gives ${given}; the answer key is ${letter(key[0])}. Make the working, the last line and the key agree.`];
        return [`${who}: the explanation's last line must be exactly "${want}" (the letter and a full stop, nothing after it).`];
    }
    const keyLetters = key.map(letter);
    const want = `Therefore, The correct answers are ${letterList(keyLetters)}.`;
    const exact = /^Therefore, The correct answers are ([A-Z](?:(?:, | and |, and )[A-Z])*)\.$/.exec(rawLast);
    if (!exact)
        return [`${who}: the explanation's last line must be exactly "${want}"`];
    const given = [...new Set(exact[1].match(/[A-Z]/g))].sort();
    if (given.join() !== keyLetters.join())
        return [`${who}: the explanation's last line gives ${given.join(", ")}; the answer key is ${keyLetters.join(", ")}.`];
    return [];
}
/** The explanation problems of every multiple-choice node in a question tree, including nested parts. */
export function treeExplanationProblems(node, where) {
    if (!node || typeof node !== "object")
        return [];
    const label = typeof node.part_label === "string" && node.part_label.trim() ? `${where} part ${node.part_label.trim()}` : where;
    const type = node.type ?? node.question_type;
    const own = MCQ_TYPES.has(type)
        ? explanationProblems({ question_type: type, answer_options: node.answer_options, correct_answers: node.correct_answers, explanation: questionExplanation(node) }, label)
        : [];
    const parts = Array.isArray(node.parts) ? node.parts.flatMap((part) => treeExplanationProblems(part, label)) : [];
    return [...own, ...parts];
}
/** LaTeX commands that start with \n, so a backslash-n in front of them is not a typed line break. */
const LATEX_N = new Set(["nabla", "natural", "ne", "nearrow", "neg", "neq", "newline", "nexists", "ngeq", "ngtr", "ni", "nleq", "nless", "nmid", "not", "notin", "nparallel", "nprec", "nsim", "nsubseteq", "nsupseteq", "nu", "nwarrow", "nleftarrow", "nrightarrow", "nLeftarrow", "nRightarrow", "nleftrightarrow", "noindent", "nolimits", "nonumber", "normalsize", "nobreak", "nsucc", "ncong", "nvdash"]);
/** A typed backslash-n where a line break was meant, e.g. "Step 1: …\nStep 2: …" written with the two characters. */
export function literalNewlineProblems(text, where) {
    if (typeof text !== "string" || !text.includes("\\n"))
        return [];
    for (const m of text.matchAll(/(\\+)n([a-zA-Z]*)/g)) {
        if (m[1].length % 2 === 0)
            continue; // "\\" is a LaTeX line break; the n after it is a letter
        if (LATEX_N.has(`n${m[2]}`))
            continue;
        return [`${where}: a literal \\n (a typed backslash and n) is in the text; put a real line break there instead. LaTeX commands such as \\nu or \\neq are fine.`];
    }
    return [];
}
function mathStyleProblems(whole, where) {
    const out = [];
    // Words and units inside \text{...} are not maths: "km/h" there is no fraction.
    const expression = whole.replace(/\\(?:text|textrm|textit|textbf|mathrm)\s*\{([^{}]*)\}/g, (all, inner) => (/[_^]|\d\s*[\/*×]\s*\d/.test(inner) ? all : "\\text{}"));
    if (/[A-Za-z0-9})][\^_]\s*(?!\{)(?:[A-Za-z0-9]|\\[A-Za-z]+)/.test(expression))
        out.push(`${where}: put every exponent and subscript in curly braces, for example $x^{2}$ or $H_{2}O$.`);
    if (/[A-Za-z0-9})]\s*\/\s*(?:[A-Za-z0-9({\\])/.test(expression))
        out.push(`${where}: write fractions with \\frac{numerator}{denominator}, not a slash.`);
    if (/[A-Za-z0-9})]\s*(?:\*|×)\s*(?:[A-Za-z0-9({\\])/.test(expression))
        out.push(`${where}: write multiplication with \\times, not * or ×.`);
    return out;
}
/** Where the inline $ that opens at `from` closes, as the Teacher dashboard reads it (katexContent.ts). */
function closingDollar(text, from) {
    for (let j = from; j < text.length; j++) {
        if (text[j] === "\\") {
            j++;
            continue;
        }
        if (text[j] === "$")
            return /\d/.test(text[j + 1] ?? "") ? { rejected: j } : { closed: j };
    }
    return null;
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
    let outsideMath = "";
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === "\\") {
            const n = text[i + 1];
            if (n === "(" || n === "[" || n === ")" || n === "]") {
                out.push(`${where}: use one pair of single dollar signs for maths, not \\${n}.`);
                i++;
                continue;
            }
            outsideMath += c;
            if (n !== undefined)
                outsideMath += n;
            i++;
            continue;
        }
        if (c === "$" && text[i + 1] === "$") {
            out.push(`${where}: display maths must use one pair of single dollar signs, not $$...$$.`);
            i++;
            continue;
        }
        if (c === "$") {
            if (/\d/.test(text[i + 1] ?? "")) {
                const possibleEnd = closingDollar(text, i + 1);
                const possibleExpression = possibleEnd?.closed === undefined ? "" : text.slice(i + 1, possibleEnd.closed);
                // Do not pair a price with a later, unrelated math span across ordinary prose. A unit in \text{ cm} is no prose.
                if (possibleExpression && /(?:\s+[\p{L}]{2,}\b|[.!?]\s+[\p{L}])/u.test(possibleExpression.replace(/\\(?:text|textrm|textit|textbf|mathrm)\s*\{[^{}]*\}/g, ""))) {
                    outsideMath += c;
                    continue;
                }
            }
            const end = closingDollar(text, i + 1);
            if (end?.closed !== undefined) {
                const expression = text.slice(i + 1, end.closed);
                out.push(...mathStyleProblems(expression, where));
                try {
                    katex.renderToString(expression, { throwOnError: true, strict: "error", trust: false });
                    // The version the Rigorup dashboards render with: a command only a newer KaTeX knows would show in red there.
                    frontendKatex.renderToString(expression, { throwOnError: true, strict: "ignore", trust: false });
                }
                catch {
                    out.push(`${where}: the expression inside $...$ is not valid KaTeX. Check its command names, braces and delimiters.`);
                }
                outsideMath += " ";
                i = end.closed;
            }
            else if (end?.rejected !== undefined) {
                outsideMath += text.slice(i, end.rejected + 1);
                i = end.rejected;
            }
            else if (/\d/.test(text[i + 1] ?? "")) {
                outsideMath += c;
            }
            else
                out.push(`${where}: a $ is not closed; close the maths with another $ (write money as \\$5 or $5).`);
            continue;
        }
        outsideMath += c;
    }
    const rawMathPatterns = [
        /(?<![\p{L}\p{N}])(?:[\p{L}]|\d+(?:\.\d+)?)[ \t]*[\^_][ \t]*(?:\{[^{}]+\}|[\p{L}\p{N}]+)/u,
        /\b(?:sqrt|root|frac)\s*\([^)]*\)/i,
        /\\[A-Za-z]+/,
        /(?<![\p{L}\p{N}])(?:\d+(?:\.\d+)?|[A-Za-z](?![\p{L}\p{N}]))\s*[+*=<>×÷/]\s*(?:\d+(?:\.\d+)?|[A-Za-z](?![\p{L}\p{N}]))/u,
        /\b\d+(?:\.\d+)?\s*[A-Za-z](?![\p{L}\p{N}])/u,
        /(?<![\p{L}\p{N}])(?:\d+(?:\.\d+)?|[A-Za-z](?![\p{L}\p{N}]))\s+-\s+(?:\d+(?:\.\d+)?|[A-Za-z](?![\p{L}\p{N}]))/u,
        /\b\d+(?:\.\d+)?-\d+(?:\.\d+)?(?=$|[.,;:!?)]|\s*(?:=|equals\b|gives\b))/i,
        /\b\d+(?:\.\d+)?\s*\\?%/,
        /\b(?:H\d+O|H2O|CO2|O2|N2|Cl2|NaCl)\b/i,
    ];
    // "2025/26" is a year and "24/7" a phrase, not a fraction. Nor are decades, spans of years or pages, or "In 1945 a…" maths.
    const words = outsideMath.replace(/(?<![\d/])((?:19|20)\d\d)\/(\d{4}|\d\d)(?![\d/])/g, (all, from, to) => (Number(to) % 100 === (Number(from) + 1) % 100 ? " " : all)).replace(/(?<![\d/])(?:24\/7|50\/50)(?![\d/])/g, " ")
        .replace(/(?<![\d/])((?:19|20)\d\d)\/(\d)(?![\d/])/g, (all, from, to) => (Number(to) === (Number(from) + 1) % 10 ? " " : all)).replace(/\bthe 9\/11\b|\b9\/11(?= (?:attack|terror|hijack))/gi, " ")
        .replace(/\b(?:1\d|20)\d0s\b|\b[23]D\b/g, " ").replace(/\b(1\d{3}|20\d\d)-(\d{4}|\d\d)\b/g, (all, from, to) => (Number(to.length === 4 ? to : from.slice(0, 2) + to) > Number(from) ? " " : all))
        .replace(/\b(pages?|pp\.?|lines?|paragraphs?|questions?|chapters?|figures?|years?|ages?|aged|verses?|steps?|articles?)\s+\d+\s?-\s?\d+\b/gi, "$1 ")
        .replace(/(?<=\b\d+) (?:a(?= \p{Ll}{2,})|A(?=[ -]levels?\b))/gu, " ");
    if (/[\u00BC-\u00BE\u2150-\u215E]/.test(words))
        out.push(`${where}: write a fraction as $\\frac{1}{2}$, not with a single character such as ½.`);
    const bare = rawMathPatterns.map((re) => re.exec(words)).find(Boolean);
    if (bare)
        out.push(`${where}: a mathematical expression is outside $...$, at "${words.slice(Math.max(0, bare.index - 25), bare.index + bare[0].length + 25).replace(/\s+/g, " ").trim()}". Wrap the complete expression in one pair of single dollar signs.`);
    return out;
}
/** Maths problems of a row's content, options and explanation (kept for older callers). */
export function rowMathsProblems(row, who) {
    const options = Array.isArray(row.answer_options) ? row.answer_options : [];
    return [
        ...mathsProblems(row.content, `${who} content`),
        ...options.flatMap((o, i) => mathsProblems(o?.text, `${who} option ${letter(i)}`)),
        ...mathsProblems(row.explanation, `${who} explanation`),
    ];
}
/** Maths and typed-\n problems of a row's content, options and explanation. */
export function rowTextProblems(row, who) {
    return treeMathsProblems(row, who);
}
const URL_KEYS = new Set(["image_url", "image", "base_image", "url", "scheme_images", "images", "id", "parent_id", "paragraph_id", "module_id", "sub_module_id", "micro_module_id", "course_id"]);
const MATH_SKIP_KEYS = new Set(["parts", "key", "correct_answers", "tags", "paper", "paper_code", "paper_number", "month", "year", "source", "reference", "references", "question_type", "type", "difficulty", "job_code", "tags_jsonb", "source_figure", "status", "slug", ...URL_KEYS]);
/** Columns of a stored question that no student reads: times and who did what. */
const RECORD_KEY = /_(?:at|by|ids?)$/;
/** Checks every user-visible string in a nested question object, including rubrics and marking schemes. */
function treeMathTextProblems(value, where) {
    if (typeof value === "string")
        return mathsProblems(value, where);
    if (Array.isArray(value))
        return value.flatMap((item, i) => treeMathTextProblems(item, `${where}[${i + 1}]`));
    if (!value || typeof value !== "object")
        return [];
    return Object.entries(value)
        .filter(([key]) => !MATH_SKIP_KEYS.has(key) && !RECORD_KEY.test(key))
        .flatMap(([key, item]) => treeMathTextProblems(item, `${where} ${key}`));
}
/** Every typed \n in any text of a node (mark schemes, model answers, matching pairs…), with where it is. */
function treeNewlineProblems(value, where) {
    if (typeof value === "string")
        return literalNewlineProblems(value, where);
    if (Array.isArray(value))
        return value.flatMap((v, i) => treeNewlineProblems(v, `${where}[${i + 1}]`));
    if (!value || typeof value !== "object")
        return [];
    return Object.entries(value).filter(([k]) => k !== "parts" && !URL_KEYS.has(k)).flatMap(([k, v]) => treeNewlineProblems(v, `${where} ${k}`));
}
/** Maths problems of every text of a question tree (and typed \n anywhere in it). */
export function treeMathsProblems(node, where) {
    if (!node || typeof node !== "object")
        return [];
    const label = typeof node.part_label === "string" && node.part_label.trim() ? `${where} part ${node.part_label.trim()}` : where;
    const out = [];
    if (typeof node.content === "string")
        out.push(...mathsProblems(node.content, `${label} content`));
    if (Array.isArray(node.answer_options))
        out.push(...node.answer_options.flatMap((option, i) => mathsProblems(option?.text, `${label} option ${letter(i)}`)));
    if (typeof node.explanation === "string")
        out.push(...mathsProblems(node.explanation, `${label} explanation`));
    const extras = Object.fromEntries(Object.entries(node).filter(([key]) => !["content", "answer_options", "explanation", "parts"].includes(key)));
    out.push(...treeMathTextProblems(extras, label));
    out.push(...treeNewlineProblems(node, label).slice(0, 3));
    return [
        ...out,
        ...(Array.isArray(node.parts) ? node.parts.flatMap((p) => treeMathsProblems(p, label)) : []),
    ];
}
const clean = (t) => String(t ?? "").toLowerCase().replace(/[*_`]/g, "").replace(/[^\p{L}\p{N}.,%\s]/gu, " ").replace(/\s+/g, " ").trim();
const normalised = (row) => [row.content, ...(Array.isArray(row.answer_options) ? row.answer_options.map((o) => o?.text) : [])].map(clean).join(" | ");
/** Numbers that stand on their own ("5.2", "1,000", "25%"); a number inside a word ("q1", "H2O") is kept. */
const withoutNumbers = (text) => text.replace(/(?<![\p{L}\p{N}])\d+(?:[.,]\d+)*(?![\p{L}\p{N}])/gu, "#");
/** The words of the question's own text, numbers left out. */
const wordsOf = (content) => new Set(withoutNumbers(clean(content)).split(/[\s.,%|#]+/).filter((w) => /\p{L}/u.test(w)));
const pointOf = (value) => String(value ?? "").toLowerCase().replace(/\s+/g, " ").trim().replace(/\.$/, "");
const optionsMasked = (text) => withoutNumbers(text.split(" | ").slice(1).join(" | "));
export const NEAR_DUPLICATE = 0.85;
const MIN_NEAR_WORDS = 8;
/** What a save keeps of a new question to find its repeats later in the job. */
export function fingerprint(row, key) {
    return { key, answer: clean((row.correct_answers ?? []).map((i) => row.answer_options?.[i]?.text ?? "").join(" | ")), text: normalised(row), content: String(row.content ?? ""), difficulty: row.difficulty ?? null, point: pointOf(row.syllabus_point) };
}
/** How alike two questions' own words are (0 to 1), numbers left out: a key sent again with other words is another question. */
export function contentSimilarity(a, b) {
    const x = wordsOf(a);
    const y = wordsOf(b);
    if (!x.size && !y.size)
        return 1;
    let both = 0;
    for (const w of x)
        if (y.has(w))
            both++;
    return both / (x.size + y.size - both);
}
function similarity(a, b) {
    if (a.size < MIN_NEAR_WORDS || b.size < MIN_NEAR_WORDS)
        return 0;
    let both = 0;
    for (const w of a)
        if (b.has(w))
            both++;
    return both / (a.size + b.size - both);
}
/**
 * New questions that repeat an earlier one: of the same save, or (earlier: fingerprints) saved before in the job.
 * Exact repeats always; numbers-only changes and slight rewording only when the syllabus point and difficulty match
 * too, so two questions on one table or data set are not mistaken for each other.
 */
export function duplicateProblems(rows, keyOf, earlier = []) {
    const seen = earlier.map((e) => ({ ...e, masked: withoutNumbers(e.text), words: wordsOf(e.content ?? e.text.split(" | ")[0]), point: pointOf(e.point), where: `${e.key}, saved earlier in this job` }));
    const out = [];
    rows.forEach((row, i) => {
        const key = keyOf(row, i);
        const me = { ...fingerprint(row, key), where: key };
        me.masked = withoutNumbers(me.text);
        me.words = wordsOf(me.content);
        const sameKind = (o) => o.point === me.point && (o.difficulty ?? null) === me.difficulty;
        for (const o of seen) {
            if (o.key === key && o.where !== key)
                continue; // the same question sent again (a retry or a correction)
            if (o.text === me.text) {
                out.push(`${key}: the same question as ${o.where}; write a question on another concept or variation.`);
                break;
            }
            if (o.masked === me.masked && sameKind(o)) {
                out.push(`${key}: the same question as ${o.where} with only the numbers changed; test another concept or variation.`);
                break;
            }
            if (sameKind(o) && optionsMasked(o.text) === optionsMasked(me.text) && similarity(o.words, me.words) >= NEAR_DUPLICATE) {
                out.push(`${key}: nearly the same question as ${o.where} (reworded only slightly); test another concept or variation.`);
                break;
            }
        }
        seen.push(me);
    });
    return out;
}
/**
 * Questions that may ask the same thing in other words: the same correct answer and much of the same wording, whatever
 * their difficulty or syllabus point. Only a sign for a reviewer, who decides; related questions are often fine.
 */
export function similarQuestions(rows, keyOf, earlier = []) {
    const answer = (row) => clean((row.correct_answers ?? []).map((i) => row.answer_options?.[i]?.text ?? "").join(" | "));
    // A table two questions share is not their wording. The same options in any order, for the same point and answer, are.
    const stem = (text) => wordsOf(String(text ?? "").split(/\r?\n/).filter((l) => !l.includes("|")).join("\n"));
    const choices = (text) => String(text ?? "").split(" | ").slice(1).sort().join(" | ");
    const seen = earlier.map((e) => ({ key: e.key, words: wordsOf(e.content), stem: stem(e.content), choices: choices(e.text), point: pointOf(e.point), answer: e.answer ?? null }));
    const out = [];
    rows.forEach((row, i) => {
        const me = { key: keyOf(row, i), words: wordsOf(row.content), stem: stem(row.content), choices: choices(normalised(row)), point: pointOf(row.syllabus_point), answer: answer(row) };
        const twin = seen.find((o) => o.key !== me.key && (
            (o.answer && o.answer === me.answer && (similarity(o.words, me.words) >= SIMILAR || (me.point && o.point === me.point && me.choices && o.choices === me.choices)))
            || similarity(o.stem, me.stem) >= NEAR_DUPLICATE));
        if (twin) out.push({ key: me.key, with: twin.key });
        seen.push(me);
    });
    return out;
}
const SIMILAR = 0.5;
/**
 * The earlier questions of the job a reviewer should read beside this one: the same syllabus point, the same answer or
 * shared wording. Words cannot show that two questions ask the same thing; a reader can.
 */
export function comparisonsFor(saved, key, limit = 4) {
    const entries = Object.entries(saved ?? {}).filter(([, q]) => q.fp), at = entries.findIndex(([k]) => k === key);
    if (at < 0) return [];
    // A question changed after it was saved is compared with the later ones too.
    const others = entries[at][1].changed ? entries.filter((_, i) => i !== at) : entries.slice(0, at);
    const me = entries[at][1].fp, words = wordsOf(me.content);
    return others.map(([k, { fp }]) => ({ key: k, content: fp.content, answer: fp.answer,
        score: (me.point && pointOf(fp.point) === pointOf(me.point) ? 2 : 0) + (me.answer && fp.answer === me.answer ? 2 : 0) + similarity(words, wordsOf(fp.content)) * 3 }))
        .filter((c) => c.score >= 1).sort((a, b) => b.score - a.score).slice(0, limit);
}
const percent = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);
/** "This save: 10 new questions: 3 easy, 3 medium, 4 hard; 1 picture; 1 table; 7 with a verified reference." */
export function distributionLine(rows, verified = () => false) {
    const count = (test) => rows.filter(test).length;
    const aligned = count(verified);
    return `This save: ${rows.length} new questions: ${count((r) => r.difficulty === "easy")} easy, ${count((r) => r.difficulty === "medium")} medium, ${count((r) => r.difficulty === "hard")} hard; ${count(hasPicture)} picture; ${count(hasTable)} table; ${aligned} with a verified reference (${percent(aligned, rows.length)}%).`;
}
export const hasPicture = (row) => typeof row.image_url === "string" && row.image_url.trim() !== "";
export const hasTable = (row) => [row.content, ...(Array.isArray(row.answer_options) ? row.answer_options.map((o) => o?.text) : [])].some((t) => hasMarkdownTable(String(t ?? "")));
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
/**
 * The module ids one question (or part) sets itself must agree with each other and with the course tree.
 * inherited: the ids of the question above a part, which the part keeps where it sets none of its own.
 */
export function mappingProblems(map, node, who, inherited = {}) {
    const own = { mod: idOf(node.module_id), sub: idOf(node.sub_module_id), micro: idOf(node.micro_module_id) };
    const out = [];
    if (own.mod && !map.modules.has(own.mod))
        out.push(`${who}: module_id is not a module of this course (check get_course_tree).`);
    if (own.sub && !map.subParent.has(own.sub))
        out.push(`${who}: sub_module_id is not a sub-module of this course (check get_course_tree).`);
    if (own.micro && !map.microParent.has(own.micro))
        out.push(`${who}: micro_module_id is not a micro-module of this course (check get_course_tree).`);
    if (out.length)
        return out;
    const eff = effectiveIds(own, inherited);
    const from = " (inherited from the question; set the part's own ids, or correct the question's)";
    if (eff.mod && eff.sub && map.subParent.get(eff.sub) !== eff.mod)
        out.push(own.sub && !own.mod && inherited.mod
            ? `${who}: sub_module_id is not under module_id ${eff.mod}${from}.`
            : own.mod && !own.sub && inherited.sub
                ? `${who}: module_id is not the module of sub_module_id ${eff.sub}${from}.`
                : `${who}: module_id is not the module of its sub-module (check get_course_tree).`);
    if (eff.micro && eff.sub && map.microParent.get(eff.micro) !== eff.sub)
        out.push(own.micro && !own.sub && inherited.sub
            ? `${who}: micro_module_id is not under sub_module_id ${eff.sub}${from}.`
            : `${who}: micro_module_id is not under its sub-module (check get_course_tree).`);
    else if (eff.micro && eff.mod && !eff.sub && map.subParent.get(map.microParent.get(eff.micro)) !== eff.mod)
        out.push(`${who}: micro_module_id is not under its module (check get_course_tree).`);
    return out;
}
/** The ids a node ends up with: its own, else its parent's, unless it moved to another module or sub-module. */
function effectiveIds(own, inherited) {
    const movedModule = own.mod && own.mod !== (inherited.mod ?? null);
    const movedSub = movedModule || (own.sub && own.sub !== (inherited.sub ?? null));
    return {
        mod: own.mod ?? inherited.mod ?? null,
        sub: own.sub ?? (movedModule ? null : inherited.sub ?? null),
        micro: own.micro ?? (movedSub ? null : inherited.micro ?? null),
    };
}
/**
 * Every question must be assigned a micro-module. A part takes the question's; one that moves to another module or
 * sub-module needs its own. Said once for a question whose parts only miss what it misses itself.
 */
export function microModuleProblems(map, node, where, inherited = null) {
    if (!node || typeof node !== "object")
        return [];
    const label = typeof node.part_label === "string" && node.part_label.trim() ? `${where} part ${node.part_label.trim()}` : where;
    const eff = effectiveIds({ mod: idOf(node.module_id), sub: idOf(node.sub_module_id), micro: idOf(node.micro_module_id) }, inherited ?? {});
    const bare = eff.sub && map.subParent.has(eff.sub) && ![...map.microParent.values()].includes(eff.sub);
    const out = eff.micro || (inherited && !inherited.micro) ? []
        : [bare
            ? `${label}: its sub-module has no micro-modules, and every question needs one: ask the reviewer to add one to it in Teacher (course structure), then call get_course_tree again.`
            : `${label}: give micro_module_id (from get_course_tree): every question must be assigned a micro-module.`];
    return [...out, ...(Array.isArray(node.parts) ? node.parts.flatMap((p) => microModuleProblems(map, p, label, eff)) : [])];
}
/** mappingProblems for a question tree and every part, with the ids each part inherits. */
export function treeMappingProblems(map, node, where, inherited = {}) {
    if (!node || typeof node !== "object")
        return [];
    const label = typeof node.part_label === "string" && node.part_label.trim() ? `${where} part ${node.part_label.trim()}` : where;
    const own = { mod: idOf(node.module_id), sub: idOf(node.sub_module_id), micro: idOf(node.micro_module_id) };
    const eff = effectiveIds(own, inherited);
    return [...mappingProblems(map, node, label, inherited), ...(Array.isArray(node.parts) ? node.parts.flatMap((p) => treeMappingProblems(map, p, label, eff)) : [])];
}
