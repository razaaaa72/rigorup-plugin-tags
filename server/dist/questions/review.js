import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { UserFacingError } from "../errors.js";
import { fileLock } from "../auth/lock.js";
import { questionExplanation } from "./quality.js";
/**
 * The review after saving (review_questions, check_review_answers). The AI is shown each saved multiple-choice
 * question as Rigorup stores it, with its picture, but without its answer key or explanation and with the options
 * in a new order under new letters. It solves each one again; the server compares its choice with the key.
 * It also judges each question against the course's syllabus ("in" or "out"); "out" flags the question.
 * A second stage then shows each question with its key, its explanation and its reference question's page
 * (explanationSheet): the AI judges whether the explanation is correct and agrees with the key, and whether the
 * question really mirrors its reference (a quote found on the page proves only where it is, not that they are alike).
 * Which questions belong to a review, the course name, each new question's syllabus point and reference, and the
 * verdicts are kept in <stateDir>/reviews.json on this computer. A fix voids a question's verdicts (voidReviews).
 */
export const REVIEW_TYPES = new Set(["multiple_choice", "multi_select"]);
/** A review applies only to the exact stored content that was answered. */
export function questionVersion(tree) {
    const fields = ["id", "type", "question_type", "title", "content", "answer_options", "correct_answers",
        "explanation", "points", "own_points", "marking_scheme", "rubric", "rubric_extras", "rubric_source",
        "rubrics_and_instructions", "command_word", "scheme_images", "images", "image_url",
        "response_spec", "module_id", "sub_module_id", "micro_module_id", "difficulty", "tags_jsonb",
        "paragraph_id", "paragraph", "passage", "updated_at", "part_label"];
    const select = (node) => Object.fromEntries([
        ...fields.filter((k) => node?.[k] !== undefined).map((k) => [k, node[k]]),
        ["parts", (Array.isArray(node?.parts) ? node.parts : []).map(select)],
    ]);
    const stable = (v) => Array.isArray(v) ? v.map(stable) : v && typeof v === "object"
        ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])])) : v;
    return createHash("sha256").update(JSON.stringify(stable(select(tree)))).digest("hex");
}
/** Questions per review_questions call: each may carry a picture. */
export const REVIEW_PAGE = 8;
const FILE = "reviews.json";
/** As many as the question sets kept (sets.js): a paper saved one question per call makes a review for each. */

