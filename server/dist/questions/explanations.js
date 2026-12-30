/**
 * The approved explanation template as data, one version for every place that writes, checks or repairs an explanation.
 * Its rules are the Quality Standards the checks in quality.js have always applied; nothing is added to them here.
 */
export const EXPLANATION_TEMPLATE = Object.freeze({
    version: 1,
    sections: Object.freeze([["concept", "Concept:"], ["key_terms", "Key terms:"], ["approach", "How to approach:"], ["given", "Given:"], ["to_find", "To find:"]].map(Object.freeze)),
    final: (letters) => letters.length === 1 ? `Therefore, The correct answer is ${letters[0]}.`
        : `Therefore, The correct answers are ${letters.slice(0, -1).join(", ")} and ${letters.at(-1)}.`,
});
/** Writes an explanation in the template: {concept, key_terms, approach, given, to_find, steps: []} and the key's letters. */
export function renderExplanation(parts, letters) {
    const body = EXPLANATION_TEMPLATE.sections.map(([field, heading]) => `${heading}\n${String(parts[field] ?? "").trim()}`);
    return [...body, parts.steps.map((s, i) => `Step ${i + 1}: ${String(s).trim()}`).join("\n"), EXPLANATION_TEMPLATE.final(letters)].join("\n\n");
}
const MARK = String.raw`[*_#>\s]*`;
const HEADS = [["concept", "concept"], ["key_terms", "key terms(?: and (?:formulas|formulae))?"], ["approach", "how to approach"], ["given", "given"], ["to_find", "to find"]];
/** Reads an explanation whose sections are all there, once each and in order; null when anything else is wrong. */
export function parseExplanation(text) {
    const src = String(text ?? "").replace(/\r\n/g, "\n");
    const marks = [];
    for (const [field, name] of HEADS) {
        const all = [...src.matchAll(new RegExp(`(?:^|\\n)${MARK}${name}${MARK}:[*_ \\t]*(?:\\n[ \\t]*)*`, "gi"))];
        if (all.length !== 1) return null;
        marks.push({ field, at: all[0].index, end: all[0].index + all[0][0].length });
    }
    const steps = [...src.matchAll(new RegExp(`(?:^|\\n|(?<=[.!?])[ \\t]+)${MARK}step\\s+(\\d+)[*_]*\\s*:[*_ \\t]*`, "gi"))];
    const last = /(?:^|\n|(?<=[.!?])[ \t]+)[*_ \t]*therefore,?\s+the correct answers?\s+(?:is|are)\s+([^\n]*?)[*_\s]*$/i.exec(src);
    if (!steps.length || !last || steps.some((s, i) => Number(s[1]) !== i + 1)) return null;
    const order = [...marks.map((m) => m.at), ...steps.map((s) => s.index), last.index];
    if (order.some((at, i) => i && at < order[i - 1]) || src.slice(0, marks[0].at).trim()) return null;
    const out = Object.fromEntries(marks.map((m, i) => [m.field, src.slice(m.end, marks[i + 1]?.at ?? steps[0].index).trim()]));
    out.steps = steps.map((s, i) => src.slice(s.index + s[0].length, steps[i + 1]?.index ?? last.index).trim());
    out.answer = last[1].replace(/\boptions?\b|\band\b|[(),.*_]/gi, " ").trim().split(/\s+/).map((l) => l.toUpperCase());
    return out;
}
