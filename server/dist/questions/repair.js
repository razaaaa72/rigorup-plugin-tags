import { explanationProblems, mathsProblems } from "./quality.js";
import { parseExplanation, renderExplanation } from "./explanations.js";
import { hasMarkdownTable } from "./tags.js";
import { tableProblems } from "./tables.js";
/**
 * Repairs that change how a text is written and never what it says: maths delimiters and braces, an unescaped percent
 * sign inside maths, a table row's missing outer pipe, the layout of a complete explanation. A repair is kept only when
 * the same checks that refused the text accept more of it afterwards; anything about meaning goes back to the writer.
 */
export const MAX_REPAIRS = (env = process.env) => {
    const n = Number(env.RIGORUP_MAX_REPAIR_ATTEMPTS);
    return Number.isInteger(n) && n >= 1 && n <= 10 ? n : 3;
};
const inMaths = (text, change) => text.replace(/(?<!\\)\$((?:\\.|[^$\\])+)\$(?!\d)/g, (all, body) => (/^\d/.test(body) && /\s[\p{L}]{2,}/u.test(body.replace(/\\[A-Za-z]+(?:\{[^}]*\})?/g, "")) ? all : `$${change(body)}$`));
export function repairMaths(text) {
    if (typeof text !== "string" || !mathsProblems(text, "x").length) return text;
    let out = text.replace(/(?<!\\)\\\(\s*([\s\S]*?)\s*(?<!\\)\\\)/g, (_, b) => `$${b}$`).replace(/(?<!\\)\\\[\s*([\s\S]*?)\s*(?<!\\)\\\]/g, (_, b) => `$${b}$`)
        .replace(/(?<!\\)\$\$\s*([^$]+?)\s*\$\$/g, (_, b) => `$${b}$`);
    out = inMaths(out, (b) => b.replace(/(?<!\\)%/g, "\\%").replace(/([\^_])\s*([A-Za-z0-9])(?![A-Za-z0-9])/g, "$1{$2}"));
    return mathsProblems(out, "x").length < mathsProblems(text, "x").length ? out : text;
}
export function repairTable(text) {
    if (typeof text !== "string" || !hasMarkdownTable(text)) return text;
    const out = text.split("\n").map((l) => (l.trim().startsWith("|") && !/\|\s*$/.test(l) ? `${l.trimEnd()} |` : l)).join("\n");
    return tableProblems(out, "x").length < tableProblems(text, "x").length ? out : text;
}
/** Lays out a complete explanation again. Its own final letter must already be the key's: a disagreement is not a layout fault. */
export function repairExplanation(row) {
    if (typeof row.explanation !== "string" || !explanationProblems(row, "x").length) return row.explanation;
    const parsed = parseExplanation(row.explanation);
    const letters = [...new Set(row.correct_answers ?? [])].sort((a, b) => a - b).map((i) => String.fromCharCode(65 + i));
    if (!parsed || !letters.length || parsed.answer.join() !== letters.join()) return row.explanation;
    const out = renderExplanation(parsed, letters);
    return explanationProblems({ ...row, explanation: out }, "x").length < explanationProblems(row, "x").length ? out : row.explanation;
}
/** A repaired copy of a question (its parts too) and what was changed, by place. */
export function repairQuestion(node, where) {
    const changes = [], out = { ...node };
    const text = (value, place) => {
        const fixed = repairTable(repairMaths(value));
        if (fixed !== value) changes.push(place);
        return fixed;
    };
    if (typeof out.content === "string") out.content = text(out.content, `${where} content`);
    if (typeof out.title === "string") out.title = text(out.title, `${where} title`);
    if (Array.isArray(out.answer_options))
        out.answer_options = out.answer_options.map((o, i) => (o && typeof o.text === "string" ? { ...o, text: text(o.text, `${where} option ${String.fromCharCode(65 + i)}`) } : o));
    if (typeof out.explanation === "string") {
        out.explanation = text(out.explanation, `${where} explanation maths`);
        const laid = repairExplanation({ ...out, question_type: out.question_type ?? out.type });
        if (laid !== out.explanation) { out.explanation = laid; changes.push(`${where} explanation layout`); }
    }
    if (Array.isArray(out.parts))
        out.parts = out.parts.map((p, i) => { const r = repairQuestion(p, `${where} part ${p?.part_label ?? i + 1}`); changes.push(...r.changes); return r.question; });
    return { question: out, changes };
}