const LETTERS = ["P", "Q", "R", "S", "T", "U", "V", "W", "X", "Y", "Z"];
const PICTURE_WIDTH = 900;
export const letterAt = (position) => LETTERS[position] ?? `Z${position - LETTERS.length + 2}`;
async function readAll(stateDir) {
    try {
        const data = JSON.parse(await readFile(join(stateDir, FILE), "utf8"));
        if (!Array.isArray(data?.reviews)) throw new Error("Invalid reviews file");
        return data.reviews;
    }
    catch (error) {
        if (error.code === "ENOENT") return [];
        throw new UserFacingError("The local review records could not be read. Preserve the file and inspect it before retrying.");
    }
}
async function writeAll(stateDir, reviews) {
    await mkdir(stateDir, { recursive: true, mode: 0o700 });
    const file = join(stateDir, FILE);
    const temp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
    await writeFile(temp, `${JSON.stringify({ reviews: reviews }, null, 1)}\n`, { mode: 0o600 });
    await rename(temp, file);
}
/** Keeps the saved question ids, the course name and the syllabus points under a new review code and returns the code. */
export async function recordReview(stateDir, { courseId, courseName, source, ids, points = [], refs = [], kind = "mcq" }) {
    return fileLock(stateDir, "reviews.lock")(async () => {
        const reviews = await readAll(stateDir);
        let code;
        do { code = `rv-${randomBytes(3).toString("hex")}`; } while (reviews.some((r) => r.code === code));
        reviews.push({ code, created_at: new Date().toISOString(), course_id: courseId, course_name: courseName ?? null, source, ids, points, refs, kind, stage2: true, results: {}, syllabus: {}, checks: {} });
        await writeAll(stateDir, reviews);
        return code;
    });
}
export async function findReview(stateDir, code) {
    const wanted = String(code).trim().toLowerCase();
    const review = (await readAll(stateDir)).find((r) => r.code === wanted);
    if (!review)
        throw new UserFacingError(`No review ${wanted} on this computer. Use the review_code that save_questions gave.`);
    return review;
}
/** Clears only completed MCQ Stage 2 verdicts, after its caller verifies the saved questions are unchanged. */
export async function reopenExplanationReview(stateDir, code, expectedVersions) {
    return fileLock(stateDir, "reviews.lock")(async () => {
        const wanted = String(code).trim().toLowerCase();
        const reviews = await readAll(stateDir);
        const review = reviews.find((r) => r.code === wanted);
        if (!review)
            throw new UserFacingError(`No review ${wanted} on this computer. Use the review_code that save_questions gave.`);
        if (review.kind === "open_ended")
            throw new UserFacingError(`Review ${wanted} is for open-ended questions. Use its part-by-part marking review instead.`);
        const state = reviewState(review);
        if (!review.stage2 || state.answers.length)
            throw new UserFacingError(`Review ${wanted} has not finished its blind-answer stage. Continue with review_questions and check_review_answers first.`);
        if (state.explanations.length)
            throw new UserFacingError(`Review ${wanted} already has explanation checks to finish. Continue with review_questions and check_explanations.`);
        if (!expectedVersions || review.ids.some((_, i) => review.versions?.[i + 1] !== expectedVersions[i + 1]))
            throw new UserFacingError(`Review ${wanted} changed while Stage 2 was being reopened. Check the question versions again before retrying.`);
        review.checks = {};
        await writeAll(stateDir, reviews);
        return review;
    });
}
/** The verdict of a second-stage check that flags its question. */
const checkFlag = (check) => Boolean(check) && (check.parts
    ? check.reference === "not_similar" || Object.values(check.parts).some((p) => p.verdict !== "agree")
    : check.explanation !== "consistent" || check.reference === "not_similar");
/** An open-ended review stores each blind answer as {parts}; a multiple-choice one stores its verdict. */
export const unclearAnswer = (answer) => typeof answer === "string" && /^(?:unclear|unknown|cannot (?:determine|answer|verify)|not (?:enough|sufficient) information)\b/i.test(answer.trim());
const resultFlag = (result) => Boolean(result) && (typeof result === "string"
    ? result !== "agree"
    : Object.values(result.parts ?? {}).some(unclearAnswer));
/** What a review holds against one question, in words. */
export function flagReasons(review, n) {
    const check = review.checks?.[n], result = review.results?.[n];
    return [resultFlag(result) ? (typeof result === "string" ? `the blind answer: ${result}` : "a part could not be answered with certainty") : null, review.syllabus?.[n] === "out" ? "outside the course's syllabus" : null,
        checkFlag(check) ? `the marking or explanation is in doubt${check.note ? ` (${check.note})` : ""}` : null].filter(Boolean).join("; ") || "it was flagged";
}
/**
 * Where a review stands: the numbers not yet answered (stage 1), the numbers answered whose explanation check is still
 * to come (stage 2; reviews made before 0.9.0 have none), and the numbers flagged (an answer that differs from the key,
 * unclear, out of syllabus, an explanation that is wrong, or a reference it does not mirror). A test is made from its
 * questions only once nothing is missing.
 */
