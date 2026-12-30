import { z } from "zod";
import { UserFacingError } from "../errors.js";
import { textbookLine } from "./textbook.js";
import { enforced, figureCoverage, FigureError, figuresOf, gapText, jobScan, sourcePdf } from "../pictures/figures.js";
import { findJob, jobState, jobTotals, saveJob } from "./jobs.js";
import { visualTags } from "./papers.js";
import { reasoningFlags, treeExplanationProblems, treeMathsProblems } from "./quality.js";
import { MAX_REPAIRS } from "./repair.js";
import { questionVersion } from "./review.js";
import { findSource } from "./sources.js";
import { treeTableProblems } from "./tables.js";
import { ask, itemsOf } from "../approval/queue.js";
import { verified } from "../approval/signing.js";
import { officialSource } from "../approval/specification.js";
import { ASK_NEXT } from "../approval/tools.js";
/**
 * What is proven about a job, from records only: the stored questions as they are now, the reviews of those versions,
 * the PDF checks and the picture records. The backend's "saved" says a draft exists; the quality status says whether
 * everything this plugin can check about it holds.
 */
export async function imageGate(ctx, job, trees) {
    if (!enforced(job) || !sourcePdf(job)) return null;
    if (job.textbook && !job.textbook.sections.length) return null;
    const { stateDir } = ctx.config;
    // Also when it was scanned before: the PDF may be another file by now.
    try { const source = await findSource(stateDir, sourcePdf(job)); if (source) await jobScan(stateDir, job, source.page_count); }
    catch { /* reported as not scanned, or kept as it was scanned */ }
    return figureCoverage(stateDir, job, trees, questionVersion);
}
export const openFlags = (job) => Object.entries(job.flags ?? {}).filter(([key, f]) => job.saved?.[key] && !f.decision).map(([key, f]) => ({ key, with: f.with }));
export const stuckKeys = (job) => Object.entries(job.attempts ?? {}).filter(([, a]) => a.count >= MAX_REPAIRS()).map(([key]) => key);
/** The checks of one stored question, made again now. */
export function questionLedger(tree, key, saved = {}) {
    const tags = tree.tags_jsonb ?? [];
    // Loaded questions come without their passage, so the save noted whether it has a table.
    const wanted = [...new Set([...visualTags(tree), ...(saved.passage_table ? ["table", "tablebasedquestion"] : [])])], extra = ["table", "tablebasedquestion", "image", "imagebasedquestion"].filter((t) => tags.includes(t) && !wanted.includes(t));
    return { version: questionVersion(tree), explanation: treeExplanationProblems(tree, key), maths: treeMathsProblems(tree, key), tables: treeTableProblems(tree, key),
        tags: [...(wanted.every((t) => tags.includes(t)) ? [] : [`${key}: misses the tags ${wanted.filter((t) => !tags.includes(t)).join(", ")}.`]),
            ...(extra.length ? [`${key}: has the tags ${extra.join(", ")} without a picture or table that needs them.`] : []),
            ...(new Set(tags).size === tags.length ? [] : [`${key}: has a tag twice.`])],
        reasoning: reasoningFlags(tree, key), topic: tree.micro_module_id ? [] : [`${key}: has no micro-module.`] };
}
/** Why no test may be made yet, for a job held to these rules: open figures, invalid questions, both refuse. Questions flagged as alike only keep the quality status open. */
export async function assertReady(ctx, job, trees) {
    const gate = await imageGate(ctx, job, trees);
    if (gate && !gate.complete)
        throw new FigureError(`Nothing made. The source pictures of job ${job.code} are not all covered:\n${gateLines(gate).slice(0, 40).map((l) => `- ${l}`).join("\n")}`,
            { code: "IMAGE_COVERAGE_INCOMPLETE", job_code: job.code, inventory_complete: gate.inventory_complete, unresolved: gate.unresolved.slice(0, 40), conflicts: gate.conflicts, recoverable: true });
    if (!enforced(job)) return;
    const invalid = Object.entries(job.saved).flatMap(([key, q]) => { const t = trees.get(q.id); if (!t) return []; const l = questionLedger(t, key, q); return [...l.maths, ...l.tables]; });
    if (invalid.length) throw new UserFacingError(`Nothing made. Saved questions have maths or tables that will not show:\n${invalid.slice(0, 40).map((l) => `- ${l}`).join("\n")}`);
}
export const gateLines = (gate) => [...gate.gaps.map(gapText), ...gate.conflicts,
    ...gate.unresolved.map((f) => `${f.id} (${f.category}, page ${f.page}, question ${f.question}${f.part ? ` part ${f.part}` : ""}): ${f.reason}.`)];
