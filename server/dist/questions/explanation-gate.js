import { UserFacingError } from "../errors.js";
import { jobOfQuestion, saveJob } from "./jobs.js";
import { questionExplanation, treeExplanationProblems } from "./quality.js";
import { repairExplanation } from "./repair.js";
import { REVIEW_TYPES } from "./review.js";
/**
 * No test holds a multiple-choice question whose explanation fails the required format: not a published one, not a
 * draft, not a diagnostic. The saved questions are left exactly as they are. Each one that fails is named, noted in its
 * job as waiting for correction, and corrected only through fix_question.
 */
export class ExplanationError extends UserFacingError {
    name = "ExplanationError";
    constructor(message, data) { super(`${message}\n${JSON.stringify(data)}`); this.structuredContent = data; }
}
const kids = (node) => (Array.isArray(node?.parts) ? node.parts : []);
/** The changes that lay out a question's explanations again without a new word, and whether that puts all of them right. */
export function layoutRepairs(tree) {
    const parts = [];
    const walk = (node) => {
        const kind = node.type ?? node.question_type;
        const row = { question_type: kind, answer_options: node.answer_options, correct_answers: node.correct_answers, explanation: questionExplanation(node) };
        if (REVIEW_TYPES.has(kind)) {
            const explanation = repairExplanation(row);
            if (node.id && explanation !== row.explanation) parts.push({ id: node.id, explanation });
        }
        return kids(node).forEach(walk);
    };
    walk(tree);
    const fixed = new Map(parts.map((p) => [p.id, p.explanation]));
    const after = (node) => ({ ...node, ...(fixed.has(node.id) ? { explanation: fixed.get(node.id) } : {}), ...(kids(node).length ? { parts: kids(node).map(after) } : {}) });
    return { parts, complete: !treeExplanationProblems(after(tree), "question").length };
}
/** Refuses the test when any of its questions has an explanation that fails the format. */
export async function assertExplanations(ctx, trees) {
    const bad = trees.map((tree) => ({ tree, problems: treeExplanationProblems(tree, `"${String(tree.title ?? "").trim() || tree.id}"`) })).filter((b) => b.problems.length);
    const jobs = new Map();
    const jobFor = async (id) => {
        const found = await jobOfQuestion(ctx.config.stateDir, id).catch(() => null);
        if (!found) return null;
        if (!jobs.has(found.code)) jobs.set(found.code, found);
        return jobs.get(found.code);
    };
    const changed = new Set(), marked = new Set();
    for (const tree of trees) {
        const job = await jobFor(tree.id), key = job && Object.entries(job.saved).find(([, q]) => q.id === tree.id)?.[0];
        if (!key) continue;
        const problems = bad.find((b) => b.tree.id === tree.id)?.problems;
        if (problems) { job.pending_review = { ...job.pending_review, [key]: { id: tree.id, why: "explanation_format", problems: problems.slice(0, 5), at: new Date().toISOString() } }; changed.add(job); marked.add(tree.id); }
        else if (job.pending_review?.[key]) { const { [key]: _, ...rest } = job.pending_review; job.pending_review = rest; changed.add(job); }
    }
    for (const job of changed) await saveJob(ctx.config.stateDir, job);
    if (!bad.length) return;
    const questions = bad.map(({ tree, problems }) => ({ question_id: tree.id, title: tree.title ?? null, status: marked.has(tree.id) ? "PENDING_REVIEW" : "LISTED_ONLY", layout_only: layoutRepairs(tree).complete, problems: problems.slice(0, 5) }));
    throw new ExplanationError(`Nothing made, not even a draft. ${bad.length} question${bad.length === 1 ? " has an explanation that fails" : "s have explanations that fail"} the required format. The saved questions were not changed. ${marked.size === bad.length ? "They are marked as pending review in their job." : marked.size ? `${marked.size} are marked as pending review in their job; the others belong to no job on this computer and are only listed here.` : "They belong to no job on this computer, so they are only listed here."}\n` +
        questions.slice(0, 40).map((q) => `- [${q.question_id}] ${q.problems[0]}${q.problems.length > 1 ? ` (and ${q.problems.length - 1} more)` : ""} ${q.layout_only ? "Only its layout is wrong: fix_question with repair_layout true." : "Its content must be written: fix_question with a new explanation."}`).join("\n") +
        "\nFor questions of this job, correct each one (get_question, fix_question), review it again, then call this tool again. For questions the reviewer did not ask to change, show the list and wait for their answer. If one cannot be corrected, leave it pending and say so.",
        { code: "EXPLANATION_FORMAT_FAILED", questions: questions.slice(0, 100), recoverable: true });
}