export function reviewState(review) {
    const results = review.results ?? {};
    const syllabus = review.syllabus ?? {};
    const checks = review.checks ?? {};
    const numbers = review.ids.map((_, i) => i + 1);
    const answers = numbers.filter((n) => !results[n]);
    const explanations = review.stage2 ? numbers.filter((n) => results[n] && !checks[n]) : [];
    return {
        answers,
        explanations,
        missing: [...answers, ...explanations].sort((a, b) => a - b),
        flagged: numbers.filter((n) => resultFlag(results[n]) || syllabus[n] === "out" || checkFlag(checks[n])),
    };
}
async function saveResults(stateDir, code, results, syllabus, checks = {}, versions = {}) {
    return fileLock(stateDir, "reviews.lock")(async () => {
        const reviews = await readAll(stateDir);
        const review = reviews.find((r) => r.code === code);
        if (!review)
            return null;
        for (const [n, result] of Object.entries(results))
            if ((JSON.stringify(review.results?.[n]) !== JSON.stringify(result) ||
                (versions[n] && review.versions?.[n] !== versions[n])) && review.checks) delete review.checks[n];
        review.results = { ...review.results, ...results };
        review.syllabus = { ...review.syllabus, ...syllabus };
        review.checks = { ...review.checks, ...checks };
        review.versions = { ...review.versions, ...versions };
        await writeAll(stateDir, reviews);
        return review;
    });
}
/**
 * After a fix: every review that holds this question forgets its verdicts for it (answer, syllabus and explanation
 * check), so it is reviewed again before its tests are made. Returns [{code, number}].
 */
export async function voidReviews(stateDir, id) {
    return fileLock(stateDir, "reviews.lock")(async () => {
        const reviews = await readAll(stateDir);
        const voided = [];
        for (const review of reviews) {
            const at = review.ids.findIndex((x) => String(x).toLowerCase() === String(id).toLowerCase());
            if (at < 0)
                continue;
            const n = at + 1;
            const had = review.results?.[n] || review.syllabus?.[n] || review.checks?.[n];
            for (const field of ["results", "syllabus", "checks", "versions"])
                if (review[field])
                    delete review[field][n];
            if (had)
                voided.push({ code: review.code, number: n });
        }
        if (voided.length)
            await writeAll(stateDir, reviews);
        return voided;
    });
}
/** The reference recorded with a question's review, or null. */
export async function reviewReference(stateDir, id) {
    const wanted = String(id).toLowerCase();
    for (const review of (await readAll(stateDir)).reverse()) {
        const at = review.ids.findIndex((x) => String(x).toLowerCase() === wanted);
        if (at >= 0 && review.refs?.[at]?.quote) return review.refs[at];
    }
    return null;
}
/** A fix gave the question another reference: its review compares the question with that one from now on. */
export async function setReviewReference(stateDir, id, reference) {
    return fileLock(stateDir, "reviews.lock")(async () => {
        const reviews = await readAll(stateDir);
        for (const review of reviews) {
            const at = review.ids.findIndex((x) => String(x).toLowerCase() === String(id).toLowerCase());
            if (at >= 0) (review.refs ??= [])[at] = reference;
        }
        await writeAll(stateDir, reviews);
    });
}
/**
 * The order the options are shown in: shown[k] is the saved position of the option at letter k. Fixed for a
 * question (from its id), and never the saved order, so remembering a letter does not help.
 */
export function optionOrder(id, count) {
    const seed = createHash("sha256").update(String(id)).digest();
    const order = [...Array(count).keys()];
    for (let i = count - 1; i > 0; i--) {
        const j = seed[(count - 1 - i) % seed.length] % (i + 1);
        [order[i], order[j]] = [order[j], order[i]];
    }
    if (count > 1 && order.every((v, i) => v === i))
        order.push(order.shift());
    return order;
}
const typeOf = (tree) => tree.type ?? tree.question_type;
const optionsOf = (tree) => (Array.isArray(tree.answer_options) ? tree.answer_options : []);
const optionText = (option) => String(option?.text ?? "").trim() || "(empty option)";
/** Picture links on the question itself (a saved single question keeps its image_url in images). */
export function pictureLinks(tree) {
    const links = (Array.isArray(tree.images) ? tree.images : []).map((i) => (typeof i === "string" ? i : i?.url));
    if (typeof tree.image_url === "string")
        links.push(tree.image_url);
    return [...new Set(links.filter((u) => typeof u === "string" && u))];
}
/**
 * What the AI sees for one question: the question as a student sees it, never the key or the explanation.
 * pictureLines say which picture below is its own; point is the syllabus point the question was written for.
 */
