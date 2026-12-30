import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { withArgumentHints } from "./arguments.js";
import { envLine } from "./config.js";
import { fileLock } from "./auth/lock.js";
import { SignedOutError, UserFacingError } from "./errors.js";
import { acceptedAsPrinted, askAsPrinted } from "./approval/flags.js";
import { matchProblems, referenceOptions, registerTextbookTools, textbookProblems, textbookStart } from "./questions/textbook.js";
import { createQuestionsPrompt, createTextbookPrompt, diagnosticPrompt, fixQuestionPrompt, importExamPrompt, MCP_ROUTING_INSTRUCTIONS, QUESTION_RULES, REVIEW_RULES, SYLLABUS_RULES, TEST_RULES } from "./guidance.js";
import { cropPdf, MAX_PAGES_TEXT_ONLY, MAX_PAGES_WITH_IMAGES, readPdf } from "./pdf/reader.js";
import { drawPicture, MAX_SVG_LENGTH } from "./pictures/draw.js";
import { registerImageTools, generateReference } from "./pictures/tools.js";
import { assertDrawingKind, classifyReference, REFERENCE_KINDS, rasterEvidence } from "./pictures/workflow.js";
import { approvalProblems, bindApprovals, registerPicture } from "./pictures/approval.js";
import { registerPictureRequests } from "./pictures/requests.js";
import { figureJob, registerFigureTools } from "./pictures/figure-tools.js";
import { registerApprovalTools } from "./approval/tools.js";
import { bindApprovalKeys } from "./approval/signing.js";
import { assertOfficialSource } from "./approval/specification.js";
import { assertDetail, assertMethod, enforced, FigureError, figureCapacity, figureProblems, figuresAt, inventoryGaps, isExact, jobScan, mappedFigures, refuseFigures, requireFigure, sourcePdf } from "./pictures/figures.js";
import { assertReady, assertTries, gateLines, imageGate, openFlags, qualityStatus, questionLedger, recordRefusal, registerLedgerTools } from "./questions/ledger.js";
import { assertExplanations, layoutRepairs } from "./questions/explanation-gate.js";
import { MAX_REPAIRS, repairQuestion } from "./questions/repair.js";
import { treeTableProblems } from "./questions/tables.js";
import { explanationSheet, findReview, judge, picturePreview, pictureLinks, questionVersion, recordReview, reopenExplanationReview, REVIEW_PAGE, REVIEW_TYPES, reviewReference, reviewSheet, reviewState, reviewSummary, setReviewReference, syllabusCount, voidReviews, writtenParts, writtenSheet } from "./questions/review.js";
import { freshTree, groupRows, importReport, keyOf, pictureProblems } from "./questions/save.js";
import { addTests, findSets, recordSet, repairSetClassifications, setKind, setPendingTest, setsForJob } from "./questions/sets.js";
import { diagnosticEvidence, diagnosticPlan, diagnosticProblems, diagnosticSetProblems, DIAGNOSTIC_MINUTES } from "./questions/diagnostics.js";
import { contentSimilarity, courseMap, distributionLine, duplicateProblems, explanationProblems, fingerprint, hasPicture, hasTable, literalNewlineProblems, mappingProblems, microModuleProblems, mathsProblems, questionExplanation, rowTextProblems, similarQuestions, comparisonsFor, treeExplanationProblems, treeMappingProblems, treeMathsProblems } from "./questions/quality.js";
import { capacityProblems, findJob, jobLine, jobOfQuestion, keyOfQuestion, jobPlan, jobState, paperJobsFor, paperLine, paperState, planText, saveJob, startJob, topicJobsFor } from "./questions/jobs.js";
import { checkReference, comparable, countPictureQuestions, examImageEstimate, isMcqPaper, isPastPaper, pageText, pdfKey, questionNumberFromText, recordRead, findSource } from "./questions/sources.js";
import { topicLines } from "./questions/topics.js";
import { compactNumbers, inventoryProblems, labelTokens, paperTypeProblems, questionNumber, sameTreeIdentity, schemeProblems, schemeTextVerified, showLabel, structureProblems, visualTags } from "./questions/papers.js";
import { courseCodeCheck, courseCodes } from "./questions/syllabus.js";
import { askCourse, CHOOSE_NEXT, onlyCourse, recordCandidates, checkCourseConfirmation, parseCourseSelector, matchingCourses, searchCourses } from "./questions/course-selection.js";
import { generatedTags, paperTags, subModuleTags, withTreeTags } from "./questions/tags.js";
import { buildTestData, COMPREHENSIVE_MINUTES, FOCUSED_TESTS, focusedName, paperChoiceVariants, pastPaperName, chooseFocused, testRow, topicNode } from "./questions/tests.js";
import { registerQaTools } from "./qa/tools.js";
import { AUDIT_RULES, SERVER_INSTRUCTIONS as QA_SERVER_INSTRUCTIONS } from "./qa/guidance.js";
export const VERSION = "0.16.0";
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
/** The id in a pasted link or id, or null when there is none (then it is a name). */
export function idIn(input) {
    return UUID.exec(input)?.[0].toLowerCase() ?? null;
}
export function courseLine(c) {
    const facts = [c.board, c.qualification, c.tier, c.subject].filter((f) => f && f.trim()).join(", ");
    return `- ${c.title?.trim() || "(no title)"}${facts ? ` (${facts})` : ""}${c.status ? `, ${c.status}` : ""} [${c.id}]`;
}
/**
 * A course from its link, id or exact name. Ambiguous or partial names require confirmation.
 */
export async function resolveCourse(ctx, input) {
    const selector=parseCourseSelector(input);
    const id = idIn(selector.explicit ? selector.id ?? "" : input);
    if(selector.id && !id) throw new UserFacingError("Provide a valid course ID.");
    if (id) {
        if ((String(selector.explicit ? selector.id : input).match(new RegExp(UUID.source, "gi")) ?? []).length !== 1)
            throw new UserFacingError("Provide one confirmed course ID or link.");
        const org = await signedInOrg(ctx);
        if(selector.explicit && !ctx.api.getCourseById)
            throw new UserFacingError("Course details cannot be verified for this selector.");
        if (ctx.api.getCourseById) {
            const row = await ctx.api.getCourseById(org, id);
            if (!row || row.id.toLowerCase() !== id || !row.title?.trim())
                throw new UserFacingError("The course ID could not be verified for this organisation.");
            if(selector.explicit && !matchingCourses([row],selector).length)
                throw new UserFacingError("The course ID does not match the supplied course details.");
            await recordCandidates(ctx.config?.stateDir, org, [row]);
        }
        await checkCourseConfirmation(ctx.config?.stateDir, org, id);
        return id;
    }
    const org = await signedInOrg(ctx);
    const rows = await searchCourses(ctx.api, org, selector);
    const exact=onlyCourse(rows,selector);
    if(exact) {
        await recordCandidates(ctx.config?.stateDir,org,[exact]);
        await checkCourseConfirmation(ctx.config?.stateDir, org, exact.id.toLowerCase());
        return exact.id;
    }
    await recordCandidates(ctx.config?.stateDir, org, rows);
    if (!rows.length)
        throw new UserFacingError(`No course of this account's school has a title with "${input.trim().slice(0, 100)}". Check the name, or paste the course link from the Teacher dashboard.`);
    if (ctx.config?.stateDir) await askCourse(ctx.config.stateDir, org, rows);
    throw new UserFacingError([`${rows.length}${rows.length === 20 ? "+" : ""} courses match "${input.trim().slice(0, 100)}". The reviewer must confirm which one. ${ctx.config?.stateDir ? CHOOSE_NEXT : ""}`, ...rows.map(courseLine)].join("\n"));
}
const course = z.string().min(1).max(2000).describe("Course name exactly as the reviewer wrote it (a status after it, such as (draft), is understood), link or id.");
const pdfPath = z.string().min(1).max(2000).describe("Full path of the PDF on this computer, e.g. C:\\Users\\me\\Downloads\\paper.pdf");
/** The backend checks every field; these descriptions steer the AI towards a first-time pass. */
const rowSchema = z
    .object({
    key: z.union([z.string().max(100), z.number()]).optional().describe('Your id for this question, e.g. "q1". Problems are reported by this key.'),
    title: z.string().optional().describe("Short descriptive title that does not give the answer away."),
    content: z.string().describe("Question text (Markdown; maths as \\( x^2 \\) or $x^2$)."),
    question_type: z.enum(["multiple_choice", "multi_select", "open_ended"]),
    difficulty: z.enum(["easy", "medium", "hard"]).optional(),
    explanation: z.string().optional().describe('Required on multiple_choice and multi_select, new or copied: the teaching explanation with the headings Concept:, Key terms:, How to approach:, Given:, To find:, Step 1: ..., ending exactly "Therefore, The correct answer is B." (see "Explanations").'),
    answer_options: z.array(z.object({ text: z.string() }).loose()).describe('Options as [{"text": "..."}]; [] for open_ended.'),
    correct_answers: z.array(z.number().int()).optional().describe("Positions of the correct options, from 0. Exactly one for multiple_choice."),
    module_id: z.string().optional(),
    sub_module_id: z.string().optional(),
    micro_module_id: z.string().optional().describe("Required on every question: the micro-module it tests, from get_course_tree."),
    tags_jsonb: z.array(z.string()).optional().describe("Leave out: the server sets every question's tags."),
    image_url: z.string().optional().describe("A link returned by crop_pdf_picture, draw_picture or upload_picture_candidate."),
    source_figure: z.string().max(20).optional().describe("The recorded source figure (record_source_figures) its picture was made for. The server also reads it from the picture's own record. Not saved in Rigorup."),
    passage_key: z.string().optional().describe("Key of the passage in passages that this question uses."),
    syllabus_point: z.string().max(600).optional().describe('New questions (source ai_generated) only, and required there: the syllabus statement the question tests, quoted from the syllabus PDF with its section number when you have it, e.g. "1.1 Experiments: laboratory experiments". Kept for the review; not saved in Rigorup.'),
    reference: z
        .union([
        z.object({
            pdf: z.string().min(1).max(2000).describe("Full path of the reference PDF: one of the job's reference_pdfs, read with read_pdf."),
            page: z.number().int().min(1).describe("The page the reference question is printed on."),
            question: z.string().min(1).max(40).describe('Its number as printed, e.g. "4(b)" or "12".'),
            quote: z.string().min(1).max(400).describe("At least 6 of its words, copied exactly from that page."),
        }),
        z.string().max(300),
    ], { error: 'send reference as {"pdf", "page", "question", "quote"}, page as a number and the others as text' })
        .optional()
        .describe('New questions (source ai_generated): the reference question this one closely mirrors (same concept, assessment objective, difficulty, structure and approach, with new values, wording or context), as {pdf, page, question, quote}. The server checks the page, the number and the quote in the PDF itself; at least 60% of the job\'s questions need a verified reference. Kept on this computer; not saved in Rigorup.'),
})
    .loose();
const treeNode = z.record(z.string(), z.unknown());
/** A past paper's details. They become every saved question's tags (questions/tags.js). */
const paperSchema = z
    .object({
    kind: z.enum(["mcq", "open_ended"]).describe('"open_ended": any past paper open-ended questions are asked for, a multiple-choice paper included. "mcq" is also accepted for a multiple-choice paper: it is handled and tagged the same way.'),
    month: z.string().min(1).max(40).describe('The exam session as printed on the cover, e.g. "May/June", or "Specimen" for a specimen paper.'),
    year: z.union([z.string().min(1).max(10), z.number().int()]).describe('Four digits, e.g. "2025".'),
    paper_number: z.string().min(1).max(20).describe('e.g. "Paper 2".'),
    paper_code: z.string().min(1).max(20).describe('The syllabus code with its variant, e.g. "0610/22" (a specimen paper\'s has none, e.g. "0266/02").'),
})
    .describe("The past paper's details from its cover page. Every question saved in this call is tagged with them.");
const diagnosticIdentitySchema = z.object({
    board: z.string().min(1), qualification: z.string().min(1), subject: z.string().min(1),
    code: z.string().min(1), tier: z.string().min(1), exam_years: z.string().min(1),
    assessment_objectives: z.string().min(1),
});
const diagnosticIdentityEvidenceSchema = z.array(z.object({
    field: z.enum(["board", "qualification", "subject", "code", "tier", "exam_years", "assessment_objectives"]),
    page: z.number().int().min(1), quote: z.string().min(1).max(600),
}));
const diagnosticBlueprintQuestionsSchema = z.array(z.object({
    key: z.string().regex(/^q([1-9]|1\d|20)$/),
    sub_module_id: z.string().min(1), syllabus_point: z.string().min(1),
    evidence: z.object({ page: z.number().int().min(1), quote: z.string().min(1).max(600) }).optional(),
})).length(20);
const diagnosticBlueprintSchema = z.object({
    identity: diagnosticIdentitySchema,
    identity_evidence: diagnosticIdentityEvidenceSchema.default([]),
    questions: diagnosticBlueprintQuestionsSchema,
});
const savePassagesSchema = z.array(z.object({ key: z.string().min(1).max(100), content: z.string().min(1) })).max(500);
const saveQuestionsPayloadSchema = z.object({
    questions: z.array(rowSchema).min(1).max(2000),
    passages: savePassagesSchema.default([]),
    paper: paperSchema.optional(),
});
const reviewAnswersSchema = z.array(z.object({
    number: z.number().int().min(1).describe("The review number, e.g. 3 for Review 3."),
    choice: z.string().min(1).max(40).describe('The letter you chose, e.g. "Q"; every correct letter for a multi-select question, e.g. "P, S"; or "unclear".'),
    syllabus: z.enum(["in", "out"]).describe('"in": a student of this course can answer it with only its official syllabus content. "out": it needs something beyond the syllabus (another board, a higher level or another tier, a term or method the syllabus does not list); say what in note.'),
    note: z.string().max(1000).optional().describe("Why, when you disagree with the question, answer unclear, or judge it out of syllabus."),
})).min(1).max(500);
const explanationChecksSchema = z.array(z.object({
    number: z.number().int().min(1).describe("The review number, e.g. 3 for Review 3."),
    explanation: z.enum(["consistent", "inconsistent"]).describe('"consistent": correct from start to end, and it agrees with the key and the last line. "inconsistent": say which step in note.'),
    reference: z.enum(["similar", "not_similar", "none"]).describe('"similar": it closely mirrors its reference question. "not_similar": it does not (say how in note). "none": it has no reference.'),
    matches: z.object({ concept: z.boolean(), structure: z.boolean(), difficulty: z.boolean(), assessment: z.boolean() }).optional()
        .describe('Only for a question of a textbook job with a reference: whether it matches the reference in concept, structure, difficulty and way of assessing. "similar" needs all four.'),
    same_as: z.array(z.string().max(100)).max(10).optional()
        .describe('Required when the sheet lists earlier questions to compare with: the keys of those that test the same thing, only in other words, e.g. ["q3"]; [] when none does.'),
    note: z.string().max(1000).optional().describe("Why, when the explanation is inconsistent or the question does not mirror its reference."),
})).min(1).max(500);
const setCodesSchema = z.array(z.string().regex(/^qs-[0-9a-f]{6}$/i)).min(1).max(200);
const inventoryQuestionsSchema = z.array(z.object({
    number: z.string().min(1).max(10).describe("The question's number as printed, e.g. 3."),
    page: z.number().int().min(1).describe("The page its number is printed on."),
    marks: z.number().int().min(0).max(500).describe("Its marks, or the sum of its parts' marks."),
    question_type: z.enum(["multiple_choice", "multi_select", "open_ended", "drawing", "composite"]).optional()
        .describe("Specify the printed question type for mixed-format papers."),
    diagram: z.boolean().optional().describe("A question without parts uses a figure, graph or photo."),
    parts: z.array(z.object({
        label: z.string().min(1).max(20).describe("Part label as printed, e.g. b(ii)."),
        page: z.number().int().min(1),
        marks: z.number().int().min(0).max(500),
        diagram: z.boolean().optional().describe("This part uses a figure, graph or photo."),
    })).max(100).optional().describe("Answerable parts in order, when present."),
})).min(1).max(200);
const inventoryGroupsSchema = z.array(z.object({
    choose: z.number().int().min(1).max(200).describe("Number of alternatives the candidate answers."),
    questions: z.array(z.string().min(1).max(10)).min(2).max(200).describe("All question numbers in the choice group."),
})).max(20);
const inventoryPayloadSchema = z.object({
    questions: inventoryQuestionsSchema,
    choice_groups: inventoryGroupsSchema.optional(),
});
/** Parse either the original nested MCP arguments or their flat JSON-string equivalent. */
function structuredPayload(args, jsonField, fields, schema, label) {
    const directFields = fields.filter((field) => args[field] !== undefined && args[field] !== null);
    let raw;
    if (args[jsonField] !== undefined && args[jsonField] !== null) {
        if (directFields.length)
            throw new UserFacingError(`Send either ${jsonField} or the nested ${directFields.join(", ")} fields, not both.`);
        try {
            raw = JSON.parse(args[jsonField]);
        }
        catch {
            throw new UserFacingError(`${jsonField} must contain valid JSON.`);
        }
    }
    else {
        raw = fields.length === 1 ? args[fields[0]] : Object.fromEntries(directFields.map((field) => [field, args[field]]));
    }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
        const details = parsed.error.issues.slice(0, 6).map((issue) => `${issue.path.length ? issue.path.join(".") : "payload"}: ${issue.message}`);
        throw new UserFacingError(`Invalid ${label}: ${details.join("; ")}${parsed.error.issues.length > 6 ? "; …" : ""}`);
    }
    return parsed.data;
}
const axisSchema = z
    .object({
    label: z.string().min(1).max(60).describe('Quantity and unit, e.g. "Temperature / °C".'),
    min: z.number(),
    max: z.number(),
    step: z.number().positive().optional().describe("Gap between numbered marks; leave out to choose one."),
})
    .describe("An axis: label, min, max (and step).");
/** One picture for draw_picture. The fields each kind needs are checked in pictures/draw.js. */
const panelSchema = z
    .object({
    kind: z.enum(["line_graph", "bar_chart", "diagram"]).describe("line_graph and bar_chart are drawn from your numbers; diagram is your own simple SVG."),
    title: z.string().max(80).optional().describe("Short title above the picture (optional)."),
    x_axis: axisSchema.optional().describe("line_graph only: the horizontal axis."),
    y_axis: axisSchema.optional().describe("line_graph and bar_chart: the vertical axis."),
    lines: z
        .array(z.object({
        label: z.string().max(30).optional().describe("Needed when there is more than one line; shown in the key."),
        points: z.array(z.object({ x: z.number(), y: z.number() })).min(2).max(80).describe("From left to right, inside the axes."),
    }))
        .min(1)
        .max(4)
        .optional()
        .describe("line_graph only: up to 4 lines, drawn in black with different dashes and markers."),
    x_label: z.string().max(60).optional().describe('bar_chart only: what the bars are, e.g. "Gas".'),
    bars: z
        .array(z.object({ label: z.string().min(1).max(30), value: z.number() }))
        .min(2)
        .max(12)
        .optional()
        .describe("bar_chart only: one bar per category, in order."),
    svg: z
        .string()
        .max(MAX_SVG_LENGTH)
        .optional()
        .describe('diagram only: SVG with a viewBox, drawn in black lines, shapes and text (font-size large enough to read; the tool says if it is not). No <image>, scripts or links. Simple line diagrams only, e.g. a Punnett square, food web, circuit, ray or force diagram, apparatus outline.'),
})
    .loose();
/** Tags for new and adapted questions, from each question's sub-module in the course. */
function generatedTagger(tree, rows, paperDetails) {
    const titles = new Map(tree.modules.flatMap((m) => m.sub_modules).map((s) => [s.id.toLowerCase(), s.title?.trim() ?? ""]));
    const unknown = rows.map((row, i) => (titles.get(String(row.sub_module_id).toLowerCase()) ? null : keyOf(row, i))).filter(Boolean);
    if (unknown.length)
        throw new UserFacingError(`Nothing saved. The sub_module_id of these questions is not a titled sub-module of this course (check get_course_tree): ${unknown.slice(0, 30).join(", ")}`);
    return (row) => generatedTags(row, titles.get(String(row.sub_module_id).toLowerCase()), paperDetails);
}
/** Every result starts with the environment line (or a not-set-up line). */
function headerFor(getContext) {
    try {
        return envLine(getContext().config);
    }
    catch {
        return "Rigorup (not set up)";
    }
}
async function run(getContext, work, notice) {
    const update = notice?.();
    const header = update ? `${headerFor(getContext)}\n${update}` : headerFor(getContext);
    try {
        const ctx = getContext();
        bindApprovalKeys(ctx.config?.stateDir, ctx.approvalKeys);
        const out = await work(ctx);
        if (typeof out === "string")
            return { content: [{ type: "text", text: `${header}\n\n${out}` }] };
        if (out.structuredContent)
            return { content: [{ type: "text", text: `${header}\n\n${out.text}` },
                ...(out.images ?? []).map(i => ({type:"image",data:i.data.toString("base64"),mimeType:i.mimeType}))], structuredContent: out.structuredContent };
        return {
            content: [
                { type: "text", text: `${header}\n\n${out.text}` },
                ...out.images.map((i) => ({ type: "image", data: i.data.toString("base64"), mimeType: i.mimeType })),
            ],
        };
    }
    catch (error) {
        const message = error instanceof UserFacingError || error instanceof RangeError
            ? error.message
            : "Something went wrong in the Rigorup MCP. Try again; if it keeps failing, restart your AI tool.";
        if (!(error instanceof UserFacingError))
            console.error("[rigorup-mcp]", error instanceof Error ? error.name : "error");
        return { content: [{ type: "text", text: `${header}\n\n${message}` }], isError: true, ...(error?.structuredContent ? { structuredContent: error.structuredContent } : {}) };
    }
}
async function signedInOrg(ctx) {
    const status = await ctx.session.status();
    if (!status.signedIn)
        throw new SignedOutError("Not signed in to Rigorup. Run sign_in first.");
    const org = status.profile.organizationId;
    if (!org)
        throw new UserFacingError("This account has no organisation, so it cannot save questions. Sign in with your Rigorup academic team account.");
    return org;
}
async function diagnosticOrg(ctx) {
    const org = await signedInOrg(ctx);
    const type = await ctx.api.getDiagnosticOrgType(org);
    if (type !== "coaching" && type !== "publisher")
        throw new UserFacingError("Diagnostic tests are available to Coaching and Publisher organisations. Your organisation's eligibility could not be confirmed.");
    return org;
}
/** Flags GET /tree adds; the rest is what PATCH /parts itself saves back (status, school and course included). */
const LOAD_FLAGS = ["in_use", "locked", "live_assignments"];
/** Who/when fields left out of what the AI reads, to keep it short. Kept when saving. */
const NOISE = ["organization_id", "course_id", "user_id", "created_by", "created_at", "updated_at"];
const without = (tree, keys) => Object.fromEntries(Object.entries(tree).filter(([k]) => !keys.includes(k)));
/** The tree to save, as the backend's own parts edit saves it. */
export function editableTree(tree) {
    return without(tree, LOAD_FLAGS);
}
/** source_figure is for the server's checks only: Rigorup refuses fields it does not know. */
const withoutFigures = (node) => {
    if (!node || typeof node !== "object") return node;
    const { source_figure: _, ...rest } = node;
    return Array.isArray(rest.parts) ? { ...rest, parts: rest.parts.map(withoutFigures) } : rest;
};
const MAX_QUESTION_TEXT = 60_000;
export function questionReport(tree) {
    const lines = [
        `Question: ${tree.title?.trim() || "(no title)"} [${tree.id}]`,
        `Status: ${tree.status ?? "unknown"}. updated_at: ${tree.updated_at}`,
    ];
    if (tree.locked)
        lines.push("Locked: it is on a live assignment, so nothing about it can change until that closes.");
    else if (tree.in_use)
        lines.push("In use: students have answered it, so only text and marking can change (not marks or shape).");
    else
        lines.push("It can be changed with fix_question.");
    const json = JSON.stringify(without(tree, [...LOAD_FLAGS, ...NOISE]), null, 2);
    lines.push("", json.length > MAX_QUESTION_TEXT ? `${json.slice(0, MAX_QUESTION_TEXT)}\n… (cut: the question is very long)` : json);
    return lines.join("\n");
}
const FIX_HINTS = {
    stale: "Someone saved this question after you opened it. Call get_question again, apply the fix to the new version and send it again.",
    question_in_use: "Students have answered this question: change only text, model answers and mark schemes, not marks or parts.",
    question_in_live_assignment: "It is on a live assignment. Tell the reviewer; it can be fixed after the assignment closes.",
};
const MAX_TREES = 25;
const nextStep = (env) => `Next: the reviewer opens the Teacher dashboard (${env}) → Question database, filters Draft, reviews and publishes.`;
/** A saved question the review can check: one multiple-choice item with no parts. */
const reviewable = (tree) => REVIEW_TYPES.has(tree.type ?? tree.question_type) && !(Array.isArray(tree.parts) && tree.parts.length);
/**
 * Keeps the saved multiple-choice questions for the review, with the course's name and each new question's
 * syllabus point (null for a copied one), and tells the AI to run it now.
 */
async function reviewLine(ctx, { courseId, courseName, source, ids, points, refs = [], kind = "mcq" }) {
    if (!ids.length)
        return { code: null, text: null };
    const what = kind === "open_ended"
        ? `the ${ids.length} open-ended question${ids.length === 1 ? "" : "s"} saved in this call, part by part`
        : `the ${ids.length} multiple-choice question${ids.length === 1 ? "" : "s"} saved in this call`;
    try {
        const code = await recordReview(ctx.config.stateDir, { courseId, courseName, source, ids, points, refs, kind });
        return { code, text: `Review: call review_questions with review_code "${code}" now, to check ${what}.` };
    }
    catch {
        return { code: null, text: `Review: it could not be set up on this computer, so tell the reviewer to check ${what} by hand.` };
    }
}
const SET_NEXT = {
    topic: "it makes the four Focused tests of each sub-module of these questions",
    practice: "it makes the adapted paper's comprehensive test, named by its month, year, paper number and code",
    past_paper: "it makes the paper's comprehensive test, named by its month, year, paper number and code",
};
/** True when a question or any of its parts has a mark scheme the AI wrote. */
function aiDrafted(node) {
    if (!node || typeof node !== "object")
        return false;
    if (node.rubric_source === "ai_drafted" || node.rubric?.rubric_source === "ai_drafted")
        return true;
    return (Array.isArray(node.parts) ? node.parts : []).some(aiDrafted);
}
/** Every sub-module a question or its parts sit under. */
function subModulesOf(node) {
    if (!node || typeof node !== "object")
        return [];
    const own = typeof node.sub_module_id === "string" && node.sub_module_id ? [node.sub_module_id] : [];
    return [...own, ...(Array.isArray(node.parts) ? node.parts : []).flatMap(subModulesOf)];
}
/**
 * Keeps the questions a save call saved as a question set for create_tests, and says how to make their tests.
 * saved: [{id, question}] in the order sent.
 */
