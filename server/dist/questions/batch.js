/** Backend limits (backend/app/mapping_bundle/json_import.py): 500 questions, 2 MB. Bytes keep a margin. */
export const LIMITS = { maxQuestions: 500, maxBytes: 1_900_000 };
/** Matches the backend's file order: passage questions first, then plain questions. */
function inFileOrder(set) {
    return [...set.passages.flatMap((p) => p.questions), ...set.questions];
}
export const idOf = (q) => typeof q.id === "string" || typeof q.id === "number" ? String(q.id) : null;
/** Gives every question without an `id` one of q1…qN by its position in the file. Returns a copy. */
export function assignIds(set) {
    let n = 0;
    const withId = (q) => {
        n += 1;
        return idOf(q) === null || idOf(q) === "" ? { id: `q${n}`, ...q } : q;
    };
    // Same order as inFileOrder.
    const passages = set.passages.map((p) => ({ passage: p.passage, questions: p.questions.map(withId) }));
    const questions = set.questions.map(withId);
    return { questions, passages };
}
export function findDuplicateIds(set) {
    const seen = new Set();
    const dupes = new Set();
    for (const q of inFileOrder(set)) {
        const id = idOf(q);
        if (id === null)
            continue;
        if (seen.has(id))
            dupes.add(id);
        seen.add(id);
    }
    return [...dupes];
}
export const countQuestions = (set) => inFileOrder(set).length;
/** The exact file text that is checked and saved. */
export function fileBody(set) {
    const out = {};
    if (set.passages.length)
        out.passages = set.passages;
    out.questions = set.questions;
    return `${JSON.stringify(out, null, 2)}\n`;
}
const bytes = (value) => Buffer.byteLength(JSON.stringify(value, null, 2), "utf8");
/**
 * Splits a set into files within the backend limits. A passage group is never
 * split, so its questions stay together in the review screen.
 */
export function chunk(set, limits = LIMITS) {
    const units = [
        ...set.passages.map((block) => ({ kind: "passage", block, count: block.questions.length, size: bytes(block) })),
        ...set.questions.map((q) => ({ kind: "question", q, count: 1, size: bytes(q) })),
    ];
    const overhead = 64;
    const files = [];
    let current = { questions: [], passages: [] };
    let count = 0;
    let size = overhead;
    for (const unit of units) {
        if (unit.count > limits.maxQuestions || unit.size + overhead > limits.maxBytes) {
            const what = unit.kind === "passage" ? "A passage group" : `Question ${idOf(unit.q) ?? ""}`.trim();
            throw new RangeError(`${what} is too large for one upload file (max ${limits.maxQuestions} questions, about 1.9 MB).`);
        }
        if (count && (count + unit.count > limits.maxQuestions || size + unit.size > limits.maxBytes)) {
            files.push(current);
            current = { questions: [], passages: [] };
            count = 0;
            size = overhead;
        }
        if (unit.kind === "passage")
            current.passages.push(unit.block);
        else
            current.questions.push(unit.q);
        count += unit.count;
        size += unit.size + 2;
    }
    if (count)
        files.push(current);
    return files;
}
const MAX_LINES = 150;
/** One readable report for the AI, keyed by question id, across every checked file. */
export function summarise(responses, files) {
    const lines = { error: [], warning: [] };
    const notes = new Set();
    let total = 0;
    let withErrors = 0;
    let withWarnings = 0;
    let unplaced = 0;
    responses.forEach((res, fileIndex) => {
        const sent = files[fileIndex] ? inFileOrder(files[fileIndex]) : [];
        const results = [...(res.passages ?? []).flatMap((p) => p.questions), ...res.questions];
        for (const note of res.metadata?.warnings ?? [])
            notes.add(note);
        for (const r of results) {
            total += 1;
            const fallback = r.source_index !== undefined ? sent[r.source_index] : undefined;
            const id = r.source_id !== null && r.source_id !== undefined ? String(r.source_id) : (fallback && idOf(fallback)) ?? `#${total}`;
            if (r.has_validation_error)
                withErrors += 1;
            if (r.issues.some((i) => i.severity === "warning"))
                withWarnings += 1;
            if (!r.module_title)
                unplaced += 1;
            for (const issue of r.issues) {
                const where = [issue.field, issue.code].filter(Boolean).join(" · ");
                lines[issue.severity].push(`- ${id}${where ? ` (${where})` : ""}: ${issue.message}`);
            }
        }
    });
    const ready = total - withErrors;
    const out = [
        `Checked ${total} questions: ${ready} can be saved, ${withErrors} have errors that block saving, ${withWarnings} have warnings.`,
        `Topic: ${total - unplaced} placed in the course, ${unplaced} not placed (the reviewer picks a topic for these in the upload screen).`,
    ];
    if (files.length > 1)
        out.push(`Checked as ${files.length} files (upload limit is 500 questions or 2 MB per file).`);
    if (notes.size)
        out.push("", "File notes:", ...[...notes].map((n) => `- ${n}`));
    for (const severity of ["error", "warning"]) {
        const list = lines[severity];
        if (!list.length)
            continue;
        out.push("", severity === "error" ? "Errors (must fix):" : "Warnings (fix if you can):", ...list.slice(0, MAX_LINES));
        if (list.length > MAX_LINES)
            out.push(`- …and ${list.length - MAX_LINES} more`);
    }
    return { total, withErrors, withWarnings, unplaced, text: out.join("\n") };
}
//# sourceMappingURL=batch.js.map