export function reviewSheet(tree, number, pictureLines = [], point = null) {
    const options = optionsOf(tree);
    const lines = [`Review ${number}. ${typeOf(tree) === "multi_select" ? "More than one option is correct: give every correct letter." : "Exactly one option is correct."}`];
    if (tree.content?.trim())
        lines.push(tree.content.trim());
    const passage = tree.passage?.content ?? tree.paragraph?.content;
    if (typeof passage === "string" && passage.trim())
        lines.push("", `Passage: ${passage.trim()}`);
    else if (tree.paragraph_id)
        lines.push("", "(This question uses a shared reading passage that is not shown here: read it in the PDF.)");
    lines.push(...pictureLines);
    if (typeof point === "string" && point.trim())
        lines.push(`Syllabus point given when it was written: "${point.trim()}"`);
    const order = optionOrder(tree.id, options.length);
    lines.push("Options:", ...order.map((saved, k) => `${letterAt(k)}) ${optionText(options[saved])}`));
    return lines.join("\n");
}
/** A saved picture made small enough for the AI to look at. */
export async function picturePreview(png) {
    const image = await loadImage(png);
    const shrink = Math.min(1, PICTURE_WIDTH / image.width);
    const canvas = createCanvas(Math.max(1, Math.round(image.width * shrink)), Math.max(1, Math.round(image.height * shrink)));
    const g = canvas.getContext("2d");
    g.fillStyle = "white";
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.encode("png");
}
const letters = (positions, order) => positions.map((saved) => letterAt(order.indexOf(saved))).sort();
/** Compares one answer with the saved key. */
export function judge(tree, answer) {
    const options = optionsOf(tree);
    const order = optionOrder(tree.id, options.length);
    const key = [...new Set((Array.isArray(tree.correct_answers) ? tree.correct_answers : []).map(Number))].sort((a, b) => a - b);
    const keyText = `${letters(key, order).join(", ")} (${key.map((k) => `"${optionText(options[k])}"`).join(", ")})`;
    const choice = String(answer.choice ?? "").trim();
    if (/^unclear$/i.test(choice))
        return { verdict: "unclear", keyText };
    const picked = choice.toUpperCase().split(/[\s,;/]+/).filter(Boolean);
    const wrong = picked.filter((l) => !order.some((_, k) => letterAt(k) === l));
    if (!picked.length || wrong.length)
        throw new UserFacingError(`Review ${answer.number}: "${choice}" is not one of its option letters (${order.map((_, k) => letterAt(k)).join(", ")}). Send a letter, several letters for a multi-select question, or "unclear".`);
    const chosen = [...new Set(picked.map((l) => order[order.findIndex((_, k) => letterAt(k) === l)]))].sort((a, b) => a - b);
    const chosenText = `${letters(chosen, order).join(", ")} (${chosen.map((k) => `"${optionText(options[k])}"`).join(", ")})`;
    const agree = chosen.length === key.length && chosen.every((k, i) => k === key[i]);
    return { verdict: agree ? "agree" : "disagree", keyText, chosenText };
}
/** "Syllabus: 2 in, 1 out." from the syllabus verdicts by review number. */
export function syllabusCount(syllabus) {
    const values = Object.values(syllabus ?? {});
    return `Syllabus: ${values.filter((v) => v === "in").length} in, ${values.filter((v) => v === "out").length} out.`;
}
/** Saves this round's verdicts (answers and syllabus, or explanation checks) and says what is still to check. */
export async function reviewSummary(stateDir, review, verdicts, syllabus = {}, checks = {}, versions = {}) {
    const stored = (await saveResults(stateDir, review.code, verdicts, syllabus, checks, versions)) ?? {
        ...review,
        results: { ...review.results, ...verdicts },
        syllabus: { ...review.syllabus, ...syllabus },
        checks: { ...review.checks, ...checks },
    };
    const all = stored.results ?? {};
    const inSyllabus = stored.syllabus ?? {};
    const count = (v) => Object.values(all).filter((x) => x === v).length;
    const state = reviewState(stored);
    const written = review.kind === "open_ended";
    const lines = [written
            ? `So far in ${review.code}: ${Object.keys(all).length} of ${review.ids.length} answered blind, ${Object.keys(stored.checks ?? {}).length} marking checked. ${syllabusCount(inSyllabus)}`
            : `So far in ${review.code}: ${count("agree")} agree with the answer key, ${count("disagree")} disagree, ${count("unclear")} unclear, of ${review.ids.length}. ${syllabusCount(inSyllabus)}`];
    if (state.answers.length)
        lines.push(`Still to check: ${state.answers.length} (call review_questions with from ${state.answers[0]}).`);
    else if (state.explanations.length && written)
        lines.push(`Every part answered blind. Next, the marking check: call review_questions with review_code "${review.code}" (from ${state.explanations[0]}) to see each part's mark scheme beside your answer, then send check_marking.`);
    else if (state.explanations.length)
        lines.push(`Answers checked. Next, the explanation check: call review_questions with review_code "${review.code}" (from ${state.explanations[0]}) to see each key, explanation and reference, then send check_explanations.`);
    else
        lines.push(`Review finished.${state.flagged.length ? ` Flagged: ${state.flagged.map((n) => `Review ${n}`).join(", ")}.` : " Nothing flagged."}`);
    return lines.join("\n");
}
/** The letters A, B, C… of a question's options in their saved order. */
const savedLetter = (position) => String.fromCharCode(65 + position);
/**
 * What the AI sees in the explanation check: the question as saved, with its options under A, B, C…, its key, its
 * explanation, and its reference with the text of the reference page (pageText: null when it cannot be read).
 */