async function setLine(ctx, { courseId, source, paper, saved, reviewCode, reviewCodes = null, jobCode = null, kind: chosen = null, inventory = false }) {
    if (!saved.length)
        return null;
    const kind = chosen ?? setKind(source, Boolean(paper));
    try {
        const code = await recordSet(ctx.config.stateDir, {
            courseId,
            kind,
            paper: paper ? paper.slice(0, 4) : null,
            ids: saved.map((s) => s.id),
            reviewCode,
            aiDrafted: saved.filter((s) => aiDrafted(s.question)).map((s) => s.id),
            subModules: saved.flatMap((s) => subModulesOf(s.question)),
            jobCode,
            extra: { review_codes: (reviewCodes ?? [reviewCode]).filter(Boolean), inventory },
        });
        const when = kind !== "topic"
            ? "When every question of this paper is saved and reviewed, call create_tests with the set codes of all this paper's saves, in order"
            : "When the review is finished with nothing flagged, call create_tests with this set code (and those of any other saves of this job)";
        return `Question set: "${code}" (${saved.length} question${saved.length === 1 ? "" : "s"}). ${when}: ${SET_NEXT[kind]}.`;
    }
    catch {
        return "Tests: the question set could not be kept on this computer, so tell the reviewer to make this job's tests on the Teacher dashboard.";
    }
}
/** A saved id is registered only when a set points to a review that actually contains it. */
async function registeredIds(ctx, code) {
    const ids = new Set();
    for (const set of await setsForJob(ctx.config.stateDir, code)) {
        for (const reviewCode of set.review_codes ?? [set.review_code]) {
            if (!reviewCode) continue;
            const review = await findReview(ctx.config.stateDir, reviewCode).catch(() => null);
            if (review?.course_id === set.course_id)
                for (const id of review.ids) if (set.ids.includes(id)) ids.add(id);
        }
    }
    return ids;
}
/** Save the exact server-side version used to validate each newly saved question. */
async function snapshotSaved(ctx, job, ids) {
    if (!job || !ids.length) return;
    const trees = await ctx.api.getTrees([...new Set(ids)]);
    const versions = new Map(trees.map((t) => [t.id, questionVersion(t)]));
    for (const item of Object.values(job.saved)) {
        if (!ids.includes(item.id)) continue;
        if (!versions.has(item.id))
            throw new UserFacingError("A saved question could not be reloaded. Check the course before retrying.");
        item.validation_version = versions.get(item.id);
    }
    await saveJob(ctx.config.stateDir, job);
}
/** Read supplied official scheme text again. Missing or unreadable pages remain unverified. */
async function readSchemePages(ctx, job) {
    const pages = new Map();
    if (job?.mode !== "exact" || !job.mark_scheme_pdf) return pages;
    const source = await findSource(ctx.config.stateDir, job.mark_scheme_pdf);
    for (const page of source?.pages ?? []) {
        try { pages.set(page, await pageText(job.mark_scheme_pdf, page)); } catch { /* requires human review */ }
    }
    // A scheme for another paper can contain similar answers. Require the paper code on its cover.
    const code = String(job.paper?.[3] ?? "").toLowerCase();
    if (!code || !String(pages.get(1) ?? "").toLowerCase().includes(code)) return new Map();
    return pages;
}
/** Lines that tell the AI which reviewed questions changed and must be reviewed again. */
function voidedLines(voided) {
    return voided.map((v) => `- Review ${v.number} of ${v.code} must be checked again (its earlier review no longer counts): call review_questions with review_code "${v.code}" and from ${v.number}.`);
}
/** The node of a question tree with this id (the question itself or one of its parts), or null. */
function nodeById(node, id) {
    if (!node || typeof node !== "object")
        return null;
    if (String(node.id ?? "").toLowerCase() === String(id).toLowerCase())
        return node;
    for (const part of Array.isArray(node.parts) ? node.parts : []) {
        const found = nodeById(part, id);
        if (found)
            return found;
    }
    return null;
}
const isSingleMcq = (node) => REVIEW_TYPES.has(node?.type ?? node?.question_type) && !(Array.isArray(node?.parts) && node.parts.length);
const sameValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** Validate MCQs in a tree edit only when their answer-bearing fields or question type changed. */
function changedTreeExplanationProblems(current, tree, where) {
    if (!tree || typeof tree !== "object")
        return [];
    const label = typeof tree.part_label === "string" && tree.part_label.trim() ? `${where} part ${tree.part_label.trim()}` : where;
    const previous = tree.id ? nodeById(current, tree.id) : current?.part_label === tree.part_label ? current : current?.parts?.find((p) => p.part_label === tree.part_label);
    const type = tree.type ?? tree.question_type;
    const changed = !previous || (previous.type ?? previous.question_type) !== type || ["explanation", "answer_options", "correct_answers", "rubric"].some((field) => !sameValue(previous[field], tree[field]));
    const own = changed && REVIEW_TYPES.has(type)
        ? explanationProblems({ question_type: type, answer_options: tree.answer_options, correct_answers: tree.correct_answers, explanation: questionExplanation(tree) }, label)
        : [];
    const parts = Array.isArray(tree.parts) ? tree.parts.flatMap((part) => changedTreeExplanationProblems(previous, part, label)) : [];
    return [...own, ...parts];
}
/**
 * The Quality Standards checks on what a fix changes: maths and typed \n in every changed text, and the explanation
 * of a multiple-choice node when its explanation, options, key, rubric or question type changes. A tree picture edit
 * leaves an older explanation alone, while every tree save and test creation checks all MCQ explanations.
 */
function fixProblems(current, args, paperJob = null) {
    const out = [];
    if (args.parts) {
        for (const p of args.parts) {
            const node = nodeById(current, p.id);
            const where = !node || node === current ? "question" : `part ${node.part_label ?? p.id}`;
            // A new mark scheme for an answerable part adds up to the part's marks (recalculated after any change).
            if (node && Array.isArray(p.marking_scheme) && p.marking_scheme.length) {
                const kids = Array.isArray(node.parts) && node.parts.length;
                const worth = Number(p.points ?? (kids ? node.own_points : node.points));
                const marks = p.marking_scheme.map((i) => Number(i?.marks));
                const total = marks.reduce((a, b) => a + b, 0);
                if (Number.isFinite(worth) && worth > 0 && marks.every(Number.isFinite) && total < worth)
                    out.push(`${where}: the mark scheme gives ${total} mark${total === 1 ? "" : "s"}; the part is worth ${worth}.`);
            }
            for (const field of ["content", "explanation"])
                if (typeof p[field] === "string")
                    out.push(...mathsProblems(p[field], `${where} ${field}`), ...literalNewlineProblems(p[field], `${where} ${field}`), ...treeTableProblems({ [field]: p[field] }, where));
            if (p.marking_scheme !== undefined || p.rubric_extras !== undefined)
                out.push(...treeMathsProblems({ marking_scheme: p.marking_scheme, rubric_extras: p.rubric_extras }, where));
            if (node && isSingleMcq(node) && ["explanation", "answer_options", "correct_answers", "rubric"].some((field) => p[field] !== undefined))
                out.push(...treeExplanationProblems({ ...node, ...p }, where));
        }
        return out;
    }
    const tree = args.tree;
    out.push(...treeMathsProblems(tree, "question"), ...treeTableProblems(tree, "question"));
    out.push(...changedTreeExplanationProblems(current, tree, "question"));
    // A question of a paper job keeps the paper question's parts and marks, and its scheme rules.
    if (paperJob) {
        const key = Object.entries(paperJob.saved).find(([, q]) => String(q.id).toLowerCase() === String(current.id).toLowerCase())?.[0];
        const inventory = paperJob.inventory?.questions.find((q) => q.number === key);
        if (inventory?.parts?.length) {
            out.push(...structureProblems(inventory, tree, `Question ${key}`));
            out.push(...schemeProblems(tree, { adapted: paperJob.mode === "adapted", hasScheme: Boolean(paperJob.mark_scheme_pdf) }, `Question ${key}`));
        }
    }
    return out;
}
/** The reference a job's question was saved with; before 0.15.0 only its review kept it. */
async function savedReference(ctx, entry) {
    const ref = entry?.reference ?? await reviewReference(ctx.config.stateDir, entry?.id);
    return ref ? { pdf: ref.pdf, page: ref.page, question: ref.question, quote: ref.quote } : null;
}
/**
 * Checks in the PDF the references that do not count: of questions changed since, or refused by an earlier release's
 * check. One counts only when its quote is found under its question. Whether the question mirrors it is judged in the review.
 */
async function recheckReferences(ctx, job) {
    if (job.kind === "diagnostic") return;
    for (const saved of Object.values(job.saved ?? {})) {
        if (saved.reference_verified) continue;
        const reference = await savedReference(ctx, saved);
        if (!reference) continue;
        const checked = await checkReference(ctx.config.stateDir, reference, job.reference_pdfs ?? [], referenceOptions(job));
        saved.reference = reference;
        saved.verified = saved.reference_verified = checked.verified === true;
    }
}
/** Refresh cached job totals from the stored questions; a changed question's reference is checked again. */
async function refreshJob(ctx, job) {
    const entries = Object.entries(job.saved ?? {});
    const trees = await ctx.api.getTrees(entries.map(([, q]) => q.id));
    const byId = new Map(trees.map((t) => [t.id, t]));
    for (const [key, saved] of entries) {
        const tree = byId.get(saved.id);
        if (!tree) throw new UserFacingError(`Job ${job.code}: saved question ${key} could not be loaded. Check it before creating tests.`);
        const version = questionVersion(tree);
        if (!saved.validation_version || saved.validation_version !== version) {
            saved.verified = false;
            saved.reference_verified = false;
            if (saved.diagnostic) saved.diagnostic.verified = false;
            if (job.kind === "paper") saved.scheme_verified = false;
            saved.validation_version = version;
        }
        if (enforced(job) && sourcePdf(job))
            saved.figures = [...new Set((await mappedFigures(ctx.config.stateDir, job, tree)).flatMap((m) => m.figures.map((f) => f.id)))];
        if (saved.fp) {
            const fp = fingerprint({ ...tree, syllabus_point: saved.fp.point }, key);
            if (fp.text !== saved.fp.text) {
                if (job.flags?.[key]) delete job.flags[key];
                saved.verified = false;
                saved.changed = true;
                if (saved.diagnostic) saved.diagnostic.verified = false;
                if (job.kind === "paper") saved.scheme_verified = false;
            }
            saved.fp = fp;
            saved.difficulty = tree.difficulty ?? null;
            saved.image = visualTags(tree).includes("image");
            saved.table = visualTags(tree).includes("table");
        }
    }
    await recheckReferences(ctx, job);
    await saveJob(ctx.config.stateDir, job);
    return job;
}
/** review_questions for open-ended questions: blind (stage 1) or with each part's mark scheme (stage 2, marking check). */
async function writtenReview(ctx, review, from, marking) {
    const total = review.ids.length;
    const last = Math.min(total, from + REVIEW_PAGE - 1);
    const blocks = [];
    const images = [];
    for (let n = from; n <= last; n++) {
        const tree = await ctx.api.getQuestion(review.ids[n - 1]);
        if (!tree) {
            blocks.push(`Review ${n}. It could not be opened (deleted, or this account cannot see it): skip it.`);
            continue;
        }
        const pictureLines = [];
        const links = [];
        const collect = (node) => {
            links.push(...pictureLinks(node));
            for (const kid of Array.isArray(node?.parts) ? node.parts : [])
                collect(kid);
        };
        collect(tree);
        for (const link of [...new Set(links)]) {
            try {
                images.push({ data: await picturePreview(await ctx.api.downloadPicture(link)), mimeType: "image/png" });
                pictureLines.push(`Picture: picture ${images.length} below.`);
            }
            catch (error) {
                pictureLines.push(`Picture: it could not be opened (${error instanceof UserFacingError ? error.message : "it is not a readable picture"}). Answer a part that needs it "unclear" and say so.`);
            }
        }
        blocks.push(writtenSheet(tree, n, { pictureLines, marking: marking ? (review.results?.[n]?.parts ?? {}) : null }));
        if (marking && review.refs?.[n - 1]) {
            const ref = review.refs[n - 1];
            let text = "";
            if (await findSource(ctx.config.stateDir, ref.pdf)) {
                try { text = await pageText(ref.pdf, ref.page); } catch { /* inspect the PDF manually */ }
            }
            blocks.push(`Reference: question ${ref.question}, page ${ref.page} of ${ref.pdf}. Quote: "${ref.quote}".` +
                (text.trim() ? `\nPage text: ${text.trim().slice(0, 4000)}` : "\nRead the source page by eye before judging similarity."));
        }
    }
    const course = `Course: ${review.course_name?.trim() || "(not recorded: use the course named in this chat)"}.`;
    const next = last < total ? [`After that, call review_questions with from ${last + 1}.`] : [];
    const text = marking
        ? [
            `Marking check of review ${review.code}: questions ${from}–${last} of ${total}. Each part is shown with its mark scheme beside your blind answer.`,
            course,
            'For every part judge the mark scheme: "agree" when it is correct, every marking point is creditworthy, its marks add up to the part\'s, it would give your correct answer full marks, and it allows the correct alternatives and partial credit; "disagree" when it is wrong, misses a point or alternative, or its marks do not add up, with a note; "unclear" when you cannot tell (an unreadable picture, a missing table), with a note. Never change an official scheme yourself: a disagreement is flagged for the reviewer.',
            'When a reference is shown, also judge whether the adapted question preserves its concept, approach and difficulty. Send reference "similar" or "not_similar" with a note explaining any mismatch.',
            `Then call check_marking with review_code "${review.code}" and one check per question, with every part, e.g. {"number": ${from}, "parts": [{"part": "(a)", "verdict": "agree"}]}.`,
            ...next,
            "",
            blocks.join("\n\n"),
        ].join("\n")
        : [
            `Review ${review.code}: questions ${from}–${last} of ${total}, open-ended, part by part. Mark schemes and model answers are hidden.`,
            course,
            "Answer every part again from only what is shown, as a careful student would, with the working a mark scheme would credit. Do not look back at what you wrote or saved earlier.",
            'Also judge the syllabus of each question: "in" when a student of this course can answer it with only its official syllabus content; "out" when it needs anything beyond it, with a note naming what.',
            `Then call answer_parts with review_code "${review.code}" and one answer per question, with every part, e.g. {"number": ${from}, "syllabus": "in", "parts": [{"part": "(a)", "answer": "..."}]}.`,
            ...next,
            "",
            blocks.join("\n\n"),
        ].join("\n");
    return images.length ? { text: `${text}\n\nThe pictures follow in order.`, images } : text;
}
/** The parts of review n's question, read from Rigorup; throws when it cannot be opened. */
async function partsOf(ctx, review, n) {
    if (n > review.ids.length)
        throw new UserFacingError(`${review.code} has ${review.ids.length} questions; Review ${n} is not one of them.`);
    const tree = await ctx.api.getQuestion(review.ids[n - 1]);
    if (!tree)
        throw new UserFacingError(`Review ${n} could not be opened (deleted, or this account cannot see it).`);
    return { tree, parts: writtenParts(tree).map((p) => p.label) };
}
const partLabel = (label) => showLabel(labelTokens(label));
/** Shown above the cover of a multiple-choice paper, so nobody stops at it or looks for another paper. */
const MCQ_PAPER_NOTICE = 'This is a multiple-choice paper. When open-ended questions are asked for, use it as it is, with its mark scheme (the answer key): start_job kind "paper", and keep every question multiple choice (question_type "multiple_choice"). Its test is made like any other open-ended paper\'s. Do not refuse it, and do not ask for another paper.';
const reviewCodesOf = (set) => [...new Set((Array.isArray(set.review_codes) && set.review_codes.length ? set.review_codes : [set.review_code]).filter(Boolean))];
/**
 * A paper this computer already has a job for is continued, never saved a second time: a chat that ended early (a
 * crash, a closed window) leaves drafts behind, and its codes with them, so they are given again here. A job whose
 * drafts were all deleted in Rigorup does not count.
 */
async function refuseSecondPaperJob(ctx, courseId, tags, mode) {
    for (const job of await paperJobsFor(ctx.config.stateDir, { courseId, paper: tags, mode })) {
        const ids = Object.values(job.saved).map((q) => q.id);
        if (ids.length && !(await ctx.api.getTrees(ids)).length)
            continue;
        const lines = [];
        for (const set of await setsForJob(ctx.config.stateDir, job.code)) {
            const reviews = [];
            for (const code of reviewCodesOf(set)) {
                const review = await findReview(ctx.config.stateDir, code).catch(() => null);
                reviews.push(`review ${code} (${!review ? "no longer on this computer" : reviewState(review).missing.length ? "review not finished" : "review finished"})`);
            }
            const tests = (set.tests ?? []).map((t) => t?.name).filter(Boolean);
            lines.push(`- Question set ${set.code}: ${reviews.join(", ") || "no review"}${tests.length ? `; test already made: ${tests.join(", ")}` : ""}`);
        }
        throw new UserFacingError([
            `Not started. ${tags.join(" ")} already has job ${job.code} in this course, so a new job would save its questions twice.`,
            paperLine(job),
            ...lines,
            `Tell the reviewer, then continue job ${job.code}: save only the questions still to save (job_code "${job.code}", the same paper details), finish the reviews, then call create_tests with all of its set codes. If its test is already made, there is nothing left to do. Only if the reviewer wants this paper made a second time, call start_job again with again_reason: their request.`,
        ].join("\n"));
    }
}
/** The same exam questions PDF for the same course: a new chat continues that job, it does not save 50 more drafts. */
async function refuseSecondTopicJob(ctx, courseId, examPdf, textbook = null) {
    for (const job of await topicJobsFor(ctx.config.stateDir, { courseId, examPdf, textbook })) {
        const ids = Object.values(job.saved).map((q) => q.id);
        if (!(await ctx.api.getTrees(ids)).length)
            continue;
        const sets = await setsForJob(ctx.config.stateDir, job.code);
        const tests = sets.flatMap((set) => (set.tests ?? []).map((t) => t?.name)).filter(Boolean);
        throw new UserFacingError([
            `Not started. ${textbook ? `"${textbook.sub_module.title}" of this textbook already has` : "These exam questions already have"} job ${job.code} in this course, so a new job would save the topic's questions twice.`,
            jobLine(job),
            ...(tests.length ? [`Tests already made: ${tests.join(", ")}.`] : []),
            `Call job_status with job_code "${job.code}" and continue it: save only what is missing, finish the reviews, then call create_tests. If everything is made, report that. Only if the reviewer asked for more questions, or for another topic, from the same PDF, call start_job again with again_reason: their request.`,
        ].join("\n"));
    }
}
/** Scans the source PDF for figures as the job starts, and says what to do with what was found. */
async function figureStart(ctx, job) {
    try {
        const source = await findSource(ctx.config.stateDir, sourcePdf(job));
        await jobScan(ctx.config.stateDir, job, source.page_count);
        await saveJob(ctx.config.stateDir, job);
    }
    catch { return "Source pictures: the PDF could not be scanned now. Call scan_source_figures before making any picture."; }
    const open = inventoryGaps(job).length;
    return open ? `Source pictures: ${job.figure_scan.pages.reduce((n, p) => n + p.regions.length, 0)} possible figures found in the source PDF. Call scan_source_figures, then record every one with record_source_figures before making pictures: each needed figure must get a picture of its own kind (a photograph stays a photograph), and no test is made while one is open.`
        : "Source pictures: the server found no figure in the source PDF. If you see one, record it with record_source_figures.";
}
/** A paper's cover that names another year or code than the one given: the details are not this paper's. */
async function coverProblems(pdf, [, year, , code]) {
    const cover = await pageText(pdf, 1).catch(() => "");
    const codes = [...new Set([...cover.matchAll(/\b(\d{4}\/\d{2})\b/g)].map((m) => m[1]))];
    const dated = cover.replace(/(?:©|\(c\)|\bcopyright\b)[^\n]{0,60}?\b20\d{2}\b/gi, " "); // the year of the copyright line is not the sitting's
    const years = [...new Set([...dated.matchAll(/\b(20\d{2})\b/g)].map((m) => m[1]))];
    return { problems: [...(codes.length && !codes.includes(code) ? [`the cover prints ${codes.join(", ")}, not ${code}`] : []), ...(years.length && !years.includes(year) ? [`the cover prints ${years.join(", ")}, not ${year}`] : [])],
        verified: { code: codes.includes(code), year: years.includes(year) } };
}
/** start_job kind "textbook": one sub-module, from the parts of a textbook that teach and test it. */
async function startTextbookJob(ctx, args) {
    if (!args.textbook_pdf)
        throw new UserFacingError("Not started. A textbook job needs textbook_pdf: the textbook's full path, opened with read_pdf.");
    if (args.exam_questions_pdf || args.revision_notes_pdf || args.reference_pdfs?.length)
        throw new UserFacingError('Not started. A textbook job takes its reference questions from the textbook: send only textbook_pdf, and resource_pdf when the reviewer gave one. For exam questions and revision notes use kind "new_mcqs".');
    const pdfs = [args.textbook_pdf, args.resource_pdf].filter(Boolean).map(pdfKey);
    if (new Set(pdfs).size !== pdfs.length)
        throw new UserFacingError("Not started. textbook_pdf and resource_pdf are the same file.");
    for (const [i, pdf] of pdfs.entries()) {
        const source = await findSource(ctx.config.stateDir, pdf);
        if (!source || (i === 1 && !source.pages.includes(1)))
            throw new UserFacingError(`Not started. Read ${i ? "page 1 of the resource PDF" : "the textbook's contents pages"} with read_pdf first: ${pdf}`);
        if (await isPastPaper(pdf))
            throw new UserFacingError(`Not started. ${pdf} is a past paper, not a ${i ? "resource for one sub-module" : "textbook"}.`);
    }
    const plan = jobPlan({ count: args.count, easy: args.easy, medium: args.medium, hard: args.hard, images: args.images, tables: args.tables, reason: args.plan_reason });
    await signedInOrg(ctx);
    const courseId = await resolveCourse(ctx, args.course);
    const courseTree = await ctx.api.getCourseTree(courseId);
    const { note, textbook } = await textbookStart(args, courseTree);
    if (!args.again_reason?.trim())
        await refuseSecondTopicJob(ctx, courseId, null, textbook);
    const job = await startJob(ctx.config.stateDir, { courseId, courseName: courseTree.course_name, plan, referencePdfs: [textbook.pdf], extra: { mode: "textbook", textbook } });
    return [
        `Job ${job.code} started for ${courseTree.course_name?.trim() || courseId}. Send job_code "${job.code}" with every save_questions call of this job.`,
        `Sub-module: "${textbook.sub_module.title}" (sub_module_id ${textbook.sub_module.id}), from ${textbook.sub_module.source}. Every question must be for it.`,
        ...(note ? [note] : []),
        `Plan: ${planText(plan)}`,
        `Next: search_textbook {"job_code": "${job.code}"}, read the pages it finds, then record_textbook_sections with the chapter, its worked examples and its exercises. References must come from those pages.`,
    ].join("\n");
}
/** start_job kind "paper": the paper (and its scheme) read, the details checked against the course, the mode clear. */
async function startPaperJob(ctx, args) {
    if (!args.paper_pdf || !args.paper)
        throw new UserFacingError("Not started. A paper job needs paper_pdf (the question paper, read with read_pdf) and paper (its details from the cover page).");
    if (!args.mark_scheme_pdf)
        throw new UserFacingError("Not started. Open-ended questions are made from a past paper and its mark scheme: send mark_scheme_pdf too (ask the reviewer for it, and read it with read_pdf).");
    if (args.mode === "exact" && !args.exact_reason?.trim())
        throw new UserFacingError('Not started. An exact copy is made only when the reviewer asks for one: send exact_reason with their request. Otherwise use mode "adapted", which keeps the paper\'s format with new wording, values and context.');
    const tags = paperTags(args.paper);
    const paperPdf = pdfKey(args.paper_pdf);
    const schemePdf = pdfKey(args.mark_scheme_pdf);
    if (schemePdf === paperPdf)
        throw new UserFacingError("Not started. mark_scheme_pdf is the question paper itself: send the paper's mark scheme PDF.");
    for (const pdf of [paperPdf, schemePdf]) {
        const source = await findSource(ctx.config.stateDir, pdf);
        if (!source || (pdf === schemePdf && source.pages.length !== source.page_count))
            throw new UserFacingError(`Not started. Read every page of ${pdf} with read_pdf first.`);
    }
    await signedInOrg(ctx);
    const courseId = await resolveCourse(ctx, args.course);
    const courseTree = await ctx.api.getCourseTree(courseId);
    const codeLine = courseCodeCheck(courseTree.course_name, tags[3]);
    if (!args.again_reason?.trim())
        await refuseSecondPaperJob(ctx, courseId, tags, args.mode);
    const cover = await coverProblems(paperPdf, tags);
    if (cover.problems.length)
        throw new UserFacingError(`Not started. The paper details are not this paper's: ${cover.problems.join("; ")}. Send the details printed on its cover, never guessed ones.`);
    // On a multiple-choice paper every question is multiple choice, unless the inventory says otherwise.
    const paperKind = await isMcqPaper(paperPdf) ? "mcq" : args.paper.kind;
    const job = await startJob(ctx.config.stateDir, {
        courseId,
        courseName: courseTree.course_name,
        kind: "paper",
        plan: null,
        referencePdfs: [paperPdf],
        extra: { mode: args.mode, paper_pdf: paperPdf, mark_scheme_pdf: schemePdf, paper: tags, paper_kind: paperKind, exact_reason: args.exact_reason?.trim() || null, inventory: null, uncertain: {}, cover_verified: cover.verified },
    });
    const figureLine = await figureStart(ctx, job);
    const what = args.mode === "exact"
        ? `an exact copy of ${tags.join(" ")} (the reviewer asked: "${job.exact_reason}"), named "${tags.slice(0, 4).join(" ")}", with its official mark scheme`
        : `an adapted open-ended paper: every question and part in order, with the same marks, concepts, difficulty and assessment objectives, new wording, values and context, redrawn pictures, and an AI-drafted mark scheme that keeps the official scheme's marking logic, recalculated for the new values. Its test is named "${tags.slice(0, 4).join(" ")}". The adapted scheme is never presented as the official one`;
    return [
        `Job ${job.code} started: ${what}. Send job_code "${job.code}" with every save of this paper.`,
        codeLine,
        ...(paperKind === "mcq" ? ['This is a multiple-choice paper: every question stays multiple choice, with its four options, one correct answer and an explanation (see "Explanations") instead of a mark scheme.'] : []),
        figureLine,
        `Next: call record_inventory with job_code "${job.code}": every question of the paper with its page, marks and parts (label, page, marks, diagram), and the paper's total marks. The server checks it page by page against the PDF. Then save every question under its number as key; the paper's test waits until every question is saved and reviewed.`,
    ].join("\n");
}
/** A key the job already holds, sent with another question's words: it would overwrite the earlier draft. */
/** The earlier questions of a new-question job that the second review stage compares this one with. */
const comparisonsOf = (job, id) => (job && job.kind !== "paper" && enforced(job) ? comparisonsFor(job.saved, keyOfQuestion(job, id)) : []);
/** Records what the comparison found: a question said to repeat another waits like any flagged pair. */
async function recordComparisons(stateDir, found) {
    const lines = [];
    for (const { id, same_as } of found) {
        if (!same_as) continue;
        const job = await jobOfQuestion(stateDir, id), key = keyOfQuestion(job, id);
        if (!key) continue;
        job.compared = { ...job.compared, [key]: { with: comparisonsOf(job, id).map((c) => c.key), same_as } };
        // An earlier "distinct" stands only for the questions a reader had named when it was made.
        const settled = job.flags?.[key];
        if (same_as.length && !(settled?.decision && settled.kind === "same_idea" && same_as.every((k) => (settled.same_as ?? [settled.with]).includes(k)))) {
            job.flags = { ...job.flags, [key]: { kind: "same_idea", with: same_as[0], same_as } };
            lines.push(`- ${key} tests the same thing as ${same_as.join(", ")}: change one with fix_question, or settle it with resolve_quality_flag.`);
        }
        await saveJob(stateDir, job);
    }
    return lines;
}
function keyReuseProblems(job, rows, keys) {
    return rows.flatMap((row, i) => {
        const before = job.saved[keys[i]];
        if (!before?.fp || before.fp.content === String(row.content ?? "") || contentSimilarity(before.fp.content, row.content) >= 0.5)
            return [];
        return [`${keys[i]}: this key is an earlier question of this job ("${before.fp.content.slice(0, 60)}…"), and sending it again would overwrite that draft. Give a new question a new key; to change the earlier one, use fix_question.`];
    });
}
/** Resolve legacy paper sets using the job inventory and current backend ownership.
 * No record is changed until every supplied set has been checked.
 */
