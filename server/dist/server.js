import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { envLine } from "./config.js";
import { SignedOutError, UserFacingError } from "./errors.js";
import { createQuestionsPrompt, fixQuestionPrompt, importExamPrompt, SERVER_INSTRUCTIONS } from "./guidance.js";
import { cropPdf, MAX_PAGES_TEXT_ONLY, MAX_PAGES_WITH_IMAGES, readPdf } from "./pdf/reader.js";
import { drawPicture, MAX_SVG_LENGTH } from "./pictures/draw.js";
import { findReview, judge, picturePreview, pictureLinks, recordReview, REVIEW_PAGE, REVIEW_TYPES, reviewSheet, reviewState, reviewSummary, syllabusCount } from "./questions/review.js";
import { freshTree, groupRows, importReport, keyOf, pictureProblems } from "./questions/save.js";
import { addTests, findSets, recordSet, setKind } from "./questions/sets.js";
import { courseMap, distributionLine, duplicateProblems, explanationProblems, mappingProblems, referenceCheck, rowMathsProblems, treeMappingProblems, treeMathsProblems } from "./questions/quality.js";
import { courseCodeCheck } from "./questions/syllabus.js";
import { generatedTags, paperTags, withTreeTags } from "./questions/tags.js";
import { buildTestData, COMPREHENSIVE_MINUTES, FOCUSED_TESTS, focusedName, nextPracticeNumber, pastPaperName, pickProblem, practiceName, testRow, topicNode } from "./questions/tests.js";
export const VERSION = "0.8.0";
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
 * A course from its link, id or name. A name must match one course of the reviewer's school: an exact
 * title wins; otherwise several matches are listed so the AI asks the reviewer which one.
 */
export async function resolveCourse(ctx, input) {
    const id = idIn(input);
    if (id)
        return id;
    const org = await signedInOrg(ctx);
    const rows = await ctx.api.findCourses(org, input);
    const wanted = input.trim().toLowerCase();
    const exact = rows.filter((r) => r.title?.trim().toLowerCase() === wanted);
    if (exact.length === 1)
        return exact[0].id;
    if (rows.length === 1)
        return rows[0].id;
    if (!rows.length)
        throw new UserFacingError(`No course of this account's school has a title with "${input.trim().slice(0, 100)}". Check the name, or paste the course link from the Teacher dashboard.`);
    throw new UserFacingError([`${rows.length}${rows.length === 20 ? "+" : ""} courses match "${input.trim().slice(0, 100)}". Ask the reviewer which one, then send its id:`, ...rows.map(courseLine)].join("\n"));
}
const course = z.string().min(1).max(2000).describe("Course name (as on the Teacher dashboard), link or id.");
const pdfPath = z.string().min(1).max(2000).describe("Full path of the PDF on this computer, e.g. C:\\Users\\me\\Downloads\\paper.pdf");
/** The backend checks every field; these descriptions steer the AI towards a first-time pass. */
const rowSchema = z
    .object({
    key: z.union([z.string().max(100), z.number()]).optional().describe('Your id for this question, e.g. "q1". Problems are reported by this key.'),
    title: z.string().optional().describe("Short descriptive title that does not give the answer away."),
    content: z.string().describe("Question text (Markdown; maths as \\( x^2 \\) or $x^2$)."),
    question_type: z.enum(["multiple_choice", "multi_select", "open_ended"]),
    difficulty: z.enum(["easy", "medium", "hard"]).optional(),
    explanation: z.string().optional().describe('Required on multiple_choice and multi_select, new or copied: the teaching explanation with the headings Concept:, Key terms:, How to approach:, Given:, To find:, Step 1: ..., ending "Therefore, the correct answer is B. <exact option text>" (see "Explanations").'),
    answer_options: z.array(z.object({ text: z.string() }).loose()).describe('Options as [{"text": "..."}]; [] for open_ended.'),
    correct_answers: z.array(z.number().int()).optional().describe("Positions of the correct options, from 0. Exactly one for multiple_choice."),
    module_id: z.string().optional(),
    sub_module_id: z.string().optional(),
    micro_module_id: z.string().optional(),
    tags_jsonb: z.array(z.string()).optional().describe("Leave out: the server sets every question's tags."),
    image_url: z.string().optional().describe("A link returned by crop_pdf_picture or draw_picture."),
    passage_key: z.string().optional().describe("Key of the passage in passages that this question uses."),
    syllabus_point: z.string().max(600).optional().describe('New questions (source ai_generated) only, and required there: the syllabus statement the question tests, quoted from the syllabus PDF with its section number when you have it, e.g. "1.1 Experiments: laboratory experiments". Kept for the review; not saved in Rigorup.'),
    reference: z.string().max(300).optional().describe('New questions (source ai_generated): the reference question this one closely mirrors (same concept, structure, difficulty and approach), e.g. "Exam questions p.3 Q4(b)" or "Textbook ch.6 end-of-chapter Q12". At least 60% of a save of 10 or more new questions need it. Kept on this computer; not saved in Rigorup.'),
})
    .loose();