export function explanationSheet(tree, number, { pictureLines = [], point = null, ref = null, pageText = null, compare = [] } = {}) {
    const options = optionsOf(tree);
    const key = [...new Set((Array.isArray(tree.correct_answers) ? tree.correct_answers : []).map(Number))].sort((a, b) => a - b);
    const lines = [`Review ${number}. ${tree.title?.trim() || "(no title)"}`];
    if (tree.content?.trim())
        lines.push(tree.content.trim());
    lines.push(...pictureLines);
    if (typeof point === "string" && point.trim())
        lines.push(`Syllabus point: "${point.trim()}"`);
    lines.push("Options:", ...options.map((o, i) => `${savedLetter(i)}) ${optionText(o)}`));
    lines.push(`Answer key: ${key.map((k) => `${savedLetter(k)}) ${optionText(options[k])}`).join("; ") || "(none)"}`);
    const explanation = questionExplanation(tree).trim();
    lines.push("Explanation:", explanation || "(no explanation saved)");
    if (ref) {
        lines.push(`Reference: question ${ref.question}, page ${ref.page} of ${ref.pdf} (${ref.verified ? "the quote was associated with the question in code" : "the association could not be verified in code; compare by eye in the PDF"}).`);
        lines.push(`Quote: "${ref.quote}"`);
        if (pageText?.trim())
            lines.push(`Text of that page: """${pageText.trim().slice(0, 2500)}${pageText.trim().length > 2500 ? " …" : ""}"""`);
    }
    else
        lines.push("Reference: none (a new question that mirrors no reference question).");
    if (compare.length)
        lines.push("Earlier questions of this job to compare it with:", ...compare.map((c) => `- ${c.key}: ${c.content.replace(/\s+/g, " ").slice(0, 260)}${c.answer ? ` (answer: ${c.answer.slice(0, 80)})` : ""}`));
    return lines.join("\n");
}

