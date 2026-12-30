import { hasMarkdownTable, IMAGE_BASED_TAG, IMAGE_TAG, TABLE_BASED_TAG, TABLE_TAG } from "./tags.js";
import { comparable, questionNumber, referenceAssociation } from "./sources.js";
export { questionNumber } from "./sources.js";
/**
 * Past papers keep their format (a paper job, start_job kind "paper"). This module holds the checks made in code:
 * - inventoryProblems: the AI's list of every question and part of the paper, with page, marks and diagram, checked
 *   page by page against the PDF's own text: every page read, each question's number at the start of a line on its
 *   page (alone above a picture, too, unless the question clearly starts on another page), the printed [n] marks of
 *   each page matched one for one, the question marks adding up to the printed total, and every "Fig." on a page belonging to a part marked diagram. A page with no text (a scan) cannot be checked in
 *   code: it is listed, and the paper's test is left as a draft for a person.
 * - structureProblems: a saved question keeps the paper question's answerable parts and their marks.
 * - schemeProblems: every written part has a mark scheme whose marks add up to the part's; an adapted paper's scheme
 *   is always AI-drafted (never presented as the official one), and so is an exact copy's when no scheme was given.
 * - visualTags: "image"/"imagebasedquestion" and "table"/"tablebasedquestion" when the question or any part has one.
 */
/** "b(ii)", "(b)(ii)", "b ii", "B.ii" -> ["b", "ii"]; a question number in front is dropped ("1(b)" -> ["b"]). */
export function labelTokens(label) {
    const tokens = String(label ?? "").toLowerCase().match(/[a-z]+|\d+/g) ?? [];
    return /^\d+$/.test(tokens[0] ?? "") ? tokens.slice(1) : tokens;
}
/** ["b", "ii"] -> "(b)(ii)"; [] -> "(question)". */
export const showLabel = (tokens) => (tokens.length ? tokens.map((t) => `(${t})`).join("") : "(question)");
const children = (node) => (Array.isArray(node?.parts) ? node.parts.filter((p) => p && typeof p === "object") : []);
/**
 * The parts a student answers, in paper order: [{tokens, points, node}]. A part without sub-parts is answered; a part
 * with sub-parts is answered too when it has own_points of its own. A question without parts is one answer.
 */
