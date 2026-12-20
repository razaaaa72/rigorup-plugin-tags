import { hasMarkdownTable } from "./tags.js";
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
    if (/why (the )?other options/i.test(explanation) || body.some((line) => /^option [a-z]\b.*\b(is|are) (incorrect|wrong)\b/i.test(line) || WRONG_OPTION.test(line)))
        out.push(`${who}: the explanation discusses the wrong options; remove that (the standard has no "Why other options are incorrect").`);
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
            continue;
        }
        if (c === "$" && !open) {
            // An inline $: closed by the next $ (not one followed by a digit, as in "$5 and $10"); a $ that never
            // closes is money when a digit or a space follows it, and broken maths otherwise ("$x^2 when …").
            const end = closingDollar(text, i + 1);
            if (end?.closed !== undefined)
                i = end.closed;
            else if (end?.rejected !== undefined)
                i = end.rejected;
            else if (!/[\d\s]/.test(text[i + 1] ?? " ")) {
                out.push(`${where}: a $ is not closed; close the maths with another $ (write money as \\$5 or $5).`);
                return out;
            }
        }
    }
    if (open)
        out.push(`${where}: a ${open} is not closed.`);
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
    const options = Array.isArray(row.answer_options) ? row.answer_options : [];
    const texts = [[row.content, `${who} content`], ...options.map((o, i) => [o?.text, `${who} option ${letter(i)}`]), [row.explanation, `${who} explanation`]];
    return texts.flatMap(([t, where]) => [...mathsProblems(t, where), ...literalNewlineProblems(t, where)]);
}
const URL_KEYS = new Set(["image_url", "image", "base_image", "url", "scheme_images", "images", "id", "parent_id", "paragraph_id", "module_id", "sub_module_id", "micro_module_id", "course_id"]);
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
    const options = Array.isArray(node.answer_options) ? node.answer_options : [];
    const newline = treeNewlineProblems(node, label);
    return [
        ...mathsProblems(node.content, `${label} content`),
        ...options.flatMap((o, i) => mathsProblems(o?.text, `${label} option ${letter(i)}`)),
        ...mathsProblems(node.explanation, `${label} explanation`),
        ...newline.slice(0, 3),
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
    return { key, text: normalised(row), content: String(row.content ?? ""), difficulty: row.difficulty ?? null, point: pointOf(row.syllabus_point) };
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
const percent = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);
/** "This save: 10 new questions: 3 easy, 3 medium, 4 hard; 1 picture; 1 table; 7 with a verified reference." */
export function distributionLine(rows, verified = () => false) {
    const count = (test) => rows.filter(test).length;
    const aligned = count(verified);
    return `This save: ${rows.length} new questions: ${count((r) => r.difficulty === "easy")} easy, ${count((r) => r.difficulty === "medium")} medium, ${count((r) => r.difficulty === "hard")} hard; ${count(hasPicture)} picture; ${count(hasTable)} table; ${aligned} with a verified reference (${percent(aligned, rows.length)}%).`;
}
export const hasPicture = (row) => typeof row.image_url === "string" && row.image_url.trim() !== "";
export const hasTable = (row) => hasMarkdownTable(String(row.content ?? ""));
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
/** mappingProblems for a question tree and every part, with the ids each part inherits. */
export function treeMappingProblems(map, node, where, inherited = {}) {
    if (!node || typeof node !== "object")
        return [];
    const label = typeof node.part_label === "string" && node.part_label.trim() ? `${where} part ${node.part_label.trim()}` : where;
    const own = { mod: idOf(node.module_id), sub: idOf(node.sub_module_id), micro: idOf(node.micro_module_id) };
    const eff = effectiveIds(own, inherited);
    return [...mappingProblems(map, node, label, inherited), ...(Array.isArray(node.parts) ? node.parts.flatMap((p) => treeMappingProblems(map, p, label, eff)) : [])];
}