const IMAGE_STATES = [["PENDING_PROVIDER", ["PROVIDER_PENDING"]], ["PENDING_APPROVAL", ["UPLOAD_PENDING"]],
    ["PENDING_IMAGE_GENERATION", ["MISSING", "GENERATION_PENDING", "INVALID", "ATTACHMENT_PENDING"]], ["PENDING_IMAGE_REVIEW", ["CATEGORY_REVIEW", "APPROVAL_PENDING", "COMPARISON_PENDING", "COMPARISON_FAILED"]]];
/** One state for the job, the most pressing first. */
export function qualityStatus({ job, progress, gate, ledgers, flags }) {
    const missing = new Set(progress.quality_operations ?? progress.missing_operations);
    if (stuckKeys(job).some((key) => job.saved?.[key] || missing.has("save_questions")) || gate?.conflicts.length || missing.has("verify_tests_in_dashboard") || missing.has("verify_saved_questions")) return "BLOCKED";
    if (gate && !gate.complete) {
        const open = IMAGE_STATES.find(([, states]) => gate.unresolved.some((f) => states.includes(f.state)));
        if (gate.gaps.length && progress.saved_count === 0) return "IN_PROGRESS";
        return gate.gaps.length ? "PENDING_IMAGE_REVIEW" : open?.[0] ?? "PENDING_IMAGE_REVIEW";
    }
    const open = Object.entries(job.attempts ?? {}).some(([key, a]) => a.count && (job.saved?.[key] || missing.has("save_questions")));
    if (open) return "REPAIRING";
    if (missing.has("save_questions") || missing.has("record_inventory") || !progress.saved_count) return "IN_PROGRESS";
    if (enforced(job) && job.exam_image_count?.needs_review) return "PENDING_IMAGE_REVIEW";
    if (missing.has("finish_reviews") || flags.length || missing.has("check_diagnostic_blueprint")) return "PENDING_ACADEMIC_REVIEW";
    const invalid = Object.values(ledgers).some((l) => l.explanation.length || l.maths.length || l.tables.length || l.tags.length || l.topic.length);
    if (invalid) return "REPAIRING";
    if (missing.size) return "VALIDATING";
    // Fewer questions mirror the source than the plan asks for: never called complete.
    if (enforced(job) && job.kind === "new_mcqs" && jobTotals(job.saved).references < job.plan.references) return "PARTIALLY_COMPLETED";
    return gate?.waived.length || !enforced(job) ? "PARTIALLY_COMPLETED" : "COMPLETED";
}
const tick = (n, of) => `${n} of ${of}`;
export async function qualityReport(ctx, { job, progress, trees, version, provider = null, model = null }) {
    const gate = await imageGate(ctx, job, trees);
    const stored = Object.entries(job.saved ?? {}).filter(([, q]) => trees.has(q.id));
    const ledgers = Object.fromEntries(stored.map(([key, q]) => [key, questionLedger(trees.get(q.id), key, q)]));
    const flags = openFlags(job), total = stored.length, clean = (field) => Object.values(ledgers).filter((l) => !l[field].length).length;
    const status = qualityStatus({ job, progress, gate, ledgers, flags });
    const categories = [...new Set((gate?.figures ?? []).map((f) => f.category))].sort().map((category) => {
        const own = gate.figures.filter((f) => f.category === category);
        const approved = own.filter((f) => f.state === "VERIFIED").length;
        return { category, required: own.length, generated: own.filter((f) => f.generated || f.state === "VERIFIED").length, approved, waived: own.filter((f) => f.state === "WAIVED").length, pending: own.filter((f) => !["VERIFIED", "WAIVED"].includes(f.state)).length };
    });
    const refs = stored.filter(([, q]) => q.reference_verified).length;
    const plan = job.kind === "new_mcqs" ? jobState(job) : null;
    const left = job.figures?.excluded ?? [], tables = figuresOf(job).filter((f) => f.category === "TABLE");
    const errors = [...(job.textbook && !job.textbook.sections.length ? ["the textbook's sections were not recorded (record_textbook_sections)"] : []), ...(enforced(job) && job.exam_image_count?.needs_review ? ["the exam PDF's picture questions were not counted page by page (record_exam_image_count)"] : []), ...(plan?.missing ?? []), ...(progress.missing_operations.includes("finish_reviews") && progress.open_review_codes?.length ? [`review not finished: call review_questions with review_code ${progress.open_review_codes.join(", ")}`] : []), ...(gate ? gateLines(gate) : []), ...Object.values(ledgers).flatMap((l) => [...l.explanation, ...l.maths, ...l.tables, ...l.tags, ...l.topic]),
        ...flags.map((f) => `${f.key}: may repeat ${f.with}.`), ...stuckKeys(job).map((k) => `${k}: refused ${job.attempts[k].count} times; last: ${job.attempts[k].last[0] ?? "see the save"}`)];
    const people = figuresOf(job).flatMap((f) => [f.review, f.waived].filter(Boolean).map((r) => `${f.id}: ${r.decision} by ${r.reviewer}`));
    // Only what a person signed: pictures approved or refused, second tries, paid requests, the specification.
    for (const item of await itemsOf(ctx.config.stateDir, { job_code: job.code })) {
        const signed = ["figure", "exclusion"].includes(item.kind) ? null : await verified(ctx.config.stateDir, item.decision?.signed, item.kind);
        if (signed) people.push(`${item.snapshot.question_key ?? item.kind}: ${item.kind.replace("_", " ")} ${signed.decision === "approve" ? "approved" : "refused"} by ${signed.reviewer.name} on ${signed.at.slice(0, 10)}`);
    }
    const source = await officialSource(ctx.config.stateDir, job), points = Object.values(job.blueprint?.questions ?? {}), found = points.filter((q) => q.verified).length;
    const compared = Object.values(job.compared ?? {}).reduce((n, c) => n + c.with.length, 0);
    const official = job.syllabus_pdf ? `${source && found === points.length && found ? "YES" : "NOT VERIFIED"}: the specification PDF ${job.syllabus_pdf} was used; the server found the cited words of ${found} of ${points.length} syllabus points in it; ${source ? `${source.reviewer} confirmed on ${source.at.slice(0, 10)} that it is the official one` : "no person has confirmed that it is the official one"}` : "NO: the server was given no official specification for this job, so it checked nothing against one. Any syllabus verdict is the reviewing model's own";
    const data = { plugin_version: version, job_code: job.code, started_version: job.started_version ?? job.plugin_version, course: progress.course_name, workflow: job.kind, mode: job.mode ?? null,
        model: model ?? "not known to the server", image_provider: provider ?? "chosen by the host", expected_questions: progress.expected_question_count, saved_questions: progress.saved_count, textbook: job.textbook ?? null, reviewed_questions: progress.reviewed_count,
        flagged_questions: progress.flagged_count, verified_references: refs, checks: Object.fromEntries(["explanation", "maths", "tables", "tags", "topic"].map((f) => [f, { passed: clean(f), of: total }])),
        image_enforcement: gate ? "ON" : enforced(job) ? "NOT_APPLICABLE" : "LEGACY_JOB_NOT_VERIFIED", image_coverage: categories, inventory_complete: gate?.inventory_complete ?? null,
        pages_checked_by_eye_only: gate?.by_eye_only ?? [], regions_left_out: left.map(({ region, page, reason, reviewer }) => ({ region, page, reason, reviewer })), source_tables: tables.map((f) => f.id), corrections: job.repairs ?? [], pairs_compared_for_meaning: compared, human_decisions: people, pending_review: Object.entries(job.pending_review ?? {}).filter(([key]) => ledgers[key]?.explanation.length).map(([key, p]) => ({ key, question_id: p.id, why: p.why })), unresolved: errors.slice(0, 200), to_check: Object.values(ledgers).flatMap((l) => l.reasoning),
        official_specification_verified: Boolean(source && found && found === points.length), backend_status: progress.status, quality_status: status, tests: progress.tests };
    const text = [`# Quality report: job ${job.code}`, `RigorUp plugin ${version}. ${job.kind}${job.mode ? ` (${job.mode})` : ""}, ${progress.course_name ?? job.course_id}. Model: ${data.model}. Picture provider: ${data.image_provider}.`,
        `Questions: ${tick(progress.saved_count, progress.expected_question_count ?? "?")} saved, ${progress.reviewed_count} reviewed, ${progress.flagged_count} flagged.`,
        `Explanations in the template: ${tick(clean("explanation"), total)}. Maths renders: ${tick(clean("maths"), total)}. Tables: ${tick(clean("tables"), total)}. Tags: ${tick(clean("tags"), total)}. Micro-modules: ${tick(clean("topic"), total)}. Verified references: ${tick(refs, total)}.`,
        ...(job.textbook ? [textbookLine(job), ...job.textbook.sections.filter((s) => s.relevance !== "CONFIRMED_IN_TEXT").map((s) => `The relevance of "${s.title}" rests on the model's reading, not on the server's check.`)] : []),
        `Checked against the official specification: ${official}.`,
        ...(gate ? ["", `Source pictures (inventory ${gate.inventory_complete ? "complete" : "NOT complete"}):`, "| Category | Required | Generated | Approved | Waived | Pending |", "| --- | --- | --- | --- | --- | --- |",
            ...(categories.length ? categories.map((c) => `| ${c.category} | ${c.required} | ${c.generated} | ${c.approved} | ${c.waived} | ${c.pending} |`) : ["| none needed | 0 | 0 | 0 | 0 | 0 |"])]
            : enforced(job) ? [] : ["", `This job was started with ${job.started_version ?? job.plugin_version}, before source pictures were recorded. Its pictures are NOT verified against their sources.`]),
        ...(gate?.by_eye_only.length ? [`Pages ${gate.by_eye_only.join(", ")} are scans: their figures rest on what was seen, not on the server's own scan.`] : []),
        ...(left.length ? [`Regions of the source left out: ${left.map((e) => `${e.region} ${e.reason}${e.reviewer ? ` (${e.reviewer})` : ""}`).join(", ")}.`] : []),
        ...(tables.length ? [`Source tables, covered by the job's table questions: ${tables.map((f) => `${f.id} (question ${f.question})`).join(", ")}.`] : []),
        ...(!progress.focused_tests_not_planned?.length && progress.focused_tests_unfilled?.length ? [`Focused tests not made, because the sub-module has too few questions of a level: ${progress.focused_tests_unfilled.join("; ")}.`] : []),
        ...(progress.focused_tests_not_planned?.length && plan ? [`Focused tests this job is too small for: ${progress.focused_tests_not_planned.join(", ")} (${job.plan.easy} easy, ${job.plan.medium} medium, ${job.plan.hard} hard questions planned).`] : []),
        ...(compared ? [`Compared for meaning: ${compared} pairs of questions on the same point or answer, by the reviewing model.`] : []),
        ...(data.corrections.length ? ["", `Repaired by the server: ${data.corrections.length} places (${data.corrections.slice(0, 12).join("; ")}).`] : []),
        ...(people.length ? ["", "Decisions by people:", ...people.map((p) => `- ${p}`)] : []),
        ...(data.to_check.length ? ["", "Worth a look:", ...data.to_check.slice(0, 20).map((p) => `- ${p}`)] : []),
        "", errors.length ? `Not resolved (${errors.length}):` : "Nothing is unresolved.", ...errors.slice(0, 60).map((e) => `- ${e}`),
        "", `Backend status: ${progress.status}. Quality status: ${status}.`].join("\n");
    return { text, structuredContent: data };
}
/** Counts the refused tries of each named question; a question refused too often waits for the reviewer. */
export async function recordRefusal(ctx, job, keys, problems) {
    if (!job || !enforced(job)) return;
    const attempts = { ...job.attempts };
    for (const key of keys) {
        const own = problems.filter((p) => p.startsWith(`${key}:`) || p.startsWith(`${key} `));
        if (!own.length) continue;
        // A try counts when it brings back a problem already named: a different problem means the last one was repaired.
        // The total is bounded too, so a question cannot go round for ever between new mistakes.
        const old = attempts[key] ?? { count: 0, total: 0, seen: [] };
        const again = own.some((p) => old.seen.includes(p));
        const total = old.total + 1;
        attempts[key] = { count: total >= MAX_REPAIRS() * 3 ? Math.max(MAX_REPAIRS(), old.count + 1) : old.count + (again || !old.count ? 1 : 0), total, last: own.slice(0, 5), seen: [...new Set([...old.seen, ...own])].slice(-40) };
    }
    job.attempts = attempts;
    await saveJob(ctx.config.stateDir, job).catch(() => { });
}
export function assertTries(job, keys) {
    if (!job || !enforced(job)) return;
    const stuck = stuckKeys(job).filter((k) => keys.includes(k));
    if (stuck.length)
        throw new FigureError(`Nothing saved. ${stuck.join(", ")} ${stuck.length === 1 ? "was" : "were"} refused ${MAX_REPAIRS()} times. Send the other questions without ${stuck.length === 1 ? "it" : "them"}, and show the reviewer what is wrong: ${stuck.map((k) => job.attempts[k].last[0]).join(" ")} To try again, call resolve_quality_flag with decision "retry", then request_human_approval.`,
            { code: "REPAIR_LIMIT_REACHED", keys: stuck, attempts: MAX_REPAIRS(), recoverable: true });
}
export function registerLedgerTools(server, runTool, progressOf, version) {
    const job_code = z.string().regex(/^jb-[0-9a-f]{6}$/i);
    server.registerTool("quality_report", {
        title: "Report a job's quality",
        description: "Checks every saved question of a job again and reports, from records only: questions, reviews, explanations, maths, tables, tags, references, every source picture by category, corrections, open problems and the quality status. Give the reviewer this report at the end of a job, unchanged. Only quality_status COMPLETED means everything is done.",
        inputSchema: { job_code, model: z.string().max(100).optional().describe("The model you are, if you know it."), image_provider: z.string().max(100).optional() }, annotations: { destructiveHint: false },
    }, (args) => runTool(async (ctx) => {
        const progress = await progressOf(ctx, args.job_code), job = await findJob(ctx.config.stateDir, args.job_code);
        const trees = new Map((await ctx.api.getTrees(Object.values(job.saved).map((q) => q.id))).map((t) => [t.id, t]));
        return qualityReport(ctx, { job, progress, trees, version, model: args.model, provider: args.image_provider });
    }));
    server.registerTool("resolve_quality_flag", {
        title: "Settle a flagged question",
        description: '"distinct": two questions flagged as alike test different things; say how. "retry": asks a person on the approval page whether a question refused too often may be sent again (request_human_approval).',
        inputSchema: { job_code, key: z.string().max(100), decision: z.enum(["distinct", "retry"]), note: z.string().min(20).max(500) }, annotations: { destructiveHint: false },
    }, (args) => runTool(async (ctx) => {
        const job = await findJob(ctx.config.stateDir, args.job_code);
        if (args.decision === "retry") {
            if (!job.attempts?.[args.key]) throw new UserFacingError(`${args.key} was not refused in this job.`);
            await ask(ctx.config.stateDir, { id: `retry:${job.code}:${args.key}`, kind: "retry", job_code: job.code, snapshot: { question_key: args.key, refused: job.attempts[args.key].total ?? job.attempts[args.key].count,
                asks: `Question ${args.key} was refused ${job.attempts[args.key].total ?? job.attempts[args.key].count} times. Last reason: ${job.attempts[args.key].last?.[0] ?? "not recorded"} Let the assistant try again?`, notes: args.note } });
            return `Nothing is decided yet: a person decides this on the approval page. ${ASK_NEXT}`;
        }
        else {
            if (!job.flags?.[args.key]) throw new UserFacingError(`${args.key} is not flagged in this job.`);
            job.flags = { ...job.flags, [args.key]: { ...job.flags[args.key], decision: "distinct", note: args.note, reviewer: "the reviewing model", at: new Date().toISOString() } };
        }
        await saveJob(ctx.config.stateDir, job);
        return `Recorded for ${args.key}.`;
    }));
}