async function resolveSetContexts(ctx, sets, courseId, { repair = false } = {}) {
    const resolved = [];
    const repairs = [];
    const jobs = new Map();
    for (const set of sets) {
        if (set.course_id !== courseId)
            throw new UserFacingError("Nothing made. These question sets were saved to another course.");
        if (!set.job_code) { resolved.push(set); continue; }
        if (!jobs.has(set.job_code)) jobs.set(set.job_code, await findJob(ctx.config.stateDir, set.job_code));
        const job = jobs.get(set.job_code);
        if (job.course_id !== courseId)
            throw new UserFacingError("Nothing made. The job belongs to another course.");
        if (job.kind !== "paper") {
            if (set.kind !== "topic") throw new UserFacingError("Nothing made. The set and job kinds disagree.");
            resolved.push(set);
            continue;
        }
        if (!["adapted", "exact"].includes(job.mode) || !Array.isArray(job.paper) ||
            job.paper.length < 4 || !job.paper.slice(0, 4).every((v) => typeof v === "string" && v.trim()) ||
            !Array.isArray(job.inventory?.questions) || !job.inventory.questions.length)
            throw new UserFacingError("Nothing made. The paper job has incomplete metadata or inventory.");
        const kind = job.mode === "exact" ? "past_paper" : "practice";
        const paper = job.paper.slice(0, 4);
        if (![kind, "topic"].includes(set.kind) || (set.paper && JSON.stringify(set.paper) !== JSON.stringify(paper)))
            throw new UserFacingError("Nothing made. The set's paper identity conflicts with its job.");
        const numbers = job.inventory.questions.map((q) => String(q.number));
        const saved = Object.entries(job.saved ?? {});
        const ids = saved.map(([, q]) => q.id);
        if (new Set(numbers).size !== numbers.length || new Set(ids).size !== ids.length ||
            saved.some(([n, q]) => !numbers.includes(n) || !q.id) ||
            !Array.isArray(set.ids) || !set.ids.length || new Set(set.ids).size !== set.ids.length ||
            set.ids.some((id) => !ids.includes(id)))
            throw new UserFacingError("Nothing made. The set's question IDs do not uniquely match the paper inventory.");
        const [rows, trees] = await Promise.all([ctx.api.getQuestionRows(set.ids), ctx.api.getTrees(set.ids)]);
        const rowById = new Map(rows.map((r) => [r.id, r]));
        const treeById = new Map(trees.map((t) => [t.id, t]));
        if (set.ids.some((id) => rowById.get(id)?.course_id !== courseId ||
            !paper.every((tag) => treeById.get(id)?.tags_jsonb?.includes(tag))))
            throw new UserFacingError("Nothing made. A paper question is missing, belongs to another course, or has conflicting paper tags.");
        if (set.kind !== kind || !set.inventory || !set.paper) {
            repairs.push({ before: set, kind, paper });
            resolved.push({ ...set, kind, paper, inventory: true });
        } else resolved.push(set);
    }
    if (repair) await repairSetClassifications(ctx.config.stateDir, repairs);
    return { sets: resolved, repairs: repairs.map((r) => r.before.code) };
}
/** Read-only progress from local evidence and the signed-in account's backend view. */
async function jobProgress(ctx, code) {
    const profile = (await ctx.session.status());
    if (!profile.signedIn) throw new SignedOutError("Not signed in to Rigorup. Run sign_in first.");
    await signedInOrg(ctx);
    const job = await findJob(ctx.config.stateDir, code);
    const course = await ctx.api.getCourseTree(job.course_id);
    if (course.course_id !== job.course_id)
        throw new UserFacingError("The job's course could not be verified.");
    const original = await setsForJob(ctx.config.stateDir, job.code);
    const { sets, repairs } = await resolveSetContexts(ctx, original, job.course_id);
    const saved = Object.values(job.saved ?? {});
    const ids = saved.map((q) => q.id);
    if (new Set(ids).size !== ids.length) throw new UserFacingError("Job contains duplicate question IDs.");
    const [rows, trees] = await Promise.all([ctx.api.getQuestionRows(ids), ctx.api.getTrees(ids)]);
    const byId = new Map(trees.map((t) => [t.id, t]));
    const owned = new Set(rows.filter((r) => r.course_id === job.course_id && byId.has(r.id)).map((r) => r.id));
    const covered = new Set(), flagged = new Set();
    const reviewCodes = new Set(sets.flatMap((s) => reviewCodesOf(s)));
    const reviewed = [];
    for (const rc of reviewCodes) {
        const review = await findReview(ctx.config.stateDir, rc).catch(() => null);
        if (!review || review.course_id !== job.course_id) continue;
        reviewed.push(review);
        const state = reviewState(review);
        for (const [i, id] of review.ids.entries()) {
            if (!ids.includes(id) || !owned.has(id) || review.versions?.[i + 1] !== questionVersion(byId.get(id))) continue;
            if (state.flagged.includes(i + 1) && !await acceptedAsPrinted(ctx.config.stateDir, job, keyOfQuestion(job, id), review.versions[i + 1], review, i + 1)) flagged.add(id);
            else if (!state.missing.includes(i + 1)) covered.add(id);
        }
    }
    // A new chat has only these codes to go on: the save that gave one may have been the last thing the old chat did.
    const openReviews = reviewed.filter((r) => r.ids.some((id) => owned.has(id) && (flagged.has(id) || !covered.has(id)))).map((r) => r.code);
    const subModules = new Set(sets.flatMap((s) => s.sub_modules ?? []));
    const titles = new Map((course.modules ?? []).flatMap((m) => (m.sub_modules ?? []).map((sub) => [sub.id, sub.title?.trim()])));
    // A job of fewer questions than a Focused test holds was never going to fill it: the quality report says so, and does not wait for it.
    const allSaved = Boolean(job.plan) && saved.length >= job.plan.count;
    const fits = (spec) => job.kind !== "new_mcqs" || !job.plan || ["easy", "medium", "hard"].every((level) => job.plan[level] >= spec[level]);
    const tooSmall = FOCUSED_TESTS.filter((spec) => !fits(spec)).map((spec) => spec.level);
    const focusSpecs = new Map(), focusIssues = [], owedIssues = [], unfilled = [];
    for (const sub of subModules) {
        const title = titles.get(sub);
        const own = trees.filter((t) => t.sub_module_id === sub);
        if (!title) { focusIssues.push(`Sub-module ${sub} has no verified title.`); continue; }
        for (const spec of FOCUSED_TESTS) {
            const name = focusedName(spec.level, title);
            const selection = chooseFocused(spec, own);
            if (selection.problem) {
                focusIssues.push(`${name}: ${selection.problem}.`);
                // With every planned question saved, no more will come: a sub-module's test its questions cannot fill is reported, not awaited.
                if (job.kind === "new_mcqs" && allSaved) unfilled.push(name);
                else if (fits(spec)) owedIssues.push(name);
            }
            else focusSpecs.set(name, { sub, spec });
        }
    }
    if (!subModules.size) focusIssues.push("No sub-modules are recorded for the job.");
    const expected = job.kind === "paper"
        ? (job.inventory ? paperChoiceVariants(job.inventory.questions, job.inventory.choice_groups ?? []).length : null)
        : job.kind === "diagnostic" ? 1 : Math.max(1, subModules.size) * FOCUSED_TESTS.length;
    const tracked = new Map(sets.flatMap((s) => s.tests ?? []).map((t) => [t.id, t]));
    if (job.kind === "diagnostic" && job.diagnostic_test_id)
        tracked.set(job.diagnostic_test_id, { name: "Diagnostic Test" });
    const tests = tracked.size ? await ctx.api.getTestEvidence(job.course_id, [...tracked.keys()]) : [];
    const variants = job.kind === "paper" && job.inventory
        ? paperChoiceVariants(job.inventory.questions, job.inventory.choice_groups ?? []) : [];
    const seenNames = new Set();
    const actual = tests.filter((t) => {
        const order = t.test_data?.questionOrder;
        if (seenNames.has(t.description)) return false;
        if (!tracked.has(t.id) || !["draft", "published"].includes(t.status) ||
            String(t.description ?? "").trim() !== String(tracked.get(t.id).name ?? "").trim() ||
            !Array.isArray(order) || !order.length || new Set(order).size !== order.length ||
            order.some((id) => !owned.has(id))) return false;
        if (job.kind === "diagnostic")
            return t.is_diagnostic === true && JSON.stringify(order) === JSON.stringify(
                Array.from({ length: 20 }, (_, i) => job.saved[`q${i + 1}`]?.id));
        if (job.kind === "paper")
            return t.type === "comprehensive" && variants.some((v) => {
                const name = pastPaperName(job.paper) + (v.optionLabel ? ` (Option ${v.optionLabel})` : "");
                return t.description === name && JSON.stringify(order) === JSON.stringify(v.questionNumbers.map((n) => job.saved[n]?.id));
            });
        const focus = focusSpecs.get(t.description);
        if (t.type !== "focused" || !focus) return false;
        const selected = order.map((id) => byId.get(id));
        if (selected.some((q) => q?.sub_module_id !== focus.sub)) return false;
        const levels = { easy: 0, medium: 0, hard: 0 };
        for (const q of selected) {
            const d = String(q.difficulty ?? "medium").toLowerCase();
            levels[d === "easy" || d === "hard" ? d : "medium"]++;
        }
        return ["easy", "medium", "hard"].every((level) => levels[level] === focus.spec[level]);
    }).filter((t) => {
        if (seenNames.has(t.description)) return false;
        seenNames.add(t.description);
        return true;
    }).map((t) => ({ id: t.id, name: t.description, status: t.status }));
    const expectedQuestions = job.kind === "paper" ? (job.inventory?.questions.length ?? null) : job.plan?.count ?? null;
    const missing = [];
    if (expectedQuestions === null) missing.push("record_inventory");
    if (owned.size !== ids.length) missing.push("verify_saved_questions");
    if (Object.keys(job.uncertain ?? {}).length) missing.push("verify_uncertain_questions");
    if (expectedQuestions !== null && owned.size < expectedQuestions) missing.push("save_questions");
    const registered = new Set(sets.flatMap((s) => s.ids));
    if (ids.some((id) => !registered.has(id))) missing.push("reconcile_saved_questions");
    if (covered.size < owned.size || flagged.size) missing.push("finish_reviews");
    if (job.kind === "diagnostic" && (!job.blueprint?.review ||
        Object.entries(job.saved).some(([key, q]) => job.blueprint.review.versions?.[key] !== q.validation_version)))
        missing.push("check_diagnostic_blueprint");
    if (repairs.length) missing.push("recover_paper_job");
    if (tracked.size > actual.length || job.diagnostic_test_pending || sets.some((s) => s.pending_test)) missing.push("verify_tests_in_dashboard");
    else if (expected !== null && actual.length < expected) missing.push(job.kind === "diagnostic" ? "create_diagnostic_test" : "create_tests");
    if (job.kind === "new_mcqs" && ids.length && focusIssues.length) missing.push("resolve_focused_eligibility");
    const gate = await imageGate(ctx, job, byId);
    const flags = enforced(job) ? openFlags(job) : [];
    if (gate && !gate.complete) missing.splice(missing.findIndex((m) => m.startsWith("create_")) < 0 ? missing.length : missing.findIndex((m) => m.startsWith("create_")), 0, "resolve_source_pictures");
    const status = !ids.length || missing.includes("verify_tests_in_dashboard") ? "BLOCKED" : missing.includes("finish_reviews") ? "REVIEW_PENDING"
        : missing.length ? "PARTIALLY_COMPLETED" : "COMPLETED";
    const ledgers = Object.fromEntries(Object.entries(job.saved ?? {}).filter(([, q]) => byId.has(q.id)).map(([key, q]) => [key, questionLedger(byId.get(q.id), key, q)]));
    const owedTests = job.kind === "new_mcqs" && allSaved && unfilled.length ? focusSpecs.size : tooSmall.length && subModules.size && titles.get([...subModules][0]) ? subModules.size * (FOCUSED_TESTS.length - tooSmall.length) : null;
    const owed = owedTests === null ? missing : missing.filter((m) => !(m === "resolve_focused_eligibility" && !owedIssues.length) && !(m === "create_tests" && actual.length >= owedTests));
    const quality = qualityStatus({ job, gate, ledgers, flags, progress: { missing_operations: owed, saved_count: owned.size } });
    return {
        status, quality_status: quality, questions_flagged_as_alike: flags.map((f) => `${f.key} and ${f.with}`),
        source_pictures: gate ? { inventory_complete: gate.inventory_complete, required: gate.figures.length, verified: gate.figures.filter((f) => f.state === "VERIFIED").length, open: gateLines(gate).slice(0, 40) }
            : enforced(job) ? null : "This job was started with an earlier release: its pictures are not verified against their sources.",
        account: profile.profile.email ?? profile.profile.userId, environment: ctx.config.env,
        course_id: job.course_id, course_name: course.course_name ?? job.course_name, job_code: job.code,
        workflow: job.kind, mode: job.mode ?? null, textbook: job.textbook ? { sub_module: job.textbook.sub_module, sections: job.textbook.sections } : null, paper: job.paper ?? null, expected_question_count: expectedQuestions,
        saved_count: owned.size, locally_recorded_count: ids.length, question_set_codes: sets.map((s) => s.code),
        uncertain_question_keys: Object.keys(job.uncertain ?? {}),
        reviewed_count: covered.size, open_review_codes: openReviews, flagged_count: flagged.size, expected_test_count: expected,
        actual_test_count: actual.length, tests: actual, classification_repairs: repairs,
        focused_tests_not_planned: tooSmall, focused_tests_unfilled: unfilled, quality_operations: owed,
        focused_eligibility_issues: job.kind === "new_mcqs" ? focusIssues : [],
        missing_operations: missing, next_action: missing[0] ?? "none",
        next_action_detail: ({
            record_inventory: "Record the complete paper inventory.",
            save_questions: "Save the remaining questions using the same job and keys.",
            verify_saved_questions: "Check missing or inaccessible question IDs in the course.",
            reconcile_saved_questions: "Retry the original save with the same keys so the server can register the saved questions.",
            verify_uncertain_questions: "Retry the original tree content to reconcile it. If absent, check Teacher before setting confirm_absent_keys.",
            finish_reviews: `Complete or correct the current reviews for every saved question${openReviews.length ? `: call review_questions with ${openReviews.map((c) => `review_code "${c}"`).join(", then ")}` : ""}.`,
            check_diagnostic_blueprint: "Review the current diagnostic syllabus coverage.",
            recover_paper_job: "Call recover_paper_job to repair verified local classifications.",
            verify_tests_in_dashboard: "Check the course Tests tab for existing or changed tests before retrying.",
            resolve_focused_eligibility: "Check the job's sub-module and difficulty distribution against Focused test requirements.",
            resolve_source_pictures: "Record, make, approve or compare the open source pictures listed in source_pictures.",
            create_tests: "Call create_tests with every set code for this job.",
            create_diagnostic_test: "Call create_diagnostic_test for this job."
        })[missing[0]] ?? "No further action is recorded.",
        evidence: "Backend course ownership, tracked test IDs and question membership checked. Review verdicts are local records. Untracked tests require dashboard verification."
    };
}
export function createServer(getContext, updates) {
    const server = withArgumentHints(new McpServer({ name: "rigorup", version: VERSION }, { instructions: MCP_ROUTING_INSTRUCTIONS }));
    /** Every tool reply; the first one after a newer release is found also carries the update notice. */
    // A person may sign while a save runs: the decision is written when no tool holds the job, or that save would be refused.
    // shortcut: holds within this process only; another chat's process still gets "changed in another session" and retries.
    const active = new Set();
    let deciding = Promise.resolve();
    const unlocked = (work) => run(getContext, work, () => updates?.takeNotice() ?? null);
    const runTool = async (work) => {
        await deciding;
        const call = unlocked(work);
        active.add(call);
        try { return await call; }
        finally { active.delete(call); }
    };
    const whenIdle = (work) => {
        const turn = deciding.then(() => Promise.allSettled([...active])).then(work);
        deciding = turn.catch(() => { });
        return turn;
    };
    const testTool = (work) => runTool((ctx) => fileLock(ctx.config.stateDir, "test-creation.lock")(() => work(ctx)));
    const structuredTool = (work) => async () => {
        let data;
        const result = await runTool(async (ctx) => {
            data = await work(ctx);
            return JSON.stringify(data);
        });
        return result.isError || !data ? result : { ...result, structuredContent: data };
    };
    registerImageTools(server, runTool);
    registerPictureRequests(server, runTool);
    registerFigureTools(server, runTool);
    registerTextbookTools(server, runTool);
    registerApprovalTools(server, unlocked, VERSION, whenIdle);
    registerLedgerTools(server, runTool, jobProgress, VERSION);
    let activeLogin = null;
    let activeGeminiSetup = null;
    server.registerTool("sign_in", {
        title: "Sign in to Rigorup",
        description: "Opens a Rigorup sign-in page in the reviewer's browser. The reviewer types their password there, never in chat. Returns at once; call whoami after the reviewer says they have signed in.",
        annotations: { openWorldHint: true },
    }, () => runTool(async (ctx) => {
        if (!activeLogin) {
            const login = await ctx.startLogin();
            activeLogin = login;
            void login.done.then(() => {
                if (activeLogin === login)
                    activeLogin = null;
            });
        }
        ctx.openBrowser(activeLogin.url);
        return `A sign-in page is open in the browser. If it did not open, open this link on this computer:\n${activeLogin.url}\n\nAsk the reviewer to sign in there with their Rigorup academic team account, then call whoami. The page closes after 5 minutes.`;
    }));
    server.registerTool("whoami", {
        title: "Who is signed in",
        description: "Shows the running plugin version and local RigorUp sign-in. Supply a course to verify read-only backend access.",
        inputSchema: { course: course.optional() },
        annotations: { readOnlyHint: true },
    }, ({ course: requested }) => run(getContext, async (ctx) => {
        const status = await ctx.session.status();
        if (!status.signedIn)
            return `Running RigorUp plugin ${VERSION}. Not signed in. Call sign_in.`;
        const p = status.profile;
        const identity = `Running RigorUp plugin ${VERSION}. Signed in as ${p.email ?? p.phone ?? p.userId} (${p.role}).`;
        if (!requested) return `${identity} Local session only.`;
        await signedInOrg(ctx);
        const id = await resolveCourse(ctx, requested);
        const tree = await ctx.api.getCourseTree(id);
        if (tree.course_id !== id) throw new UserFacingError("The requested course could not be verified.");
        return `${identity} Course read verified: ${tree.course_name} [${id}].`;
    }, () => updates?.takeNotice(true) ?? null));
    server.registerTool("workflow_guide", {
        title: "Read workflow rules",
        description: "Read the existing academic rules for a RigorUp workflow. Use the matching guide before creating, reviewing or auditing questions.",
        inputSchema: { workflow: z.enum(["topic", "textbook", "paper", "diagnostic", "qa", "correction"]) },
        annotations: { readOnlyHint: true }
    }, ({ workflow }) => runTool(async () => {
        if (workflow === "qa") return `${QA_SERVER_INSTRUCTIONS}\n\n${AUDIT_RULES}`;
        const guide = { topic: createQuestionsPrompt, textbook: createTextbookPrompt, paper: importExamPrompt,
            diagnostic: diagnosticPrompt, correction: fixQuestionPrompt }[workflow];
        const details = workflow === "diagnostic" ? `\n\n${SYLLABUS_RULES}\n\n${QUESTION_RULES}\n\n${REVIEW_RULES}\n\n${TEST_RULES}` : "";
        return `${MCP_ROUTING_INSTRUCTIONS}\n\n${guide({})}${details}`;
    }));
    server.registerTool("rigorup_readiness", {
        title: "Check RigorUp readiness",
        description: "Check the running RigorUp server and local sign-in. Supply a course to verify read-only backend course access. Host model tool calling and vision cannot be detected by this server.",
        inputSchema: { course: course.optional() },
        annotations: { readOnlyHint: true }
    }, ({ course: requested }) => structuredTool(async (ctx) => {
        const status = await ctx.session.status();
        const host = server.server.getClientVersion?.() ?? null;
        const report = { plugin_version: VERSION, server: "available", environment: ctx.config.env,
            // What the host says about itself. It never says which model runs, or whether that model sees pictures.
            host: host ? { name: host.name, version: host.version, declares: Object.keys(server.server.getClientCapabilities?.() ?? {}) } : null,
            host_picture_generation: "unknown: only the host's own generate_image tool shows it",
            approval_page: ctx.startApproval && ctx.approvalKeys ? "available" : "unavailable", state_folder: ctx.config.stateDir, practice_run: Boolean(ctx.config.practice),
            authentication: status.signedIn ? "signed_in" : "required",
            backend: "not_checked", model_tool_calling: "unknown", vision: "unknown",
            pdf_processing: "server_tool_available", update_check: updates?.status?.() ?? { state: "unavailable", current: VERSION },
            next_action: status.signedIn ? "provide_course" : "sign_in" };
        if (status.signedIn && requested) {
            await signedInOrg(ctx);
            const id = await resolveCourse(ctx, requested);
            const tree = await ctx.api.getCourseTree(id);
            if (tree.course_id !== id) throw new UserFacingError("The requested course could not be verified.");
            report.backend = "verified";
            report.course_id = id;
            report.course_name = tree.course_name;
            report.next_action = "none";
        }
        return report;
    })());
    server.registerTool("job_status", {
        title: "Verify job progress",
        description: "Read the saved job, verify backend question ownership and tracked test IDs, and report pending reviews and the next action. Use after interruptions and before claiming completion.",
        inputSchema: { job_code: z.string().regex(/^jb-[0-9a-f]{6}$/i) },
        annotations: { readOnlyHint: true }
    }, ({ job_code }) => structuredTool((ctx) => jobProgress(ctx, job_code))());
    server.registerTool("recover_paper_job", {
        title: "Repair paper set classification",
        description: "Verify a paper job, its inventory, course and backend question ownership, then repair only its local set classifications. Does not create, edit or publish platform data.",
        inputSchema: { job_code: z.string().regex(/^jb-[0-9a-f]{6}$/i) },
        annotations: { destructiveHint: false }
    }, ({ job_code }) => structuredTool(async (ctx) => {
        await signedInOrg(ctx);
        const job = await findJob(ctx.config.stateDir, job_code);
        const course = await ctx.api.getCourseTree(job.course_id);
        if (course.course_id !== job.course_id) throw new UserFacingError("The job's course could not be verified.");
        if (job.kind !== "paper") throw new UserFacingError("Only paper jobs can be repaired.");
        const sets = await setsForJob(ctx.config.stateDir, job.code);
        const { repairs } = await resolveSetContexts(ctx, sets, job.course_id, { repair: true });
        return { job_code: job.code, repaired_set_codes: repairs, next_action: "job_status" };
    })());
    server.registerTool("sign_out", {
        title: "Sign out of Rigorup",
        description: "Signs out and removes the saved sign-in from this computer.",
        annotations: { destructiveHint: false, idempotentHint: true },
    }, () => runTool(async (ctx) => {
        activeLogin?.close();
        activeLogin = null;
        await ctx.session.signOut();
        return "Signed out. The saved sign-in was removed from this computer.";
    }));
    server.registerTool("configure_image_generation", {
        title: "Configure Google image generation",
        description: "Opens a local browser form for entering or removing a Google Gemini API key. The key is entered outside chat and stored only in the operating system credential store. It is sent to Google only when an approved image-generation request is made. This setup is optional and does not affect other Rigorup tools.",
        annotations: { openWorldHint: true },
    }, () => runTool(async (ctx) => {
        if (!activeGeminiSetup) {
            if (typeof ctx.startGeminiKeySetup !== "function")
                throw new UserFacingError("Secure Google key setup is unavailable in this host. Set GEMINI_API_KEY in the MCP server environment instead.");
            activeGeminiSetup = await ctx.startGeminiKeySetup();
            void activeGeminiSetup.done.then(() => {
                activeGeminiSetup = null;
            });
        }
        ctx.openBrowser(activeGeminiSetup.url);
        return `A secure Google image-generation setup page is open on this computer. Enter or remove the key there. The key is never shown in chat. Google image generation remains optional.`;
    }));
    server.registerTool("get_course_tree", {
        title: "Get course topics",
        description: "Lists a course's modules, sub-modules and micro-modules with their ids. Put these ids in module_id, sub_module_id and micro_module_id.",
        inputSchema: {
            course,
            topic: z.string().max(300).optional().describe("The topic exactly as the reviewer wrote it, even with missing spaces or mistakes: the reply names the module or sub-module it is."),
        },
        annotations: { readOnlyHint: true, openWorldHint: true },
    }, ({ course, topic }) => runTool(async (ctx) => {
        const tree = await ctx.api.getCourseTree(await resolveCourse(ctx, course));
        const subs = tree.modules.flatMap((m) => m.sub_modules);
        const micros = subs.flatMap((s) => s.micro_modules);
        const lines = [
            `Course: ${tree.course_name ?? "(no title)"} [${tree.course_id}]`,
            `${tree.modules.length} modules, ${subs.length} sub-modules, ${micros.length} micro-modules.`,
            `Full returned list: ${tree.modules.length} modules shown.`,
            ...(topic?.trim() ? topicLines(tree, topic) : []),
            "",
        ];
        for (const m of tree.modules) {
            lines.push(`- Module: ${m.title ?? "(no title)"} [${m.id}]`);
            for (const s of m.sub_modules) {
                lines.push(`  - Sub-module: ${s.title ?? "(no title)"} [${s.id}]`);
                for (const mm of s.micro_modules)
                    lines.push(`    - Micro-module: ${mm.title ?? "(no title)"} [${mm.id}]`);
            }
        }
        return lines.join("\n");
    }));
    server.registerTool("find_course", {
        title: "Find a course by name",
        description: "Lists the courses of the reviewer's school whose title has every word given, with their ids. Other tools also take the course name directly; use this when the reviewer is unsure of the exact name.",
        inputSchema: { name: z.string().min(1).max(200).describe('Part of the course title, e.g. "IGCSE Biology". When the reviewer wrote the full name, send it exactly as written, with its status if given, e.g. "... Biology (0610)(draft)".') },
        annotations: { readOnlyHint: true, openWorldHint: true },
    }, ({ name }) => runTool(async (ctx) => {
        const org = await signedInOrg(ctx);
        const selector = parseCourseSelector(name);
        const rows = await searchCourses(ctx.api, org, selector);
        // A full name can identify one course among several: that one needs no further confirmation.
        const exact = onlyCourse(rows, selector);
        await recordCandidates(ctx.config?.stateDir, org, rows.filter((row) => row !== exact));
        if (exact)
            return ["Exact match for the name given. Use this course and its id:", courseLine(exact),
                ...(rows.length > 1 ? ["Other courses with these words, not chosen:", ...rows.filter((row) => row !== exact).map(courseLine)] : [])].join("\n");
        if (!rows.length)
            return `No course of this account's school has a title with "${name.trim()}". Try fewer words.`;
        return [`${rows.length}${rows.length === 20 ? "+ (first 20)" : ""} courses:`, ...rows.map(courseLine)].join("\n");
    }));
    server.registerTool("get_question", {
        title: "Open a question",
        description: "Opens a saved question with all its parts, part ids, marks and mark schemes, by its id or link from the Teacher dashboard. Given words instead of an id, lists the questions whose title has them (newest first) and opens it when only one matches. Use before fix_question.",
        inputSchema: {
            question: z.string().min(1).max(2000).describe("Question id or link, or words from its title."),
            course: course.optional().describe("Only search this course (name, link or id). Not needed with an id."),
        },
        annotations: { readOnlyHint: true, openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        let id = idIn(args.question);
        if (!id) {
            const org = await signedInOrg(ctx);
            const courseId = args.course ? await resolveCourse(ctx, args.course) : undefined;
            const rows = await ctx.api.findQuestions(org, args.question, courseId);
            if (!rows.length)
                return `No question title has "${args.question.trim()}"${courseId ? " in that course" : ""}. Try fewer words, or paste the question id.`;
            if (rows.length > 1) {
                return [
                    `${rows.length}${rows.length === 20 ? "+ (newest 20)" : ""} questions match. Ask the reviewer which one, then call get_question with its id:`,
                    ...rows.map((r) => `- ${r.title?.trim() || "(no title)"} (${[r.question_type, r.status].filter(Boolean).join(", ")}) [${r.id}]`),
                ].join("\n");
            }
            id = rows[0].id;
        }
        const tree = await ctx.api.getQuestion(id);
        if (!tree)
            throw new UserFacingError("That question was not found, or this account cannot see it. Check the id.");
        return questionReport(tree);
    }));
    server.registerTool("fix_question", {
        title: "Fix a saved question",
        description: "Changes a saved question in place. Always call get_question first and show the reviewer what will change. " +
            "Use parts for text, marks, model answers and mark schemes (ids from get_question; leave a field out to keep it). " +
            "Use tree only to change the question's shape (add, remove or reorder parts, change a type or options) or its picture (the new link in images): send the whole tree from get_question with its ids kept, edited. " +
            "Send if_updated_at exactly as get_question showed it, so a change made by someone else in between is not overwritten.",
        inputSchema: {
            question: z.string().min(1).max(2000).describe("Question id or link."),
            if_updated_at: z.string().min(1).max(100).describe("updated_at as shown by get_question."),
            parts: z
                .array(z.object({
                id: z.string().describe("The question's or a part's id from get_question."),
                content: z.string().min(1).optional(),
                points: z.number().int().min(0).max(1000).optional().describe("Only on a part without parts of its own."),
                own_points: z.number().int().min(0).max(1000).optional().describe("Only on a node with parts that has its own answer."),
                explanation: z.string().nullable().optional().describe("Model answer; null clears it."),
                marking_scheme: z.array(z.unknown()).optional(),
                rubric_extras: z.record(z.string(), z.unknown()).optional(),
            }))
                .min(1)
                .max(500)
                .optional(),
            tree: treeNode.optional().describe("The whole edited tree, ids kept. Only for shape or picture changes."),
            repair_layout: z.boolean().default(false).describe("true, instead of parts or tree: the server lays out a complete explanation again (headings, line breaks, the last line) without changing its words. It refuses when words are missing or wrong."),
            reference: z.object({ pdf: z.string().max(2000).optional(), page: z.number().int().min(1), question: z.string().min(1).max(40), quote: z.string().min(1).max(400) })
                .nullable().optional().describe("Leave out to keep the question's reference: it is checked again and still counts. Send {pdf, page, question, quote} only when the changed question now mirrors another reference question of the job's PDFs. null: a new multiple-choice question mirrors none and no longer counts as one that does."),
        },
        annotations: { destructiveHint: true, idempotentHint: false, openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        const id = idIn(args.question);
        if (!id)
            throw new UserFacingError("Send the question id (get_question shows it).");
        if ([args.parts, args.tree, args.repair_layout].filter(Boolean).length !== 1)
            throw new UserFacingError("Send either parts (text, marks, marking) or tree (shape changes), not both and not neither; or repair_layout true on its own.");
        await signedInOrg(ctx);
        const current = await ctx.api.getQuestion(id);
        if (!current)
            throw new UserFacingError("That question was not found, or this account cannot see it. Check the id.");
        if (args.repair_layout) {
            const repair = layoutRepairs(current);
            if (!treeExplanationProblems(current, "question").length)
                throw new UserFacingError("Not saved. The explanation is already in the required format.");
            if (!repair.complete)
                throw new UserFacingError(`Not saved. Laying it out again is not enough; write what is missing and send it in parts:\n${treeExplanationProblems(current, "question").map((p) => `- ${p}`).join("\n")}`);
            args = { ...args, parts: repair.parts };
        }
        const job = await jobOfQuestion(ctx.config.stateDir, current.id ?? id);
        const diagnosticKey = job?.kind === "diagnostic" ? Object.entries(job.saved).find(([, q]) => q.id === (current.id ?? id))?.[0] : null;
        const problems = diagnosticKey ? [] : fixProblems(current, args, job?.kind === "paper" ? job : null);
        if (diagnosticKey) {
            if (args.parts?.some((p) => p.id !== current.id))
                problems.push("A diagnostic question cannot contain parts.");
            const edited = args.tree ?? { ...current, ...(args.parts?.[0] ?? {}) };
            problems.push(...diagnosticProblems(edited, diagnosticKey));
            const mapping = job.blueprint?.questions?.[diagnosticKey];
            if (!mapping || String(edited.sub_module_id ?? "").toLowerCase() !== mapping.sub_module_id.toLowerCase())
                problems.push("The diagnostic sub-module must match its blueprint.");
        }
        let unassigned = false;
        if (!problems.length && typeof current.course_id === "string") {
            const map = courseMap(await ctx.api.getCourseTree(current.course_id));
            if (args.tree)
                problems.push(...treeMappingProblems(map, args.tree, "question"), ...microModuleProblems(map, args.tree, "question"));
            else
                unassigned = microModuleProblems(map, current, "question").length > 0; // parts cannot set it: said below
        }
        const jobKey = job && Object.entries(job.saved).find(([, q]) => String(q.id).toLowerCase() === id)?.[0];
        // A correction refused again and again is not guessed at for ever: the question waits for a person.
        if (jobKey) assertTries(job, [jobKey]);
        if (jobKey && problems.length) await recordRefusal(ctx, job, [jobKey], problems.map((p) => `${jobKey}: ${p}`));
        if (problems.length)
            throw new UserFacingError(`Not saved. Fix these first (Quality Standards), then send the fix again:\n${problems.slice(0, 60).map((p) => `- ${p}`).join("\n")}`);
        const proposed=args.tree ?? structuredClone(current);
        if(args.parts) {
            const changes=new Map(args.parts.map(p=>[p.id,p]));
            const apply=n=>{ if(!n || typeof n!=='object') return; if(changes.has(n.id)) Object.assign(n,changes.get(n.id));
                if(Array.isArray(n.parts)) n.parts.forEach(apply); };
            apply(proposed);
        }
        let newReference = null;
        if (args.reference === null && job?.kind !== "new_mcqs") throw new UserFacingError("Not saved. Only a new multiple-choice question of a job on this computer can go without a reference.");
        if (args.reference) {
            if (!job || job.kind === "diagnostic")
                throw new UserFacingError("Not saved. reference is only for a question saved in a topic or paper job on this computer.");
            const checked = await checkReference(ctx.config.stateDir, { ...args.reference, pdf: args.reference.pdf ?? job.reference_pdfs?.[0] }, job.reference_pdfs ?? [], referenceOptions(job));
            const key = Object.entries(job.saved).find(([, q]) => q.id === (current.id ?? id))?.[0];
            if (checked.problem || (job.kind === "paper" && questionNumberFromText(args.reference.question) !== key))
                throw new UserFacingError(`Not saved. Fix the reference first: ${checked.problem ?? `an adapted question mirrors its own paper question (${key}).`}`);
            newReference = { ...checked.ref, verified: checked.verified, ...(job.textbook ? { aspects: true } : {}) };
        }
        if (job?.textbook) {
            const strays = await textbookProblems(job, [proposed], ["question"]);
            if (strays.length) throw new UserFacingError(`Not saved. ${strays.join(" ")}`);
        }
        // Changed words may repeat another question of the job, as new ones may.
        const others = job && job.kind !== "paper" && jobKey ? Object.entries(job.saved).filter(([k, q]) => k !== jobKey && q.fp).map(([, q]) => q.fp) : [];
        const asRow = { ...proposed, syllabus_point: job?.saved[jobKey]?.fp?.point }, reworded = job?.saved[jobKey]?.fp && fingerprint(asRow, jobKey).text !== job.saved[jobKey].fp.text;
        const repeats = reworded ? duplicateProblems([asRow], () => jobKey, others) : [];
        if (repeats.length) throw new UserFacingError(`Not saved. ${repeats.join(" ")}`);
        const invalidPictures=pictureProblems(proposed,ctx.config.supabaseUrl,'tree');
        if(invalidPictures.length) throw new UserFacingError('Not saved. Fix these pictures first:\n'+invalidPictures.join('\n'));
        const approvals=await approvalProblems(ctx.config.stateDir,proposed,current,{key:job ? Object.entries(job.saved).find(([, q]) => String(q.id).toLowerCase() === id)?.[0] : null,job_code:job?.code ?? null});
        if(approvals.length) throw new UserFacingError('Not saved. '+approvals.join(' '));
        if (job && enforced(job)) {
            const entry = Object.entries(job.saved).find(([, q]) => String(q.id).toLowerCase() === id);
            const beforeFix = new Set((await figureProblems(ctx.config.stateDir, job, current, "question", { reference: entry?.[1].reference, number: job.kind === "paper" ? entry?.[0] : null })).map((p) => JSON.stringify(p.data)));
            const wrong = await figureProblems(ctx.config.stateDir, job, proposed, "question", { reference: args.reference === null ? null : newReference ?? entry?.[1].reference, number: job.kind === "paper" ? entry?.[0] : null });
            refuseFigures(wrong.filter((p) => !beforeFix.has(JSON.stringify(p.data)) || p.data.code === "IMAGE_TYPE_MISMATCH"), "Not saved.");
        }
        let outcome;
        if (args.parts) {
            outcome = await ctx.api.editParts(id, { if_updated_at: args.if_updated_at, parts: args.parts });
        }
        else {
            const tree = withoutFigures(editableTree(args.tree));
            if (String(tree.id ?? "").toLowerCase() !== id)
                throw new UserFacingError("The tree must keep the question's own id (from get_question).");
            const pictures = pictureProblems(tree, ctx.config.supabaseUrl, "tree");
            if (pictures.length)
                throw new UserFacingError(`Not saved. Fix these pictures first:\n${pictures.slice(0, 40).map((p) => `- ${p}`).join("\n")}`);
            outcome = await ctx.api.updateTree({ if_updated_at: args.if_updated_at, tree });
        }
        if (outcome.ok) {
            await bindApprovals(ctx.config.stateDir, proposed, current.id ?? id);
            const out = ["Saved. The question was changed in place (same id, same status)."];
            if (outcome.warnings.length)
                out.push("", "Warnings:", ...outcome.warnings.map((w) => `- ${w}`));
            // A changed question is reviewed again: its earlier verdicts no longer count.
            const rootId = current.id ?? id;
            const voided = await voidReviews(ctx.config.stateDir, rootId);
            let referenceLine = null;
            if (job) {
                const entry = Object.values(job.saved).find((q) => q.id === rootId);
                if (entry) {
                    entry.verified = false;
                    entry.reference_verified = false;
                    if (job.attempts?.[jobKey]) delete job.attempts[jobKey];
                    if (job.pending_review?.[jobKey]) delete job.pending_review[jobKey];
                    if (entry.diagnostic) entry.diagnostic.verified = false;
                    if (job.kind === "paper") entry.scheme_verified = false;
                    entry.validation_version = null;
                    if (newReference || args.reference === null) {
                        entry.reference = newReference;
                        await setReviewReference(ctx.config.stateDir, rootId, newReference);
                    }
                }
                await refreshJob(ctx, job);
                const twin = reworded && enforced(job) ? similarQuestions([asRow], () => jobKey, others)[0] : null;
                if (twin) {
                    job.flags = { ...job.flags, [jobKey]: { kind: "similar", with: twin.with } };
                    await saveJob(ctx.config.stateDir, job);
                    out.push("", `It now looks like ${twin.with}. Change it, or settle it with resolve_quality_flag.`);
                }
                if (entry && job.kind !== "diagnostic" && !(job.kind === "paper" && job.mode === "exact"))
                    referenceLine = entry.reference_verified
                        ? "Its reference was checked in the PDF again and still counts. The repeated review judges whether the changed question mirrors it."
                        : "It has no verified reference that counts towards the job. If it mirrors a reference question, call fix_question again with reference {pdf, page, question, quote}.";
            }
            if (voided.length)
                out.push("", "Review again:", ...voidedLines(voided));
            if (referenceLine)
                out.push("", referenceLine);
            if (unassigned)
                out.push("", "It still has no micro-module, and every question must have one: call get_question, then fix_question with the whole tree and its micro_module_id (from get_course_tree).");
            out.push("", "Call get_question again before another fix: updated_at has changed.");
            return out.join("\n");
        }
        const hint = FIX_HINTS[outcome.reason ?? ""];
        throw new UserFacingError(["Not saved: " + outcome.message, ...outcome.problems.map((p) => `- ${p.path ?? "question"}: ${p.error}`), ...(hint ? ["", hint] : [])].join("\n"));
    }));
    server.registerTool("read_pdf", {
        title: "Read a PDF",
        description: `Reads pages of a PDF on this computer: the text of each page and, with images=true, a picture of each page so you can see diagrams, tables and layout. Up to ${MAX_PAGES_WITH_IMAGES} pages with images or ${MAX_PAGES_TEXT_ONLY} without per call; call again with the next from_page for more. Use the page pictures to find the box of a diagram for crop_pdf_picture.`,
        inputSchema: {
            path: pdfPath,
            from_page: z.number().int().min(1).default(1),
            to_page: z.number().int().min(1).optional(),
            images: z.boolean().default(true).describe("Include a picture of each page."),
        },
        annotations: { readOnlyHint: true },
    }, (args) => runTool(async (ctx) => {
        const read = await readPdf(args.path, args.from_page, args.to_page, args.images);
        // Which pages were read is kept on this computer: references and paper inventories are checked against them.
        await recordRead(ctx.config.stateDir, read.path, read.pageCount, read.pages).catch(() => { });
        const first = read.pages[0].number;
        const last = read.pages.at(-1).number;
        const text = [
            ...(first === 1 && await isMcqPaper(read.path) ? [`${MCQ_PAPER_NOTICE}\n`] : []),
            `${read.path}: pages ${first}–${last} of ${read.pageCount}.${last < read.pageCount ? ` Next: from_page ${last + 1}.` : ""}`,
            ...read.pages.map((p) => `\n--- Page ${p.number} ---\n${p.text || "(no text on this page: it may be a scan; use the picture)"}`),
        ].join("\n");
        const images = read.pages.flatMap((p) => (p.image ? [{ data: p.image, mimeType: "image/jpeg" }] : []));
        return images.length ? { text: `${text}\n\nThe page pictures follow in page order.`, images } : text;
    }));
    server.registerTool("crop_pdf_picture", {
        title: "Crop a picture from a PDF",
        description: "Cuts a diagram, graph or table picture out of a PDF page and uploads it to Rigorup, returning the link to put in a question (image_url, images, base_image, or a mark scheme picture). The box is in fractions of the page, from the top-left corner (0 to 1). Check the returned preview: if it cuts off part of the picture or includes question text, crop again with a better box.",
        inputSchema: {
            path: pdfPath,
            page: z.number().int().min(1),
            box: z
                .object({ left: z.number().min(0).max(1), top: z.number().min(0).max(1), right: z.number().min(0).max(1), bottom: z.number().min(0).max(1) })
                .describe("e.g. {left: 0.1, top: 0.35, right: 0.9, bottom: 0.62}"),
            upload: z.boolean().default(true).describe("false: only show the preview, to check the box first."),
            job_code: z.string().regex(/^jb-[0-9a-f]{6}$/i).optional().describe("The job the picture is for. Only an exact copy of a paper uses the source's own pictures."),
        },
        annotations: { openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        if (args.upload && args.job_code) {
            const job = await findJob(ctx.config.stateDir, args.job_code);
            if (enforced(job) && !isExact(job))
                throw new FigureError("Not uploaded. A crop copies the source's own picture, which only an exact copy of a paper may use. Draw a new one, or make one from the reference crop (prepare_picture_request, import_picture_candidate).", { code: "SOURCE_COPY_NOT_ALLOWED", requestedMethod: "SOURCE_CROP", recoverable: true });
        }
        const crop = await cropPdf(args.path, args.page, args.box);
        const size = `${crop.width}×${crop.height} px`;
        const preview = [{ data: crop.preview, mimeType: "image/png" }];
        if (!args.upload)
            return { text: `Preview of page ${args.page} (${size}). Nothing uploaded. Call again with upload true when the box is right.`, images: preview };
        const url = await ctx.api.uploadPicture(crop.png);
        await registerPicture(ctx.config.stateDir, url, { png: crop.png, method: "SOURCE_CROP", pdf: pdfKey(args.path), page: args.page, box: args.box, job: args.job_code?.toLowerCase() ?? null });
        return { text: `Uploaded the picture from page ${args.page} (${size}).\nLink: ${url}\nCheck the preview below; if the box is wrong, crop again and use the new link.`, images: preview };
    }));
    server.registerTool("draw_picture", {
        title: "Draw a picture for a new question",
        description: 'Draws a line graph, bar chart or simple line diagram for a new question (never for a question copied from a paper: crop those) and uploads it to Rigorup, returning the link for image_url. layout "single": one picture. layout "four": four pictures in one, which the tool labels Image 1 to Image 4, for a question whose options are "Image 1" to "Image 4". The code refuses a picture that is blank, has the wrong number of panels, has two panels that look the same, has a value outside its axes, or has text too small or overlapping; nothing is uploaded then. Check the returned preview by eye before using the link.',
        inputSchema: {
            job_code: z.string().regex(/^jb-[0-9a-f]{6}$/i).optional().describe("The job the picture is for. Send it with every drawing of a job."),
            figure_ids: z.array(z.string().max(20)).min(1).max(4).optional().describe("The recorded source figures this drawing is made for (record_source_figures). Leave out only for an original diagram that no source figure asks for: it counts for no source figure."),
            layout: z.enum(["single", "four"]).describe('"single": one picture. "four": four pictures labelled Image 1 to Image 4.'),
            reference_kind: z.enum(REFERENCE_KINDS).optional().describe("For a reference-based drawing, identify the source kind. Photos and unknown references are refused."),
            reference_crop:z.object({path:pdfPath,page:z.number().int().min(1),
                box:z.object({left:z.number().min(0).max(1),top:z.number().min(0).max(1),right:z.number().min(0).max(1),bottom:z.number().min(0).max(1)})}).optional()
                .describe("For adapted figures, supply the source crop so continuous-tone images can be checked."),
            panels: z.array(panelSchema).min(1).max(4).describe('The picture ("single": 1) or the four pictures in Image 1 to Image 4 order ("four": 4).'),
            crop_shows: z.string().min(10).max(500).optional().describe('What you see in the reference crop, after looking at it, e.g. "a shaded line diagram of a heart with ruled outlines". Needed when the source has shading. A photograph, micrograph or specimen is never redrawn.'),
            upload: z.boolean().default(true).describe("false: only show the preview, to check it first."),
        },
        annotations: { openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        const job = args.job_code ? await findJob(ctx.config.stateDir, args.job_code) : null;
        let figures = [];
        if (job && enforced(job) && sourcePdf(job)) {
            await figureJob(ctx, args.job_code);
            figures = (args.figure_ids ?? []).map((f) => requireFigure(job, f));
            if (!figures.length && args.reference_crop && pdfKey(args.reference_crop.path) === sourcePdf(job))
                figures = figuresAt(job, args.reference_crop.page, args.reference_crop.box);
            for (const f of figures) assertMethod(job, f, "DRAW_PICTURE");
        }
        else if (args.figure_ids) throw new UserFacingError("Send job_code with figure_ids: a source figure belongs to a job started with this release.");
        assertDrawingKind(args.reference_kind);
        if (args.reference_crop) {
            if (!args.reference_kind) throw new UserFacingError("Identify the reference kind before drawing.");
            const {path,page,box}=args.reference_crop;
            const crop=await cropPdf(path,page,box);
            // Shading alone does not make a photograph: the description of the crop decides.
            const lineDrawing = args.crop_shows && classifyReference(args.crop_shows, args.reference_kind).method === "draw";
            if (!lineDrawing && (await rasterEvidence(crop.png)).continuous_tone)
                throw new UserFacingError("The source has continuous tones. Look at the crop: if it is a shaded line diagram or graph, call again with crop_shows saying what you see. If it is a photograph, micrograph or specimen, use the reference picture workflow instead.");
        }
        const drawn = await drawPicture(args.layout, args.panels);
        const labelCount = args.panels.reduce((n, p) => n + (String(p.svg ?? "").match(/<text\b/gi)?.length ?? 0), 0);
        for (const f of figures) await assertDetail(ctx, job, f, drawn.png, labelCount);
        const what = args.layout === "four" ? "four pictures in one, labelled Image 1 to Image 4" : "one picture";
        const head = `${what} (${drawn.width}×${drawn.height} px). Checked in code: ${drawn.checks.join(", ")}.`;
        const preview = [{ data: drawn.preview, mimeType: "image/png" }];
        if (!args.upload)
            return { text: `Preview only: ${head} Nothing uploaded. Call again with upload true when it is right.`, images: preview };
        const url = await ctx.api.uploadPicture(drawn.png);
        await registerPicture(ctx.config.stateDir, url, { png: drawn.png, method: "DRAW_PICTURE", job: job?.code ?? null, figures: figures.map((f) => f.id) });
        const use = args.layout === "four"
            ? 'Use it as image_url, with the options exactly "Image 1", "Image 2", "Image 3", "Image 4" in that order.\nNow check the preview below yourself: exactly one image answers the question; each other image is wrong for a reason you can name; every label, number and unit is readable and right.'
            : "Use it as image_url.\nNow check the preview below yourself: it shows what the question needs, the correct option follows from it, and every label, number and unit is readable and right.";
        return { text: `Drew ${head}\nLink: ${url}\n${use} If anything is wrong, draw again and use only the new link.${figures.length ? ` Made for source figure ${figures.map((f) => f.id).join(", ")}: after saving, compare it with the source (review_question_picture).` : ""}`, images: preview };
    }));
    server.registerTool("generate_similar_picture", {
        title: "Generate a similar educational image with Google",
        description: "Legacy Google image route. Requires explicit approval to send the crop to Google. Returns local previews and a candidate ID. Review and upload with the separate candidate tools.",
        inputSchema: {...{
            path:pdfPath, page:z.number().int().min(1),
            box:z.object({left:z.number().min(0).max(1),top:z.number().min(0).max(1),right:z.number().min(0).max(1),bottom:z.number().min(0).max(1)}),
            visual_brief:z.string().min(20).max(1500),
            confirmed_google_processing:z.boolean(),
            reference_kind:z.enum(REFERENCE_KINDS).default("photograph"),
            upload:z.boolean().default(false).describe("Direct upload is disabled. Review the saved candidate and use upload_picture_candidate.")
        }},
        annotations:{openWorldHint:true}
    }, args=>runTool(async ctx=>{
        if (args.upload) throw new UserFacingError("Direct upload is disabled. Generate a preview, review it, then use upload_picture_candidate.");
        if (!args.confirmed_google_processing) throw new UserFacingError("Ask the reviewer to explicitly confirm sending this PDF crop to Google. Nothing was sent.");
        const out=await generateReference(ctx,{...args,confirmed_external_processing:true},"google");
        out.text="Preview only. Nothing uploaded. Review both images before upload.\n"+out.text;
        return out;
    }));
    server.registerTool("start_diagnostic_job", {
        title: "Start a diagnostic test",
        description: "Starts a text-only diagnostic job of 20 original MCQs across the course syllabus. It needs only a past paper; the specification (official syllabus) PDF is optional. Read each one first with read_pdf. Use the returned job_code with save_questions, review every question, then call create_diagnostic_test.",
        inputSchema: {
            course,
            paper_pdf: pdfPath.describe("The past paper, used for style and difficulty only."),
            syllabus_pdf: pdfPath.optional().describe("Optional: the course's specification (official syllabus) for its board, tier and examination years. Without it the coverage is recorded as uncertain."),
        },
        annotations: { destructiveHint: false, openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        await diagnosticOrg(ctx);
        const files = [args.paper_pdf, args.syllabus_pdf].filter(Boolean).map(pdfKey);
        for (const pdf of files) {
            const source = await findSource(ctx.config.stateDir, pdf);
            if (!source || source.pages.length < source.page_count)
                throw new UserFacingError(`Read every page of ${pdf} with read_pdf before starting the diagnostic.`);
        }
        const courseId = await resolveCourse(ctx, args.course);
        const tree = await ctx.api.getCourseTree(courseId);
        const cover = await pageText(args.paper_pdf, 1);
        const paperCodes = [...new Set([...cover.matchAll(/\b(\d{4})\/[0-9A-Z]{1,3}\b/gi)].map((m) => m[1]))];
        const courseCodesFound = courseCodes(tree.course_name);
        if (paperCodes.length && courseCodesFound.length && !paperCodes.some((c) => courseCodesFound.includes(c)))
            throw new UserFacingError("The reference paper's syllabus code does not match the selected course.");
        const job = await startJob(ctx.config.stateDir, {
            courseId, courseName: tree.course_name, kind: "diagnostic", plan: diagnosticPlan(),
            referencePdfs: [pdfKey(args.paper_pdf)],
            extra: { paper_code_verified: Boolean(paperCodes.some((c) => courseCodesFound.includes(c))), syllabus_pdf: args.syllabus_pdf ? pdfKey(args.syllabus_pdf) : null },
        });
        return [
            `Diagnostic job_code "${job.code}" for ${tree.course_name ?? courseId}.`,
            "Save q1–q8 as medium and q9–q20 as hard. Use four options, one correct answer, no images or tables. Balance the correct positions five each, never repeating consecutively.",
            "Use the paper for style only. Cover the whole applicable official syllabus, construct original questions and map each to its sub-module and syllabus point.",
            "Call record_diagnostic_blueprint before saving, with the course identity and all 20 syllabus mappings.",
            args.syllabus_pdf ? "Cite the specification's exact words for each one. Missing evidence remains flagged for review."
                : 'No specification was given, and none is needed: take the topics from the course structure (get_course_tree) and your knowledge of the course\'s current syllabus, write "not stated" for anything you cannot tell, leave the evidence out, and record the coverage as "uncertain". Do not stop to ask for it.',
            'Use the full MCQ explanation template: Concept:, Key terms:, How to approach:, Given:, To find:, then numbered steps on separate lines. Write at least 60 words, with at least two meaningful steps for Medium and three for Hard. End exactly "Therefore, The correct answer is A." with the correct option letter. Do not mention option letters or positions in the explanation body.',
            "After saving, run both review stages for every question. Then call create_diagnostic_test with the job_code.",
        ].join("\n");
    }));
    server.registerTool("record_diagnostic_blueprint", {
        title: "Record diagnostic syllabus coverage",
        description: "Records the course identity and the ordered syllabus mapping for all 20 diagnostic questions. Exact quotes are checked against the supplied syllabus PDF; missing evidence stays unverified. If the host cannot pass nested objects or arrays, send blueprint_json as a JSON string containing identity, identity_evidence and questions, and leave those nested fields null.",
        inputSchema: {
            job_code: z.string().regex(/^jb-[0-9a-f]{6}$/i),
            identity: diagnosticIdentitySchema.nullable().optional(),
            identity_evidence: diagnosticIdentityEvidenceSchema.nullable().optional(),
            questions: diagnosticBlueprintQuestionsSchema.nullable().optional(),
            blueprint_json: z.string().min(2).max(2000000).nullable().optional()
                .describe('Flat fallback for hosts that cannot send nested objects or arrays. JSON object: {"identity": {...}, "identity_evidence": [...], "questions": [...]}.'),
        },
        annotations: { destructiveHint: false, openWorldHint: false },
    }, (args) => runTool(async (ctx) => {
        const payload = structuredPayload(args, "blueprint_json", ["identity", "identity_evidence", "questions"], diagnosticBlueprintSchema, "diagnostic blueprint");
        const { identity, identity_evidence: identityEvidence, questions } = payload;
        await diagnosticOrg(ctx);
        const job = await findJob(ctx.config.stateDir, args.job_code);
        if (job.kind !== "diagnostic") throw new UserFacingError("This is not a diagnostic job.");
        if (job.diagnostic_test_id || job.diagnostic_test_pending)
            throw new UserFacingError("A diagnostic test was already created or its creation is uncertain.");
        const course = await ctx.api.getCourseTree(job.course_id);
        const map = courseMap(course);
        const knownCodes = courseCodes(course.course_name);
        if (knownCodes.length && !knownCodes.includes(identity.code.trim().toUpperCase()))
            throw new UserFacingError("The blueprint syllabus code does not match the selected course.");
        const keys = questions.map((q) => q.key);
        if (new Set(keys).size !== 20 || Array.from({ length: 20 }, (_, i) => `q${i + 1}`).some((k) => !keys.includes(k)))
            throw new UserFacingError("Record exactly q1 through q20 once each.");
        const identityVerified = {};
        for (const [field, value] of Object.entries(identity)) {
            const evidence = identityEvidence.filter((e) => e.field === field);
            identityVerified[field] = false;
            for (const e of evidence) {
                if (await diagnosticEvidence(ctx.config.stateDir, job.syllabus_pdf, e, findSource) &&
                    comparable(e.quote).includes(comparable(value))) identityVerified[field] = true;
            }
        }
        const blueprint = {};
        for (const q of questions) {
            if (!map.subParent.has(q.sub_module_id.toLowerCase()))
                throw new UserFacingError(`${q.key}: sub_module_id is not in the course.`);
            const verified = await diagnosticEvidence(ctx.config.stateDir, job.syllabus_pdf, q.evidence, findSource);
            if (q.evidence && !verified) throw new UserFacingError(`${q.key}: the syllabus quote was not found on that page.`);
            if (verified && !comparable(q.evidence.quote).includes(comparable(q.syllabus_point)))
                throw new UserFacingError(`${q.key}: syllabus_point must be an exact phrase in the cited syllabus quote.`);
            blueprint[q.key] = { ...q, verified };
        }
        job.blueprint = { identity, identity_evidence: identityEvidence, identity_verified: identityVerified, questions: blueprint };
        await saveJob(ctx.config.stateDir, job);
        const unverified = Object.entries(identityVerified).filter(([, ok]) => !ok).map(([k]) => k);
        return `Recorded 20 syllabus mappings. ${unverified.length ? `Identity evidence remains unverified for: ${unverified.join(", ")}. ` : ""} ` +
            `${Object.values(blueprint).filter((q) => !q.verified).length} mappings lack verified text evidence. Confirm official source and academic alignment before publishing.`;
    }));
    server.registerTool("get_diagnostic_blueprint", {
        title: "Inspect diagnostic syllabus coverage",
        description: "Shows the recorded curriculum identity, evidence and per-question coverage for review.",
        inputSchema: { job_code: z.string().regex(/^jb-[0-9a-f]{6}$/i) },
        annotations: { readOnlyHint: true, openWorldHint: false },
    }, (args) => runTool(async (ctx) => {
        await diagnosticOrg(ctx);
        const job = await findJob(ctx.config.stateDir, args.job_code);
        if (job.kind !== "diagnostic" || !job.blueprint) throw new UserFacingError("No diagnostic blueprint is recorded for this job.");
        return JSON.stringify({ identity: job.blueprint.identity, identity_verified: job.blueprint.identity_verified,
            paper_code_verified: job.paper_code_verified, syllabus_pdf: job.syllabus_pdf,
            questions: job.blueprint.questions, review: job.blueprint.review ?? null }, null, 2);
    }));
    server.registerTool("check_diagnostic_blueprint", {
        title: "Record the diagnostic coverage review",
        description: "After reviewing the saved questions against the applicable official syllabus, record whether identity and coverage were verified. Uncertainty remains visible on the draft.",
        inputSchema: {
            job_code: z.string().regex(/^jb-[0-9a-f]{6}$/i),
            identity: z.enum(["matches", "uncertain"]),
            coverage: z.enum(["adequate", "uncertain"]),
            official_source: z.enum(["confirmed_by_reviewer", "unverified"]).describe('"confirmed_by_reviewer" counts only once a person has signed it on the approval page; it never comes from this argument alone. Without that, "unverified".'),
            note: z.string().min(1).max(2000),
        },
        annotations: { destructiveHint: false, openWorldHint: false },
    }, (args) => runTool(async (ctx) => {
        await diagnosticOrg(ctx);
        const job = await findJob(ctx.config.stateDir, args.job_code);
        if (job.kind !== "diagnostic" || !job.blueprint || !jobState(job).complete)
            throw new UserFacingError("Save all 20 questions and record the diagnostic blueprint first.");
        await refreshJob(ctx, job);
        const mapping = Object.entries(job.saved).every(([key, saved]) => {
            const q = job.blueprint.questions[key];
            return q && q.sub_module_id.toLowerCase() === String(saved.sub_module_id ?? "").toLowerCase() &&
                q.syllabus_point === saved.diagnostic?.point;
        });
        if (!mapping) throw new UserFacingError("Saved questions no longer match the diagnostic blueprint.");
        if (args.official_source === "confirmed_by_reviewer") await assertOfficialSource(ctx, job);
        if (args.identity === "matches" && (args.official_source !== "confirmed_by_reviewer" || !job.paper_code_verified ||
            Object.values(job.blueprint.identity_verified).some((v) => !v)))
            throw new UserFacingError("The curriculum identity is not fully supported by official syllabus evidence. Record it as uncertain.");
        if (args.coverage === "adequate" && (args.official_source !== "confirmed_by_reviewer" ||
            Object.values(job.blueprint.questions).some((q) => !q.verified)))
            throw new UserFacingError("Coverage lacks verified syllabus text evidence. Record it as uncertain.");
        if (args.coverage === "adequate")
            for (const [key, saved] of Object.entries(job.saved)) saved.diagnostic.verified = job.blueprint.questions[key].verified;
        job.blueprint.review = { identity: args.identity, coverage: args.coverage, official_source: args.official_source,
            note: args.note, versions: Object.fromEntries(Object.entries(job.saved).map(([k, q]) => [k, q.validation_version])) };
        await saveJob(ctx.config.stateDir, job);
        return "Recorded the diagnostic curriculum review. The test will remain a draft for final review.";
    }));
    server.registerTool("start_job", {
        title: "Start a job",
        description: "Starts a job and returns its job_code, which every save of the job sends. " +
            'kind "new_mcqs" (default): new multiple-choice questions written from a topic\'s exam questions PDF and revision notes PDF (both needed; never from a past paper), 50 by default. Its plan is checked across all of its saves: the difficulty split (14 easy, 16 medium, 20 hard of 50), at least 3 picture and 3 table questions (as many pictures as the exam questions PDF has, when that is more), and at least 60% of the questions mirroring a verified reference question of the reference PDFs. Change the standard plan only when the reviewer asks, with plan_reason. ' +
            'kind "textbook": new multiple-choice questions for one sub-module, from the chapter, worked examples and exercises of a textbook (textbook_pdf, with sub_module or resource_pdf); the same plan and quality rules. ' +
            'kind "paper": a past paper, kept in its own format. It needs the paper and its mark scheme. A multiple-choice paper is fine: its questions stay multiple choice. mode "adapted" (default): an equivalent paper with every question and part in order, the same marks, concepts and difficulty, new wording, values and context, redrawn pictures and an AI-drafted mark scheme. Its test uses the source paper details (month, year, paper number and code). mode "exact": an exact copy, only when the reviewer asked for one (exact_reason). Next, record_inventory lists every question of the paper. ' +
            "Read every PDF named here with read_pdf first.",
        inputSchema: {
            course,
            kind: z.enum(["new_mcqs", "textbook", "paper"]).default("new_mcqs").describe('"new_mcqs": new multiple-choice questions from a topic\'s exam questions and revision notes. "textbook": new multiple-choice questions for one sub-module from a textbook. "paper": open-ended questions from a past paper and its mark scheme.'),
            exam_questions_pdf: pdfPath.optional().describe('kind "new_mcqs" (required): the topic\'s exam questions PDF, every page read with read_pdf. Text-based picture counts are checked and flagged for visual review.'),
            revision_notes_pdf: pdfPath.optional().describe('kind "new_mcqs" (required): the topic\'s revision notes PDF, read with read_pdf.'),
            reference_pdfs: z
                .array(pdfPath)
                .min(1)
                .max(10)
                .optional()
                .describe('kind "new_mcqs", only when the topic has more exam questions or revision notes PDFs than the two above: their full paths. Read each one with read_pdf first.'),
            textbook_pdf: pdfPath.optional().describe('kind "textbook" (required): the textbook PDF. Open its contents pages with read_pdf first; the whole book need not be read.'),
            resource_pdf: pdfPath.optional().describe('kind "textbook": the PDF the reviewer gave beside the textbook, whose first page prints the sub-module. Read page 1 with read_pdf first.'),
            sub_module: z.string().min(2).max(300).optional().describe('kind "textbook": the sub-module as the reviewer wrote it in chat; it goes before the one on the resource PDF. Leave it out when the reviewer named none: never fill in your own choice.'),
            paper_pdf: pdfPath.optional().describe('kind "paper" (required): the question paper PDF, every page read with read_pdf.'),
            mark_scheme_pdf: pdfPath.optional().describe('kind "paper" (required): its mark scheme PDF, every page read with read_pdf.'),
            paper: paperSchema.optional().describe('kind "paper" (required): the paper\'s details from its cover page.'),
            mode: z.enum(["adapted", "exact"]).default("adapted").describe('kind "paper": "adapted" (default) or "exact" (only when the reviewer asked for an exact copy).'),
            exact_reason: z.string().max(500).optional().describe('mode "exact": the reviewer\'s request for an exact copy, in their words.'),
            again_reason: z.string().max(500).optional().describe('Only when the reviewer wants a paper or topic that already has a job made a second time: their request, in their words.'),
            count: z.number().int().min(1).max(500).default(50).describe("How many questions (default 50, the standard)."),
            easy: z.number().int().min(0).max(500).optional().describe("Only when the reviewer asks for another split: easy, medium and hard together, adding up to count."),
            medium: z.number().int().min(0).max(500).optional(),
            hard: z.number().int().min(0).max(500).optional(),
            images: z.number().int().min(0).max(500).optional().describe("Only when the reviewer asks for another number of picture questions."),
            tables: z.number().int().min(0).max(500).optional().describe("Only when the reviewer asks for another number of table questions."),
            exam_images: z.number().int().min(0).max(500).optional().describe("How many questions of the exam questions PDF have a picture (diagram, graph, photo), counted page by page. When it is more than the standard, the job needs that many picture questions."),
            plan_reason: z.string().max(500).optional().describe("What the reviewer asked for, when the plan differs from the standard. Needed with easy, medium, hard, images or tables."),
        },
        annotations: { destructiveHint: false, openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        if (args.kind === "paper")
            return startPaperJob(ctx, args);
        if (args.kind === "textbook")
            return startTextbookJob(ctx, args);
        if (args.textbook_pdf || args.sub_module || args.resource_pdf)
            throw new UserFacingError('Not started. textbook_pdf, resource_pdf and sub_module are only for kind "textbook". Work from exam questions and revision notes needs no textbook.');
        if (!args.exam_questions_pdf || !args.revision_notes_pdf)
            throw new UserFacingError(`Not started. New multiple-choice questions are written from the topic's exam questions and revision notes: send ${[!args.exam_questions_pdf && "exam_questions_pdf", !args.revision_notes_pdf && "revision_notes_pdf"].filter(Boolean).join(" and ")} too (ask the reviewer for the PDF, and read it with read_pdf).`);
        const examPdf = pdfKey(args.exam_questions_pdf);
        if (examPdf === pdfKey(args.revision_notes_pdf))
            throw new UserFacingError("Not started. exam_questions_pdf and revision_notes_pdf are the same file: send the topic's exam questions PDF and its revision notes PDF.");
        const pdfs = [...new Set([args.exam_questions_pdf, args.revision_notes_pdf, ...(args.reference_pdfs ?? [])].map(pdfKey))];
        const unread = [];
        for (const pdf of pdfs)
            if (!(await findSource(ctx.config.stateDir, pdf)))
                unread.push(pdf);
        if (unread.length)
            throw new UserFacingError(`Not started. These reference PDFs were not read on this computer: read it with read_pdf first (every page you take reference questions from).\n${unread.map((p) => `- ${p}`).join("\n")}`);
        const examSource = await findSource(ctx.config.stateDir, examPdf);
        if (examSource.pages.length !== examSource.page_count)
            throw new UserFacingError("Not started. Read every page of the exam questions PDF with read_pdf first.");
        for (const pdf of pdfs)
            if (await isPastPaper(pdf))
                throw new UserFacingError(`Not started. ${pdf} is a past paper: the plugin makes no multiple-choice questions from past papers. Use the topic's exam questions and revision notes.`);
        const estimate = await examImageEstimate(ctx.config.stateDir, examPdf);
        const examImages = Math.max(args.exam_images ?? 0, estimate.count);
        const plan = jobPlan({ count: args.count, easy: args.easy, medium: args.medium, hard: args.hard, images: args.images, tables: args.tables, examImages, reason: args.plan_reason });
        if (examImages > plan.images) plan.images = examImages;
        if (plan.images > plan.count) throw new UserFacingError("The exam image count exceeds the number of questions in this job.");
        await signedInOrg(ctx);
        const courseId = await resolveCourse(ctx, args.course);
        const courseTree = await ctx.api.getCourseTree(courseId);
        if (!args.again_reason?.trim())
            await refuseSecondTopicJob(ctx, courseId, examPdf);
        const job = await startJob(ctx.config.stateDir, { courseId, courseName: courseTree.course_name, plan, referencePdfs: pdfs,
            extra: { exam_image_count: { pdf: examPdf, detected: estimate.count, declared: args.exam_images ?? null, needs_review: true } } });
        const figureLine = await figureStart(ctx, job);
        return [
            `Job ${job.code} started for ${courseTree.course_name?.trim() || courseId}. Send job_code "${job.code}" with every save_questions call of this job.`,
            `Plan: ${planText(plan)}`,
            `Reference PDFs: ${pdfs.join("; ")}.`,
            `Exam image count needs visual confirmation (record_exam_image_count). Text detection found ${estimate.count} questions; the plan uses ${plan.images} picture questions.`,
            figureLine,
            "Each new question that mirrors a reference question gives reference {pdf, page, question, quote}: the server finds the page, the question's number and the quoted words in the PDF itself. A reference on a scanned page (no text) is kept for the review but does not count as verified. The review later judges whether each question really mirrors its reference.",
            "Save in batches of any size; a save that would leave too few questions to reach the plan is refused. Give every question of the job its own key. If a save fails or times out, send the same questions again with the same keys: drafts already saved are updated, not copied.",
        ].join("\n");
    }));
    server.registerTool("record_exam_image_count", {
        title: "Record the exam paper's picture-question count",
        description: "After visually inspecting every page of the exam questions PDF, list for every page the printed numbers of the questions that use a picture there (an empty list for a page without any). List the numbers as printed: numbering may restart in each section (Easy, Medium, Hard), and the server then counts the same number as different questions. A question that runs over several pages counts once. Leave uncertain counts unconfirmed for a person to review.",
        inputSchema: {
            job_code: z.string().regex(/^jb-[0-9a-f]{6}$/i),
            pages: z.array(z.object({
                page: z.number().int().min(1),
                questions: z.array(z.number().int().min(1).max(999)).max(999),
            })).min(1).max(1000),
            note: z.string().min(1).max(1000).describe("Describe the visual check and any limitations."),
        },
        annotations: { destructiveHint: false, openWorldHint: false },
    }, (args) => runTool(async (ctx) => {
        const job = await findJob(ctx.config.stateDir, args.job_code);
        const count = job.exam_image_count;
        if (job.kind !== "new_mcqs" || !count?.pdf)
            throw new UserFacingError("This job has no exam questions PDF. Start a job with exam_questions_pdf first.");
        const source = await findSource(ctx.config.stateDir, count.pdf);
        if (!source || source.visual_pages?.length !== source.page_count)
            throw new UserFacingError("Read every page of the exam questions PDF with images true before recording its picture count.");
        const pages = new Set(args.pages.map((p) => p.page));
        const missing = Array.from({ length: source.page_count }, (_, i) => i + 1).filter((p) => !pages.has(p));
        if (missing.length || pages.size !== source.page_count || args.pages.length !== source.page_count)
            throw new UserFacingError(`Record every page exactly once, 1 to ${source.page_count}, with questions [] for a page that has no picture question.${missing.length ? ` Missing pages: ${missing.join(", ")}.` : " A page was sent twice or does not exist."}`);
        const texts = new Map();
        for (let page = 1; page <= source.page_count; page++)
            texts.set(page, await pageText(count.pdf, page).catch(() => ""));
        const questions = countPictureQuestions(args.pages, texts);
        const listed = questions.map((q) => `p.${q.page} Q${q.question}`).join(", ") || "none";
        const minimum = Math.max(count.detected ?? 0, count.declared ?? 0);
        if (questions.length < minimum)
            throw new UserFacingError(`The visual review counted ${questions.length} (${listed}). The visual count is below the previously detected or declared count (${count.detected ?? 0} found in the text, ${count.declared ?? "none"} declared in start_job). Look at the pages again and add any picture question that was left out. If the visual review is right, resolve the discrepancy before starting a corrected job.`);
        if (questions.length > job.plan.count)
            throw new UserFacingError("The exam has more picture questions than this job can contain.");
        job.plan.images = Math.max(job.plan.images, questions.length);
        job.plan.exam_images = questions.length;
        job.exam_image_count = { ...count, reviewed_count: questions.length, counted: questions, pages: args.pages, note: args.note, needs_review: false };
        await saveJob(ctx.config.stateDir, job);
        return `Recorded a visual review of ${questions.length} picture questions (${listed}). ${planText(job.plan)} Text matching cannot verify the visual judgment.`;
    }));
    server.registerTool("record_inventory", {
        title: "Record a paper's inventory",
        description: "Records every printed question of a paper job, including every alternative in an either/or section. Give each question's number, page and marks, plus its answerable parts (label, page, marks, and diagram true when a part uses a figure, graph or photo), and the candidate's total marks from the cover. For an either/or section, use choice_groups such as [{choose:1,questions:[\"4\",\"5\"]}]. The server checks all printed [n] marks, every question number and the candidate total after applying the choices. Every permitted choice must have the same total marks. Read every page first. Pages with no text (scans) are listed for a person to check.",
        inputSchema: {
            job_code: z.string().regex(/^jb-[0-9a-f]{6}$/i).describe("The paper job's code from start_job."),
            questions: inventoryQuestionsSchema.nullable().optional(),
            choice_groups: inventoryGroupsSchema.nullable().optional().describe('Optional either/or groups, e.g. [{"choose":1,"questions":["4","5"]}].'),
            inventory_json: z.string().max(2000000).nullable().optional()
                .describe("Alternative JSON object with questions and optional choice_groups. Send total_marks separately."),
            total_marks: z.number().int().min(1).max(1000).describe("The paper's total marks as printed on its cover."),
        },
        annotations: { destructiveHint: false },
    }, (args) => runTool(async (ctx) => {
        const payload = structuredPayload(args, "inventory_json", ["questions", "choice_groups"], inventoryPayloadSchema, "paper inventory");
        const inventory = { ...payload, total_marks: args.total_marks };
        const job = await findJob(ctx.config.stateDir, args.job_code);
        if (job.kind !== "paper")
            throw new UserFacingError(`Job ${job.code} is not a paper job: start one with start_job kind "paper".`);
        if (Object.keys(job.saved).length)
            throw new UserFacingError(`Job ${job.code} already has saved questions: its inventory cannot change now. Start a new paper job if the inventory was wrong.`);
        const source = await findSource(ctx.config.stateDir, job.paper_pdf);
        if (!source)
            throw new UserFacingError(`${job.paper_pdf} was not read on this computer: read every page with read_pdf first.`);
        const texts = new Map();
        for (const p of source.pages)
            texts.set(p, await pageText(job.paper_pdf, p).catch(() => ""));
        const result = inventoryProblems(inventory, source, texts);
        if (result.problems.length)
            throw new UserFacingError(`Not recorded. The inventory does not match the paper; fix these, reading the pages again, and send the whole inventory:\n${result.problems.slice(0, 60).map((p) => `- ${p}`).join("\n")}`);
        job.inventory = {
            questions: inventory.questions.map((q) => ({ ...q, number: questionNumber(q.number) })),
            total_marks: args.total_marks,
            candidate_total: result.candidate_total,
            choice_groups: (result.choice_groups ?? []).map((group) => ({ ...group, questions: group.questions.map(questionNumber) })),
            unverified_pages: result.unverified,
        };
        await saveJob(ctx.config.stateDir, job);
        const markSummary = result.choice_groups.length
            ? `${result.sum} printed marks, ${result.candidate_total} candidate marks across ${result.choice_groups.length} choice group${result.choice_groups.length === 1 ? "" : "s"}`
            : `${result.sum} marks`;
        return [
            `Inventory of job ${job.code} recorded: ${inventory.questions.length} questions, ${result.leaves} answerable parts, ${markSummary}.`,
            ...(result.unverified.length ? [`Pages with no text (scans), not checked in code: ${result.unverified.join(", ")}. Check them by eye against the inventory; the paper's test stays a draft for a person.`] : []),
            `Save every printed question, including every choice-group alternative, under its canonical number as key (job_code "${job.code}"): ${compactNumbers(job.inventory.questions.map((q) => q.number))}.`,
        ].join("\n");
    }));
    server.registerTool("save_questions", {
        title: "Save single questions as drafts",
        description: "Saves questions without parts (multiple_choice, multi_select, open_ended) to the course as drafts for the reviewer. The backend checks them; each group of up to 200 is saved all or nothing, and problems come back by key. New questions (ai_generated) belong to a job (start_job): send its job_code. Within a job, a question sent again under the same key updates its draft, so a retry after an error or time-out never makes a copy; without a job, every call creates new drafts, so after a partial save send only the questions that were not saved. If the host cannot pass nested objects or arrays, send payload_json as a JSON string containing questions and any passages or paper fields, and leave the nested fields null. " +
            "The server sets the tags: ai_generated questions get their sub-module name (each question needs sub_module_id) and \"table\" and \"tablebasedquestion\" when the content has a Markdown table, and \"image\" and \"imagebasedquestion\" when it has image_url, then, for an adapted paper, its month, year, paper number, paper code and \"openendedquestion\"; pdf_mapping questions need paper and get its details as tags.",
        inputSchema: {
            course,
            source: z
                .enum(["ai_generated", "pdf_mapping"])
                .default("ai_generated")
                .describe("ai_generated: new questions (a topic job, a diagnostic, or an adapted paper). pdf_mapping: questions copied exactly from a paper (needed for passages)."),
            questions: z.array(rowSchema).min(1).max(2000).nullable().optional(),
            passages: savePassagesSchema.nullable().optional()
                .describe("Shared reading passages; questions point to one with passage_key. Only with source pdf_mapping."),
            paper: paperSchema.nullable().optional().describe("Optional for paper jobs. If supplied, it must match the job's paper details. The server uses the job's validated metadata for tags."),
            payload_json: z.string().min(2).max(16000000).nullable().optional()
                .describe('Flat fallback for hosts that cannot send nested objects or arrays. JSON object: {"questions": [...], "passages": [...], "paper": {...}}. The latter two fields are optional.'),
            job_code: z.string().regex(/^jb-[0-9a-f]{6}$/i).optional().describe('The job_code start_job gave, e.g. "jb-1a2b3c". Required with source ai_generated.'),
            auto_repair: z.boolean().default(false).describe("true: the server first repairs layout, maths delimiters and table edges that do not change any meaning, and says what it changed."),
        },
        annotations: { destructiveHint: false, openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        const payload = structuredPayload(args, "payload_json", ["questions", "passages", "paper"], saveQuestionsPayloadSchema, "save_questions payload");
        const repairs = [];
        const rows = args.auto_repair ? payload.questions.map((row, i) => { const r = repairQuestion(row, keyOf(row, i)); repairs.push(...r.changes); return r.question; }) : payload.questions;
        const passages = payload.passages;
        const job = args.job_code ? await findJob(ctx.config.stateDir, args.job_code) : null;
        const paper = payload.paper ?? (job?.kind === "paper" && Array.isArray(job.paper) ? {
            kind: job.paper_kind === "mcq" ? "mcq" : "open_ended",
            month: job.paper[0], year: job.paper[1], paper_number: job.paper[2], paper_code: job.paper[3]
        } : null);
        if (passages.length && args.source !== "pdf_mapping")
            throw new UserFacingError("Passages can only be saved with source pdf_mapping.");
        if (args.source === "pdf_mapping" && !paper)
            throw new UserFacingError('Nothing saved. Questions from a past paper need paper: {kind, month, year, paper_number, paper_code} from its cover page, e.g. {"kind": "open_ended", "month": "May/June", "year": "2025", "paper_number": "Paper 4", "paper_code": "0610/42"}. They become the questions\' tags.');
        // Copied questions get the paper's details; adapted ones get them after their sub-module tags.
        const copied = args.source === "pdf_mapping";
        if (copied && !args.job_code)
            throw new UserFacingError('Paper imports require a paper job and inventory. Call start_job with kind "paper" and record_inventory first.');
        if (!copied && !args.job_code)
            throw new UserFacingError("Nothing saved. New questions are saved as part of a job: call start_job first (the course, the reference PDFs you read with read_pdf, and the plan), then send its job_code with every save_questions call of the job.");
        if (paper && job?.kind !== "paper")
            throw new UserFacingError('Paper imports require a paper job and inventory. Call start_job with kind "paper" and record_inventory first.');
        const diagnostic = job?.kind === "diagnostic";
        const planned = job && (job.kind === "new_mcqs" || diagnostic);
        if (planned)
            await recheckReferences(ctx, job);
        if (diagnostic && (copied || paper))
            throw new UserFacingError("Diagnostic jobs use original questions without past-paper tags.");
        if (copied && planned)
            throw new UserFacingError(`Nothing saved. Job ${job.code} is for new questions (source ai_generated); copied questions are saved without it.`);
        const paperJob = job && job.kind === "paper" ? job : null;
        const paperDetails = paper ? paperTags(paper) : [];
        const keys = rows.map((row, i) => (paperJob ? questionNumber(keyOf(row, i)) : keyOf(row, i)));
        assertTries(job, keys);
        const diagnosticEvidenceByKey = new Map();
        if (diagnostic) {
            if (!job.blueprint) throw new UserFacingError("Record the diagnostic syllabus blueprint first with record_diagnostic_blueprint.");
            const problems = [];
            for (const [i, row] of rows.entries()) {
                const key = keys[i];
                problems.push(...diagnosticProblems(row, key));
                if (row.reference) problems.push(`${key}: diagnostic questions must be original and must not mirror a reference question.`);
                const mapped = job.blueprint.questions[key];
                if (!mapped || mapped.sub_module_id.toLowerCase() !== String(row.sub_module_id ?? "").toLowerCase() ||
                    mapped.syllabus_point.trim() !== String(row.syllabus_point ?? "").trim())
                    problems.push(`${key}: the sub-module and syllabus point must match the recorded blueprint.`);
                diagnosticEvidenceByKey.set(key, { verified: mapped?.verified === true, evidence: mapped?.evidence ?? null, point: row.syllabus_point });
            }
            if (problems.length) throw new UserFacingError(`Nothing saved. Fix diagnostic questions first:\n${problems.join("\n")}`);
        }
        if (paperJob) {
            // A paper job: the reviewer's mode decides the source, and every question is one of the inventory's.
            if (!paperJob.inventory)
                throw new UserFacingError(`Nothing saved. Record the paper's inventory first: record_inventory with job_code "${paperJob.code}".`);
            if (copied !== (paperJob.mode === "exact"))
                throw new UserFacingError(`Nothing saved. Job ${paperJob.code} is ${paperJob.mode === "exact" ? 'an exact copy: send source "pdf_mapping"' : 'an adapted paper: its new questions are sent with source "ai_generated"'}.`);
            if (!paper || JSON.stringify(paperTags({ ...paper, kind: paperJob.paper_kind }).slice(0, 4)) !== JSON.stringify(paperJob.paper.slice(0, 4)))
                throw new UserFacingError(`Nothing saved. Send job ${paperJob.code}'s paper details: ${paperJob.paper.slice(0, 4).join(" ")}.`);
            const numbers = paperJob.inventory.questions.map((q) => q.number);
            const stray = [...new Set(keys.filter((k) => !numbers.includes(k)))];
            if (stray.length)
                throw new UserFacingError(`Nothing saved. ${stray.join(", ")} ${stray.length === 1 ? "is not a question" : "are not questions"} of the paper's inventory (${compactNumbers(numbers)}): use each question's number as its key.`);
            const parted = paperJob.inventory.questions.filter((q) => keys.includes(q.number) && q.parts?.length).map((q) => q.number);
            if (parted.length)
                throw new UserFacingError(`Nothing saved. Question ${parted.join(", ")} has parts on the paper: save it with save_question_trees, keeping every part and its marks.`);
            const types = rows.flatMap((row, i) => paperTypeProblems(
                paperJob.inventory.questions.find((q) => q.number === keys[i]), row, paperJob.paper_kind, `Question ${keys[i]}`));
            if (types.length) throw new UserFacingError(`Nothing saved.\n${types.join("\n")}`);
            const schemes = rows.flatMap((row, i) => schemeProblems(
                { ...row, type: row.question_type }, { adapted: paperJob.mode === "adapted", hasScheme: Boolean(paperJob.mark_scheme_pdf) }, `Question ${keys[i]}`));
            if (schemes.length) throw new UserFacingError(`Nothing saved. Fix the marking schemes:\n${schemes.join("\n")}`);
        }
        if (!copied) {
            const missing = rows.map((row, i) => (typeof row.sub_module_id === "string" && row.sub_module_id.trim() ? null : keys[i])).filter(Boolean);
            if (missing.length)
                throw new UserFacingError(`Nothing saved. Every question needs sub_module_id (from get_course_tree): it is tagged with its sub-module. Missing on: ${missing.slice(0, 30).join(", ")}`);
            const pointless = rows.map((row, i) => (typeof row.syllabus_point === "string" && row.syllabus_point.trim() ? null : keys[i])).filter(Boolean);
            if (pointless.length)
                throw new UserFacingError(`Nothing saved. Every new question needs syllabus_point: the statement of the course's syllabus it tests (quote the syllabus PDF with its section number when you have it). A question you cannot tie to a syllabus point is out of syllabus: replace it. Missing on: ${pointless.slice(0, 30).join(", ")}`);
            const levelless = planned ? rows.map((row, i) => (row.difficulty ? null : keys[i])).filter(Boolean) : [];
            if (levelless.length)
                throw new UserFacingError(`Nothing saved. Every question of the job needs difficulty ("easy", "medium" or "hard"): the job's split is counted from it. Missing on: ${levelless.slice(0, 30).join(", ")}`);
        }
        const pictures = rows.flatMap((row, i) => pictureProblems(row, ctx.config.supabaseUrl, keys[i]));
        for(const [i,row] of rows.entries()) pictures.push(...await approvalProblems(ctx.config.stateDir,row,null,{key:keys[i],job_code:job?.code ?? null}));
        if (pictures.length)
            throw new UserFacingError(`Nothing saved. Fix these pictures first:\n${pictures.slice(0, 40).map((p) => `- ${p}`).join("\n")}`);
        // The Quality Standards checks: explanations, maths markers and typed \n; for new questions, repeats within the
        // save and of the questions saved earlier in the job, and a key of the job sent with another question.
        const earlier = job ? Object.values(job.saved).map((q) => q.fp).filter(Boolean) : [];
        const quality = [
            ...(diagnostic ? [] : rows.flatMap((row, i) => explanationProblems(row, keys[i]))),
            ...rows.flatMap((row, i) => [...rowTextProblems(row, keys[i]), ...treeTableProblems(row, keys[i])]),
            ...passages.flatMap((p) => [...mathsProblems(p.content, `passage ${p.key}`), ...treeTableProblems({ content: p.content }, `passage ${p.key}`)]),
            ...(copied ? [] : duplicateProblems(rows, keyOf, earlier)),
            ...(job ? keyReuseProblems(job, rows, keys) : []),
        ];
        if (quality.length) await recordRefusal(ctx, job, keys, quality);
        if (quality.length)
            throw new UserFacingError(`Nothing saved. Fix these first (Quality Standards), then send the questions again:\n${quality.slice(0, 80).map((p) => `- ${p}`).join("\n")}${quality.length > 80 ? `\n- …and ${quality.length - 80} more` : ""}`);
        // References are checked in the PDF itself: the page, the question's number and the quoted words.
        const refs = new Map();
        if (!copied) {
            const problems = [];
            for (const [i, row] of rows.entries()) {
                if (paperJob) {
                    // An adapted paper question mirrors its own paper question.
                    if (!row.reference || typeof row.reference !== "object") {
                        problems.push(`- Question ${keys[i]}: give reference {pdf, page, question, quote}: the paper question it adapts.`);
                        continue;
                    }
                    const number = questionNumberFromText(row.reference.question);
                    if (number !== keys[i]) {
                        problems.push(`- Question ${keys[i]}: its reference is question ${row.reference.question}; an adapted question mirrors its own paper question (${keys[i]}).`);
                        continue;
                    }
                }
                if (row.reference === undefined || row.reference === null || row.reference === "")
                    continue;
                const checked = await checkReference(ctx.config.stateDir, row.reference, job.reference_pdfs ?? [], referenceOptions(job));
                if (checked.problem)
                    problems.push(`- ${keys[i]} reference: ${checked.problem}`);
                else
                    refs.set(keys[i], checked);
            }
            if (problems.length)
                throw new UserFacingError(`Nothing saved. Fix these references first: each one is a real question of the job's reference PDFs, as printed there.\n${problems.slice(0, 60).join("\n")}`);
        }
        const strays = await textbookProblems(job, rows, keys);
        if (strays.length) {
            await recordRefusal(ctx, job, keys, strays);
            throw new UserFacingError(`Nothing saved. Fix these first (textbook job):\n${strays.slice(0, 60).map((p) => `- ${p}`).join("\n")}`);
        }
        const verified = (key) => refs.get(key)?.verified === true;
        if (job) {
            const wrong = [];
            for (const [i, row] of rows.entries())
                wrong.push(...await figureProblems(ctx.config.stateDir, job, row, keys[i], { reference: refs.get(keys[i])?.ref ?? null, number: paperJob ? keys[i] : null }));
            if (wrong.length) await recordRefusal(ctx, job, keys, wrong.filter((w) => w.data.code !== "SOURCE_INVENTORY_INCOMPLETE").map((w) => w.text));
            refuseFigures(wrong);
            const short = await figureCapacity(ctx.config.stateDir, job, rows, keys);
            if (short) throw new FigureError(`Nothing saved. ${short} Give the open figures their questions first.`, { code: "SOURCE_FIGURES_WOULD_BE_DROPPED", job_code: job.code, recoverable: true });
        }
        // The job's plan, across all of its saves.
        if (planned) {
            const incoming = Object.fromEntries(rows.map((row, i) => [keys[i], { difficulty: row.difficulty ?? null, image: hasPicture(row), table: hasTable(row), verified: verified(keys[i]) }]));
            const capacity = capacityProblems(job, incoming);
            if (capacity.length)
                throw new UserFacingError(`Nothing saved. This save does not fit job ${job.code}'s plan (${planText(job.plan)}): ${capacity.join(" ")} ${jobLine(job)}`);
        }
        const groups = groupRows(rows, passages);
        await signedInOrg(ctx);
        const courseId = await resolveCourse(ctx, args.course);
        if (job && job.course_id !== courseId)
            throw new UserFacingError(`Nothing saved. Job ${job.code} was started for another course: send the course it was started for, or start a job for this course.`);
        const courseTree = await ctx.api.getCourseTree(courseId);
        // A past paper must be for the course's own syllabus code: refused before anything is saved.
        const codeLine = paper ? courseCodeCheck(courseTree.course_name, paperDetails[3]) : null;
        // The server owns the tags: whatever the AI wrote in tags_jsonb is replaced. syllabus_point is kept
        // for the review, and neither it nor reference is sent to Rigorup, which refuses unknown fields.
        const tagsFor = copied ? (row) => [...new Set([...paperDetails, ...visualTags(row)])] : generatedTagger(courseTree, rows, paperDetails);
        // module_id and micro_module_id must agree with the sub-module's place in the course.
        const map = courseMap(courseTree);
        const mapping = rows.flatMap((row, i) => [...mappingProblems(map, row, keys[i]), ...microModuleProblems(map, row, keys[i])]);
        if (mapping.length)
            throw new UserFacingError(`Nothing saved. Fix these module ids first:\n${mapping.slice(0, 40).map((p) => `- ${p}`).join("\n")}`);
        const passageTables = new Set(passages.filter((p) => hasTable({ content: p.content })).map((p) => p.key));
        for (const group of groups) {
            group.points = group.rows.map((row) => (copied ? null : String(row.syllabus_point).trim()));
            group.rows = group.rows.map(({ syllabus_point: _, reference: __, syllabus_evidence: ___, source_figure: ____, ...row }) => ({ ...row, tags_jsonb: [...new Set([...tagsFor(row), ...(passageTables.has(String(row.passage_key ?? "")) ? ["table", "tablebasedquestion"] : [])])] }));
        }
        const schemePages = await readSchemePages(ctx, paperJob);
        // A job's saves share one upload_id: the backend derives each question's id from it and the key.
        const uploadId = job ? job.upload_id : randomUUID();
        const registered = job ? await registeredIds(ctx, job.code) : new Set();
        const results = [];
        let stopped = null;
        for (const group of groups) {
            if (stopped) {
                results.push({ group, outcome: { ok: false, problems: [], message: stopped, stopped: true } });
                continue;
            }
            let outcome;
            try {
                outcome = await ctx.api.importQuestions({
                    source: args.source,
                    course_id: courseId,
                    upload_id: uploadId,
                    status: "draft",
                    questions: group.rows,
                    passages: group.passages,
                });
            }
            catch (error) {
                // A failed response may follow a successful write. Stop before sending further groups.
                if (!(error instanceof UserFacingError) || !results.some((r) => r.outcome.ok))
                    throw error;
                results.push({ group, outcome: { ok: false, problems: [], message: error.message, unconfirmed: true } });
                stopped = "Not sent after an earlier unconfirmed request. Check the question database before retrying.";
                continue;
            }
            results.push({ group, outcome });
        }
        const report = importReport(results, rows.length);
        // Each saved question is new to the job, or one the job already holds (a retry or a correction): only new
        // ones join this call's review and question set; a held one that changed must be reviewed again.
        const rowByKey = new Map(rows.map((row, i) => [keys[i], row]));
        const fresh = [];
        const voided = [];
        for (const { group, outcome } of results) {
            if (!outcome.ok)
                continue;
            for (const [i, s] of outcome.saved.entries()) {
                const at = s.index ?? i;
                const key = group.keys[at];
                const row = rowByKey.get(key) ?? {};
                const before = job?.saved[key];
                await bindApprovals(ctx.config.stateDir, row, s.id);
                if (job) {
                    const fp = fingerprint(row, key);
                    if (before)
                        voided.push(...(await voidReviews(ctx.config.stateDir, s.id)));
                    if (job.attempts?.[key]) delete job.attempts[key];
                    if (job.flags?.[key]) delete job.flags[key];
                    job.saved[key] = { id: s.id, ...(enforced(job) && sourcePdf(job) ? { figures: [...new Set((await mappedFigures(ctx.config.stateDir, job, row)).flatMap((m) => m.figures.map((f) => f.id)))] } : {}), difficulty: row.difficulty ?? null, image: hasPicture(row), table: hasTable(row), ...(passageTables.has(String(row.passage_key ?? "")) ? { passage_table: true } : {}), verified: verified(key), reference_verified: verified(key), reference: refs.get(key)?.ref ?? null, fp,
                        ...(paperJob ? { scheme_verified: schemeTextVerified(row, key, schemePages) } : {}),
                        ...(diagnostic ? { diagnostic: diagnosticEvidenceByKey.get(key), sub_module_id: row.sub_module_id } : {}) };
                }
                if (!before || !registered.has(s.id))
                    fresh.push({ id: s.id, sent: group.rows[at] ?? {}, key, point: group.points[at] ?? null });
            }
        }
        const alike = job && !copied && enforced(job) ? similarQuestions(rows, (_row, i) => keys[i], earlier).filter((f) => job.saved[f.key]) : [];
        for (const f of alike) job.flags = { ...job.flags, [f.key]: { kind: "similar", with: f.with } };
        if (job && repairs.length) job.repairs = [...(job.repairs ?? []), ...repairs].slice(-500);
        if (job)
            await saveJob(ctx.config.stateDir, job);
        await snapshotSaved(ctx, job, results.filter((r) => r.outcome.ok).flatMap((r) => r.outcome.saved.map((s) => s.id)));
        const refOf = (key) => (refs.has(key) ? { ...refs.get(key).ref, verified: refs.get(key).verified, ...(job?.textbook ? { aspects: true } : {}) } : null);
        const reviewed = fresh.filter((f) => reviewable(f.sent));
        const written = fresh.filter((f) => !reviewable(f.sent));
        const review = await reviewLine(ctx, { courseId, courseName: courseTree.course_name, source: args.source, ids: reviewed.map((r) => r.id), points: reviewed.map((r) => r.point), refs: reviewed.map((r) => refOf(r.key)), kind: diagnostic ? "diagnostic" : "mcq" });
        const writtenReview = await reviewLine(ctx, { courseId, courseName: courseTree.course_name, source: args.source, ids: written.map((r) => r.id), points: written.map((r) => r.point), refs: written.map((r) => refOf(r.key)), kind: "open_ended" });
        const set = await setLine(ctx, { courseId, source: args.source, paper: paperJob ? paperJob.paper : null, kind: paperJob ? (paperJob.mode === "exact" ? "past_paper" : "practice") : null, saved: fresh.map((f) => ({ id: f.id, question: f.sent })), reviewCode: review.code ?? writtenReview.code, reviewCodes: [review.code, writtenReview.code], jobCode: job?.code ?? null, inventory: Boolean(paperJob?.inventory) });
        const notes = [...refs.entries()].filter(([, c]) => c.note).map(([k, c]) => `- ${k}: ${c.note}`);
        const out = [
            report.text,
            ...(copied ? [] : [distributionLine(rows, (row) => verified(keys[rows.indexOf(row)]))]),
            ...(notes.length ? [`References that do not count:\n${notes.join("\n")}`] : []),
            ...(planned ? [jobLine(job)] : []),
            ...(paperJob ? [paperLine(paperJob)] : []),
            ...(repairs.length ? [`Repaired before saving (layout only): ${repairs.slice(0, 30).join("; ")}.`] : []),
            ...(alike.length ? [`May ask the same as another question: ${alike.map((f) => `${f.key} and ${f.with}`).join("; ")}. Read each pair; settle it with resolve_quality_flag or change one.`] : []),
            ...(voided.length ? [`Changed questions:\n${voidedLines(voided).join("\n")}`] : []),
            ...(codeLine ? [codeLine] : []),
            ...(review.text ? [review.text] : []),
            ...(writtenReview.text ? [writtenReview.text] : []),
            ...(set ? [set] : []),
            ...(report.failed ? [] : [nextStep(ctx.config.env)]),
        ];
        const confirmedIds = results.filter((r) => r.outcome.ok).flatMap((r) => r.outcome.saved.map((s) => s.id));
        return { text: out.join("\n\n"), structuredContent: {
            operation: "save_questions", status: report.failed ? (confirmedIds.length ? "PARTIALLY_COMPLETED" : "NOT_COMPLETED") : "COMPLETED",
            requested_count: rows.length, confirmed_count: confirmedIds.length, confirmed_ids: confirmedIds,
            unconfirmed_count: rows.length - confirmedIds.length, job_code: job?.code ?? null
        } };
    }));
    const treeQuestionsSchema = z
                .array(z.object({
                tree: treeNode.describe("The question: root node with type, title, content and parts (see the question rules)."),
                passage: z.object({ content: z.string().min(1) }).optional().describe("A shared source text or extract the question uses."),
                key: z.string().max(20).optional().describe('In a paper job (required): the question\'s number on the paper, e.g. "3".'),
                reference: z
                    .object({
                    pdf: z.string().max(2000).optional().describe("Leave out: the job's paper."),
                    page: z.number().int().min(1),
                    question: z.string().min(1).max(40),
                    quote: z.string().min(1).max(400),
                })
                    .optional()
                    .describe("In an adapted paper job (required): the paper question this one adapts: its page, its number and at least 6 of its words as printed. Kept on this computer; not saved in Rigorup."),
            }))
                .min(1)
                .max(MAX_TREES);
    const treePayloadSchema = z.object({ paper: paperSchema.optional(), questions: treeQuestionsSchema });
    server.registerTool("save_question_trees", {
        title: "Save questions with parts as drafts",
        description: `Saves exam questions with parts ((a), (b)(i)…), mark schemes, pictures and drawing parts to the course as drafts. Up to ${MAX_TREES} questions per call; each question is saved on its own, so one refusal does not stop the others. Every call creates new drafts: after a partial save, send only the refused questions. The server tags every question with the paper's details (and "openendedquestion"); parts get no tags.`,
        inputSchema: {
            course,
            paper: paperSchema.nullable().optional().describe("Optional when the paper job already records its identity."),
            questions: treeQuestionsSchema.nullable().optional(),
            payload_json: z.string().min(2).max(16000000).nullable().optional()
                .describe('JSON fallback containing paper and questions. Leave the direct fields empty.'),
            job_code: z.string().regex(/^jb-[0-9a-f]{6}$/i).optional().describe("The paper job's code from start_job (after record_inventory)."),
            auto_repair: z.boolean().default(false).describe("true: the server first repairs layout, maths delimiters and table edges that do not change any meaning."),
            confirm_absent_keys: z.array(z.string().min(1).max(40)).max(MAX_TREES).optional()
                .describe("Only after the reviewer confirms in Teacher that these uncertain question keys were not saved."),
        },
        annotations: { destructiveHint: false, openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        const payload = structuredPayload(args, "payload_json", ["paper", "questions"], treePayloadSchema, "save_question_trees payload");
        const repairs = [];
        if (args.auto_repair)
            payload.questions = payload.questions.map((q) => { const r = repairQuestion(q.tree, `Question ${q.key ?? "?"}`); repairs.push(...r.changes); return { ...q, tree: r.question }; });
        const name = (tree, i) => typeof tree.title === "string" && tree.title.trim() ? tree.title.trim().slice(0, 80) : `question ${i + 1}`;
        if (!args.job_code)
            throw new UserFacingError('Paper imports require a paper job and inventory. Call start_job with kind "paper" and record_inventory first.');
        const job = args.job_code ? await findJob(ctx.config.stateDir, args.job_code) : null;
        if (job && job.kind !== "paper")
            throw new UserFacingError(`Nothing saved. Job ${job.code} is not a paper job: questions with parts from a paper are saved in a paper job (start_job kind "paper").`);
        if (job && !job.inventory)
            throw new UserFacingError(`Nothing saved. Record the paper's inventory first: record_inventory with job_code "${job.code}", every question with its page, marks and parts.`);
        const paper = payload.paper ?? (Array.isArray(job?.paper) ? {
            kind: job.paper_kind === "mcq" ? "mcq" : "open_ended",
            month: job.paper[0], year: job.paper[1], paper_number: job.paper[2], paper_code: job.paper[3]
        } : null);
        if (!paper) throw new UserFacingError("Nothing saved. The paper's metadata is missing from the job.");
        const tags = paperTags(paper);
        if (job && JSON.stringify(tags.slice(0, 4)) !== JSON.stringify(job.paper.slice(0, 4)))
            throw new UserFacingError(`Nothing saved. These paper details (${tags.slice(0, 4).join(" ")}) are not job ${job.code}'s paper (${job.paper.slice(0, 4).join(" ")}).`);
        const passageNote = (passage) => passage && hasTable({ content: passage.content }) ? { passage_table: true } : {};
        const adapted = job?.mode === "adapted";
        const numbers = job ? job.inventory.questions.map((q) => q.number) : [];
        const registered = await registeredIds(ctx, job.code);
        const wrongPictures = [];
        assertTries(job, payload.questions.map((q) => questionNumber(q.key)));
        const before = [];
        const skipped = [];
        const items = [];
        for (const [i, item] of payload.questions.entries()) {
            const { tree } = item;
            const missing = ["type", "title"].filter((k) => typeof tree[k] !== "string" || !tree[k].trim());
            if (missing.length)
                before.push(`- ${name(tree, i)}: the question needs ${missing.join(" and ")}`);
            before.push(...pictureProblems(tree, ctx.config.supabaseUrl, name(tree, i)).map((p) => `- ${p}`));
            before.push(...(await approvalProblems(ctx.config.stateDir,tree,null,{key:item.key ?? null,job_code:job?.code ?? null})).map(p=>'- '+p));
            before.push(...[...treeMathsProblems(tree, name(tree, i)), ...treeTableProblems(tree, name(tree, i)), ...(item.passage ? [...mathsProblems(item.passage.content, `${name(tree, i)} passage`), ...treeTableProblems({ content: item.passage.content }, `${name(tree, i)} passage`)] : [])].map((p) => `- ${p}`));
            before.push(...treeExplanationProblems(tree, name(tree, i)).map((p) => `- ${p}`));
            if (!job) {
                items.push({ item, i, key: null, ref: null });
                continue;
            }
            // A paper job: the question is one of the inventory's, saved once, with the paper question's parts and marks.
            const key = questionNumber(item.key);
            const who = `Question ${key || "?"}`;
            const inventory = job.inventory.questions.find((q) => q.number === key);
            if (!key) {
                before.push(`- ${name(tree, i)}: give key, its question number on the paper.`);
                continue;
            }
            if (!inventory) {
                before.push(`- ${key} is not a question of the paper's inventory (${compactNumbers(numbers)}): use each question's number as its key.`);
                continue;
            }
            if (job.saved[key] && registered.has(job.saved[key].id)) {
                skipped.push(`- Question ${key} was saved earlier in this job [${job.saved[key].id}]: not saved again. To change it, use get_question and fix_question.`);
                continue;
            }
            before.push(...structureProblems(inventory, tree, who).map((p) => `- ${p}`));
            before.push(...paperTypeProblems(inventory, tree, job.paper_kind, who).map((p) => `- ${p}`));
            before.push(...schemeProblems(tree, { adapted, hasScheme: Boolean(job.mark_scheme_pdf) }, who).map((p) => `- ${p}`));
            let ref = null;
            if (adapted) {
                if (typeof tree.sub_module_id !== "string" || !tree.sub_module_id.trim())
                    before.push(`- ${who}: give sub_module_id (from get_course_tree): an adapted question is tagged with its sub-module.`);
                const given = item.reference;
                if (!given)
                    before.push(`- ${who}: give reference {page, question, quote}: the paper question it adapts, with at least 6 of its words as printed.`);
                else if (questionNumberFromText(given.question) !== key)
                    before.push(`- ${who}: its reference is question ${given.question}; an adapted question mirrors its own paper question (${key}).`);
                else {
                    const checked = await checkReference(ctx.config.stateDir, { ...given, pdf: given.pdf ?? job.paper_pdf }, job.reference_pdfs);
                    if (checked.problem)
                        before.push(`- ${who} reference: ${checked.problem}`);
                    else
                        ref = { ...checked.ref, verified: checked.verified };
                }
            }
            wrongPictures.push(...await figureProblems(ctx.config.stateDir, job, tree, who, { reference: ref, number: key }));
            items.push({ item, i, key, ref });
        }
        if (before.length || wrongPictures.length) {
            // Some checks name a question by its title: the tries are counted by its number on the paper.
            const titled = payload.questions.map(({ tree, key }, i) => [name(tree, i), questionNumber(key)]).filter(([, key]) => key).sort((a, b) => b[0].length - a[0].length);
            const label = (line) => { const text = line.replace(/^- /, ""), own = titled.find(([title]) => text.startsWith(title)); return own ? `${own[1]}${text.slice(own[0].length)}` : text.replace(/^Question /, ""); };
            await recordRefusal(ctx, job, items.map((q) => q.key), [...before.map(label), ...wrongPictures.filter((w) => w.data.code !== "SOURCE_INVENTORY_INCOMPLETE").map((w) => label(w.text))]);
        }
        refuseFigures(wrongPictures);
        if (before.length)
            throw new UserFacingError(`Nothing saved. Fix these first:\n${before.slice(0, 60).join("\n")}`);
        const org = await signedInOrg(ctx);
        const courseId = await resolveCourse(ctx, args.course);
        if (job && job.course_id !== courseId)
            throw new UserFacingError(`Nothing saved. Job ${job.code} was started for another course: send the course it was started for.`);
        const courseTree = await ctx.api.getCourseTree(courseId);
        const courseName = courseTree.course_name;
        // A past paper must be for the course's own syllabus code: refused before anything is saved.
        const codeLine = courseCodeCheck(courseName, tags[3]);
        const map = courseMap(courseTree);
        const mapping = payload.questions.flatMap(({ tree }, i) => [...treeMappingProblems(map, tree, name(tree, i)), ...microModuleProblems(map, tree, name(tree, i))]);
        if (mapping.length)
            throw new UserFacingError(`Nothing saved. Fix these module ids first:\n${mapping.slice(0, 40).map((p) => `- ${p}`).join("\n")}`);
        // Tags: an exact copy keeps the paper's details (then picture and table tags, nested parts included); an adapted
        // question is a new one, tagged like any new question: its sub-module, pictures and tables, then the paper's details.
        const titles = new Map(courseTree.modules.flatMap((m) => m.sub_modules).map((sm) => [sm.id.toLowerCase(), sm.title?.trim() ?? ""]));
        if (adapted) {
            const unknown = items.filter(({ item }) => !titles.get(String(item.tree.sub_module_id).toLowerCase())).map(({ key }) => key);
            if (unknown.length)
                throw new UserFacingError(`Nothing saved. The sub_module_id of these questions is not a titled sub-module of this course (check get_course_tree): ${unknown.join(", ")}`);
        }
        const tagsOf = (tree) => [...new Set(adapted ? [...subModuleTags(titles.get(String(tree.sub_module_id).toLowerCase())), ...visualTags(tree), ...tags] : [...tags, ...visualTags(tree)])];
        const saved = [];
        const refused = [];
        const unconfirmed = [];
        const warnings = [];
        const found = [];
        const mcqIds = [];
        const mcqRefs = [];
        const writtenIds = [];
        const writtenRefs = [];
        const savedTrees = [];
        const schemePages = await readSchemePages(ctx, job);
        const keep = async () => {
            if (job)
                await saveJob(ctx.config.stateDir, job);
        };
        for (const [n, { item, i, key, ref }] of items.entries()) {
            const label = name(item.tree, i);
            // Repair a failed review/set registration without creating a second question.
            const existing = job.saved[key];
            if (existing) {
                const current = await ctx.api.getQuestion(existing.id);
                if (!current || !sameTreeIdentity(item.tree, current))
                    throw new UserFacingError(`Question ${key} exists but its content could not be confirmed. Check it in Teacher before registering its review.`);
                savedTrees.push({ id: existing.id, question: item.tree });
                if (reviewable(item.tree)) { mcqIds.push(existing.id); mcqRefs.push(ref); }
                else { writtenIds.push(existing.id); writtenRefs.push(ref); }
                found.push(`- Question ${key} registered [${existing.id}] for review without saving a duplicate.`);
                continue;
            }
            // Reconcile only a unique content match created during the interrupted save.
            const unsure = job && key ? job.uncertain?.[key] : null;
            if (unsure) {
                if (!sameTreeIdentity(unsure.tree, item.tree))
                    throw new UserFacingError(`Question ${key}: retry the original content while its earlier save is uncertain. Check Teacher before changing it.`);
                const rows = await ctx.api.findQuestions(org, unsure.title, courseId);
                const matches = [];
                const recent = [];
                for (const row of rows) {
                    if (row.title !== unsure.title || !row.created_at || !Number.isFinite(Date.parse(row.created_at)) ||
                        Date.parse(row.created_at) < Date.parse(unsure.at) - 5_000) continue;
                    recent.push(row);
                    const candidate = await ctx.api.getQuestion(row.id);
                    const passage = candidate?.paragraph?.content ?? candidate?.passage?.content;
                    if (candidate && unsure.tree && sameTreeIdentity(unsure.tree, candidate) &&
                        (!unsure.passage || passage === unsure.passage.content)) matches.push(candidate);
                }
                if (!matches.length && !recent.length && args.confirm_absent_keys?.includes(key)) {
                    delete job.uncertain[key];
                    await keep();
                } else if (matches.length !== 1) {
                    throw new UserFacingError(`Question ${key}: the earlier save is uncertain and could not be uniquely matched by full content. Check the course in Teacher before retrying. Use confirm_absent_keys only after confirming the question was not saved. No new copy was sent.`);
                }
                if (matches.length === 1) {
                    const id = matches[0].id;
                    delete job.uncertain[key];
                    job.saved[key] = { id, ...passageNote(unsure.passage), title: unsure.title, reference_verified: ref?.verified === true, reference: ref, scheme_verified: schemeTextVerified(item.tree, key, schemePages) };
                    savedTrees.push({ id, question: item.tree });
                    await bindApprovals(ctx.config.stateDir, item.tree, id);
                    if (reviewable(item.tree)) { mcqIds.push(id); mcqRefs.push(ref); }
                    else { writtenIds.push(id); writtenRefs.push(ref); }
                    found.push(`- Question ${key} recovered [${id}] for review without saving a duplicate.`);
                    await keep();
                    continue;
                }
            }
            // Record the uncertain outcome before sending, so process termination cannot cause a blind retry.
            job.uncertain = { ...(job.uncertain ?? {}), [key]: { title: item.tree.title, tree: item.tree, passage: item.passage ?? null, at: new Date().toISOString() } };
            await keep();
            try {
                const outcome = await ctx.api.saveTree({
                    organization_id: org,
                    course_id: courseId,
                    status: "draft",
                    tree: withTreeTags(withoutFigures(freshTree(item.tree)), [...new Set([...tagsOf(item.tree), ...(item.passage && hasTable({ content: item.passage.content }) ? ["table", "tablebasedquestion"] : [])])]),
                    ...(item.passage ? { passage: { content: item.passage.content } } : {}),
                });
                if (outcome.ok) {
                    if (!outcome.id?.trim() || savedTrees.some((s) => s.id.toLowerCase() === outcome.id.toLowerCase()))
                        throw new UserFacingError("Rigorup did not confirm a unique saved question id. Check the course before retrying.");
                    saved.push(`- ${key ? `Question ${key}: ` : ""}${label}${outcome.id ? ` [${outcome.id}]` : ""}`);
                    if (outcome.id) {
                        if (reviewable(item.tree)) {
                            mcqIds.push(outcome.id);
                            mcqRefs.push(ref);
                        }
                        else {
                            writtenIds.push(outcome.id);
                            writtenRefs.push(ref);
                        }
                        savedTrees.push({ id: outcome.id, question: item.tree });
                        await bindApprovals(ctx.config.stateDir, item.tree, outcome.id);
                        if (job && key)
                            job.saved[key] = { id: outcome.id, ...passageNote(item.passage), title: item.tree.title, reference_verified: ref?.verified === true, reference: ref, scheme_verified: schemeTextVerified(item.tree, key, schemePages) };
                        delete job.uncertain[key];
                        if (job.attempts?.[key]) delete job.attempts[key];
                    }
                    warnings.push(...outcome.warnings.map((w) => `- ${label}: ${w}`));
                    await keep();
                }
                else {
                    delete job.uncertain[key];
                    await keep();
                    refused.push(`- ${label}: ${outcome.message}`, ...outcome.problems.map((p) => `  - ${p.path ?? "question"}: ${p.error}`));
                }
            }
            catch (error) {
                if (!(error instanceof UserFacingError))
                    throw error;
                // No answer: the question may have been saved. The next save of it looks for it before saving again.
                await keep();
                if (!saved.length && !refused.length && !found.length)
                    throw new UserFacingError(`${error.message} The save outcome for question ${key} is unconfirmed. Check the course before retrying.`);
                unconfirmed.push(`- Question ${key}: ${error.message}`);
                const rest = items.slice(n + 1).map((q) => name(q.item.tree, q.i));
                if (rest.length) refused.push(`- Not sent: ${rest.join("; ")}`);
                break;
            }
        }
        const out = [`Saved ${saved.length} of ${payload.questions.length} questions as drafts.`, ...saved, "", codeLine];
        if (repairs.length) {
            job.repairs = [...(job.repairs ?? []), ...repairs].slice(-500);
            out.push("", `Repaired before saving (layout only): ${repairs.slice(0, 30).join("; ")}.`);
        }
        await snapshotSaved(ctx, job, savedTrees.map((t) => t.id));
        if (found.length || skipped.length)
            out.push("", "Already saved:", ...found, ...skipped);
        if (warnings.length)
            out.push("", "Warnings:", ...warnings.slice(0, 40));
        if (unconfirmed.length)
            out.push("", "Save outcome unconfirmed:", ...unconfirmed, "Check the course before retrying these questions.");
        if (refused.length)
            out.push("", "Not saved (fix these and send only them again):", ...refused.slice(0, 120));
        if (job)
            out.push("", paperLine(job));
        const review = await reviewLine(ctx, { courseId, courseName, source: "pdf_mapping", ids: mcqIds, points: mcqIds.map(() => null), refs: mcqRefs });
        const written = await reviewLine(ctx, { courseId, courseName, source: "pdf_mapping", ids: writtenIds, points: writtenIds.map(() => null), refs: writtenRefs, kind: "open_ended" });
        for (const r of [review, written])
            if (r.text)
                out.push("", r.text);
        const set = await setLine(ctx, { courseId, source: "pdf_mapping", paper: tags, saved: savedTrees, reviewCode: written.code ?? review.code, reviewCodes: [review.code, written.code], jobCode: job?.code ?? null, kind: adapted ? "practice" : "past_paper", inventory: Boolean(job) });
        if (set)
            out.push("", set);
        if (!refused.length && !unconfirmed.length)
            out.push("", nextStep(ctx.config.env));
        return { text: out.join("\n"), structuredContent: {
            operation: "save_question_trees",
            status: savedTrees.length === payload.questions.length && !refused.length && !skipped.length && !unconfirmed.length ? "COMPLETED"
                : savedTrees.length ? "PARTIALLY_COMPLETED" : "NOT_COMPLETED",
            requested_count: payload.questions.length, confirmed_count: savedTrees.length,
            confirmed_ids: savedTrees.map((s) => s.id), job_code: job?.code ?? null
        } };
    }));
    server.registerTool("review_questions", {
        title: "Review saved multiple-choice questions",
        description: `The review after saving, in two stages. Stage 1: shows the multiple-choice questions saved under a review_code as Rigorup stores them, with their pictures, but without answer keys or explanations and with the options in a new order under new letters (P, Q, R, S); solve each one again from only what is shown, then send your answers with check_review_answers. Stage 2, once every answer is in: shows each question with its answer key, its explanation and its reference question's page; judge the explanation and the reference, then send check_explanations. Up to ${REVIEW_PAGE} questions per call; use from for the next ones.`,
        inputSchema: {
            review_code: z.string().min(1).max(40).describe('The code save_questions or save_question_trees gave, e.g. "rv-1a2b3c".'),
            from: z.number().int().min(1).default(1).describe("The first review number to show."),
        },
        annotations: { readOnlyHint: true, openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        const review = await findReview(ctx.config.stateDir, args.review_code);
        const total = review.ids.length;
        if (args.from > total)
            throw new UserFacingError(`${review.code} has ${total} question${total === 1 ? "" : "s"}; from must be 1 to ${total}.`);
        const state = reviewState(review);
        if (!state.missing.length)
            return `Review ${review.code} is finished: nothing is left to check.${state.flagged.length ? ` Flagged: ${state.flagged.map((n) => `Review ${n}`).join(", ")}.` : " Nothing flagged."}`;
        const stage2 = !state.answers.length;
        await signedInOrg(ctx);
        if (review.kind === "open_ended")
            return writtenReview(ctx, review, args.from, stage2);
        const last = Math.min(total, args.from + REVIEW_PAGE - 1);
        const blocks = [];
        const images = [];
        let comparing = false;
        for (let n = args.from; n <= last; n++) {
            const tree = await ctx.api.getQuestion(review.ids[n - 1]);
            if (!tree) {
                blocks.push(`Review ${n}. It could not be opened (deleted, or this account cannot see it): skip it.`);
                continue;
            }
            if (!reviewable(tree)) {
                blocks.push(`Review ${n}. It is no longer a single multiple-choice question: skip it.`);
                continue;
            }
            const pictureLines = [];
            for (const link of pictureLinks(tree)) {
                try {
                    images.push({ data: await picturePreview(await ctx.api.downloadPicture(link)), mimeType: "image/png" });
                    pictureLines.push(`Picture: picture ${images.length} below.`);
                }
                catch (error) {
                    pictureLines.push(`Picture: it could not be opened (${error instanceof UserFacingError ? error.message : "it is not a readable picture"}). ${stage2 ? "Judge the explanation as inconsistent and say so in note." : 'Answer "unclear" and say so in note.'}`);
                }
            }
            const point = review.points?.[n - 1] ?? null;
            if (stage2) {
                const ref = review.refs?.[n - 1] ?? null;
                const text = ref ? await pageText(ref.pdf, ref.page).catch(() => null) : null;
                const compare = comparisonsOf(await jobOfQuestion(ctx.config.stateDir, review.ids[n - 1]), review.ids[n - 1]);
                comparing ||= compare.length > 0;
                blocks.push(explanationSheet(tree, n, { pictureLines, point, ref, pageText: text, compare }));
            }
            else
                blocks.push(reviewSheet(tree, n, pictureLines, point));
        }
        const course = `Course: ${review.course_name?.trim() || "(not recorded: use the course named in this chat)"}.`;
        const text = stage2
            ? [
                `Explanation check of review ${review.code}: questions ${args.from}–${last} of ${total}. Each question is shown now with its answer key, its explanation and its reference.`,
                course,
                "Judge two things for each question:",
                '- explanation: "consistent" when it is correct from start to end (it uses the question\'s own values, every step follows from the one before, the steps lead to the key, the last line names the key) and teaches the idea to a beginner; "inconsistent" otherwise, with a note naming the wrong or missing step.',
                '- reference: "similar" when the question closely mirrors its reference question (same concept, assessment objective, difficulty, structure and approach, with real changes to values, wording or context); "not_similar" when it does not, with a note (a quote found on the right page is not enough: compare the two questions themselves); "none" when it has no reference.',
                ...((review.refs ?? []).some((r) => r?.aspects) ? ['These questions are from a textbook: for each reference also send matches {"concept", "structure", "difficulty", "assessment"}, true or false for each after comparing the two questions. "similar" needs all four true. Every question here is multiple choice, so options in place of a written answer are no difference by themselves: compare the steps, the level and what is asked for.'] : []),
                ...(comparing ? ['Some questions list earlier ones to compare with. Send same_as for each of these: the keys of those that test the same thing in other words (same idea, same step to the answer), or [] when none does. Another context alone does not make a question new.'] : []),
                `Then call check_explanations with review_code "${review.code}" and one check per question, e.g. {"number": ${args.from}, "explanation": "consistent", "reference": "similar"}.`,
                ...(last < total ? [`After that, call review_questions with from ${last + 1}.`] : []),
                "",
                blocks.join("\n\n"),
            ].join("\n")
            : [
                `Review ${review.code}: questions ${args.from}–${last} of ${total}. Answer keys and explanations are hidden, and the options are in a new order under new letters.`,
                course,
                "Solve each question again from only what is shown here, as a careful student would. Do not look back at the questions, answers or explanations you wrote or saved earlier.",
                'Also judge the syllabus of each question: "in" when a student of this course can answer it with only the content of the course\'s official syllabus (its board, qualification, tier and code, and the syllabus PDF if you read one); "out" when it needs anything beyond it (another board\'s content, a higher level or another tier, a term, formula or method the syllabus does not list), with a note that names what is outside it.',
                `Then call check_review_answers with review_code "${review.code}" and one answer per question, e.g. {"number": ${args.from}, "choice": "Q", "syllabus": "in"} (every correct letter for a multi-select question), or "choice": "unclear" with a note when a picture is unreadable or no single option fits.`,
                ...(last < total ? [`After that, call review_questions with from ${last + 1}.`] : []),
                "",
                blocks.join("\n\n"),
            ].join("\n");
        return images.length ? { text: `${text}\n\nThe pictures follow in order.`, images } : text;
    }));
    server.registerTool("check_review_answers", {
        title: "Check review answers against the answer key",
        description: "Compares your answers to the questions review_questions showed with their saved answer keys, and records your syllabus verdict for each. Lists every question where your answer differs, you answered unclear, or you judged it out of syllabus, with its title, id and key, and says what is still to check. If the host cannot pass arrays, send answers_json as a JSON string array and leave answers null.",
        inputSchema: {
            review_code: z.string().min(1).max(40).describe("The same review_code as in review_questions."),
            answers: reviewAnswersSchema.nullable().optional(),
            answers_json: z.string().min(2).max(16000000).nullable().optional()
                .describe('Flat fallback: a JSON string containing the same array of answer objects accepted by answers.'),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        const answers = structuredPayload(args, "answers_json", ["answers"], reviewAnswersSchema, "review answers");
        const review = await findReview(ctx.config.stateDir, args.review_code);
        if (review.kind === "open_ended")
            throw new UserFacingError(`${review.code} reviews open-ended questions part by part: send your blind answers with answer_parts, then the marking check with check_marking.`);
        const seen = new Set();
        for (const a of answers) {
            if (a.number > review.ids.length)
                throw new UserFacingError(`${review.code} has ${review.ids.length} questions; Review ${a.number} is not one of them.`);
            if (seen.has(a.number))
                throw new UserFacingError(`Review ${a.number} is answered twice. Send one answer per question.`);
            if (a.syllabus === "out" && !a.note?.trim())
                throw new UserFacingError(`Review ${a.number}: you judged it out of syllabus; say in note what is outside the syllabus, then send the answers again.`);
            seen.add(a.number);
        }
        await signedInOrg(ctx);
        const verdicts = {};
        const syllabus = {};
        const versions = {};
        const flagged = [];
        for (const a of answers) {
            const tree = await ctx.api.getQuestion(review.ids[a.number - 1]);
            if (!tree || !reviewable(tree)) {
                flagged.push(`- Review ${a.number}: it could not be opened as a multiple-choice question, so it was not checked.`);
                continue;
            }
            const result = judge(tree, a);
            verdicts[a.number] = result.verdict;
            versions[a.number] = questionVersion(tree);
            syllabus[a.number] = a.syllabus;
            const who = `Review ${a.number}: ${tree.title?.trim() || "(no title)"} [${tree.id}]`;
            const note = a.note?.trim() ? ` Note: ${a.note.trim()}` : "";
            if (result.verdict === "disagree")
                flagged.push(`- ${who}: you chose ${result.chosenText}; the answer key says ${result.keyText}.${note}`);
            else if (result.verdict === "unclear")
                flagged.push(`- ${who}: unclear; the answer key says ${result.keyText}.${note}`);
            if (a.syllabus === "out")
                flagged.push(`- ${who}: outside the syllabus.${note} A new question: replace it with one on a syllabus point. A copied question: leave it, and tell the reviewer not to publish it.`);
        }
        const count = (v) => Object.values(verdicts).filter((x) => x === v).length;
        const out = [`Checked ${Object.keys(verdicts).length}: ${count("agree")} agree with the answer key, ${count("disagree")} disagree, ${count("unclear")} unclear. ${syllabusCount(syllabus)}`];
        if (flagged.length)
            out.push("", 'Flagged (look at each one again, as "Review after saving" says):', ...flagged);
        out.push("", await reviewSummary(ctx.config.stateDir, review, verdicts, syllabus, {}, versions));
        return out.join("\n");
    }));
    server.registerTool("reopen_explanation_review", {
        title: "Reopen saved explanation checks",
        description: "Reopens Stage 2 for a completed multiple-choice review when the saved questions have not changed. Preserves blind answers and syllabus verdicts, clears only earlier explanation/reference checks, and changes no Rigorup question. Then call review_questions to inspect the current saved explanations and check_explanations to record fresh verdicts. Cannot reopen open-ended reviews or reviews with stale question content.",
        inputSchema: {
            review_code: z.string().min(1).max(40).describe("The review_code returned when the questions were saved."),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        const review = await findReview(ctx.config.stateDir, args.review_code);
        if (review.kind === "open_ended")
            throw new UserFacingError(`Review ${review.code} is for open-ended questions. Use its part-by-part marking review instead.`);
        const state = reviewState(review);
        if (!review.stage2 || state.answers.length)
            throw new UserFacingError(`Review ${review.code} has not finished its blind-answer stage. Continue with review_questions and check_review_answers first.`);
        if (state.explanations.length)
            throw new UserFacingError(`Review ${review.code} already has explanation checks to finish. Continue with review_questions and check_explanations.`);
        await signedInOrg(ctx);
        for (let n = 1; n <= review.ids.length; n++) {
            const tree = await ctx.api.getQuestion(review.ids[n - 1]);
            if (!tree || !reviewable(tree) || !review.versions?.[n] || review.versions[n] !== questionVersion(tree))
                throw new UserFacingError(`Review ${n} changed since the blind answer, or no longer has a saved version. Run the blind review again before checking its explanation.`);
        }
        await reopenExplanationReview(ctx.config.stateDir, review.code, review.versions);
        return `Stage 2 of review ${review.code} was reopened for ${review.ids.length} multiple-choice questions. Earlier explanation and reference verdicts were cleared, while blind answers were preserved. No question was changed. Call review_questions with review_code "${review.code}" (from 1), inspect the saved explanations, then call check_explanations for every question.`;
    }));
    server.registerTool("check_explanations", {
        title: "Record the explanation and reference check",
        description: "Records stage 2 of the review, after check_review_answers: for each question review_questions showed with its key, whether its explanation is consistent (correct, using the question's own values, leading to the key and naming it in the last line) and whether the question really mirrors its reference question. An inconsistent explanation, or a question that does not mirror its reference, flags the question: its tests are not published until it is fixed and reviewed again. If the host cannot pass arrays, send checks_json as a JSON string array and leave checks null.",
        inputSchema: {
            review_code: z.string().min(1).max(40).describe("The same review_code as in review_questions."),
            checks: explanationChecksSchema.nullable().optional(),
            checks_json: z.string().min(2).max(16000000).nullable().optional()
                .describe('Flat fallback: a JSON string containing the same array of explanation-check objects accepted by checks.'),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        const checksToRecord = structuredPayload(args, "checks_json", ["checks"], explanationChecksSchema, "explanation checks");
        const review = await findReview(ctx.config.stateDir, args.review_code);
        const seen = new Set();
        for (const c of checksToRecord) {
            const n = c.number;
            if (n > review.ids.length)
                throw new UserFacingError(`${review.code} has ${review.ids.length} questions; Review ${n} is not one of them.`);
            if (seen.has(n))
                throw new UserFacingError(`Review ${n} is checked twice. Send one check per question.`);
            seen.add(n);
            if (!review.results?.[n])
                throw new UserFacingError(`Review ${n}: answer it first (review_questions, then check_review_answers); the explanation check comes after.`);
            const current = await ctx.api.getQuestion(review.ids[n - 1]);
            if (!current || review.versions?.[n] !== questionVersion(current))
                throw new UserFacingError(`Review ${n} changed since the blind answer. Answer it again before checking the explanation.`);
            if ((c.explanation === "inconsistent" || c.reference === "not_similar") && !c.note?.trim())
                throw new UserFacingError(`Review ${n}: say in note why (the wrong or missing step, or how the question differs from its reference), then send the checks again.`);
            const ref = review.refs?.[n - 1] ?? null;
            if (ref && c.reference === "none")
                throw new UserFacingError(`Review ${n} has a reference (question ${ref.question}, page ${ref.page}): judge whether the question mirrors it ("similar" or "not_similar").`);
            const unmatched = matchProblems(ref, c);
            if (unmatched)
                throw new UserFacingError(`Review ${n}: ${unmatched}`);
            if (!ref && c.reference !== "none")
                throw new UserFacingError(`Review ${n} has no reference: send "none".`);
            const listed = comparisonsOf(await jobOfQuestion(ctx.config.stateDir, review.ids[n - 1]), review.ids[n - 1]).map((q) => q.key);
            if (listed.length && !c.same_as)
                throw new UserFacingError(`Review ${n}: compare it with ${listed.join(", ")} (shown by review_questions) and send same_as: the keys of those that test the same thing, or [].`);
            const unknown = (c.same_as ?? []).filter((k) => !listed.includes(k));
            if (unknown.length)
                throw new UserFacingError(`Review ${n}: same_as names ${unknown.join(", ")}, which ${listed.length ? `is not one of ${listed.join(", ")}` : "was not listed for comparison"}.`);
        }
        await signedInOrg(ctx);
        const checks = {};
        const flagged = [];
        for (const c of checksToRecord) {
            const n = c.number;
            checks[n] = { explanation: c.explanation, reference: c.reference, ...(c.matches ? { matches: c.matches } : {}), ...(c.note?.trim() ? { note: c.note.trim() } : {}) };
            if (c.explanation === "consistent" && c.reference !== "not_similar")
                continue;
            const id = review.ids[n - 1];
            const tree = await ctx.api.getQuestion(id).catch(() => null);
            const who = `Review ${n}: ${tree?.title?.trim() || "(no title)"} [${id}]`;
            const note = c.note?.trim() ? ` Note: ${c.note.trim()}` : "";
            if (c.explanation === "inconsistent")
                flagged.push(`- ${who}: the explanation is inconsistent.${note}`);
            if (c.reference === "not_similar") {
                const ref = review.refs[n - 1];
                flagged.push(`- ${who}: the question is not similar to its reference (question ${ref.question}, page ${ref.page}).${note}`);
            }
        }
        for (const line of await recordComparisons(ctx.config.stateDir, checksToRecord.map((c) => ({ id: review.ids[c.number - 1], same_as: c.same_as }))))
            flagged.push(line);
        const values = Object.values(checks);
        const count = (field, v) => values.filter((x) => x[field] === v).length;
        const out = [`Checked ${values.length}: ${count("explanation", "consistent")} explanations consistent, ${count("explanation", "inconsistent")} inconsistent; references: ${count("reference", "similar")} similar, ${count("reference", "not_similar")} not similar, ${count("reference", "none")} none.`];
        if (flagged.length)
            out.push("", "Flagged (fix each with fix_question, or replace it; a fixed question is reviewed again):", ...flagged);
        out.push("", await reviewSummary(ctx.config.stateDir, review, {}, {}, checks));
        return out.join("\n");
    }));
    server.registerTool("answer_parts", {
        title: "Send blind answers to open-ended questions",
        description: "Stage 1 of the review of open-ended questions: your own answers to every part of each question review_questions showed (without mark schemes), and your syllabus verdict for each question. Every part must be answered. Next, review_questions shows each part's mark scheme beside your answer for check_marking.",
        inputSchema: {
            review_code: z.string().min(1).max(40),
            answers: z
                .array(z.object({
                number: z.number().int().min(1),
                syllabus: z.enum(["in", "out"]),
                note: z.string().max(1000).optional().describe("Required when out of syllabus: what is outside it."),
                parts: z
                    .array(z.object({ part: z.string().min(1).max(30).describe('The part as shown, e.g. "(b)(ii)", or "(question)".'), answer: z.string().min(1).max(4000).describe('Your answer with its working, or "unclear: <why>".') }))
                    .min(1)
                    .max(100),
            }))
                .min(1)
                .max(200),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        const review = await findReview(ctx.config.stateDir, args.review_code);
        if (review.kind !== "open_ended")
            throw new UserFacingError(`${review.code} reviews multiple-choice questions: send your answers with check_review_answers.`);
        await signedInOrg(ctx);
        const problems = [];
        const results = {};
        const syllabus = {};
        const versions = {};
        const seen = new Set();
        for (const a of args.answers) {
            if (seen.has(a.number)) {
                problems.push(`Review ${a.number} is answered twice.`);
                continue;
            }
            seen.add(a.number);
            if (a.syllabus === "out" && !a.note?.trim())
                problems.push(`Review ${a.number}: say in note what is outside the syllabus.`);
            const { tree, parts } = await partsOf(ctx, review, a.number);
            versions[a.number] = questionVersion(tree);
            const given = new Map(a.parts.map((p) => [partLabel(p.part), p.answer.trim()]));
            const missing = parts.filter((p) => !given.get(p));
            const extra = [...given.keys()].filter((p) => !parts.includes(p));
            if (missing.length)
                problems.push(`Review ${a.number}: answer every part: ${missing.join(", ")} missing.`);
            if (extra.length)
                problems.push(`Review ${a.number}: ${extra.join(", ")} is not a part of it (its parts: ${parts.join(", ")}).`);
            results[a.number] = { parts: Object.fromEntries(parts.map((p) => [p, given.get(p) ?? ""])) };
            syllabus[a.number] = a.syllabus;
        }
        if (problems.length)
            throw new UserFacingError(`Not recorded. Fix these and send the answers again:\n${problems.map((p) => `- ${p}`).join("\n")}`);
        const out = [`Recorded blind answers to ${Object.keys(results).length} question${Object.keys(results).length === 1 ? "" : "s"}. ${syllabusCount(syllabus)}`];
        const outs = args.answers.filter((a) => a.syllabus === "out").map((a) => `- Review ${a.number}: outside the syllabus. ${a.note.trim()}`);
        if (outs.length)
            out.push("", "Flagged:", ...outs);
        out.push("", await reviewSummary(ctx.config.stateDir, review, results, syllabus, {}, versions));
        return out.join("\n");
    }));
    server.registerTool("check_marking", {
        title: "Record the marking check of open-ended questions",
        description: "Stage 2 of the review of open-ended questions, after answer_parts: for every part, whether its mark scheme is right (agree), wrong or incomplete (disagree), or cannot be judged (unclear), with a note for each disagree or unclear. A disagree or unclear flags the question: its test is not published until it is fixed and reviewed again. Never change an official scheme to match your answer: flag it for the reviewer.",
        inputSchema: {
            review_code: z.string().min(1).max(40),
            checks: z
                .array(z.object({
                number: z.number().int().min(1),
                reference: z.enum(["similar", "not_similar", "none"]).optional(),
                note: z.string().max(1000).optional(),
                parts: z
                    .array(z.object({ part: z.string().min(1).max(30), verdict: z.enum(["agree", "disagree", "unclear"]), note: z.string().max(1000).optional() }))
                    .min(1)
                    .max(100),
            }))
                .min(1)
                .max(200),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        const review = await findReview(ctx.config.stateDir, args.review_code);
        if (review.kind !== "open_ended")
            throw new UserFacingError(`${review.code} reviews multiple-choice questions: use check_explanations.`);
        await signedInOrg(ctx);
        const problems = [];
        const checks = {};
        const flagged = [];
        const seen = new Set();
        for (const c of args.checks) {
            if (seen.has(c.number)) {
                problems.push(`Review ${c.number} is checked twice.`);
                continue;
            }
            seen.add(c.number);
            if (!review.results?.[c.number]) {
                problems.push(`Review ${c.number}: send its blind answers with answer_parts first.`);
                continue;
            }
            const { tree, parts } = await partsOf(ctx, review, c.number);
            if (review.versions?.[c.number] !== questionVersion(tree)) {
                problems.push(`Review ${c.number} changed since the blind answer. Answer it again first.`);
                continue;
            }
            const ref = review.refs?.[c.number - 1];
            if (ref && (!c.reference || c.reference === "none"))
                problems.push(`Review ${c.number}: judge the reference as similar or not_similar.`);
            if (!ref && c.reference && c.reference !== "none")
                problems.push(`Review ${c.number}: no reference was supplied; use none.`);
            if (c.reference === "not_similar" && !c.note?.trim())
                problems.push(`Review ${c.number}: explain the reference mismatch in note.`);
            const given = new Map(c.parts.map((p) => [partLabel(p.part), p]));
            const missing = parts.filter((p) => !given.has(p));
            if (missing.length)
                problems.push(`Review ${c.number}: check every part: ${missing.join(", ")} missing.`);
            for (const [label, p] of given) {
                if (!parts.includes(label))
                    problems.push(`Review ${c.number}: ${label} is not a part of it (its parts: ${parts.join(", ")}).`);
                else if (p.verdict !== "agree" && !p.note?.trim())
                    problems.push(`Review ${c.number} part ${label}: say in note what is wrong or unclear.`);
            }
            checks[c.number] = { reference: c.reference ?? "none", note: c.note?.trim() || null,
                parts: Object.fromEntries([...given].filter(([l]) => parts.includes(l)).map(([l, p]) => [l, { verdict: p.verdict, note: p.note?.trim() || null }])) };
            if (c.reference === "not_similar")
                flagged.push(`- Review ${c.number}: does not mirror its reference. Note: ${c.note?.trim() || ""}`);
            for (const [l, p] of given)
                if (p.verdict !== "agree" && parts.includes(l))
                    flagged.push(`- Review ${c.number} part ${l}: ${p.verdict}. ${tree.title?.trim() || ""} [${tree.id}]. Note: ${p.note?.trim()}`);
        }
        if (problems.length)
            throw new UserFacingError(`Not recorded. Fix these and send the checks again:\n${problems.map((p) => `- ${p}`).join("\n")}`);
        const out = [`Recorded the marking check of ${Object.keys(checks).length} question${Object.keys(checks).length === 1 ? "" : "s"}.`];
        if (flagged.length)
            out.push("", "Flagged (fix the mark scheme with fix_question, or tell the reviewer when an official scheme looks wrong; a fix needs a new review):", ...flagged);
        out.push("", await reviewSummary(ctx.config.stateDir, review, {}, {}, checks));
        return out.join("\n");
    }));
    server.registerTool("create_diagnostic_test", {
        title: "Create a diagnostic test draft",
        description: 'Creates one 30-minute Rigorup diagnostic draft named exactly "Diagnostic Test" from a completed diagnostic job. All 20 saved questions must have current, clean reviews. It never publishes automatically.',
        inputSchema: {
            job_code: z.string().regex(/^jb-[0-9a-f]{6}$/i),
            name: z.string().min(1).max(200).optional().describe('Ignored for compatibility. Diagnostic tests are always named "Diagnostic Test".'),
            confirm_absent: z.boolean().default(false).describe("Only after the reviewer confirms in the course Tests tab that an uncertain earlier creation did not occur."),
        },
        annotations: { destructiveHint: false, openWorldHint: true },
    }, (args) => testTool(async (ctx) => {
        await diagnosticOrg(ctx);
        const job = await findJob(ctx.config.stateDir, args.job_code);
        if (job.kind !== "diagnostic") throw new UserFacingError("This is not a diagnostic job.");
        if (job.diagnostic_test_id)
            return `Diagnostic draft already created [${job.diagnostic_test_id}]. Check the course Tests tab.`;
        if (job.diagnostic_test_pending) {
            const matches = (await ctx.api.listTests(job.course_id)).filter((t) =>
                t.status !== "archived" && String(t.description ?? "").trim().toLowerCase() === "diagnostic test");
            if (matches.length === 1) {
                const [found] = await ctx.api.getTestEvidence(job.course_id, [matches[0].id]);
                const order = Array.from({ length: 20 }, (_, i) => job.saved[`q${i + 1}`]?.id);
                if (!found?.is_diagnostic || JSON.stringify(found.test_data?.questionOrder) !== JSON.stringify(order))
                    throw new UserFacingError("The existing diagnostic test does not match this job. Check the course Tests tab.");
                job.diagnostic_test_id = found.id;
                job.diagnostic_test_pending = false;
                await saveJob(ctx.config.stateDir, job);
                return `Diagnostic draft recovered [${found.id}]. Check the course Tests tab.`;
            }
            if (matches.length || !args.confirm_absent)
                throw new UserFacingError("The earlier test creation is unconfirmed. Check the course Tests tab. Set confirm_absent only after confirming no test was created.");
            job.diagnostic_test_pending = false;
            await saveJob(ctx.config.stateDir, job);
        }
        await refreshJob(ctx, job);
        if (!jobState(job).complete) throw new UserFacingError(`Diagnostic job is incomplete: ${jobLine(job)}`);
        const ids = Array.from({ length: 20 }, (_, i) => job.saved[`q${i + 1}`]?.id);
        if (ids.some((id) => !id) || new Set(ids).size !== 20)
            throw new UserFacingError("Diagnostic job needs distinct saved questions q1 through q20.");
        const sets = await setsForJob(ctx.config.stateDir, job.code);
        const covered = new Set();
        for (const set of sets) for (const code of set.review_codes ?? [set.review_code]) {
            if (!code) continue;
            const review = await findReview(ctx.config.stateDir, code);
            if (review.course_id !== job.course_id) continue;
            const state = reviewState(review);
            for (const [i, id] of review.ids.entries()) {
                const n = i + 1;
                const tree = await ctx.api.getQuestion(id);
                if (tree && review.versions?.[n] === questionVersion(tree) && !state.missing.includes(n) && !state.flagged.includes(n))
                    covered.add(id);
            }
        }
        const missing = ids.filter((id) => !covered.has(id));
        if (missing.length) throw new UserFacingError(`Nothing made. ${missing.length} diagnostic questions lack a current, clean two-stage review.`);
        const coverageReview = job.blueprint?.review;
        if (!coverageReview || Object.entries(job.saved).some(([key, q]) => coverageReview.versions?.[key] !== q.validation_version))
            throw new UserFacingError("Review the current diagnostic syllabus coverage with get_diagnostic_blueprint and check_diagnostic_blueprint first.");
        const trees = await ctx.api.getTrees(ids);
        const byId = new Map(trees.map((t) => [t.id, t]));
        const ordered = ids.map((id) => byId.get(id));
        if (ordered.some((t) => !t)) throw new UserFacingError("A saved diagnostic question could not be loaded.");
        await assertExplanations(ctx, ordered);
        const problems = diagnosticSetProblems(ordered);
        for (const [i, tree] of ordered.entries()) {
            const mapping = job.blueprint.questions[`q${i + 1}`];
            if (!mapping || String(tree.sub_module_id ?? "").toLowerCase() !== mapping.sub_module_id.toLowerCase())
                problems.push(`q${i + 1}: the saved question no longer matches its syllabus mapping.`);
        }
        problems.push(...duplicateProblems(ordered, (_t, i) => `q${i + 1}`));
        const rows = await ctx.api.getQuestionRows(ids);
        if (rows.length !== 20 || rows.some((r) => r.course_id !== job.course_id))
            problems.push("Every question must belong to the diagnostic course.");
        const courseTree = await ctx.api.getCourseTree(job.course_id);
        const map = courseMap(courseTree);
        for (const [i, tree] of ordered.entries()) problems.push(...mappingProblems(map, tree, `q${i + 1}`), ...microModuleProblems(map, tree, `q${i + 1}`));
        const modules = new Set(ordered.map((t) => map.subParent.get(String(t.sub_module_id ?? "").toLowerCase())).filter(Boolean));
        if (map.modules.size > 1 && modules.size < Math.min(20, map.modules.size))
            problems.push("Spread the diagnostic across more course modules before creating the test.");
        if (problems.length) throw new UserFacingError(`Nothing made. Fix the diagnostic questions:\n${problems.join("\n")}`);
        const course = await ctx.api.getCourseForTests(job.course_id);
        const { profile } = await ctx.session.status();
        const name = "Diagnostic Test";
        const existing = await ctx.api.listTests(job.course_id);
        if (existing.some((t) => String(t.description ?? "").trim().toLowerCase() === name.toLowerCase() && t.status !== "archived"))
            throw new UserFacingError("A test with this name already exists. Check the course Tests tab or choose a different name.");
        const data = buildTestData(ordered, job.course_id);
        const row = { ...testRow({ course, courseId: job.course_id, name, type: "comprehensive", minutes: DIAGNOSTIC_MINUTES, testData: data, profile, now: new Date().toISOString() }), is_diagnostic: true };
        job.diagnostic_test_pending = true;
        await saveJob(ctx.config.stateDir, job);
        const { id } = await ctx.api.insertTest(row);
        job.diagnostic_test_id = id;
        job.diagnostic_test_pending = false;
        await saveJob(ctx.config.stateDir, job);
        const unverified = Object.values(job.saved).filter((q) => !q.diagnostic?.verified).length;
        const identityMissing = Object.entries(job.blueprint?.identity_verified ?? {}).filter(([, ok]) => !ok).map(([field]) => field);
        return `Diagnostic draft "${name}" [${id}] created with 20 questions and 30 minutes. ${unverified ? `${unverified} questions lack verified syllabus text evidence. ` : ""}` +
            `${identityMissing.length ? `Unverified curriculum fields: ${identityMissing.join(", ")}. ` : ""}` +
            `${coverageReview.identity === "uncertain" || coverageReview.coverage === "uncertain" || coverageReview.official_source === "unverified" ? `Curriculum review remains uncertain. ${coverageReview.note} ` : ""}A reviewer must check academic accuracy before publishing in Teacher.`;
    }));
    server.registerTool("create_tests", {
        title: "Make the tests of saved questions",
        description: "Makes the tests of questions saved in this chat as drafts by default, by the academic team's rules, from the question set codes the save tools gave. Set publish to true only when publication is explicitly intended. Tests with unresolved review or paper issues remain drafts even when publish is true. " +
            "Topic PDF questions: the four Focused tests of each of their sub-modules, picked only from this job's own questions, never from the rest of the course's bank: " +
            "Easy (10 easy, 5 min), Medium (10 medium, 10 min), Hard (10 hard, 20 min), Mixed (4 easy, 6 medium, 10 hard, 35 min), named \"Easy - <sub-module> - Sub Module\"; a test the job's questions cannot fill exactly is not made, and one whose name exists is skipped. Any question whose explanation fails the required format stops every test, drafts included: the answer names each one; correct it with fix_question and review it again. " +
            "An open-ended paper, adapted or exact: one Comprehensive test named \"<month> <year> <paper number> <code>\". Papers with either/or groups are saved as one 60-minute draft per permitted choice, with the selected question numbers in each test name. Up to 32 choice variants are supported; larger choice spaces are refused before any test is made. " +
            "Call it once the job is complete and its review finished. Focused tests need a complete job and a review with nothing flagged; a paper's test needs every question of its inventory saved and reviewed with nothing flagged; one with an AI-drafted mark scheme or unchecked pages is saved as a draft for a person to publish.",
        inputSchema: {
            course,
            set_codes: setCodesSchema.nullable().optional()
                .describe("The question set codes of this job's saves, in order. Send this or set_codes_json."),
            set_codes_json: z.string().max(10000).nullable().optional()
                .describe('Alternative to set_codes: a JSON array of code strings, e.g. ["qs-123abc"].'),
            confirm_absent: z.boolean().default(false).describe("Only after the reviewer has checked the course Tests tab and confirmed an uncertain earlier creation did not occur."),
            publish: z.boolean().default(false).describe("Leave all eligible tests as drafts unless true. Set true only when publication is explicitly requested."),
        },
        annotations: { destructiveHint: false, openWorldHint: true },
    }, (args) => testTool(async (ctx) => {
        await signedInOrg(ctx);
        const { profile } = await ctx.session.status();
        const courseId = await resolveCourse(ctx, args.course);
        const setCodes = structuredPayload(args, "set_codes_json", ["set_codes"], setCodesSchema, "question set codes");
        const codes = [...new Set(setCodes.map((c) => c.trim().toLowerCase()))];
        const originalSets = await findSets(ctx.config.stateDir, codes);
        const { sets } = await resolveSetContexts(ctx, originalSets, courseId, { repair: true });
        for (const code of new Set(sets.map((s) => s.job_code).filter(Boolean))) {
            const job = await findJob(ctx.config.stateDir, code);
            if (job.kind === "diagnostic")
                throw new UserFacingError(`Job ${code} is diagnostic. Use create_diagnostic_test after its review.`);
        }
        if (sets.some((s) => s.course_id !== courseId))
            throw new UserFacingError("Nothing made. These question sets were saved to another course: send the course they were saved to.");
        const kind = sets[0].kind;
        if (sets.some((s) => s.kind !== kind))
            throw new UserFacingError("Nothing made. The question sets are not of the same kind (topic PDF, past paper on its own, copied past paper): make each job's tests from its own sets.");
        if (kind !== "topic" && sets.some((s) => JSON.stringify(s.paper) !== JSON.stringify(sets[0].paper)))
            throw new UserFacingError("Nothing made. The question sets are not from the same paper: make each paper's test from its own sets.");
        if (new Set(sets.map((s) => s.job_code ?? null)).size > 1)
            throw new UserFacingError("Nothing made. Send question sets from one job at a time.");
        if (kind !== "topic" && !(Array.isArray(sets[0].paper) && sets[0].paper.length >= 4 && sets[0].paper.every((d) => String(d ?? "").trim())))
            throw new UserFacingError("Nothing made. These question sets have no paper details (month, year, paper number, code) to name the test by: make it on the Teacher dashboard.");
        const unreviewed = sets.filter((s) => !reviewCodesOf(s).length).map((s) => s.code);
        if (kind === "topic" && unreviewed.length)
            throw new UserFacingError(`Nothing made. The questions of ${unreviewed.join(", ")} were not reviewed, so their focused tests are left to the Teacher dashboard.`);
        const setMap = courseMap(await ctx.api.getCourseTree(courseId));
        const unassigned = (await ctx.api.getTrees([...new Set(sets.flatMap((s) => s.ids))]))
            .filter((tree) => microModuleProblems(setMap, tree, "question").length)
            .map((tree) => `- "${String(tree.title ?? "").trim() || "(no title)"}" [${tree.id}]`);
        if (unassigned.length)
            throw new UserFacingError(`Nothing made. Every question must be assigned a micro-module, and ${unassigned.length === 1 ? "this one is" : `these ${unassigned.length} are`} not. For each: get_question, then fix_question with the whole tree and its micro_module_id (from get_course_tree), review it again, then call create_tests again.\n${unassigned.join("\n")}`);
        // Every question of the sets, whatever kind of test, new or saved long ago: a draft is no way around the format.
        await assertExplanations(ctx, await ctx.api.getTrees([...new Set(sets.flatMap((s) => s.ids))]));
        let before = sets.flatMap((s) => s.tests ?? []);
        // A paper's test accounts for every question of its inventory, in the paper's order.
        const paperJobs = [];
        if (kind !== "topic" && sets.some((s) => !s.job_code || !s.inventory))
            throw new UserFacingError("Nothing made. Every paper set must belong to a recorded paper job and inventory.");
        for (const code of [...new Set(sets.map((s) => s.job_code).filter(Boolean))]) {
            const job = await findJob(ctx.config.stateDir, code).catch(() => null);
            if (kind !== "topic" && (!job || job.kind !== "paper" || job.course_id !== courseId))
                throw new UserFacingError("Nothing made. The paper job is missing or belongs to another course.");
            if (job?.kind === "paper")
                paperJobs.push(job);
        }
        if (kind !== "topic" && paperJobs.length !== 1)
            throw new UserFacingError("Nothing made. Send all sets from one paper job at a time.");
        for (const job of paperJobs) {
            await refreshJob(ctx, job);
            const state = paperState(job);
            if (!state.complete)
                throw new UserFacingError(`Nothing made. Job ${job.code} accounts for ${state.numbers.length - state.missing.length} of the paper's ${state.numbers.length} questions: not saved: ${compactNumbers(state.missing)}. Save every question of the paper (an unreadable one: tell the reviewer, never invent it), review them, then call create_tests with all of the job's set codes.`);
            const held = new Set(sets.filter((s) => s.job_code === job.code).flatMap((s) => s.ids));
            const missing = state.numbers.filter((n) => !held.has(job.saved[n].id));
            if (missing.length)
                throw new UserFacingError(`Nothing made. Send every question set of job ${job.code}: question ${compactNumbers(missing)} is in a set not given here.`);
            const trees = await ctx.api.getTrees(Object.values(job.saved).map((q) => q.id));
            const byId = new Map(trees.map((t) => [t.id, t]));
            const problems = [];
            for (const q of job.inventory.questions) {
                const tree = byId.get(job.saved[q.number]?.id);
                if (!tree) { problems.push(`Question ${q.number} could not be loaded.`); continue; }
                problems.push(...structureProblems(q, tree, `Question ${q.number}`));
                problems.push(...paperTypeProblems(q, tree, job.paper_kind, `Question ${q.number}`));
                problems.push(...schemeProblems(tree, { adapted: job.mode === "adapted", hasScheme: Boolean(job.mark_scheme_pdf) }, `Question ${q.number}`));
            }
            if (problems.length) throw new UserFacingError(`Nothing made. The saved paper no longer matches its inventory or marking scheme:\n${problems.join("\n")}`);
            await assertReady(ctx, job, byId);
        }
        // The review must be finished: every question answered (and, for open-ended questions, every part).
        const unanswered = [];
        const flagged = [], printed = [];
        const covered = new Set();
        for (const set of sets) {
            for (const code of reviewCodesOf(set)) {
                const review = await findReview(ctx.config.stateDir, code);
                if (review.course_id !== courseId) throw new UserFacingError("Review belongs to another course.");
                const state = reviewState(review);
                if (state.missing.length)
                    unanswered.push(`${code} (Review ${state.missing.join(", ")})`);
                for (const [i, id] of review.ids.entries()) {
                    const tree = await ctx.api.getQuestion(id);
                    if (!tree || review.versions?.[i + 1] !== questionVersion(tree)) {
                        unanswered.push(`${code} (Review ${i + 1} changed or has no saved version)`);
                        continue;
                    }
                    if (state.flagged.includes(i + 1)) {
                        const job = paperJobs[0], key = job ? keyOfQuestion(job, id) : null, version = review.versions[i + 1];
                        if (!key || !await acceptedAsPrinted(ctx.config.stateDir, job, key, version, review, i + 1)) {
                            flagged.push(`Review ${i + 1} of ${code}`);
                            if (key && job.mode === "exact") printed.push({ key, tree, version, review, n: i + 1 });
                            continue;
                        }
                    }
                    if (!state.missing.includes(i + 1)) covered.add(id);
                }
            }
        }
        if (unanswered.length)
            throw new UserFacingError(`Nothing made. Finish the review first: no answer, explanation check or marking check yet for ${unanswered.join("; ")}. Then call create_tests again.`);
        const uncovered = sets.flatMap((s) => s.ids).filter((id) => !covered.has(id));
        if (flagged.length && printed.length === flagged.length) {
            await askAsPrinted(ctx.config.stateDir, paperJobs[0], printed);
            throw new UserFacingError(`Nothing made. The review doubts ${flagged.length === 1 ? "a copied question" : "copied questions"}: ${printed.map((p) => p.key).join(", ")}. Correct only what was copied wrongly (fix_question). If they stand as in the paper, a person decides whether they stay in the test: call request_human_approval, then create_tests again.`);
        }
        if (flagged.length)
            throw new UserFacingError(`Nothing made. The review flagged ${flagged.join(", ")}. Fix those questions (fix_question), review them again, then call create_tests again.`);
        if (uncovered.length)
            throw new UserFacingError("Nothing made. Some questions have no complete, current review. Repair the review before making tests.");
        // A job's tests wait for the whole job: every planned question saved, with its pictures, tables and references.
        const incomplete = [];
        let imageCountReview = false;
        const toCheck = [];
        for (const code of [...new Set(sets.map((s) => s.job_code).filter(Boolean))]) {
            const job = await findJob(ctx.config.stateDir, code).catch(() => null);
            if (!job) {
                incomplete.push(`job ${code} is not on this computer`);
                continue;
            }
            if (job.kind !== "new_mcqs")
                continue;
            imageCountReview ||= job.exam_image_count?.needs_review === true;
            const state = jobState(await refreshJob(ctx, job));
            if (!state.complete)
                incomplete.push(`job ${job.code} is not complete: ${state.missing.join("; ")}`);
            toCheck.push(job);
            const included = new Set(sets.filter((s) => s.job_code === code).flatMap((s) => s.ids));
            if (Object.values(job.saved).some((q) => !included.has(q.id)))
                incomplete.push(`send all question sets for job ${job.code}`);
        }
        if (kind === "topic" && incomplete.length)
            throw new UserFacingError(`Nothing made. ${incomplete.join(". ")}. Finish the job (save the rest of its questions and review them), then call create_tests with all of its set codes.`);
        // Whatever kind of test is asked for: a job's open source pictures and broken text stop it here.
        for (const job of toCheck)
            await assertReady(ctx, job, new Map((await ctx.api.getTrees(Object.values(job.saved).map((q) => q.id))).map((t) => [t.id, t])));
        const alike = toCheck.flatMap((job) => openFlags(job).map((f) => `${f.key} and ${f.with}`));
        const [course, existing] = await Promise.all([ctx.api.getCourseForTests(courseId), ctx.api.listTests(courseId)]);
        const norm = (name) => String(name ?? "").trim().toLowerCase();
        const taken = new Set(existing.filter((t) => t.status !== "archived").map((t) => norm(t.description)));
        const pending = [...new Map(sets.filter((s) => s.pending_test).map((s) => [JSON.stringify(s.pending_test), s.pending_test])).values()];
        if (pending.length > 1) throw new UserFacingError("Conflicting pending test creations. Check the course Tests tab.");
        if (pending.length) {
            const intent = pending[0];
            const matches = existing.filter((t) => t.status !== "archived" && norm(t.description) === norm(intent.name));
            if (matches.length === 1) {
                const evidence = await ctx.api.getTestEvidence(courseId, [matches[0].id]);
                const found = evidence[0];
                if (!found || found.type !== intent.type || JSON.stringify(found.test_data?.questionOrder) !== JSON.stringify(intent.order))
                    throw new UserFacingError("An uncertain test has conflicting backend evidence. Check the course Tests tab.");
                const recovered = { id: found.id, name: intent.name, status: found.status };
                await addTests(ctx.config.stateDir, codes, [recovered]);
                before = [...before, recovered];
            } else if (!matches.length && args.confirm_absent) {
                await setPendingTest(ctx.config.stateDir, codes, null);
            } else throw new UserFacingError("A previous test creation is unconfirmed. Check the course Tests tab. Set confirm_absent only after the reviewer confirms no test was created.");
        }
        const now = new Date().toISOString();
        const lines = [];
        const made = [];
        /** The questions' whole trees in the given order, or why a test cannot be made from them. */
        const loadTrees = async (ids, { passagesAllowed = false } = {}) => {
            const [trees, rows] = await Promise.all([ctx.api.getTrees(ids), ctx.api.getQuestionRows(ids)]);
            const byId = new Map(trees.map((t) => [t.id, t]));
            const rowById = new Map(rows.map((r) => [r.id, r]));
            const lost = ids.filter((id) => !byId.has(id) || rowById.get(id)?.course_id !== courseId);
            if (lost.length)
                return { problem: `${lost.length} of its questions ${lost.length === 1 ? "was" : "were"} not found in this course` };
            const passages = ids.filter((id) => rowById.get(id)?.paragraph_id);
            if (passages.length && !passagesAllowed)
                return { problem: `it has ${passages.length} question${passages.length === 1 ? "" : "s"} with a reading passage, which the Teacher dashboard groups itself: make this test on the Teacher dashboard` };
            const topicless = ids.filter((id) => !topicNode(byId.get(id)));
            if (topicless.length)
                return { problem: `${topicless.length} of its questions ${topicless.length === 1 ? "has" : "have"} no module or sub-module` };
            return { trees: ids.map((id) => byId.get(id)) };
        };
        /** Saves a test as a draft and publishes it only when requested and no review issue requires a draft. */
        const make = async ({ name, type, minutes, trees, draftReasons }) => {
            const testData = buildTestData(trees, courseId);
            await setPendingTest(ctx.config.stateDir, codes, { name, type, order: trees.map((t) => t.id) });
            const { id } = await ctx.api.insertTest(testRow({ course, courseId, name, type, minutes, testData, profile, now }));
            const result = { id, name, status: "draft" };
            made.push(result);
            // Persist the confirmed ID immediately, before publishing or creating another test.
            await addTests(ctx.config.stateDir, codes, [result]);
            taken.add(norm(name));
            const what = `${name} (${trees.length} question${trees.length === 1 ? "" : "s"}, ${minutes} minutes)`;
            if (draftReasons.length) {
                lines.push(`- Draft (not published): ${what}. Why: ${draftReasons.join(" ")} A person checks it and publishes it on the Teacher dashboard.`);
                return;
            }
            if (!args.publish) {
                lines.push(`- Draft (not published): ${what}. Why: publication was not requested. Set publish:true only when publication is explicitly intended.`);
                return;
            }
            try {
                await ctx.api.publishTest(id, courseId);
                result.status = "published";
                lines.push(`- Published: ${what}`);
            }
            catch {
                // A timed-out publish may have succeeded. Re-read before reporting its state.
                const current = await ctx.api.listTests(courseId).then((rows) => rows.find((r) => r.id === id)).catch(() => null);
                if (current?.status === "published") {
                    result.status = "published";
                    lines.push(`- Published: ${what}`);
                } else if (current?.status === "draft") {
                    lines.push(`- Draft (not published): ${what}. Publication failed; check the Teacher dashboard.`);
                } else {
                    result.status = "unknown";
                    lines.push(`- Publication unconfirmed: ${what}. Check the course Tests tab before retrying.`);
                }
            }
        };
        try {
            if (kind === "topic") {
                const tree = await ctx.api.getCourseTree(courseId);
                const titles = new Map(tree.modules.flatMap((m) => m.sub_modules.map((s) => [s.id, s.title?.trim() || null])));
                // Focused tests hold only this job's questions, never others of the course's bank.
                const jobTrees = await loadTrees([...new Set(sets.flatMap((s) => s.ids))]);
                if (jobTrees.problem)
                    throw new UserFacingError(`Nothing made: ${jobTrees.problem}.`);
                for (const sub of [...new Set(sets.flatMap((s) => s.sub_modules ?? []))]) {
                    const title = titles.get(sub);
                    if (!title) {
                        lines.push(`- Not made: the focused tests of sub-module ${sub}: it is not in the course, or has no title.`);
                        continue;
                    }
                    const own = { trees: jobTrees.trees.filter((t) => t.sub_module_id === sub) };
                    for (const spec of FOCUSED_TESTS) {
                        const name = focusedName(spec.level, title);
                        if (taken.has(norm(name))) {
                            lines.push(`- Skipped: ${name} already exists in the course.`);
                            continue;
                        }
                        try {
                            const chosen = chooseFocused(spec, own.trees);
                            if (chosen.problem) {
                                lines.push(`- Not made: ${name}: ${chosen.problem}.`);
                                continue;
                            }
                            await make({ name, type: "focused", minutes: spec.minutes, trees: chosen.trees,
                                draftReasons: [...(imageCountReview ? ["The exam PDF's picture count needs visual confirmation."] : [])] });
                        }
                        catch (error) {
                            if (!(error instanceof UserFacingError) || error instanceof SignedOutError)
                                throw error;
                            lines.push(`- Not made: ${name}: ${error.message}`);
                        }
                    }
                }
            }
            else {
                const name = pastPaperName(sets[0].paper);
                let variants;
                try {
                    const inventory = paperJobs[0]?.inventory;
                    variants = paperChoiceVariants(inventory?.questions ?? [], inventory?.choice_groups ?? []);
                }
                catch (error) {
                    throw new UserFacingError(`Nothing made. ${error instanceof Error ? error.message : "The paper's choice groups could not be checked."}.`);
                }
                const namedVariants = variants.map((variant) => ({
                    ...variant,
                    name: variant.optionLabel ? `${name} (Option ${variant.optionLabel})` : name,
                }));
                const variantNames = new Set(namedVariants.map((variant) => norm(variant.name)));
                const tracked = new Set(before.map((item) => norm(item.name)));
                if (before.length && !namedVariants.some((variant) => variant.optionLabel))
                    throw new UserFacingError(`Nothing made. Tests were already made from these question sets: ${before.map((item) => item.name).join("; ")}. A set makes its test once.`);
                const unexpectedTracked = [...tracked].filter((existingName) => !variantNames.has(existingName));
                if (unexpectedTracked.length)
                    throw new UserFacingError("Nothing made. A test with a different name was already recorded for this paper job. Check the course Tests tab before retrying.");
                const alreadyTaken = namedVariants.filter((variant) => taken.has(norm(variant.name)) && !tracked.has(norm(variant.name))).map((variant) => variant.name);
                if (alreadyTaken.length)
                    throw new UserFacingError(`Nothing made. ${alreadyTaken.length === 1 ? "Test name already exists" : "Test names already exist"} in this course: ${alreadyTaken.join("; ")}. Check the course Tests tab before retrying.`);
                const pendingVariants = namedVariants.filter((variant) => !tracked.has(norm(variant.name)) && !taken.has(norm(variant.name)));
                for (const variant of namedVariants.filter((item) => tracked.has(norm(item.name))))
                    lines.push(`- Already recorded: ${variant.name}. No duplicate was made.`);
                // A paper job's questions follow the paper's inventory, whatever order they were saved in.
                const order = paperJobs.flatMap((job) => job.inventory.questions.map((q) => job.saved[q.number].id));
                const ids = [...new Set(sets.flatMap((s) => s.ids))];
                const ordered = [...order.filter((id) => ids.includes(id)), ...ids.filter((id) => !order.includes(id))];
                // Passages render from each question's own paragraph (the Teacher dashboard saves questionGroups []).
                const loaded = await loadTrees(ordered, { passagesAllowed: true });
                if (loaded.problem)
                    throw new UserFacingError(`Nothing made: ${loaded.problem}.`);
                const loadedById = new Map(loaded.trees.map((tree) => [tree.id, tree]));
                const reasons = [];
                if (incomplete.length)
                    reasons.push(`${incomplete.join("; ")}.`);
                const drafted = sets.flatMap((s) => s.ai_drafted ?? []);
                if (drafted.length)
                    reasons.push(`${drafted.length} question${drafted.length === 1 ? " has" : "s have"} an AI-drafted mark scheme to check.`);
                const scans = paperJobs.flatMap((job) => job.inventory.unverified_pages ?? []);
                if (scans.length)
                    reasons.push(`page${scans.length === 1 ? "" : "s"} ${scans.join(", ")} of the paper had no text, so the inventory was not checked there in code.`);
                const unmatchedSchemes = paperJobs.filter((j) => j.mode === "exact" && j.mark_scheme_pdf)
                    .flatMap((j) => Object.entries(j.saved).filter(([, q]) => q.scheme_verified !== true).map(([n]) => n));
                if (unmatchedSchemes.length)
                    reasons.push(`official mark schemes for questions ${unmatchedSchemes.join(", ")} could not be matched to the supplied PDF and need a person to check them.`);
                const unverifiedRefs = paperJobs.filter((j) => j.mode === "adapted")
                    .flatMap((j) => Object.entries(j.saved).filter(([, q]) => q.reference_verified !== true).map(([n]) => n));
                if (unverifiedRefs.length)
                    reasons.push(`source associations for questions ${unverifiedRefs.join(", ")} need visual confirmation.`);
                for (const variant of pendingVariants) {
                    const ids = variant.questionNumbers.map((number) => paperJobs[0].saved[number]?.id);
                    const trees = ids.map((id) => loadedById.get(id));
                    if (trees.some((tree) => !tree))
                        throw new UserFacingError(`Nothing made. Choice variant ${variant.name} does not match the saved paper inventory.`);
                    await make({ name: variant.name, type: "comprehensive", minutes: COMPREHENSIVE_MINUTES, trees, draftReasons: reasons });
                }
            }
        }
        catch (error) {
            if (!made.length) throw error;
            lines.push("- Not made: a later test could not be confirmed. Check the course Tests tab before retrying.");
        }
        finally {
            if (made.length) {
                try { await addTests(ctx.config.stateDir, codes, made); }
                catch { lines.push("- Warning: created test IDs could not be recorded locally. Verify the course Tests tab before retrying."); }
            }
        }
        const heading = { topic: "Focused tests", practice: "Comprehensive test (adapted past paper)", past_paper: "Comprehensive test (copied past paper)" }[kind];
        const out = [`${heading}: ${made.length} made.`, ...lines];
        if (lines.some((line) => line.startsWith("- Published:")))
            out.push("", "Tests marked Published are live: teachers can assign them now.");
        if (lines.some((line) => line.startsWith("- Draft (not published):")))
            out.push("", "Draft tests wait on the course's Tests tab for a person to check and publish them.");
        if (alike.length) out.push("", `These questions may repeat one another: ${alike.slice(0, 10).join("; ")}${alike.length > 10 ? ` and ${alike.length - 10} more pairs` : ""}. Read each pair and settle it with resolve_quality_flag, or change one: the job's quality status stays open until then.`);
        const jobCodes = [...new Set(sets.map((s) => s.job_code).filter(Boolean))];
        if (jobCodes.length) out.push("", `Now call quality_report with job_code "${jobCodes[0]}" and give the reviewer that report.`);
        const partialResult = lines.some((line) => /^- (Not made|Skipped|Already recorded|Warning|Publication unconfirmed):/.test(line));
        return { text: out.join("\n"), structuredContent: {
            status: partialResult || !made.length ? "PARTIALLY_COMPLETED" : "COMPLETED",
            course_id: courseId, question_set_codes: codes, created_count: made.length,
            tests: made, outstanding: lines.filter((line) => /^- (Not made|Skipped|Already recorded|Warning|Publication unconfirmed):/.test(line))
        } };
    }));
    server.registerPrompt("create_diagnostic_test", {
        title: "Create a diagnostic test",
        description: "Create a course-wide, 20-question, 30-minute diagnostic draft for an eligible organisation.",
        argsSchema: {
            course: z.string().optional().describe("Exact course name, link or id."),
            paper: z.string().optional().describe("Full path of the past paper (the only PDF needed)."),
            syllabus: z.string().optional().describe("Optional: full path of the specification (official syllabus) PDF."),
        },
    }, (args) => ({ messages: [{ role: "user", content: { type: "text", text: diagnosticPrompt(args) } }] }));
    server.registerPrompt("create_questions", {
        title: "Create questions from exam questions and revision notes",
        description: "Write new multiple-choice questions from a topic's exam questions PDF and revision notes PDF (e.g. Save My Exams) as a job (by default 50: 14 easy, 16 medium, 20 hard, at least 3 picture and 3 table questions, at least 60% mirroring a verified reference question), save them as drafts, review them and make their Focused tests. Never from a past paper.",
        argsSchema: {
            course: z.string().optional().describe("Course name, link or id (or say it in chat)"),
            pdf: z.string().optional().describe("Full path of the revision notes PDF (or attach it in chat)"),
            exam_questions: z.string().optional().describe("Full path of the exam questions PDF for the topic: the reference questions at least 60% of the new questions mirror (or attach it in chat)"),
            sub_module: z.string().optional().describe("Sub-module name (leave empty to take it from the PDF)"),
            syllabus: z.string().optional().describe("Optional: full path of the specification (official syllabus) PDF (every question is then checked against it)"),
            count: z.string().optional().describe("How many questions (default 50)"),
            notes: z.string().optional().describe("Anything else for the AI"),
        },
    }, (args) => ({ messages: [{ role: "user", content: { type: "text", text: createQuestionsPrompt(args) } }] }));
    server.registerPrompt("create_textbook_questions", {
        title: "Create questions from a textbook",
        description: "Write new multiple-choice questions for one sub-module from a textbook PDF: its chapter, worked examples and exercises. The sub-module is the one named in chat, or the one printed on page 1 of the resource PDF.",
        argsSchema: {
            course: z.string().optional().describe("Course name, link or id (or say it in chat)"),
            textbook: z.string().optional().describe("Full path of the textbook PDF (or attach it in chat)"),
            resource: z.string().optional().describe("Optional: full path of the resource PDF whose first page prints the sub-module"),
            sub_module: z.string().optional().describe("Sub-module name (leave empty to take it from page 1 of the resource PDF)"),
            syllabus: z.string().optional().describe("Optional: full path of the specification (official syllabus) PDF"),
            count: z.string().optional().describe("How many questions (default 50)"),
            notes: z.string().optional().describe("Anything else for the AI"),
        },
    }, (args) => ({ messages: [{ role: "user", content: { type: "text", text: createTextbookPrompt(args) } }] }));
    server.registerPrompt("import_exam_questions", {
        title: "Create open-ended questions from a past paper",
        description: "Make open-ended questions from a past paper and its mark scheme, as drafts in the paper's own format: every question and part accounted for, with marks, mark schemes and pictures. By default the paper is adapted with new wording, values and context, redrawn pictures and an AI-drafted scheme; an exact copy is made only when asked. The test uses the paper's month, year, paper number and code. Multiple-choice papers retain their multiple-choice format.",
        argsSchema: {
            course: z.string().optional().describe("Course name, link or id (or say it in chat)"),
            paper: z.string().optional().describe("Full path of the question paper PDF (or attach it in chat)"),
            mark_scheme: z.string().optional().describe("Full path of the mark scheme PDF (or attach it in chat). An adapted paper keeps its marking logic, recalculated; an exact copy uses it as the official scheme"),
            exact: z.string().optional().describe('"yes" only when the reviewer asked for an exact copy of the paper; otherwise the paper is adapted'),
            syllabus: z.string().optional().describe("Optional: full path of the specification (official syllabus) PDF (every question is then checked against it)"),
            notes: z.string().optional().describe("e.g. which questions to import, or anything else for the AI"),
        },
    }, (args) => ({ messages: [{ role: "user", content: { type: "text", text: importExamPrompt(args) } }] }));
    server.registerPrompt("fix_question", {
        title: "Fix a saved question",
        description: "Open a saved question by id, link or title, show the change, and save it in place.",
        argsSchema: {
            question: z.string().optional().describe("Question id, link or words from its title (or say it in chat)"),
            fix: z.string().optional().describe("What is wrong, or what to change (or say it in chat)"),
        },
    }, (args) => ({ messages: [{ role: "user", content: { type: "text", text: fixQuestionPrompt(args) } }] }));
    registerQaTools(server, { runTool, resolveCourse, signedInOrg, idIn });
    return server;
}