const treeNode = z.record(z.string(), z.unknown());
/** A past paper's details. They become every saved question's tags (questions/tags.js). */
const paperSchema = z
    .object({
    kind: z.enum(["mcq", "open_ended"]).describe('"mcq": a multiple-choice paper. "open_ended": a paper of written answers with a mark scheme.'),
    month: z.string().min(1).max(40).describe('The exam session as printed on the cover, e.g. "May/June", or "Specimen" for a specimen paper.'),
    year: z.union([z.string().min(1).max(10), z.number().int()]).describe('Four digits, e.g. "2025".'),
    paper_number: z.string().min(1).max(20).describe('e.g. "Paper 2".'),
    paper_code: z.string().min(1).max(20).describe('The syllabus code with its variant, e.g. "0610/22" (a specimen paper\'s has none, e.g. "0266/02").'),
})
    .describe("The past paper's details from its cover page. Every question saved in this call is tagged with them.");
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
/** Tags for questions written from a resource PDF or a past paper, from each question's sub-module in the course. */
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
        const out = await work(getContext());
        if (typeof out === "string")
            return { content: [{ type: "text", text: `${header}\n\n${out}` }] };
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
        return { content: [{ type: "text", text: `${header}\n\n${message}` }], isError: true };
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
/** Flags GET /tree adds; the rest is what PATCH /parts itself saves back (status, school and course included). */
const LOAD_FLAGS = ["in_use", "locked", "live_assignments"];
/** Who/when fields left out of what the AI reads, to keep it short. Kept when saving. */
const NOISE = ["organization_id", "course_id", "user_id", "created_by", "created_at", "updated_at"];
const without = (tree, keys) => Object.fromEntries(Object.entries(tree).filter(([k]) => !keys.includes(k)));
/** The tree to save, as the backend's own parts edit saves it. */
export function editableTree(tree) {
    return without(tree, LOAD_FLAGS);
}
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
async function reviewLine(ctx, { courseId, courseName, source, ids, points }) {
    if (!ids.length)
        return { code: null, text: null };
    const what = `the ${ids.length} multiple-choice question${ids.length === 1 ? "" : "s"} saved in this call`;
    try {
        const code = await recordReview(ctx.config.stateDir, { courseId, courseName, source, ids, points });
        return { code, text: `Review: call review_questions with review_code "${code}" now, to check ${what}.` };
    }
    catch {
        return { code: null, text: `Review: it could not be set up on this computer, so tell the reviewer to check ${what} by hand.` };
    }
}
const SET_NEXT = {
    topic: "it makes the four Focused tests of each sub-module of these questions",
    practice: 'it makes their comprehensive test "Practice Paper N (Px)"',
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
async function setLine(ctx, { courseId, source, paper, saved, reviewCode }) {
    if (!saved.length)
        return null;
    const kind = setKind(source, Boolean(paper));
    try {
        const code = await recordSet(ctx.config.stateDir, {
            courseId,
            kind,
            paper: paper ? paper.slice(0, 4) : null,
            ids: saved.map((s) => s.id),
            reviewCode,
            aiDrafted: saved.filter((s) => aiDrafted(s.question)).map((s) => s.id),
            subModules: saved.flatMap((s) => subModulesOf(s.question)),
        });
        const when = kind === "past_paper"
            ? "When every question of this paper is saved and its review (if any) is finished, call create_tests with the set codes of all this paper's saves, in order"
            : "When the review is finished with nothing flagged, call create_tests with this set code (and those of any other saves of this job)";
        return `Question set: "${code}" (${saved.length} question${saved.length === 1 ? "" : "s"}). ${when}: ${SET_NEXT[kind]}.`;
    }
    catch {
        return "Tests: the question set could not be kept on this computer, so tell the reviewer to make this job's tests on the Teacher dashboard.";
    }
}
export function createServer(getContext, updates) {
    const server = new McpServer({ name: "rigorup", version: VERSION }, { instructions: SERVER_INSTRUCTIONS });
    /** Every tool reply; the first one after a newer release is found also carries the update notice. */
    const runTool = (work) => run(getContext, work, () => updates?.takeNotice() ?? null);
    let activeLogin = null;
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
        description: "Shows which Rigorup account and environment the tools use, and whether a plugin update is out. Does not call the Rigorup backend.",
        annotations: { readOnlyHint: true },
    }, () => run(getContext, async (ctx) => {
        const status = await ctx.session.status();
        if (!status.signedIn)
            return "Not signed in. Call sign_in.";
        const p = status.profile;
        return `Signed in as ${p.email ?? p.phone ?? p.userId} (${p.role}).`;
    }, () => updates?.takeNotice(true) ?? null));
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
    server.registerTool("get_course_tree", {
        title: "Get course topics",
        description: "Lists a course's modules, sub-modules and micro-modules with their ids. Put these ids in module_id, sub_module_id and micro_module_id.",
        inputSchema: { course },
        annotations: { readOnlyHint: true, openWorldHint: true },
    }, ({ course }) => runTool(async (ctx) => {
        const tree = await ctx.api.getCourseTree(await resolveCourse(ctx, course));
        const subs = tree.modules.flatMap((m) => m.sub_modules);
        const micros = subs.flatMap((s) => s.micro_modules);
        const lines = [
            `Course: ${tree.course_name ?? "(no title)"} [${tree.course_id}]`,
            `${tree.modules.length} modules, ${subs.length} sub-modules, ${micros.length} micro-modules.`,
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
        inputSchema: { name: z.string().min(1).max(200).describe('Part of the course title, e.g. "IGCSE Biology".') },
        annotations: { readOnlyHint: true, openWorldHint: true },
    }, ({ name }) => runTool(async (ctx) => {
        const rows = await ctx.api.findCourses(await signedInOrg(ctx), name);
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
        },
        annotations: { destructiveHint: true, idempotentHint: false, openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        const id = idIn(args.question);
        if (!id)
            throw new UserFacingError("Send the question id (get_question shows it).");
        if (!args.parts === !args.tree)
            throw new UserFacingError("Send either parts (text, marks, marking) or tree (shape changes), not both and not neither.");
        await signedInOrg(ctx);
        let outcome;
        if (args.parts) {
            outcome = await ctx.api.editParts(id, { if_updated_at: args.if_updated_at, parts: args.parts });
        }
        else {
            const tree = editableTree(args.tree);
            if (String(tree.id ?? "").toLowerCase() !== id)
                throw new UserFacingError("The tree must keep the question's own id (from get_question).");
            const pictures = pictureProblems(tree, ctx.config.supabaseUrl, "tree");
            if (pictures.length)
                throw new UserFacingError(`Not saved. Fix these pictures first:\n${pictures.slice(0, 40).map((p) => `- ${p}`).join("\n")}`);
            outcome = await ctx.api.updateTree({ if_updated_at: args.if_updated_at, tree });
        }
        if (outcome.ok) {
            const out = ["Saved. The question was changed in place (same id, same status)."];
            if (outcome.warnings.length)
                out.push("", "Warnings:", ...outcome.warnings.map((w) => `- ${w}`));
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
    }, (args) => runTool(async () => {
        const read = await readPdf(args.path, args.from_page, args.to_page, args.images);
        const first = read.pages[0].number;
        const last = read.pages.at(-1).number;
        const text = [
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
        },
        annotations: { openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        const crop = await cropPdf(args.path, args.page, args.box);
        const size = `${crop.width}×${crop.height} px`;
        const preview = [{ data: crop.preview, mimeType: "image/png" }];
        if (!args.upload)
            return { text: `Preview of page ${args.page} (${size}). Nothing uploaded. Call again with upload true when the box is right.`, images: preview };
        const url = await ctx.api.uploadPicture(crop.png);
        return { text: `Uploaded the picture from page ${args.page} (${size}).\nLink: ${url}\nCheck the preview below; if the box is wrong, crop again and use the new link.`, images: preview };
    }));
    server.registerTool("draw_picture", {
        title: "Draw a picture for a new question",
        description: 'Draws a line graph, bar chart or simple line diagram for a new question (never for a question copied from a paper: crop those) and uploads it to Rigorup, returning the link for image_url. layout "single": one picture. layout "four": four pictures in one, which the tool labels Image 1 to Image 4, for a question whose options are "Image 1" to "Image 4". The code refuses a picture that is blank, has the wrong number of panels, has two panels that look the same, has a value outside its axes, or has text too small or overlapping; nothing is uploaded then. Check the returned preview by eye before using the link.',
        inputSchema: {
            layout: z.enum(["single", "four"]).describe('"single": one picture. "four": four pictures labelled Image 1 to Image 4.'),
            panels: z.array(panelSchema).min(1).max(4).describe('The picture ("single": 1) or the four pictures in Image 1 to Image 4 order ("four": 4).'),
            upload: z.boolean().default(true).describe("false: only show the preview, to check it first."),
        },
        annotations: { openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        const drawn = await drawPicture(args.layout, args.panels);
        const what = args.layout === "four" ? "four pictures in one, labelled Image 1 to Image 4" : "one picture";
        const head = `${what} (${drawn.width}×${drawn.height} px). Checked in code: ${drawn.checks.join(", ")}.`;
        const preview = [{ data: drawn.preview, mimeType: "image/png" }];
        if (!args.upload)
            return { text: `Preview only: ${head} Nothing uploaded. Call again with upload true when it is right.`, images: preview };
        const url = await ctx.api.uploadPicture(drawn.png);
        const use = args.layout === "four"
            ? 'Use it as image_url, with the options exactly "Image 1", "Image 2", "Image 3", "Image 4" in that order.\nNow check the preview below yourself: exactly one image answers the question; each other image is wrong for a reason you can name; every label, number and unit is readable and right.'
            : "Use it as image_url.\nNow check the preview below yourself: it shows what the question needs, the correct option follows from it, and every label, number and unit is readable and right.";
        return { text: `Drew ${head}\nLink: ${url}\n${use} If anything is wrong, draw again and use only the new link.`, images: preview };
    }));
    server.registerTool("save_questions", {
        title: "Save single questions as drafts",
        description: "Saves questions without parts (multiple_choice, multi_select, open_ended) to the course as drafts for the reviewer. The backend checks them; each group of up to 200 is saved all or nothing, and problems come back by key. Every call creates new drafts, so after a partial save send only the questions that were not saved. " +
            "The server sets the tags: ai_generated questions get their sub-module name (each question needs sub_module_id) and \"table\" and \"tablebasedquestion\" when the content has a Markdown table, and \"image\" and \"imagebasedquestion\" when it has image_url, then, when they were written from a past paper and paper is sent, its month, year, paper number and paper code; pdf_mapping questions need paper and get its details as tags.",
        inputSchema: {
            course,
            source: z
                .enum(["ai_generated", "pdf_mapping"])
                .default("ai_generated")
                .describe("ai_generated: new questions written from a resource PDF or a past paper. pdf_mapping: questions copied from a paper (needed for passages)."),
            questions: z.array(rowSchema).min(1).max(2000),
            passages: z
                .array(z.object({ key: z.string().min(1).max(100), content: z.string().min(1) }))
                .max(500)
                .default([])
                .describe("Shared reading passages; questions point to one with passage_key. Only with source pdf_mapping."),
            paper: paperSchema.optional().describe("Required with source pdf_mapping (questions copied from a past paper). With ai_generated, send it when the new questions were written from a past paper: they get its month, year, paper number and paper code after their sub-module tags (never openendedquestion). Every question in this call is tagged with these details."),
        },
        annotations: { destructiveHint: false, openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        if (args.passages.length && args.source !== "pdf_mapping")
            throw new UserFacingError("Passages can only be saved with source pdf_mapping.");
        if (args.source === "pdf_mapping" && !args.paper)
            throw new UserFacingError('Nothing saved. Questions from a past paper need paper: {kind, month, year, paper_number, paper_code} from its cover page, e.g. {"kind": "mcq", "month": "May/June", "year": "2025", "paper_number": "Paper 2", "paper_code": "0610/22"}. They become the questions\' tags.');
        // Copied questions get the paper's details; new MCQs written from a past paper get its four details
        // after their sub-module tags, never openendedquestion.
        const copied = args.source === "pdf_mapping";
        const paperDetails = args.paper ? paperTags(copied ? args.paper : { ...args.paper, kind: "mcq" }) : [];
        const rows = args.questions;
        if (!copied) {
            const missing = rows.map((row, i) => (typeof row.sub_module_id === "string" && row.sub_module_id.trim() ? null : keyOf(row, i))).filter(Boolean);
            if (missing.length)
                throw new UserFacingError(`Nothing saved. Every question needs sub_module_id (from get_course_tree): it is tagged with its sub-module. Missing on: ${missing.slice(0, 30).join(", ")}`);
            const pointless = rows.map((row, i) => (typeof row.syllabus_point === "string" && row.syllabus_point.trim() ? null : keyOf(row, i))).filter(Boolean);
            if (pointless.length)
                throw new UserFacingError(`Nothing saved. Every new question needs syllabus_point: the statement of the course's syllabus it tests (quote the syllabus PDF with its section number when you have it). A question you cannot tie to a syllabus point is out of syllabus: replace it. Missing on: ${pointless.slice(0, 30).join(", ")}`);
        }
        const pictures = rows.flatMap((row, i) => pictureProblems(row, ctx.config.supabaseUrl, keyOf(row, i)));
        if (pictures.length)
            throw new UserFacingError(`Nothing saved. Fix these pictures first:\n${pictures.slice(0, 40).map((p) => `- ${p}`).join("\n")}`);
        // The Quality Standards checks: explanations (and that their last line gives the answer key), maths markers
        // and, for new questions, repeats within the save and the 60% of questions that mirror a reference question.
        const quality = [
            ...rows.flatMap((row, i) => explanationProblems(row, keyOf(row, i))),
            ...rows.flatMap((row, i) => rowMathsProblems(row, keyOf(row, i))),
            ...(copied ? [] : duplicateProblems(rows, keyOf)),
        ];
        if (quality.length)
            throw new UserFacingError(`Nothing saved. Fix these first (Quality Standards), then send the questions again:\n${quality.slice(0, 80).map((p) => `- ${p}`).join("\n")}${quality.length > 80 ? `\n- …and ${quality.length - 80} more` : ""}`);
        const reference = copied ? null : referenceCheck(rows);
        if (reference?.problem)
            throw new UserFacingError(reference.problem);
        const groups = groupRows(rows, args.passages);
        await signedInOrg(ctx);
        const courseId = await resolveCourse(ctx, args.course);
        const courseTree = await ctx.api.getCourseTree(courseId);
        // A past paper must be for the course's own syllabus code: refused before anything is saved.
        const codeLine = args.paper ? courseCodeCheck(courseTree.course_name, paperDetails[3]) : null;
        // The server owns the tags: whatever the AI wrote in tags_jsonb is replaced. syllabus_point is kept
        // for the review, and neither it nor reference is sent to Rigorup, which refuses unknown fields.
        const tagsFor = copied ? () => paperDetails : generatedTagger(courseTree, rows, paperDetails);
        // module_id and micro_module_id must agree with the sub-module's place in the course.
        const map = courseMap(courseTree);
        const mapping = rows.flatMap((row, i) => mappingProblems(map, row, keyOf(row, i)));
        if (mapping.length)
            throw new UserFacingError(`Nothing saved. Fix these module ids first:\n${mapping.slice(0, 40).map((p) => `- ${p}`).join("\n")}`);
        for (const group of groups) {
            group.points = group.rows.map((row) => (copied ? null : String(row.syllabus_point).trim()));
            group.rows = group.rows.map(({ syllabus_point: _, reference: __, ...row }) => ({ ...row, tags_jsonb: [...tagsFor(row)] }));
        }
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
                    upload_id: randomUUID(),
                    status: "draft",
                    questions: group.rows,
                    passages: group.passages,
                });
            }
            catch (error) {
                // Nothing saved yet: report the error as is. Otherwise say what was saved and what was not.
                if (!(error instanceof UserFacingError) || !results.some((r) => r.outcome.ok))
                    throw error;
                stopped = `not sent: ${error.message}`;
                results.push({ group, outcome: { ok: false, problems: [], message: stopped, stopped: true } });
                continue;
            }
            results.push({ group, outcome });
        }
        const report = importReport(results, rows.length);
        const reviewed = results.flatMap(({ group, outcome }) => outcome.ok
            ? outcome.saved.flatMap((s, i) => {
                const at = s.index ?? i;
                const row = group.rows[at];
                return row && reviewable(row) ? [{ id: s.id, point: group.points[at] ?? null }] : [];
            })
            : []);
        const review = await reviewLine(ctx, { courseId, courseName: courseTree.course_name, source: args.source, ids: reviewed.map((r) => r.id), points: reviewed.map((r) => r.point) });
        const savedRows = results.flatMap(({ group, outcome }) => outcome.ok
            ? outcome.saved.map((s, i) => ({ id: s.id, question: group.rows[s.index ?? i] ?? {} }))
            : []);
        const set = await setLine(ctx, { courseId, source: args.source, paper: args.paper ? paperDetails : null, saved: savedRows, reviewCode: review.code });
        const out = [report.text, ...(copied ? [] : [distributionLine(rows)]), ...(codeLine ? [codeLine] : []), ...(review.text ? [review.text] : []), ...(set ? [set] : []), ...(report.failed ? [] : [nextStep(ctx.config.env)])];
        return out.join("\n\n");
    }));
    server.registerTool("save_question_trees", {
        title: "Save questions with parts as drafts",
        description: `Saves exam questions with parts ((a), (b)(i)…), mark schemes, pictures and drawing parts to the course as drafts. Up to ${MAX_TREES} questions per call; each question is saved on its own, so one refusal does not stop the others. Every call creates new drafts: after a partial save, send only the refused questions. The server tags every question with the paper's details (and "openendedquestion" for an open-ended paper); parts get no tags.`,
        inputSchema: {
            course,
            paper: paperSchema,
            questions: z
                .array(z.object({
                tree: treeNode.describe("The question: root node with type, title, content and parts (see the question rules)."),
                passage: z.object({ content: z.string().min(1) }).optional().describe("A shared source text or extract the question uses."),
            }))
                .min(1)
                .max(MAX_TREES),
        },
        annotations: { destructiveHint: false, openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        const name = (tree, i) => typeof tree.title === "string" && tree.title.trim() ? tree.title.trim().slice(0, 80) : `question ${i + 1}`;
        const tags = paperTags(args.paper);
        const before = [];
        args.questions.forEach(({ tree }, i) => {
            const missing = ["type", "title"].filter((k) => typeof tree[k] !== "string" || !tree[k].trim());
            if (missing.length)
                before.push(`- ${name(tree, i)}: the question needs ${missing.join(" and ")}`);
            before.push(...pictureProblems(tree, ctx.config.supabaseUrl, name(tree, i)).map((p) => `- ${p}`));
            before.push(...treeMathsProblems(tree, name(tree, i)).map((p) => `- ${p}`));
        });
        if (before.length)
            throw new UserFacingError(`Nothing saved. Fix these first:\n${before.slice(0, 60).join("\n")}`);
        const org = await signedInOrg(ctx);
        const courseId = await resolveCourse(ctx, args.course);
        const courseTree = await ctx.api.getCourseTree(courseId);
        const courseName = courseTree.course_name;
        // A past paper must be for the course's own syllabus code: refused before anything is saved.
        const codeLine = courseCodeCheck(courseName, tags[3]);
        const map = courseMap(courseTree);
        const mapping = args.questions.flatMap(({ tree }, i) => treeMappingProblems(map, tree, name(tree, i)));
        if (mapping.length)
            throw new UserFacingError(`Nothing saved. Fix these module ids first:\n${mapping.slice(0, 40).map((p) => `- ${p}`).join("\n")}`);
        const saved = [];
        const refused = [];
        const warnings = [];
        const reviewIds = [];
        const savedTrees = [];
        for (const [i, item] of args.questions.entries()) {
            const label = name(item.tree, i);
            try {
                const outcome = await ctx.api.saveTree({
                    organization_id: org,
                    course_id: courseId,
                    status: "draft",
                    tree: withTreeTags(freshTree(item.tree), tags),
                    ...(item.passage ? { passage: { content: item.passage.content } } : {}),
                });
                if (outcome.ok) {
                    saved.push(`- ${label}${outcome.id ? ` [${outcome.id}]` : ""}`);
                    if (outcome.id && reviewable(item.tree))
                        reviewIds.push(outcome.id);
                    if (outcome.id)
                        savedTrees.push({ id: outcome.id, question: item.tree });
                    warnings.push(...outcome.warnings.map((w) => `- ${label}: ${w}`));
                }
                else {
                    refused.push(`- ${label}: ${outcome.message}`, ...outcome.problems.map((p) => `  - ${p.path ?? "question"}: ${p.error}`));
                }
            }
            catch (error) {
                if (!(error instanceof UserFacingError))
                    throw error;
                if (!saved.length && !refused.length)
                    throw error;
                const rest = args.questions.slice(i).map((q, j) => name(q.tree, i + j));
                refused.push(`- Stopped: ${error.message}`, `  Not sent: ${rest.join("; ")}`);
                break;
            }
        }
        const out = [`Saved ${saved.length} of ${args.questions.length} questions as drafts.`, ...saved, "", codeLine];
        if (warnings.length)
            out.push("", "Warnings:", ...warnings.slice(0, 40));
        if (refused.length)
            out.push("", "Not saved (fix these and send only them again):", ...refused.slice(0, 120));
        const review = await reviewLine(ctx, { courseId, courseName, source: "pdf_mapping", ids: reviewIds, points: reviewIds.map(() => null) });
        if (review.text)
            out.push("", review.text);
        const set = await setLine(ctx, { courseId, source: "pdf_mapping", paper: tags, saved: savedTrees, reviewCode: review.code });
        if (set)
            out.push("", set);
        if (!refused.length)
            out.push("", nextStep(ctx.config.env));
        return out.join("\n");
    }));
    server.registerTool("review_questions", {
        title: "Review saved multiple-choice questions",
        description: `Shows the multiple-choice questions saved under a review_code as Rigorup stores them, with their pictures, but without answer keys or explanations and with the options in a new order under new letters (P, Q, R, S). Solve each one again from only what is shown, then send your answers with check_review_answers. Up to ${REVIEW_PAGE} questions per call; use from for the next ones.`,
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
        await signedInOrg(ctx);
        const last = Math.min(total, args.from + REVIEW_PAGE - 1);
        const blocks = [];
        const images = [];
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
                    pictureLines.push(`Picture: it could not be opened (${error instanceof UserFacingError ? error.message : "it is not a readable picture"}). Answer "unclear" and say so in note.`);
                }
            }
            blocks.push(reviewSheet(tree, n, pictureLines, review.points?.[n - 1] ?? null));
        }
        const text = [
            `Review ${review.code}: questions ${args.from}–${last} of ${total}. Answer keys and explanations are hidden, and the options are in a new order under new letters.`,
            `Course: ${review.course_name?.trim() || "(not recorded: use the course named in this chat)"}.`,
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
        description: "Compares your answers to the questions review_questions showed with their saved answer keys, and records your syllabus verdict for each. Lists every question where your answer differs, you answered unclear, or you judged it out of syllabus, with its title, id and key, and says what is still to check.",
        inputSchema: {
            review_code: z.string().min(1).max(40).describe("The same review_code as in review_questions."),
            answers: z
                .array(z.object({
                number: z.number().int().min(1).describe("The review number, e.g. 3 for Review 3."),
                choice: z.string().min(1).max(40).describe('The letter you chose, e.g. "Q"; every correct letter for a multi-select question, e.g. "P, S"; or "unclear".'),
                syllabus: z.enum(["in", "out"]).describe('"in": a student of this course can answer it with only its official syllabus content. "out": it needs something beyond the syllabus (another board, a higher level or another tier, a term or method the syllabus does not list); say what in note.'),
                note: z.string().max(1000).optional().describe("Why, when you disagree with the question, answer unclear, or judge it out of syllabus."),
            }))
                .min(1)
                .max(500),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        const review = await findReview(ctx.config.stateDir, args.review_code);
        const seen = new Set();
        for (const a of args.answers) {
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
        const flagged = [];
        for (const a of args.answers) {
            const tree = await ctx.api.getQuestion(review.ids[a.number - 1]);
            if (!tree || !reviewable(tree)) {
                flagged.push(`- Review ${a.number}: it could not be opened as a multiple-choice question, so it was not checked.`);
                continue;
            }
            const result = judge(tree, a);
            verdicts[a.number] = result.verdict;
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
        out.push("", await reviewSummary(ctx.config.stateDir, review, verdicts, syllabus));
        return out.join("\n");
    }));
    server.registerTool("create_tests", {
        title: "Make the tests of saved questions",
        description: "Makes and publishes the tests of questions saved in this chat, by the academic team's rules, from the question set codes the save tools gave. " +
            "Topic PDF questions: the four Focused tests of each of their sub-modules, picked from the course's whole question bank like the Teacher dashboard's Create New Test (MCQ, 100% on the sub-module): " +
            "Easy (10 easy, 5 min), Medium (10 medium, 10 min), Hard (10 hard, 20 min), Mixed (4 easy, 6 medium, 10 hard, 35 min), named \"Easy - <sub-module> - Sub Module\"; a test the bank cannot fill exactly is not made, and one whose name exists is skipped. " +
            "New MCQs from a past paper: one Comprehensive test of all of them, 60 minutes, \"Practice Paper N (Px)\". " +
            "A copied past paper: one Comprehensive test of all its questions in the order saved, 60 minutes, named \"<month> <year> <paper number> <code>\". " +
            "Call it once the review is finished. Focused tests need a review with nothing flagged; a comprehensive test with a flag left, or with an AI-drafted mark scheme, is saved as a draft for a person to publish.",
        inputSchema: {
            course,
            set_codes: z
                .array(z.string().regex(/^qs-[0-9a-f]{6}$/i))
                .min(1)
                .max(30)
                .describe("The question set codes of this job's saves (one per save call), in the order saved."),
        },
        annotations: { destructiveHint: false, openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        await signedInOrg(ctx);
        const { profile } = await ctx.session.status();
        const courseId = await resolveCourse(ctx, args.course);
        const codes = [...new Set(args.set_codes.map((c) => c.trim().toLowerCase()))];
        const sets = await findSets(ctx.config.stateDir, codes);
        if (sets.some((s) => s.course_id !== courseId))
            throw new UserFacingError("Nothing made. These question sets were saved to another course: send the course they were saved to.");
        const kind = sets[0].kind;
        if (sets.some((s) => s.kind !== kind))
            throw new UserFacingError("Nothing made. The question sets are not of the same kind (topic PDF, past paper on its own, copied past paper): make each job's tests from its own sets.");
        if (kind !== "topic" && sets.some((s) => JSON.stringify(s.paper) !== JSON.stringify(sets[0].paper)))
            throw new UserFacingError("Nothing made. The question sets are not from the same paper: make each paper's test from its own sets.");
        if (kind !== "topic" && !(Array.isArray(sets[0].paper) && sets[0].paper.length >= 4 && sets[0].paper.every((d) => String(d ?? "").trim())))
            throw new UserFacingError("Nothing made. These question sets have no paper details (month, year, paper number, code) to name the test by: make it on the Teacher dashboard.");
        const unreviewed = kind === "past_paper" ? [] : sets.filter((s) => !s.review_code).map((s) => s.code);
        if (kind === "topic" && unreviewed.length)
            throw new UserFacingError(`Nothing made. The questions of ${unreviewed.join(", ")} were not reviewed, so their focused tests are left to the Teacher dashboard.`);
        const before = sets.flatMap((s) => s.tests ?? []);
        if (kind !== "topic" && before.length)
            throw new UserFacingError(`Nothing made. Tests were already made from these question sets: ${before.map((t) => t.name).join("; ")}. A set makes its test once.`);
        // The review must be finished: every question answered.
        const unanswered = [];
        const flagged = [];
        for (const set of sets) {
            if (!set.review_code)
                continue;
            const state = reviewState(await findReview(ctx.config.stateDir, set.review_code));
            if (state.missing.length)
                unanswered.push(`${set.review_code} (Review ${state.missing.join(", ")})`);
            flagged.push(...state.flagged.map((n) => `Review ${n} of ${set.review_code}`));
        }
        if (unanswered.length)
            throw new UserFacingError(`Nothing made. Finish the review first: no answer yet for ${unanswered.join("; ")}. Then call create_tests again.`);
        if (kind === "topic" && flagged.length)
            throw new UserFacingError(`Nothing made. The review flagged ${flagged.join(", ")}. Focused tests pick from the whole bank, so fix those questions (fix_question), review them again, then call create_tests again.`);
        const [course, existing] = await Promise.all([ctx.api.getCourseForTests(courseId), ctx.api.listTests(courseId)]);
        const norm = (name) => String(name ?? "").trim().toLowerCase();
        const taken = new Set(existing.filter((t) => t.status !== "archived").map((t) => norm(t.description)));
        const now = new Date().toISOString();
        const lines = [];
        const made = [];
        /** The questions' whole trees in the given order, or why a test cannot be made from them. */
        const loadTrees = async (ids) => {
            const [trees, rows] = await Promise.all([ctx.api.getTrees(ids), ctx.api.getQuestionRows(ids)]);
            const byId = new Map(trees.map((t) => [t.id, t]));
            const rowById = new Map(rows.map((r) => [r.id, r]));
            const lost = ids.filter((id) => !byId.has(id) || rowById.get(id)?.course_id !== courseId);
            if (lost.length)
                return { problem: `${lost.length} of its questions ${lost.length === 1 ? "was" : "were"} not found in this course` };
            const passages = ids.filter((id) => rowById.get(id)?.paragraph_id);
            if (passages.length)
                return { problem: `it has ${passages.length} question${passages.length === 1 ? "" : "s"} with a reading passage, which the Teacher dashboard groups itself: make this test on the Teacher dashboard` };
            const topicless = ids.filter((id) => !topicNode(byId.get(id)));
            if (topicless.length)
                return { problem: `${topicless.length} of its questions ${topicless.length === 1 ? "has" : "have"} no module or sub-module` };
            return { trees: ids.map((id) => byId.get(id)) };
        };
        /** Saves a test as a draft, then publishes it unless there is a reason to leave it for a person. */
        const make = async ({ name, type, minutes, trees, draftReasons }) => {
            const testData = buildTestData(trees, courseId);
            const { id } = await ctx.api.insertTest(testRow({ course, courseId, name, type, minutes, testData, profile, now }));
            made.push({ id, name });
            taken.add(norm(name));
            const what = `${name} (${trees.length} question${trees.length === 1 ? "" : "s"}, ${minutes} minutes)`;
            if (draftReasons.length) {
                lines.push(`- Draft (not published): ${what}. Why: ${draftReasons.join(" ")} A person checks it and publishes it on the Teacher dashboard.`);
                return;
            }
            try {
                await ctx.api.publishTest(id, courseId);
                lines.push(`- Published: ${what}`);
            }
            catch (error) {
                if (!(error instanceof UserFacingError) || error instanceof SignedOutError)
                    throw error;
                lines.push(`- Draft (not published): ${what}. Why: ${error.message}`);
            }
        };
        try {
            if (kind === "topic") {
                const tree = await ctx.api.getCourseTree(courseId);
                const titles = new Map(tree.modules.flatMap((m) => m.sub_modules.map((s) => [s.id, s.title?.trim() || null])));
                for (const sub of [...new Set(sets.flatMap((s) => s.sub_modules ?? []))]) {
                    const title = titles.get(sub);
                    if (!title) {
                        lines.push(`- Not made: the focused tests of sub-module ${sub}: it is not in the course, or has no title.`);
                        continue;
                    }
                    for (const spec of FOCUSED_TESTS) {
                        const name = focusedName(spec.level, title);
                        if (taken.has(norm(name))) {
                            lines.push(`- Skipped: ${name} already exists in the course.`);
                            continue;
                        }
                        try {
                            const picked = await ctx.api.pickQuestions({
                                course_id: courseId,
                                weightage_mode: "manual",
                                modules: [{ id: sub, weightage: 100 }],
                                question_count: spec.easy + spec.medium + spec.hard,
                                difficulty_distribution: { EASY: spec.easy, MEDIUM: spec.medium, HARD: spec.hard },
                                question_types: ["MCQ"],
                            });
                            const problem = pickProblem(spec, picked, sub);
                            if (problem) {
                                lines.push(`- Not made: ${name}: ${problem}.`);
                                continue;
                            }
                            const loaded = await loadTrees(picked.questions.map((q) => q.id));
                            if (loaded.problem) {
                                lines.push(`- Not made: ${name}: ${loaded.problem}.`);
                                continue;
                            }
                            await make({ name, type: "focused", minutes: spec.minutes, trees: loaded.trees, draftReasons: [] });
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
                const name = kind === "practice"
                    ? practiceName(nextPracticeNumber(existing.map((t) => t.description)), sets[0].paper?.[2])
                    : pastPaperName(sets[0].paper);
                if (taken.has(norm(name)))
                    throw new UserFacingError(`Nothing made. The test "${name}" already exists in this course: a paper's test is made once. If it is wrong, a person fixes it on the Teacher dashboard.`);
                const loaded = await loadTrees([...new Set(sets.flatMap((s) => s.ids))]);
                if (loaded.problem)
                    throw new UserFacingError(`Nothing made: ${loaded.problem}.`);
                const reasons = [];
                if (flagged.length)
                    reasons.push(`the review flagged ${flagged.join(", ")}.`);
                if (unreviewed.length)
                    reasons.push(`the questions of ${unreviewed.join(", ")} were not reviewed.`);
                const drafted = sets.flatMap((s) => s.ai_drafted ?? []);
                if (drafted.length)
                    reasons.push(`${drafted.length} question${drafted.length === 1 ? " has" : "s have"} an AI-drafted mark scheme to check.`);
                await make({ name, type: "comprehensive", minutes: COMPREHENSIVE_MINUTES, trees: loaded.trees, draftReasons: reasons });
            }
        }
        finally {
            if (made.length)
                await addTests(ctx.config.stateDir, codes, made).catch(() => { });
        }
        const heading = { topic: "Focused tests", practice: "Comprehensive test (new MCQs from a past paper)", past_paper: "Comprehensive test (copied past paper)" }[kind];
        const out = [`${heading}: ${made.length} made.`, ...lines];
        if (made.length)
            out.push("", "Published tests are live: teachers can assign them now. A draft waits on the course's Tests tab for a person to check and publish it.");
        return out.join("\n");
    }));
    server.registerPrompt("create_questions", {
        title: "Create questions from a resource PDF or a past paper",
        description: "Write new multiple-choice questions from a resource PDF (e.g. a Save My Exams module) or from a past paper given without its mark scheme (50 new ones spread over its topics, tagged with its sub-modules and the paper's details), with at least 60% mirroring a reference question, and save them as drafts.",
        argsSchema: {
            course: z.string().optional().describe("Course name, link or id (or say it in chat)"),
            pdf: z.string().optional().describe("Full path of the resource PDF (revision notes) or past paper (or attach it in chat)"),
            exam_questions: z.string().optional().describe("Full path of the exam questions PDF for the topic: the reference questions at least 60% of the new questions mirror"),
            textbook: z.string().optional().describe("Full path of a textbook (optional extra reference; its end-of-chapter exercises count as reference questions)"),
            sub_module: z.string().optional().describe("Sub-module name (leave empty to take it from the PDF; for a past paper, each question gets the one it tests)"),
            syllabus: z.string().optional().describe("Full path of the course's official syllabus PDF (optional; every question is then checked against it)"),
            count: z.string().optional().describe("How many questions (default 50)"),
            notes: z.string().optional().describe("Anything else for the AI"),
        },
    }, (args) => ({ messages: [{ role: "user", content: { type: "text", text: createQuestionsPrompt(args) } }] }));
    server.registerPrompt("import_exam_questions", {
        title: "Import a past paper",
        description: "Copy a past paper's questions exactly, with its mark scheme, into the course as drafts, with parts, pictures and marks. Given only the paper, it writes 50 new multiple-choice questions from it instead.",
        argsSchema: {
            course: z.string().optional().describe("Course name, link or id (or say it in chat)"),
            paper: z.string().optional().describe("Full path of the question paper PDF (or attach it in chat)"),
            mark_scheme: z.string().optional().describe("Full path of the mark scheme PDF. Without one, 50 new multiple-choice questions are written from the paper instead of copying it"),
            syllabus: z.string().optional().describe("Full path of the course's official syllabus PDF (optional; every question is then checked against it)"),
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
    return server;
}
//# sourceMappingURL=server.js.map