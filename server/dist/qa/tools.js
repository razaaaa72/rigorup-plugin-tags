import { z } from "zod";
import { SignedOutError, UserFacingError } from "../errors.js";
import { AUDIT_RULES, qaCoursePrompt } from "./guidance.js";
import { normalisePdfPath } from "../pdf/reader.js";
import { findSource } from "../questions/sources.js";
import { blindSheet, fullSheet, PAGE, recordBlind, settle, stageOf, validateCheck } from "./audit.js";
import { CATEGORIES, courseIndex } from "./checks.js";
import { counts, writeReport } from "./report.js";
import { loadRows, newAudit, pictures } from "./service.js";
import { listAudits, loadAudit, newCode, saveAudit } from "./state.js";

export function registerQaTools(server, { runTool, resolveCourse, signedInOrg, idIn }) {
    async function qaProfile(ctx) {
        const status = await ctx.session.status();
        if (!status.signedIn)
            throw new SignedOutError("Not signed in to Rigorup. Run sign_in first.");
        if (!status.profile.organizationId)
            throw new UserFacingError("This account has no organisation. Sign in with your Rigorup academic team account.");
        return status.profile;
    }
const apiHost = (config) => {
    try {
        return new URL(config.apiUrl).host;
    }
    catch {
        return String(config.apiUrl);
    }
};
/** One audit at a time per code in this process, so two calls never overwrite each other's work. */
const queues = new Map();
async function withAudit(ctx, code, work) {
    const key = String(code ?? "").trim().toLowerCase();
    const before = queues.get(key) ?? Promise.resolve();
    const job = before.then(async () => {
        const audit = await loadAudit(ctx.config.stateDir, key);
        if (audit.api_host && audit.api_host !== apiHost(ctx.config))
            throw new UserFacingError(`Audit ${audit.code} was made on another Rigorup environment (${audit.env}); these tools use ${ctx.config.env}. Use the matching plugin set-up.`);
        return work(audit, courseIndex(audit.tree));
    });
    queues.set(key, job.catch(() => undefined));
    return job;
}
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
/** Counts and the next read-only audit action. */
function statusText(audit) {
    const c = counts(audit);
    const pending = (c.stages.blind ?? 0) + (c.stages.check ?? 0);
    const checked = (c.stages.clean ?? 0) + (c.stages.flagged ?? 0);
    const lines = [
        `Audit ${audit.code}: ${audit.course_name}${audit.sub_module_title ? `, sub-module ${audit.sub_module_title}` : ""}. Started ${audit.created_at.slice(0, 16).replace("T", " ")} UTC.`,
        `${plural(checked, "question")} checked of ${c.originals.length}; ${plural(c.stages.flagged ?? 0, "question")} with errors; ${plural(pending, "question")} still to check.`,
    ];
    if (audit.report_path)
        lines.push(`Report: ${audit.report_path}`);
    if (pending)
        lines.push(`Continue with audit_questions using code "${audit.code}".`);
    else if (!audit.report_path)
        lines.push(`The audit is ready for write_report using code "${audit.code}".`);
    else
        lines.push("The audit and Excel export are complete.");
    return lines.join("\n");
}
function courseRubricText(audit) {
    const sections = audit.course_rubric?.sections;
    if (!sections)
        return "Course assessment-objective and marking rubric reference is unavailable.";
    const names = {
        "assessment-objectives": "Assessment objectives",
        "command-words": "Command words",
        "general-rules": "General marking rules",
        "level-tables": "Level marking tables",
    };
    const lines = [];
    for (const key of Object.keys(names)) {
        const items = sections[key]?.items;
        if (!Array.isArray(items) || !items.length)
            continue;
        const details = items.map((item) => {
            if (!item || typeof item !== "object")
                return String(item);
            const lead = item.code ?? item.word ?? item.key;
            const body = [item.name, item.description, item.definition, item.approach, item.rule]
                .filter((value) => typeof value === "string" && value.trim())
                .join(". ");
            if (key === "level-tables")
                return JSON.stringify(item);
            return [lead, body].filter(Boolean).join(": ") || JSON.stringify(item);
        });
        lines.push(`${names[key]}: ${details.join(" | ")}`);
    }
    const board = sections.settings?.board;
    if (board?.value)
        lines.push(`Course board: ${board.value} (${board.source ?? "source not recorded"})`);
    return lines.length ? `Course marking rubric reference\n${lines.join("\n")}` : "The course has no saved assessment-objective or marking-rubric items.";
}
function courseDifficultyText(audit) {
    const counts = { easy: 0, medium: 0, hard: 0, unassigned: 0 };
    for (const item of audit.items) {
        if (item.role !== "original")
            continue;
        const level = String(item.row.difficulty ?? "").toLowerCase();
        counts[["easy", "medium", "hard"].includes(level) ? level : "unassigned"] += 1;
    }
    return `Course-wide difficulty distribution: ${counts.easy} easy, ${counts.medium} medium, ${counts.hard} hard, ${counts.unassigned} unassigned. Compare balance with the official exam pattern when available, and report only question-specific difficulty errors.`;
}
const issueSchema = z.object({
    category: z.string().max(80).describe(`Allowed categories are ${CATEGORIES.join(", ")}.`),
    severity: z.enum(["critical", "major", "minor"]),
    issue: z.string().max(3000).describe("Exactly what is wrong."),
    evidence: z.string().max(3000).describe("Your working, the syllabus section, the exact wrong text, or the duplicate's id."),
});
const code = z.string().min(1).max(40).describe('The audit code, e.g. "qa-1a2b3c".');
const course = z.string().min(1).max(2000).describe("Course name (as on the Teacher dashboard), link or id.");
const MAX_PAGE_CHARS = 30_000;
    // The audit.
    server.registerTool("start_audit", {
        title: "Start a QA audit of a course",
        description: "Loads every question of a course (or of one sub-module) that is not archived, checks each in code (structure, answer key, KaTeX rendering, tags, topic, exact duplicates), and gives an audit code. Then complete the blind-answer pass before any full review. Needs the course's specification (syllabus) PDF and course structure PDF, both read in full with read_pdf first. Read any optional official mark-scheme PDF only after all blind answers are submitted. Changes nothing in Rigorup.",
        inputSchema: {
            course,
            syllabus_pdf: z.string().max(2000).optional().describe("Required: full path of the course's specification (official syllabus) PDF, every page read with read_pdf."),
            course_structure_pdf: z.string().max(2000).optional().describe("Required: full path of the course structure PDF (its modules, sub-modules and micro-modules), every page read with read_pdf."),
            mark_scheme_pdf: z.string().max(2000).optional().describe("Optional full path of an official paper mark-scheme PDF. Read it only after all questions have blind answers. Use it as an answer source only for a matching question."),
            sub_module: z.string().max(300).optional().describe("Only this sub-module (its name or id)."),
            new_audit: z.boolean().default(false).describe("true: start again even though an unfinished audit of this course is on this computer."),
        },
        annotations: { readOnlyHint: false, openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        const profile = await qaProfile(ctx);
        const courseId = await resolveCourse(ctx, args.course);
        const tree = await ctx.api.getCourseTree(courseId);
        const index = courseIndex(tree);
        let sub = null;
        if (args.sub_module?.trim()) {
            const wanted = args.sub_module.trim().toLowerCase();
            const id = idIn(wanted);
            const matches = [...index.subs.values()].filter((s) => s.id === id || s.title.toLowerCase() === wanted);
            if (matches.length !== 1)
                throw new UserFacingError(`${matches.length ? "Several" : "No"} sub-modules of ${tree.course_name} match "${args.sub_module.trim()}". Send its id from get_course_tree.`);
            sub = matches[0];
        }
        if (!args.new_audit) {
            const open = (await listAudits(ctx.config.stateDir)).filter((a) => a.course_id === courseId && !a.finished_at && (a.sub_module_id ?? null) === (sub?.id ?? null));
            if (open.length)
                throw new UserFacingError(`An unfinished audit of this course is already on this computer: ${open.map((a) => `${a.code} (started ${a.created_at.slice(0, 10)})`).join(", ")}. Continue it with audit_status and audit_questions, or call start_audit with new_audit true to start again.`);
        }
        const wanted = [["specification", args.syllabus_pdf], ["course structure", args.course_structure_pdf]];
        const missing = wanted.filter(([, path]) => !path?.trim()).map(([what]) => what);
        if (missing.length)
            throw new UserFacingError(`Not started. A QA audit checks the course against its specification PDF and its course structure PDF: ask the reviewer for the ${missing.join(" and the ")} PDF.`);
        const [syllabus, courseStructure] = wanted.map(([what, path]) => {
            try {
                return normalisePdfPath(path);
            }
            catch (error) {
                throw new UserFacingError(`The ${what} PDF path is not usable: ${error instanceof Error ? error.message : "check it"}.`);
            }
        });
        for (const pdf of [syllabus, courseStructure]) {
            const source = await findSource(ctx.config.stateDir, pdf);
            if (!source || source.pages.length < source.page_count)
                throw new UserFacingError(`Not started. Read every page of ${pdf} with read_pdf first.`);
        }
        let markScheme = null;
        if (args.mark_scheme_pdf?.trim()) {
            try {
                markScheme = normalisePdfPath(args.mark_scheme_pdf);
            }
            catch (error) {
                throw new UserFacingError(`The official mark-scheme PDF path is not usable: ${error instanceof Error ? error.message : "check it"}.`);
            }
        }
        const rows = await loadRows(ctx, courseId, sub?.id ?? null);
        if (!rows.length)
            return `${tree.course_name} has no questions${sub ? ` in ${sub.title}` : ""} that are not archived. Nothing to audit.`;
        const hasWritten = rows.some((row) => row.has_parts || ["open_ended", "drawing"].includes(row.question_type));
        const courseRubric = hasWritten ? await ctx.api.getCourseRubric(courseId) : null;
        const audit = newAudit({ code: newCode(), courseTree: tree, rows, subModule: sub, syllabusPdf: syllabus, courseStructurePdf: courseStructure, markSchemePdf: markScheme, courseRubric, env: ctx.config.env, apiHost: apiHost(ctx.config), who: profile.email ?? profile.userId });
        await saveAudit(ctx.config.stateDir, audit);
        const kinds = {};
        for (const it of audit.items)
            kinds[it.kind] = (kinds[it.kind] ?? 0) + 1;
        const found = audit.items.filter((it) => it.auto.length).length;
        return [
            `Audit ${audit.code} started: ${tree.course_name}${sub ? `, sub-module ${sub.title}` : ""}.`,
            `${plural(audit.items.length, "question")}: ${kinds.mcq ?? 0} multiple choice, ${kinds.multi ?? 0} multi-select, ${kinds.written ?? 0} written, ${kinds.tree ?? 0} with parts.`,
            `Initial code checks identified possible issues in ${found} question${found === 1 ? "" : "s"}. Every question still receives a blind solve and full review.`,
            `Specification PDF: ${syllabus}. Course structure PDF: ${courseStructure}. Judge the syllabus by the first, and the module, sub-module and micro-module of every question by the second.`,
            markScheme ? `Official mark-scheme PDF: ${markScheme}. Read it after the blind answers are complete, once before the full review. Use it as an answer source only for matching questions.` : null,
            `The audit is kept on this computer: in a new chat, audit_status lists it.`,
            "",
            `Next: audit_questions with code "${audit.code}".`,
            "",
            AUDIT_RULES,
        ].join("\n");
    }));
    server.registerTool("audit_status", {
        title: "Where an audit stands",
        description: "Without a code: lists the audits on this computer. With a code: how far it got and what to call next. Use it to continue an audit in a new chat.",
        inputSchema: { code: code.optional() },
        annotations: { readOnlyHint: true },
    }, (args) => runTool(async (ctx) => {
        if (!args.code) {
            const audits = await listAudits(ctx.config.stateDir);
            if (!audits.length)
                return "No audits on this computer. Start one with start_audit.";
            return ["Audits on this computer (newest first):", ...audits.slice(0, 30).map((a) => `- ${a.code}: ${a.course_name}${a.sub_module_title ? `, ${a.sub_module_title}` : ""} (${a.env}), started ${String(a.created_at).slice(0, 10)}, ${a.finished_at ? "finished" : "not finished"}`)].join("\n");
        }
        return withAudit(ctx, args.code, async (audit) => {
            return statusText(audit);
        });
    }));
    server.registerTool("audit_questions", {
        title: "Next questions of the audit",
        description: `Shows the next questions of the audit (up to ${PAGE}). It completes the blind-answer pass for every question before showing any answer keys or explanations. Blind questions have options in a new order under new letters. Once all are answered, full questions are shown for review.`,
        inputSchema: { code },
        annotations: { readOnlyHint: false, openWorldHint: true },
    }, (args) => runTool(async (ctx) => withAudit(ctx, args.code, async (audit, index) => {
        await signedInOrg(ctx);
        const course = `Course: ${audit.course_name}. Syllabus: ${audit.syllabus_pdf ? `${audit.syllabus_pdf} (read it with read_pdf if you have not in this chat)` : "the course's current official syllabus"}.${audit.course_structure_pdf ? ` Course structure: ${audit.course_structure_pdf} (read it too).` : ""}\n${courseDifficultyText(audit)}`;
        const checking = audit.items.filter((it) => it.active && stageOf(it) === "check");
        const blind = audit.items.filter((it) => it.active && stageOf(it) === "blind");
        const images = [];
        if (!blind.length && checking.length) {
            const page = [];
            let size = 0;
            for (const item of checking) {
                if (page.length >= PAGE)
                    break;
                const imageStart = images.length;
                const text = fullSheet(item, index, await pictures(ctx, item, images));
                if (page.length && size + text.length > MAX_PAGE_CHARS) {
                    images.splice(imageStart);
                    break;
                }
                page.push(text);
                size += text.length;
            }
            const text = [
                `Audit ${audit.code}: ${page.length} answered question${page.length === 1 ? "" : "s"} to check in full (${checking.length} waiting).`,
                course,
                audit.mark_scheme_pdf ? `Official mark-scheme PDF: ${audit.mark_scheme_pdf}. Read it once with read_pdf before this full review if you have not already. Use it as an answer source only for a matching question; for unrelated questions, use it only as an example of marking conventions and exam style.` : null,
                courseRubricText(audit),
                `Check each by the rules below and send submit_checks with code "${audit.code}" and one check per question.`,
                "",
                page.join("\n\n"),
                "",
                AUDIT_RULES,
            ].join("\n");
            return images.length ? { text: `${text}\n\nThe pictures follow in order.`, images } : text;
        }
        if (!blind.length) {
            return `Every question is solved and checked. ${statusText(audit)}`;
        }
        const page = [];
        let size = 0;
        for (const item of blind) {
            if (page.length >= PAGE)
                break;
            const imageStart = images.length;
            const text = blindSheet(item, await pictures(ctx, item, images));
            if (page.length && size + text.length > MAX_PAGE_CHARS) {
                images.splice(imageStart);
                break;
            }
            item.shown_round = item.round;
            page.push(text);
            size += text.length;
        }
        await saveAudit(ctx.config.stateDir, audit);
        const done = audit.items.filter((it) => ["clean", "flagged", "inactive"].includes(stageOf(it))).length;
        const text = [
            `Audit ${audit.code}: ${page.length} question${page.length === 1 ? "" : "s"} to solve (${blind.length} left; ${done} of ${audit.items.length} done). Answer keys and explanations are hidden; the options are in a new order under new letters.`,
            course,
            audit.mark_scheme_pdf ? `Official mark-scheme PDF: ${audit.mark_scheme_pdf}. Do not read it or use its answers until every question has a blind answer.` : null,
            "Solve each independently from only what is shown. Submit a brief answer and only the essential working needed to verify it. Do not write a full explanation here. The explanation saved in Rigorup will be checked during the full review.",
            `Then call submit_answers with code "${audit.code}" and one answer per question: {"number": 12, "choice": "Q"} (every correct letter for multi-select, e.g. "P, S"); {"number": 13, "answer": "..."} for a written answer or a question with parts (briefly, each part); or "choice": "unclear" with a note saying why (a picture is unreadable, no option fits, two fit).`,
            "",
            page.join("\n\n"),
        ].join("\n");
        return images.length ? { text: `${text}\n\nThe pictures follow in order.`, images } : text;
    })));
    server.registerTool("submit_answers", {
        title: "Send your blind answers",
        description: "Records concise independent answers. Once every question has a blind answer, the full review phase begins and reveals saved answers and explanations.",
        inputSchema: {
            code,
            answers: z
                .array(z.object({
                number: z.number().int().min(1),
                choice: z.string().max(40).optional().describe('The letter(s) you chose, or "unclear".'),
                answer: z.string().max(4000).optional().describe("A written answer (or each part's), briefly."),
                note: z.string().max(1000).optional(),
            }))
                .min(1)
                .max(20),
        },
        annotations: { readOnlyHint: false },
    }, (args) => runTool(async (ctx) => withAudit(ctx, args.code, async (audit) => {
        const recorded = [];
        const problems = [];
        for (const answer of args.answers) {
            const item = audit.items[answer.number - 1];
            if (!item || !item.active) {
                problems.push(`Q${answer.number}: not a question of this audit that is waiting for an answer.`);
                continue;
            }
            if (stageOf(item) !== "blind") {
                problems.push(`Q${answer.number}: already answered.`);
                continue;
            }
            if (item.shown_round !== item.round) {
                problems.push(`Q${answer.number}: not shown yet; call audit_questions.`);
                continue;
            }
            try {
                recordBlind(item, answer);
                recorded.push(item);
            }
            catch (error) {
                problems.push(error instanceof UserFacingError ? error.message : `Q${answer.number}: not recorded.`);
            }
        }
        await saveAudit(ctx.config.stateDir, audit);
        const lines = [`Recorded ${plural(recorded.length, "answer")}.`];
        if (problems.length)
            lines.push("Not recorded:", ...problems.map((p) => `- ${p}`));
        if (recorded.length) {
            const blindLeft = audit.items.filter((item) => item.active && stageOf(item) === "blind").length;
            if (blindLeft) {
                lines.push("", `${plural(blindLeft, "question")} ${blindLeft === 1 ? "remains" : "remain"} for a blind answer. Continue with audit_questions. Saved answers and explanations stay hidden until the blind pass is complete.`);
            }
            else {
                lines.push("", "All blind answers are recorded.");
                if (audit.mark_scheme_pdf)
                    lines.push(`Read the official mark-scheme PDF now with read_pdf: ${audit.mark_scheme_pdf}. Use it as an answer source only for a matching question.`);
                lines.push(`Next: audit_questions with code "${audit.code}" for the full review.`);
            }
        }
        return lines.join("\n");
    })));
    server.registerTool("submit_checks", {
        title: "Send your full checks",
        description: "Records your full check of each answered question, including the syllabus point and evidence for every error. No question or test is changed.",
        inputSchema: {
            code,
            checks: z
                .array(z.object({
                number: z.number().int().min(1),
                syllabus: z.enum(["in", "out"]),
                syllabus_point: z.string().max(600).optional().describe('Required for "in": the syllabus statement it tests, quoted with its section number.'),
                issues: z.array(issueSchema).max(12).default([]),
                key_note: z.string().max(2000).optional().describe("When your blind answer differed from the key and there is no issue: why the key is right, with working."),
            }))
                .min(1)
                .max(20),
        },
        annotations: { readOnlyHint: false },
    }, (args) => runTool(async (ctx) => withAudit(ctx, args.code, async (audit, index) => {
        const accepted = [];
        const problems = [];
        for (const check of args.checks) {
            const item = audit.items[check.number - 1];
            if (!item || !item.active || stageOf(item) !== "check") {
                problems.push(`Q${check.number}: ${item && stageOf(item) === "blind" ? "answer it blind first (audit_questions, submit_answers)" : "not waiting for a check"}.`);
                continue;
            }
            try {
                item.check = validateCheck(item, check, index);
                settle(audit, item);
                accepted.push(item);
            }
            catch (error) {
                problems.push(`Q${check.number}, not accepted:\n${error instanceof UserFacingError ? error.message : "it could not be read"}`);
            }
        }
        await saveAudit(ctx.config.stateDir, audit);
        const clean = accepted.filter((it) => stageOf(it) === "clean").length;
        const flagged = accepted.filter((it) => stageOf(it) !== "clean").length;
        const lines = [`Accepted ${plural(accepted.length, "check")}: ${clean} with no problems, ${flagged} with problems.`];
        if (problems.length)
            lines.push("", "Send these again, corrected:", ...problems.map((p) => `- ${p}`));
        const left = audit.items.filter((it) => it.active && ["blind", "check"].includes(stageOf(it))).length;
        lines.push("", left ? `Next: audit_questions with code "${audit.code}" (${plural(left, "question")} left).` : `Every question is solved and checked. Next: write_report with code "${audit.code}".`);
        return lines.join("\n");
    })));
    server.registerTool("write_report", {
        title: "Write the Excel report",
        description: "Writes one Excel sheet listing only questions with errors, using the six requested columns, and reads it back to verify the file. Refuses to export until every question has completed the blind-answer and full-review checks.",
        inputSchema: {
            code,
            folder: z.string().max(2000).optional().describe("Folder for the report; default Documents/Rigorup QA/<course>."),
        },
        annotations: { readOnlyHint: false },
    }, (args) => runTool(async (ctx) => withAudit(ctx, args.code, async (audit, index) => {
        const open = audit.items.filter((it) => it.active && ["blind", "check"].includes(stageOf(it)));
        if (open.length)
            throw new UserFacingError(`${plural(open.length, "question")} of the audit ${open.length === 1 ? "is" : "are"} not finished (${open.slice(0, 15).map((it) => `Q${it.number}: ${stageOf(it) === "check" ? "full review" : "blind answer"}`).join(", ")}${open.length > 15 ? ", …" : ""}). Continue the audit first so no question is skipped.`);
        const folder = args.folder?.trim() || (audit.report_path ? audit.report_path.replace(/[\\/][^\\/]*$/, "") : undefined);
        const written = await writeReport(audit, index, folder);
        audit.report_path = written.path;
        audit.report_at = new Date().toISOString();
        audit.finished_at = audit.report_at;
        await saveAudit(ctx.config.stateDir, audit);
        const c = counts(audit);
        const lines = [
            `Report written and read back: ${written.path}`,
            `${plural(c.originals.length, "question")} checked; ${plural(c.flagged.length, "question")} with errors (${plural(written.rows, "row")} in the Error Questions sheet).`,
        ];
        if (written.cut.length)
            lines.push(`Very long cells were cut to fit Excel (${written.cut.slice(0, 5).join(", ")}).`);
        lines.push("", "This audit is read-only. No question, test, or other Rigorup data was changed.");
        return lines.join("\n");
    })));
    // ---------------------------------------------------------------------------------------------------------
    server.registerPrompt("qa_course", {
        title: "Check a course's questions",
        description: "Check every question in a Rigorup course and create one Excel sheet containing only the questions with errors.",
        argsSchema: {
            course: z.string().optional().describe("Course name, link or id (or say it in chat)"),
            syllabus: z.string().optional().describe("Full path of the course's specification (official syllabus) PDF"),
            course_structure: z.string().optional().describe("Full path of the course structure PDF"),
            mark_scheme_pdf: z.string().optional().describe("Optional full path of an official paper mark-scheme PDF. Read after the blind answers are complete."),
            sub_module: z.string().optional().describe("Only this sub-module (leave empty for the whole course)"),
            notes: z.string().optional().describe("Anything else for the AI"),
        },
    }, (args) => ({ messages: [{ role: "user", content: { type: "text", text: qaCoursePrompt(args) } }] }));

}