export function treeLeaves(tree) {
    const out = [];
    const walk = (node, tokens) => {
        const kids = children(node);
        if (!kids.length) {
            const defaultPoints = ["multiple_choice", "multi_select"].includes(node.type ?? node.question_type) ? 1 : 0;
            out.push({ tokens, points: Number(node.points ?? defaultPoints), node });
            return;
        }
        if (Number(node.own_points ?? 0) > 0)
            out.push({ tokens, points: Number(node.own_points), node });
        for (const kid of kids)
            walk(kid, [...tokens, ...labelTokens(kid.part_label)]);
    };
    walk(tree, []);
    return out;
}
/** The answerable items of one inventory question: its parts, or the question itself. */
export const inventoryLeaves = (q) => (Array.isArray(q.parts) && q.parts.length ? q.parts.map((p) => ({ tokens: labelTokens(p.label), marks: Number(p.marks), page: Number(p.page ?? q.page), diagram: Boolean(p.diagram) })) : [{ tokens: [], marks: Number(q.marks), page: Number(q.page), diagram: Boolean(q.diagram) }]);
const marksList = (list) => list.map((m) => `[${m}]`).join(", ");
const sorted = (list) => [...list].sort((a, b) => a - b);
/** Numeric question labels at the start of lines that also begin a question prompt. */
function questionNumbersAtLineStart(text) {
    return String(text ?? "").split(/\r?\n/).flatMap((line) => {
        const match = /^[ \t]*(\d{1,3}(?:[ \t]+\d{1,3})?)(?=[ \t]*["'\u2018\u201C]?[A-Z(])/i.exec(line);
        return match ? [questionNumber(match[1])] : [];
    });
}
/** A line opening with a quantity, not a question: "45 minutes", "15 m", "8 cm B", or "12 N" alone (a lone capital can also start a prompt). */
const MEASUREMENT = /^[ \t]*\d{1,3}[ \t]*(?:(?:mm|cm|m|km|mg|g|kg|ml|ms|s|kJ|kW|kPa|Pa|Hz|kHz|mins?|minutes?|hours?|seconds?|marks?)\b|[NJWVAC][ \t]*$)/;
/** A line opening with a range or an open class of a table, not a question: "11 to 20", "11 or more", "11 and over". */
const RANGE = /^[ \t]*\d{1,3}[ \t]+(?:to[ \t]+\d|(?:and|or)[ \t]+(?:over|under|above|below|more|less|fewer|older|younger)\b)/i;
const withoutMeasurements = (text) => String(text ?? "").split(/\r?\n/).filter((line) => !MEASUREMENT.test(line) && !RANGE.test(line)).join("\n");
/**
 * The number a line may open with as a question's label, whatever follows it: "2" alone above a picture or a formula,
 * "2.", "2)", "Question 2". Not a decimal, a fraction, a ratio or a percentage. Weaker than questionNumbersAtLineStart
 * (an axis label looks the same), so it only confirms a question the inventory lists; it never reports one left out.
 */
function looseNumber(line) {
    const match = /^[ \t]*(?:q(?:uestion)?[ \t]*\.?[ \t]*)?(0[ \t]+\d{1,2}|\d{1,3})(?!\d|[.,:/]\d|[ \t]*%)/i.exec(line);
    return match ? questionNumber(match[1]) : null;
}
/** A line with a word or a part label in it, unlike a page footer ("2 P76408A") or a term ("2b 20"). */
const PROMPT = /[a-z]{2}|\([a-z]/;
/** True when most pages after the cover print their own page number on a line of its own. */
function printsPageNumbers(texts) {
    const pages = [...texts].filter(([p, text]) => p > 1 && String(text ?? "").trim());
    const numbered = pages.filter(([p, text]) => text.split(/\r?\n/).some((line) => line.trim() === String(p)));
    return numbered.length * 2 > pages.length;
}
/** Validate choice groups and calculate the marks a candidate actually answers. */
function choiceInventory({ questions, choice_groups = [] }, sum) {
    const problems = [];
    const byNumber = new Map(questions.map((q) => [questionNumber(q.number), q]));
    const membership = new Map();
    const normalized = [];
    let valid = true;
    if (!Array.isArray(choice_groups))
        return { problems: ["choice_groups must be a list of choice groups."], candidateTotal: null, normalized: [] };
    for (const [index, group] of choice_groups.entries()) {
        const label = `choice group ${index + 1}`;
        const numbers = Array.isArray(group?.questions) ? group.questions.map(questionNumber) : [];
        const choose = Number(group?.choose);
        if (numbers.length < 2 || new Set(numbers).size !== numbers.length) {
            problems.push(`${label} must list at least two different question numbers.`);
            valid = false;
            continue;
        }
        if (!Number.isInteger(choose) || choose < 1 || choose >= numbers.length) {
            problems.push(`${label} must choose at least one, but fewer than all, of its listed questions.`);
            valid = false;
        }
        for (const number of numbers) {
            if (!byNumber.has(number)) {
                problems.push(`${label} refers to question ${number}, which is not in the inventory.`);
                valid = false;
                continue;
            }
            if (membership.has(number)) {
                problems.push(`Question ${number} appears in more than one choice group.`);
                valid = false;
            }
            else membership.set(number, index);
        }
        normalized.push({ choose, questions: numbers });
    }
    if (!choice_groups.length)
        return { problems, candidateTotal: sum, normalized };
    if (!valid)
        return { problems, candidateTotal: null, normalized };

    const compulsory = questions.filter((q) => !membership.has(questionNumber(q.number))).reduce((total, q) => total + Number(q.marks), 0);
    let totals = new Set([compulsory]);
    for (const [index, group] of normalized.entries()) {
        const ways = Array.from({ length: group.choose + 1 }, () => new Set());
        ways[0].add(0);
        let seen = 0;
        for (const number of group.questions) {
            const marks = Number(byNumber.get(number).marks);
            seen += 1;
            for (let count = Math.min(group.choose, seen); count >= 1; count -= 1)
                for (const prior of ways[count - 1]) ways[count].add(prior + marks);
        }
        const options = ways[group.choose];
        if (!options.size) {
            problems.push(`choice group ${index + 1} has no valid selection of ${group.choose} question(s).`);
            return { problems, candidateTotal: null, normalized };
        }
        const combined = new Set();
        for (const total of totals) for (const option of options) combined.add(total + option);
        totals = combined;
    }
    if (totals.size !== 1) {
        problems.push(`the choice groups allow different candidate mark totals (${[...totals].sort((a, b) => a - b).join(", ")}); each permitted choice must have the same total.`);
        return { problems, candidateTotal: null, normalized };
    }
    return { problems, candidateTotal: totals.values().next().value, normalized };
}
/** The printed total on the paper's first pages, e.g. "The total mark for this paper is 40." or "[Total: 40]". */
export function printedTotal(pages) {
    for (const text of pages) {
        const m = /total marks?\s+(?:for this paper\s+)?(?:is|=|:)\s*(\d{1,3})\b/i.exec(text) ?? /\bmaximum marks?\s*(?:is|=|:)?\s*(\d{1,3})\b/i.exec(text);
        if (m)
            return Number(m[1]);
    }
    return null;
}
/** "21–40" for a run of numbers, else the list. */
export function compactNumbers(numbers) {
    const ints = numbers.map(Number);
    if (numbers.length > 2 && ints.every((n, i) => Number.isInteger(n) && (i === 0 || n === ints[i - 1] + 1)))
        return `${numbers[0]}–${numbers.at(-1)}`;
    return numbers.length > 30 ? `${numbers.slice(0, 30).join(", ")} …and ${numbers.length - 30} more` : numbers.join(", ");
}
/**
 * The problems of an inventory, checked against the paper: source is what read_pdf recorded (page_count, pages read),
 * texts maps page number -> its text, read again now. Returns {problems, unverified (pages with no text), leaves}.
 */
export function inventoryProblems({ questions, total_marks, choice_groups = [] }, source, texts) {
    const problems = [];
    const unread = [];
    for (let p = 1; p <= source.page_count; p++)
        if (!source.pages.includes(p))
            unread.push(p);
    for (const p of unread)
        problems.push(`page ${p} was not read with read_pdf: read every page of the paper, one by one, before the inventory.`);
    const numbers = questions.map((q) => questionNumber(q.number));
    const twice = numbers.filter((n, i) => numbers.indexOf(n) !== i);
    if (twice.length)
        problems.push(`question ${[...new Set(twice)].join(", ")} is listed more than once.`);
    let sum = 0;
    for (const q of questions) {
        const marks = Number(q.marks);
        sum += marks;
        if (q.page < 1 || q.page > source.page_count)
            problems.push(`Question ${q.number}: page ${q.page} does not exist (the paper has ${source.page_count} pages).`);
        if (Array.isArray(q.parts) && q.parts.length) {
            const parts = q.parts.reduce((s, p) => s + Number(p.marks), 0);
            if (parts !== marks)
                problems.push(`Question ${q.number}: its parts add up to ${parts} marks, not ${marks}.`);
            const labels = q.parts.map((p) => labelTokens(p.label).join("."));
            const dup = labels.filter((l, i) => labels.indexOf(l) !== i);
            if (dup.length)
                problems.push(`Question ${q.number}: part ${dup[0]} is listed more than once.`);
        }
    }
    const choice = choiceInventory({ questions, choice_groups }, sum);
    problems.push(...choice.problems);
    const candidateTotal = choice.candidateTotal;
    if (candidateTotal !== null && candidateTotal !== total_marks) {
        problems.push(choice_groups.length
            ? `total_marks is ${total_marks}, but the choice rules give candidates ${candidateTotal} marks.`
            : `total_marks is ${total_marks}, but the questions add up to ${sum}.`);
    }
    const unverified = [];
    const leavesOnPage = new Map();
    const itemsOnPage = new Map();
    for (const q of questions) {
        const pages = new Set([Number(q.page)]);
        for (const leaf of inventoryLeaves(q)) {
            pages.add(leaf.page);
            if (!leavesOnPage.has(leaf.page))
                leavesOnPage.set(leaf.page, []);
            leavesOnPage.get(leaf.page).push(leaf);
        }
        for (const p of pages) {
            if (!itemsOnPage.has(p))
                itemsOnPage.set(p, []);
            itemsOnPage.get(p).push(q);
        }
    }
    const printed = printedTotal([1, 2].map((p) => texts.get(p) ?? ""));
    if (printed !== null && candidateTotal !== null && printed !== candidateTotal)
        problems.push(choice_groups.length
            ? `the paper's total is ${printed}; the choice rules give candidates ${candidateTotal} marks, while all printed questions add up to ${sum}.`
            : `the paper's total is ${printed}; the inventory adds up to ${sum}. A question or part is missing, or a mark is wrong.`);
    const ordered = questions.filter((q) => Number.isFinite(Number(questionNumber(q.number)))).sort((a, b) => Number(questionNumber(a.number)) - Number(questionNumber(b.number)));
    const footers = printsPageNumbers(texts);
    /** The number stands alone or with other text at the start of a line of the page, besides the printed page number. */
    const looselyOn = (number, p) => {
        const lines = withoutMeasurements(texts.get(p)).split("\n");
        const pageNumber = footers && number === String(p) && lines.some((line) => line.trim() === number) ? 1 : 0;
        return lines.filter((line) => looseNumber(line) === number).length > pageNumber;
    };
    /** Another page, between those of the questions before and after it, where the question clearly starts. */
    const clearlyElsewhere = (q) => {
        const i = ordered.indexOf(q);
        const from = Number(ordered[i - 1]?.page ?? 1);
        const to = Number(ordered[i + 1]?.page ?? source.page_count);
        return [...texts].some(([p, text]) => p !== Number(q.page) && p >= from && p <= to &&
            questionNumbersAtLineStart(withoutMeasurements(text).split("\n").filter((line) => PROMPT.test(line)).join("\n")).includes(questionNumber(q.number)));
    };
    // Numbers that may be questions left out. Past the last listed question, only an unbroken run counts (11, 12, ...):
    // a lone 15 after question 10 is a label in a diagram or a table, not a question. Questions are printed in order,
    // so a number past the last question counts only where it is printed after that question.
    const last = ordered.at(-1);
    const lastListed = Number(questionNumber(last?.number ?? 0));
    const candidates = new Map([...texts].map(([p, text]) => {
        const lines = withoutMeasurements(text).split("\n");
        const start = p < Number(last?.page) ? lines.length : p > Number(last?.page) ? -1
            : lines.findIndex((line) => questionNumbersAtLineStart(line).includes(String(lastListed)) || looseNumber(line) === String(lastListed));
        return [p, lines.flatMap((line, i) => questionNumbersAtLineStart(line).filter((n) => Number(n) <= lastListed || i > start))];
    }));
    const found = new Set([...candidates.values()].flat());
    let lastNumber = lastListed;
    while (found.has(String(lastNumber + 1)))
        lastNumber += 1;
    for (let p = 1; p <= source.page_count; p++) {
        if (unread.includes(p))
            continue;
        const text = texts.get(p) ?? "";
        if (!text.trim()) {
            unverified.push(p);
            continue;
        }
        // The printed marks of the page, one for one with the parts the inventory puts there.
        const onPage = sorted([...text.matchAll(/\[(\d{1,2})\]/g)].map((m) => Number(m[1])));
        const listed = sorted((leavesOnPage.get(p) ?? []).map((l) => l.marks));
        if (onPage.length && onPage.join() !== listed.join())
            problems.push(`page ${p} shows the marks ${marksList(onPage)}; the inventory has ${listed.length ? marksList(listed) : "none"} there: a question or part is missing, or a mark or page is wrong.`);
        // Each question's number at the start of a line of its page, and no numbered question left out.
        const starts = questionNumbersAtLineStart(text);
        for (const q of questions.filter((x) => Number(x.page) === p))
            if (!starts.includes(questionNumber(q.number)) && (!looselyOn(questionNumber(q.number), p) || clearlyElsewhere(q)))
                problems.push(`Question ${q.number} is not at the start of a line on page ${p}: check its page.`);
        for (const n of candidates.get(p) ?? []) {
            if (!numbers.includes(n) && Number(n) >= 1 && Number(n) <= lastNumber)
                problems.push(`question ${n} is on page ${p} but not in the inventory.`);
        }
        // A figure on the page belongs to a question or part marked diagram.
        const figure = /\bFig(?:ure|\.)\s*(\d+(?:\.\d+)?)/.exec(text);
        if (figure) {
            const items = itemsOnPage.get(p) ?? [];
            const marked = items.some((q) => q.diagram || inventoryLeaves(q).some((l) => l.diagram && l.page === p) || (Number(q.page) === p && inventoryLeaves(q).some((l) => l.diagram)));
            if (!marked)
                problems.push(`page ${p} mentions Fig. ${figure[1]}, but no question or part on that page has diagram true: say which part uses it.`);
        }
    }
    const leaves = questions.reduce((n, q) => n + inventoryLeaves(q).length, 0);
    return { problems: [...new Set(problems)], unverified, leaves, sum, candidate_total: candidateTotal, choice_groups: choice.normalized };
}
/** A saved question keeps the paper question's answerable parts and marks, in order. */
export function structureProblems(inventoryQuestion, tree, who) {
    const want = inventoryLeaves(inventoryQuestion).map((l) => `${showLabel(l.tokens)} [${l.marks}]`);
    const have = treeLeaves(tree).map((l) => `${showLabel(l.tokens)} [${l.points}]`);
    if (want.join() === have.join())
        return [];
    return [`${who}: the paper has ${want.join(", ")}; this question has ${have.join(", ")}. Keep every part, its label and its marks (an adapted question changes wording, values and context only).`];
}
/** A paper stays in its printed format. Mixed papers can specify each question's type in the inventory. */
export function paperTypeProblems(inventory, tree, kind, who) {
    const actual = tree.type ?? tree.question_type;
    const expected = inventory.question_type ?? (kind === "mcq" ? "multiple_choice" :
        !inventory.parts?.length ? "open_ended" : null);
    if (expected && actual !== expected)
        return [`${who}: the paper's inventory expects ${expected}; preserve the source question type.`];
    return [];
}
const WRITTEN = new Set(["open_ended", "drawing"]);
const rubricOf = (node) => (node.rubric && typeof node.rubric === "object" ? node.rubric : node);
/**
 * Every written part has a mark scheme whose marks add up to the part's; mode "adapted" (or an exact copy without a
 * mark scheme PDF) keeps every scheme AI-drafted, so an adapted scheme is never shown as official.
 */
export function schemeProblems(tree, { adapted, hasScheme }, who) {
    const out = [];
    for (const leaf of treeLeaves(tree)) {
        const node = leaf.node;
        const type = node.type ?? node.question_type;
        if (!WRITTEN.has(type))
            continue;
        const where = `${who}${leaf.tokens.length ? ` part ${leaf.tokens.join(" ")}` : ""}`;
        const rubric = rubricOf(node);
        const items = Array.isArray(rubric.marking_scheme) ? rubric.marking_scheme : [];
        if (!items.length) {
            out.push(`${where}: no mark scheme; give marking_scheme with a creditworthy point per mark.`);
            continue;
        }
        if (rubric.rubric_source === "uploaded" && adapted)
            out.push(`${where}: rubric_source "uploaded" presents the mark scheme as official, but this is an adapted paper: its scheme is new, so set "ai_drafted".`);
        else if (rubric.rubric_source === "uploaded" && !hasScheme)
            out.push(`${where}: rubric_source "uploaded" says the mark scheme is the official one, but no mark scheme PDF was given to this job: set "ai_drafted".`);
        else if (rubric.rubric_source !== "uploaded" && rubric.rubric_source !== "ai_drafted")
            out.push(`${where}: rubric_source must be "ai_drafted"${adapted || !hasScheme ? "" : ' or "uploaded"'}.`);
        const marks = items.map((i) => Number(i?.marks));
        const capped = (Array.isArray(rubric.rubrics_and_instructions) ? rubric.rubrics_and_instructions : []).some((n) => /at most\s+\d+/i.test(String(n?.text ?? "")));
        if (marks.every(Number.isFinite)) {
            const total = marks.reduce((a, b) => a + b, 0);
            if (total < leaf.points || (total > leaf.points && !capped))
                out.push(`${where}: the mark scheme gives ${total} mark${total === 1 ? "" : "s"}; the part is worth ${leaf.points}.${total > leaf.points ? ' Add the note "Award at most N marks." when the scheme lists more points than marks.' : ""}`);
        }
    }
    return out;
}
/** True when the node or any part has a picture: image_url, images, or a printed grid or diagram to draw on. */
function hasPictureIn(node) {
    if (!node || typeof node !== "object")
        return false;
    const images = Array.isArray(node.images) ? node.images.some((i) => (typeof i === "string" ? i : i?.url)) : false;
    return Boolean((typeof node.image_url === "string" && node.image_url.trim()) || images || node.response_spec?.base_image) || children(node).some(hasPictureIn);
}
const hasTableIn = (node) => Boolean(node && typeof node === "object") && (hasMarkdownTable(node.content) || (Array.isArray(node.answer_options) && node.answer_options.some((o) => hasMarkdownTable(typeof o === "string" ? o : o?.text))) || children(node).some(hasTableIn));
/** The picture and table tags of a question, nested parts included. */
export function visualTags(node) {
    return [...(hasTableIn(node) ? [TABLE_TAG, TABLE_BASED_TAG] : []), ...(hasPictureIn(node) ? [IMAGE_TAG, IMAGE_BASED_TAG] : [])];
}

/** Compare the actual question, not its title, when reconciling an interrupted tree save.
 * Backend trees may put rubric fields directly on the node or inside rubric.
 */
export function treeIdentity(node) {
    if (!node || typeof node !== "object") return null;
    const rubric = node.rubric ?? node;
    const urls = (Array.isArray(node.images) ? node.images : []).map((i) => typeof i === "string" ? i : i?.url).filter(Boolean);
    if (node.image_url) urls.push(node.image_url);
    return {
        type: node.type ?? node.question_type ?? null,
        title: node.title ?? "",
        content: node.content ?? "",
        label: node.part_label ?? "",
        points: node.points ?? null,
        own_points: node.own_points ?? null,
        options: (node.answer_options ?? []).map((o) => o.text ?? ""),
        answers: node.correct_answers ?? [],
        explanation: node.explanation ?? "",
        difficulty: node.difficulty ?? null,
        module: node.module_id ?? null,
        sub_module: node.sub_module_id ?? null,
        micro_module: node.micro_module_id ?? null,
        response: node.response_spec ?? null,
        images: [...new Set(urls)].sort(),
        scheme: rubric.marking_scheme ?? [],
        instructions: rubric.rubrics_and_instructions ?? [],
        extras: rubric.rubric_extras ?? null,
        source: rubric.rubric_source ?? null,
        parts: children(node).map(treeIdentity),
    };
}

export function sameTreeIdentity(a, b) {
    const optional = new Set(["points", "own_points", "module", "sub_module", "micro_module", "difficulty", "response", "source"]);
    const matches = (expected, actual, key = "") => {
        if (expected === null && optional.has(key)) return true;
        if (Array.isArray(expected))
            return Array.isArray(actual) && expected.length === actual.length && expected.every((v, i) => matches(v, actual[i]));
        if (expected && typeof expected === "object")
            return actual && typeof actual === "object" && Object.keys(expected).every((k) => matches(expected[k], actual[k], k));
        return expected === actual;
    };
    return Boolean(a && b && matches(treeIdentity(a), treeIdentity(b)));
}

/** A supplied scheme is only text-verified when every credit point is found under its question.
 * Layouts, scans and paraphrases need a human check. This does not establish academic correctness.
 */
export function schemeTextVerified(tree, number, pages) {
    const leaves = treeLeaves(tree);
    const written = leaves.filter((l) => WRITTEN.has(l.node.type ?? l.node.question_type));
    if (!written.length) {
        // Only accept an unambiguous standalone answer-key row, such as "12 B", or "12 B 1" with its mark.
        const type = tree?.type ?? tree?.question_type;
        const answers = tree?.correct_answers;
        if (type !== "multiple_choice" || !/^\d{1,3}$/.test(String(number)) ||
            !Array.isArray(answers) || answers.length !== 1 || !Number.isInteger(answers[0])) return false;
        const row = new RegExp(`^\\s*(?:Q(?:uestion)?\\s*)?${Number(number)}[.)]?\\s+([A-D])(?:\\s+\\[?1\\]?)?\\s*$`, "i");
        const matches = [...pages.values()].flatMap((text) => String(text).split(/\r?\n/))
            .map((line) => row.exec(line)?.[1]?.toUpperCase()).filter(Boolean);
        return matches.length === 1 && "ABCD"[answers[0]] === matches[0];
    }
    if (written.length !== leaves.length) return false;
    return written.every(({ node, tokens }) => {
        const rubric = rubricOf(node);
        if (rubric.rubric_source !== "uploaded" || !Array.isArray(rubric.marking_scheme) || !rubric.marking_scheme.length) return false;
        const label = String(number) + tokens.map((t) => `(${t})`).join("");
        const extras = [
            ...(Array.isArray(rubric.rubrics_and_instructions) ? rubric.rubrics_and_instructions.map((n) => n?.text ?? n) : []),
            ...Object.values(rubric.rubric_extras ?? {}).flat(),
        ].filter((v) => v !== null && v !== undefined && String(v).trim());
        if (extras.some((v) => ![...pages.values()].some((text) => referenceAssociation(text, label, comparable(v))))) return false;
        return rubric.marking_scheme.every((point) => {
            const description = comparable(point?.description ?? point?.answer ?? "");
            const marks = Number(point?.marks);
            if (!description || !Number.isInteger(marks) || marks < 1) return false;
            return [...pages.values()].some((text) => String(text).split(/\r?\n/).some((line) => {
                const printed = [...line.matchAll(/\[(\d{1,2})\]|\b[MAB](\d{1,2})\b/g)];
                return printed.length === 1 && Number(printed[0][1] ?? printed[0][2]) === marks &&
                    (!point.ao || ` ${comparable(line)} `.includes(` ${comparable(point.ao)} `)) &&
                    ` ${comparable(line)} `.includes(` ${description} `) && referenceAssociation(text, label, line);
            }));
        });
    });
}
