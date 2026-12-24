import { UserFacingError } from "../errors.js";
import { picturePreview, pictureLinks } from "../questions/review.js";
import { newItem } from "./audit.js";
import { autoFindings, courseIndex, duplicateFindings, duplicatesOf, missingVisualHint, optionText, replacementProblems } from "./checks.js";
const LOAD_FLAGS = ["in_use", "locked", "live_assignments"];
const stripTree = (tree) => Object.fromEntries(Object.entries(tree).filter(([k]) => !LOAD_FLAGS.includes(k)));
/** Every text of a question's parts, to check how it renders. */
function partTexts(node) {
    if (!node || typeof node !== "object")
        return [];
    const rubric = node.rubric && typeof node.rubric === "object" ? node.rubric : {};
    const scheme = Array.isArray(rubric.marking_scheme) ? rubric.marking_scheme : [];
    return [
        String(node.content ?? ""),
        ...(Array.isArray(node.answer_options) ? node.answer_options.map(optionText) : []),
        String(rubric.model_answer ?? ""),
        ...scheme.map((p) => String(p?.description ?? p?.text ?? "")),
        ...(Array.isArray(node.parts) ? node.parts.flatMap(partTexts) : []),
    ].filter((t) => t.trim());
}
function firstOf(node, key) {
    if (!node || typeof node !== "object")
        return null;
    if (typeof node[key] === "string" && node[key])
        return node[key];
    for (const part of Array.isArray(node.parts) ? node.parts : []) {
        const found = firstOf(part, key);
        if (found)
            return found;
    }
    return null;
}
/** A question as the audit keeps it: its row, and for one with parts its tree, and its passage's text. */
export function auditRow(row, tree, passages) {
    const r = { ...row, has_parts: Boolean(tree) };
    if (tree) {
        r.tree = stripTree(tree);
        r.parts_text = (Array.isArray(tree.parts) ? tree.parts : []).flatMap(partTexts).join("\n\n");
        // A question with parts may keep its topic on its parts only.
        for (const key of ["sub_module_id", "micro_module_id", "module_id"])
            if (!r[key])
                r[key] = firstOf(tree, key);
    }
    if (row.paragraph_id)
        r.passage_content = passages.get(row.paragraph_id) ?? null;
    return r;
}
/** The code's findings on a question; a question with parts is edited by hand, so none of its findings are fixed in code. */
export function findingsFor(row, index) {
    const found = autoFindings(row, index);
    if (!row.has_parts)
        return found;
    return found
        .filter((f) => !(f.category === "Difficulty Level Mismatch" && /no difficulty/.test(f.issue)))
        .map((f) => (f.fix === "replace" ? f : { ...f, fix: "manual" }));
}
function replacementFindings(row) {
    return replacementProblems(row).map((p) => ({
        category: /explanation|last line|Step|options are incorrect/.test(p) ? "Incorrect Solution / Explanation" : /LaTeX|dollar/.test(p) ? "Formatting / KaTeX Error" : /option/.test(p) ? "Invalid MCQ Structure" : "Ambiguous / Incomplete Question",
        severity: "major",
        issue: `replacement rule: ${p}`,
        fix: "replace",
    }));
}
/** The item's findings and hints worked out again against the rest of the audit. */
export function rebuild(audit, item, index) {
    const strict = item.role === "replacement";
    const others = audit.items.filter((o) => o.active && o !== item && !(strict && o.number === item.replaces));
    const dup = duplicatesOf(item, others, strict);
    item.auto = [...findingsFor(item.row, index), ...(dup.finding ? [dup.finding] : []), ...(strict ? replacementFindings(item.row) : [])];
    item.hints = [...dup.hints, missingVisualHint(item.row)].filter(Boolean);
}
/** Puts an item back at the start of the audit loop, with a fresh row. */
export function restart(audit, item, row, index, outcome) {
    item.history.push({ round: item.round, finding: item.finding, decision: item.decision, blind: item.blind, check: item.check, confirm: item.confirm, at: new Date().toISOString() });
    item.row = row;
    item.round += 1;
    item.blind = null;
    item.check = null;
    item.confirm = null;
    item.shown_round = null;
    item.outcome = outcome;
    rebuild(audit, item, index);
}
/** The question rows of a course, with trees and passages, as audit rows. */
export async function loadRows(ctx, courseId, subModuleId) {
    const rows = await ctx.api.listCourseQuestions(courseId, subModuleId);
    const roots = await ctx.api.listPartRoots(courseId);
    const treeIds = rows.filter((r) => r.question_type === "composite" || roots.has(r.id)).map((r) => r.id);
    const trees = new Map((treeIds.length ? await ctx.api.getTrees(treeIds) : []).map((t) => [t.id, t]));
    const passageIds = [...new Set(rows.map((r) => r.paragraph_id).filter(Boolean))];
    const passages = passageIds.length ? await ctx.api.getPassages(passageIds) : new Map();
    return rows.map((row) => auditRow(row, trees.get(row.id) ?? (treeIds.includes(row.id) ? { id: row.id, parts: [] } : null), passages));
}
/** One question again, as an audit row, or null when it is gone. */
export async function loadRow(ctx, id) {
    const row = await ctx.api.getQuestionRow(id);
    if (!row)
        return null;
    let tree = null;
    if (row.question_type === "composite" || (await ctx.api.listPartRoots(row.course_id)).has(row.id))
        tree = (await ctx.api.getTrees([row.id]))[0] ?? { id: row.id, parts: [] };
    const passages = row.paragraph_id ? await ctx.api.getPassages([row.paragraph_id]) : new Map();
    return auditRow(row, tree, passages);
}
/** The order questions are audited in: the course tree's order of sub-modules and micro-modules, then oldest first. */
export function courseOrder(tree) {
    const rank = new Map();
    let n = 0;
    for (const m of tree.modules ?? [])
        for (const s of m.sub_modules ?? []) {
            rank.set(s.id, n++);
            for (const mm of s.micro_modules ?? [])
                rank.set(mm.id, n++);
        }
    const of = (row) => rank.get(row.micro_module_id) ?? rank.get(row.sub_module_id) ?? Number.MAX_SAFE_INTEGER;
    return (a, b) => of(a) - of(b) || String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id));
}
/** A new audit of these rows. */
export function newAudit({ code, courseTree, rows, subModule, syllabusPdf, courseStructurePdf = null, markSchemePdf = null, courseRubric = null, env, apiHost, who }) {
    const index = courseIndex(courseTree);
    const sorted = [...rows].sort(courseOrder(courseTree));
    const items = sorted.map((row, i) => {
        const item = newItem(i + 1, row);
        item.auto = findingsFor(row, index);
        return item;
    });
    const dups = duplicateFindings(items);
    for (const item of items) {
        const dup = dups.findings.get(item.number);
        if (dup)
            item.auto.push(dup);
        item.hints = [...(dups.hints.get(item.number) ?? []), missingVisualHint(item.row)].filter(Boolean);
    }
    const now = new Date().toISOString();
    return {
        code,
        version: 1,
        course_id: courseTree.course_id,
        course_name: courseTree.course_name ?? "(no title)",
        sub_module_id: subModule?.id ?? null,
        sub_module_title: subModule?.title ?? null,
        syllabus_pdf: syllabusPdf ?? null,
        course_structure_pdf: courseStructurePdf,
        mark_scheme_pdf: markSchemePdf ?? null,
        course_rubric: courseRubric,
        env,
        api_host: apiHost,
        started_by: who,
        created_at: now,
        updated_at: now,
        tree: courseTree,
        items,
        next_sr: 0,
        findings_at: null,
        report_at: null,
        report_path: null,
        finished_at: null,
    };
}
// -------------------------------------------------------------------------------------------------------------
// Pictures.
function treeLinks(node, label = null, out = []) {
    if (!node || typeof node !== "object")
        return out;
    for (const link of pictureLinks(node))
        out.push({ link, label });
    for (const part of Array.isArray(node.parts) ? node.parts : [])
        treeLinks(part, part.label ?? part.part_label ?? label, out);
    return out;
}
/** Downloads the item's pictures for the AI to see; returns the lines that say which picture is which. */
export async function pictures(ctx, item, images, max = 6) {
    const links = item.row.has_parts && item.row.tree ? treeLinks(item.row.tree) : pictureLinks(item.row).map((link) => ({ link, label: null }));
    const lines = [];
    for (const { link, label } of links.slice(0, max)) {
        try {
            images.push({ data: await picturePreview(await ctx.api.downloadPicture(link)), mimeType: "image/png" });
            lines.push(`Picture${label ? ` (part ${label})` : ""}: picture ${images.length} below.`);
        }
        catch (error) {
            lines.push(`Picture${label ? ` (part ${label})` : ""}: it could not be opened (${error instanceof UserFacingError ? error.message : "not a readable picture"}). A student could not see it either: raise it as Image / Diagram / Table Error.`);
        }
    }
    if (links.length > max)
        lines.push(`(${links.length - max} more pictures are not shown.)`);
    return lines;
}
// -------------------------------------------------------------------------------------------------------------