/** The answerable parts of a saved question, in order: [{label "(b)(ii)", points, node}]. */
export function writtenParts(tree) {
    const out = [];
    const walk = (node, tokens) => {
        const kids = Array.isArray(node?.parts) ? node.parts.filter((p) => p && typeof p === "object") : [];
        const label = tokens.length ? tokens.map((t) => `(${t})`).join("") : "(question)";
        if (!kids.length) {
            out.push({ label, points: Number(node.points ?? 0), node });
            return;
        }
        if (Number(node.own_points ?? 0) > 0)
            out.push({ label, points: Number(node.own_points), node });
        for (const kid of kids)
            walk(kid, [...tokens, ...(String(kid.part_label ?? "").toLowerCase().match(/[a-z]+|\d+/g) ?? [])]);
    };
    walk(tree, []);
    return out;
}
/**
 * What the AI sees for an open-ended question in the blind stage: the stem, each part's text and marks, the table and
 * passage, picture notes; never a mark scheme, answer or model answer. With marking set, each answerable part also
 * shows its mark scheme and the AI's own blind answer beside it (the marking check).
 */
export function writtenSheet(tree, number, { pictureLines = [], marking = null } = {}) {
    const lines = [`Review ${number}. ${tree.title?.trim() || "(no title)"}`];
    const passage = tree.passage?.content ?? tree.paragraph?.content;
    if (typeof passage === "string" && passage.trim())
        lines.push(`Passage: ${passage.trim()}`);
    else if (tree.paragraph_id)
        lines.push("(This question uses a shared reading passage that is not shown here: read it in the PDF.)");
    lines.push(...pictureLines);
    const leaves = new Set(writtenParts(tree).map((p) => p.node));
    const walk = (node, tokens, depth) => {
        const kids = Array.isArray(node?.parts) ? node.parts.filter((p) => p && typeof p === "object") : [];
        const label = tokens.length ? tokens.map((t) => `(${t})`).join("") : "(question)";
        const content = typeof node.content === "string" ? node.content.trim() : "";
        if (leaves.has(node)) {
            const points = kids.length ? Number(node.own_points ?? 0) : Number(node.points ?? 0);
            lines.push(`Part ${label} [${points}] ${content}`.trimEnd());
            if (Array.isArray(node.answer_options) && node.answer_options.length)
                lines.push(...node.answer_options.map((o, i) => `  ${String.fromCharCode(65 + i)}) ${String(o?.text ?? "").trim()}`));
            if (marking) {
                const rubric = node.rubric && typeof node.rubric === "object" ? node.rubric : node;
                const items = Array.isArray(rubric.marking_scheme) ? rubric.marking_scheme : [];
                lines.push(`  Mark scheme: ${items.length ? items.map((i) => `${String(i?.description ?? "").trim()} [${i?.marks ?? "?"}]`).join("; ") : "(none saved)"}${rubric.rubric_source ? ` (${rubric.rubric_source === "uploaded" ? "official" : "AI-drafted"})` : ""}`);
                const notes = (Array.isArray(rubric.rubrics_and_instructions) ? rubric.rubrics_and_instructions : []).map((n) => String(n?.text ?? n ?? "").trim()).filter(Boolean);
                if (notes.length)
                    lines.push(`  Marking notes: ${notes.join(" ")}`);
                lines.push(`  Your blind answer: ${marking[label] ?? "(none)"}`);
            }
        }
        else if (content)
            lines.push(depth ? `${label} ${content}` : content);
        for (const kid of kids)
            walk(kid, [...tokens, ...(String(kid.part_label ?? "").toLowerCase().match(/[a-z]+|\d+/g) ?? [])], depth + 1);
    };
    walk(tree, [], 0);
    return lines.join("\n");
}
