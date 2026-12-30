import { z } from "zod";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { UserFacingError } from "../errors.js";
import { cropPdf } from "../pdf/reader.js";
import { findJob, noteComparison, saveJob } from "../questions/jobs.js";
import { findSource } from "../questions/sources.js";
import { pixelEvidence } from "../pdf/figures.js";
import { pictureBytes } from "./approval.js";
import { pngImage } from "./workflow.js";
import { ask } from "../approval/queue.js";
import { ASK_NEXT } from "../approval/tools.js";
import { ALWAYS_CHECKED, UNSETTLED, CATEGORIES, COMPARISON_CHECKS, allowedMethods, enforced, figureCrop, figuresOf, gapText, inventoryGaps, isExact, jobScan, keepCrop, looksPhotographic, mappedFigures, questionsOf, recordExclusion, recordFigure, requireFigure, required, reviewKey, sourcePdf } from "./figures.js";

const jobCode = z.string().regex(/^jb-[0-9a-f]{6}$/i).describe("The job_code start_job gave.");
const box = z.object({ left: z.number().min(0).max(1), top: z.number().min(0).max(1), right: z.number().min(0).max(1), bottom: z.number().min(0).max(1) });
const SHEET = 12;
const reply = (text, data, images = []) => ({ text: `${text}\n${JSON.stringify(data)}`, structuredContent: data, images: images.map((png) => ({ data: png, mimeType: "image/png" })) });
/** The job, held to the figure rules, with its source PDF scanned. */
export async function figureJob(ctx, code, options) {
    const job = await findJob(ctx.config.stateDir, code);
    if (!sourcePdf(job)) throw new UserFacingError("This job has no source PDF with figures to record (diagnostic tests are text only).");
    if (!enforced(job)) throw new UserFacingError(`Job ${job.code} was started with an earlier release and goes on under its rules. Its source figures were never recorded, so its pictures are reported as not verified.`);
    const source = await findSource(ctx.config.stateDir, sourcePdf(job));
    if (!source) throw new UserFacingError("The source PDF was not read on this computer, or changed since. Read every page with read_pdf first.");
    if (job.textbook && !job.textbook.sections.length) throw new UserFacingError("Record the textbook's sections first (search_textbook, record_textbook_sections): only the figures of its examples and exercises are recorded.");
    await jobScan(ctx.config.stateDir, job, source.page_count, options);
    return job;
}
async function contactSheet(items) {
    const cols = 3, w = 330, h = 270, canvas = createCanvas(cols * w, Math.ceil(items.length / cols) * h), g = canvas.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, canvas.width, canvas.height);
    for (const [i, item] of items.entries()) {
        const x = (i % cols) * w, y = Math.floor(i / cols) * h, im = await loadImage(item.preview), s = Math.min((w - 16) / im.width, (h - 34) / im.height, 1);
        g.drawImage(im, x + 8, y + 26, im.width * s, im.height * s);
        g.fillStyle = "#c00000"; g.font = "bold 16px sans-serif"; g.fillText(item.id, x + 8, y + 18);
        g.strokeStyle = "#ccc"; g.strokeRect(x + 1, y + 1, w - 2, h - 2);
    }
    return canvas.encode("png");
}
const summary = (job) => {
    const gaps = inventoryGaps(job), figures = figuresOf(job);
    return { job_code: job.code, inventory_status: gaps.length ? "INCOMPLETE" : figures.some((f) => f.status === "NEEDS_REVIEW") ? "NEEDS_REVIEW" : "COMPLETE",
        figures: figures.length, needed: required(job).length, open: gaps.map(gapText).slice(0, 60),
        needs_review: figures.filter((f) => f.status === "NEEDS_REVIEW").map((f) => ({ id: f.id, page: f.page, question: f.question, why: f.conflicts })) };
};
export function registerFigureTools(server, runTool) {
    server.registerTool("scan_source_figures", {
        title: "Find the figures of the job's source PDF",
        description: "Finds the figures of the job's exam questions PDF or paper in the page itself and shows them numbered, up to 12 per call (send next_from for more). Record each one with record_source_figures.",
        inputSchema: { job_code: jobCode, from: z.number().int().min(0).default(0) }, annotations: { readOnlyHint: false, destructiveHint: false },
    }, (args) => runTool(async (ctx) => {
        const job = await figureJob(ctx, args.job_code, { retry: args.from === 0 });
        await saveJob(ctx.config.stateDir, job);
        const all = job.figure_scan.pages.flatMap((p) => p.regions.map((r) => ({ ...r, page: p.page })));
        const shown = [];
        for (const r of all.slice(args.from, args.from + SHEET)) {
            const crop = await cropPdf(sourcePdf(job), r.page, r.box);
            shown.push({ id: r.id, page: r.page, box: r.box, photographic_pixels: looksPhotographic(await pixelEvidence(crop.png)), preview: crop.preview });
        }
        const next = args.from + shown.length < all.length ? args.from + shown.length : null;
        const scans = job.figure_scan.pages.filter((p) => !p.has_text).map((p) => p.page);
        const data = { job_code: job.code, total: all.length, regions: shown.map(({ preview: _, ...r }) => r), next_from: next, pages_to_check_by_eye: scans, unreadable_pages: job.figure_scan.failed };
        return reply(`${all.length} possible figures found.${scans.length ? ` Pages ${scans.join(", ")} are scans: look at them with read_pdf and give each figure's page and box.` : ""} Look at each one below: a figure a question uses goes in figures, a logo, answer grid or worked solution in not_figures. Add any figure the scan missed.`, data, shown.length ? [await contactSheet(shown)] : []);
    }));
    server.registerTool("record_source_figures", {
        title: "Record the source figures",
        description: "Records what each source figure is and which question uses it, in one call or several. The server crops and measures each one: a photograph or micrograph recorded as a drawing, and any category you are unsure of (UNKNOWN), waits for a person. Record tables as TABLE. Never leave a figure out because it is hard to make.",
        inputSchema: {
            job_code: jobCode,
            figures: z.array(z.object({
                region: z.string().max(20).optional().describe('From scan_source_figures, e.g. "p3-1". Or send page and box.'),
                page: z.number().int().min(1).optional(), box: box.optional(),
                question: z.string().min(1).max(20).describe("The printed number of the question that uses it."),
                part: z.string().max(20).optional().describe('e.g. "b(ii)", when one part uses it.'),
                shared_with: z.array(z.string().max(20)).max(20).optional().describe("Other questions that use the same figure."),
                category: z.enum(CATEGORIES), confidence: z.enum(["high", "medium", "low"]).default("high"),
                description: z.string().min(10).max(1000).describe("What you see, as it looks: photograph, micrograph, drawing, graph…"),
                complexity: z.enum(["simple", "moderate", "detailed"]).optional(),
                required_features: z.array(z.string().min(1).max(200)).max(40).optional().describe("Structures the question needs."),
                labels: z.array(z.string().min(1).max(80)).max(60).optional().describe("Every printed label."),
                leader_lines: z.array(z.string().min(1).max(200)).max(60).optional().describe('What each leader line ends on, e.g. "A: nucleus".'),
                assessment_purpose: z.string().min(5).max(500).describe("What the student must do with it."),
                multi_panel: z.boolean().default(false).describe("true only when the box holds several panels of one figure of one question."),
                corrects_question: z.boolean().optional().describe("true: the question number recorded before was wrong."),
                essential: z.boolean().default(true).describe("false only when the question can be answered in full without it."),
                not_essential_reason: z.string().max(300).optional(),
            })).max(100).default([]),
            not_figures: z.array(z.object({
                region: z.string().max(20), reason: z.enum(["logo_or_watermark", "decoration", "answer_space", "text_or_formula_box", "worked_solution", "repeat_of_figure"]),
                repeat_of: z.string().max(20).optional().describe("The figure id it repeats."), note: z.string().max(300).optional(),
                ask_person: z.boolean().default(false).describe("true when the server refuses to leave the region out on your word: a person then decides on the approval page."),
            })).max(200).default([]),
            pages_without_figures: z.array(z.number().int().min(1)).max(400).default([]).describe("Scanned pages you looked at that have no figure."),
        },
        annotations: { destructiveHint: false },
    }, (args) => runTool(async (ctx) => {
        const job = await figureJob(ctx, args.job_code);
        const before = job.figures ?? { version: 1, items: [], excluded: [], pages_without_figures: [] };
        const made = [], crops = new Map();
        for (const entry of args.figures) {
            const { record, png } = await recordFigure(ctx, job, entry);
            const twin = made.find((f) => f.id === record.id);
            if (twin && twin.declared_category !== record.declared_category) throw new UserFacingError(`Figure ${record.id} is in this call twice, as ${twin.declared_category} and as ${record.declared_category}. Nothing was recorded.`);
            // One figure listed once for each question that uses it.
            if (twin) twin.shared_with = [...new Set([...questionsOf(twin), ...questionsOf(record)])].filter((q) => q !== twin.question);
            else { made.push(record); crops.set(record.id, png); }
        }
        // The same crop recorded again corrects the record; a person's decision about it stays when nothing changed.
        const items = [...before.items];
        for (const f of made) {
            const at = items.findIndex((o) => o.id === f.id);
            const old = items[at];
            const lost = old ? questionsOf(old).filter((q) => !questionsOf(f).includes(q)) : [];
            if (lost.length && !args.figures.some((e) => e.corrects_question))
                throw new UserFacingError(`Figure ${f.id} is recorded for question ${lost.join(", ")}. If both questions use it, send the other in shared_with. If the first number was wrong, send corrects_question true. Nothing was recorded.`);
            if (old && old.declared_category === f.declared_category && old.crop_sha256 === f.crop_sha256 && old.essential === f.essential)
                Object.assign(f, { category: old.category, status: old.status, review: old.review, waived: old.waived });
            else if (old && old.status === "NEEDS_REVIEW" && !old.review)
                Object.assign(f, { category: "UNKNOWN", status: "NEEDS_REVIEW", conflicts: [...new Set([...old.conflicts, ...f.conflicts, `recorded before as ${old.declared_category}, now as ${f.declared_category}`])] });
            else if (old?.review) throw new UserFacingError(`Figure ${f.id} was settled by ${old.review.reviewer}: it changes only with review_source_figure.`);
            if (at < 0) items.push(f); else items[at] = f;
        }
        job.figures = { ...before, items };
        const excluded = [...before.excluded], asked = [];
        for (const entry of args.not_figures) {
            const e = await recordExclusion(ctx, job, entry);
            if (e.asks) { asked.push(e); continue; }
            const at = excluded.findIndex((o) => o.region === e.region);
            if (at < 0) excluded.push(e); else excluded[at] = e;
        }
        job.figures = { ...job.figures, excluded, pages_without_figures: [...new Set([...before.pages_without_figures, ...args.pages_without_figures])].sort((a, b) => a - b) };
        if (job.kind === "new_mcqs" && !job.textbook)
            job.plan.images = Math.min(job.plan.count, Math.max(job.plan.images, new Set(required(job).filter((f) => !UNSETTLED.has(f.category)).map((f) => `${f.page}:${f.question}`)).size));
        for (const f of made) await keepCrop(ctx, job, f, crops.get(f.id));
        await saveJob(ctx.config.stateDir, job);
        for (const e of asked) await ask(ctx.config.stateDir, { id: `exclusion:${job.code}:${e.region}`, kind: "exclusion", job_code: job.code, snapshot: e });
        const data = { ...summary(job), waiting_for_a_person: asked.map((e) => e.region), recorded: made.map((f) => ({ id: f.id, page: f.page, question: f.question, category: f.category, status: f.status, allowed_methods: allowedMethods(f.category, { exact: isExact(job) }) })) };
        return reply(data.inventory_status === "COMPLETE" ? "Every detected figure is accounted for." : data.inventory_status === "NEEDS_REVIEW" ? "Some figures wait for a person: prepare each decision with review_source_figure, then call request_human_approval." : "The inventory is not complete yet.", data);
    }));
    server.registerTool("review_source_figure", {
        title: "Prepare a decision on a source figure",
        description: "Shows a source figure's crop, or puts a decision about it in the list a person decides (request_human_approval): its category, that it is not needed, or that the job goes on without it (waive; the job is then reported as partially completed). It decides nothing itself, except reopen.",
        inputSchema: { job_code: jobCode, figure_id: z.string().max(20), decision: z.enum(["show", "confirm_category", "not_needed", "waive", "reopen"]).default("show"),
            category: z.enum(CATEGORIES).optional(), note: z.string().max(500).optional().describe("Why, for the person who decides.") },
        annotations: { destructiveHint: false },
    }, (args) => runTool(async (ctx) => {
        const job = await figureJob(ctx, args.job_code), figure = requireFigure(job, args.figure_id);
        const crop = (await pngImage(await figureCrop(ctx, job, figure))).preview;
        if (args.decision === "show") return reply(`Source figure ${figure.id}.`, figure, [crop]);
        if (!args.note?.trim()) throw new UserFacingError("Send note: why this decision is proposed. Nothing was changed.");
        const note = args.note.trim(), category = args.category ?? figure.declared_category;
        if (args.decision === "reopen") {
            // Only makes the job stricter, so nobody has to sign for it.
            Object.assign(figure, { waived: null, review: null, essential: true, status: "NEEDS_REVIEW", conflicts: [`opened again: ${note}`] });
            await saveJob(ctx.config.stateDir, job);
            return reply(`${figure.id} is open again.`, summary(job));
        }
        if (args.decision === "confirm_category" && ["UNKNOWN", "OTHER"].includes(category)) throw new UserFacingError("Send the category to confirm.");
        const asks = { confirm_category: `Is this figure (page ${figure.page}, question ${figure.question}) a ${category.replaceAll("_", " ").toLowerCase()}?`,
            not_needed: `Can question ${figure.question} (page ${figure.page}) be answered in full without this figure?`,
            waive: `Finish the job without a picture for this figure (page ${figure.page}, question ${figure.question})? The job is then reported as partially completed.` }[args.decision];
        const item = await ask(ctx.config.stateDir, { id: `figure:${job.code}:${figure.id}`, kind: "figure", job_code: job.code,
            snapshot: { figure_id: figure.id, crop_sha256: figure.crop_sha256, decision: args.decision, category: args.decision === "confirm_category" ? category : null, asks, notes: note } });
        return reply(`Nothing is decided yet: a person decides this on the approval page. ${ASK_NEXT}`, { ...summary(job), status: "PENDING_HUMAN_APPROVAL", approval_id: item.id }, [crop]);
    }));
    server.registerTool("review_question_picture", {
        title: "Compare a question's picture with its source",
        description: "Compares a saved question's picture with the source figure it was made for. Call it without checks to see the source, the picture, the question, the options and the answer; look at both pictures, then call it with checks (pass, fail or not_applicable for each) and a note. The verdict holds for exactly this picture and this version of the question.",
        inputSchema: { job_code: jobCode, key: z.string().max(100).describe("The question's key in the job."), figure_id: z.string().max(20).optional(), image_sha256: z.string().max(64).optional().describe("Only to choose among several pictures of the question."),
            checks: z.object(Object.fromEntries(COMPARISON_CHECKS.map((c) => [c, z.enum(["pass", "fail", "not_applicable"])]))).optional(), note: z.string().max(1500).optional() },
        annotations: { destructiveHint: false, openWorldHint: true },
    }, (args) => runTool(async (ctx) => {
        const { questionVersion } = await import("../questions/review.js");
        const job = await figureJob(ctx, args.job_code), saved = job.saved[args.key];
        if (!saved) throw new UserFacingError(`${args.key} is not a saved question of job ${job.code}.`);
        const tree = await ctx.api.getQuestion(saved.id);
        if (!tree) throw new UserFacingError(`${args.key} could not be opened.`);
        const pairs = (await mappedFigures(ctx.config.stateDir, job, tree)).flatMap((m) => m.figures.map((figure) => ({ figure, facts: m.facts })));
        const wanted = pairs.filter((p) => (!args.figure_id || p.figure.id === args.figure_id) && (!args.image_sha256 || p.facts.sha256 === args.image_sha256));
        const done = (p) => { const r = job.picture_reviews?.[reviewKey(p.figure.id, args.key, p.facts.sha256)]; return r?.passed && r.question_version === questionVersion(tree); };
        // With checks: the picture shown last. Without: the first one still to be compared.
        const shown = (p) => job.picture_last_view === reviewKey(p.figure.id, args.key, p.facts.sha256);
        const pair = (args.checks ? wanted.find(shown) : null) ?? wanted.find((p) => !done(p)) ?? wanted[0];
        if (!pair) throw new UserFacingError(`${args.key} has no picture made for ${args.figure_id ?? "a source figure"}.`);
        const png = await pictureBytes(ctx.config.stateDir, pair.facts);
        if (!png) throw new UserFacingError("The uploaded picture's stored bytes are missing or changed, so it cannot be compared. Make the picture again.");
        const version = questionVersion(tree), id = reviewKey(pair.figure.id, args.key, pair.facts.sha256);
        const { figure } = pair;
        if (!args.checks) {
            await noteComparison(ctx.config.stateDir, job.code, { picture_last_view: id, picture_views: { [id]: { image_sha256: pair.facts.sha256, question_version: version } } });
            const data = { key: args.key, figure_id: figure.id, category: figure.category, method: pair.facts.method, image_sha256: pair.facts.sha256, assessment_purpose: figure.assessment_purpose,
                required_features: figure.required_features, labels: figure.labels, leader_lines: figure.leader_lines, question: { content: tree.content, answer_options: tree.answer_options, correct_answers: tree.correct_answers, parts: tree.parts },
                checks: COMPARISON_CHECKS, never_not_applicable: ALWAYS_CHECKED };
            return reply("First picture: the source. Second: the question's picture. Judge what is drawn, not what it was meant to show.", data, [(await pngImage(await figureCrop(ctx, job, figure))).preview, (await pngImage(png)).preview]);
        }
        const viewed = job.picture_views?.[id];
        if (viewed?.image_sha256 !== pair.facts.sha256 || viewed?.question_version !== version)
            throw new UserFacingError("Look at both pictures first: call review_question_picture without checks. The picture or the question is new or changed.");
        const skipped = ALWAYS_CHECKED.filter((c) => args.checks[c] === "not_applicable");
        if (skipped.length) throw new UserFacingError(`These checks always apply: ${skipped.join(", ")}.`);
        if ((args.note ?? "").trim().length < 20) throw new UserFacingError("Send a note saying what you compared, in at least 20 characters.");
        const failed = COMPARISON_CHECKS.filter((c) => args.checks[c] === "fail");
        await noteComparison(ctx.config.stateDir, job.code, { picture_reviews: { [id]: { figure_id: figure.id, key: args.key, image_sha256: pair.facts.sha256, question_version: version, checks: args.checks, passed: !failed.length, failed, note: args.note.trim(), at: new Date().toISOString() } } });
        return reply(failed.length ? `Recorded: the picture does not match its source (${failed.join(", ")}). Correct the picture or the question, then compare again.` : "Recorded: the picture matches its source.", { key: args.key, figure_id: figure.id, passed: !failed.length, failed });
    }));
}
