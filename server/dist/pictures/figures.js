import { figurePages } from "../questions/textbook.js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { itemsOf } from "../approval/queue.js";
import { UserFacingError } from "../errors.js";
import { cropPdf } from "../pdf/reader.js";
import { insideShare, overlap, pageFigures, pixelEvidence, withoutDecoration } from "../pdf/figures.js";
import { classifyReference, hashBytes, perceptualSimilarity, rasterEvidence } from "./workflow.js";
import { pageText } from "../questions/sources.js";
import { pictureBytes, pictureFacts, treePictures } from "./approval.js";
/**
 * The pictures of a job's source PDF, one record each, and what the job made of every one of them.
 *
 * The server finds the figures of the PDF itself (pdf/figures.js) and measures their pixels; the AI says what each one
 * is and which question uses it. A category decides how the picture may be made (METHODS). Whether a picture was made
 * the allowed way is read from the server's own receipt of the upload, never from what a save claims, so a photograph
 * cannot be answered with a drawing, dropped, or balanced by another graph.
 */
export const FIGURE_VERSION = 2;
export const CATEGORIES = ["PHOTO", "REALISTIC_OBJECT", "REALISTIC_APPARATUS", "BIOLOGICAL_SPECIMEN", "PHOTOMICROGRAPH",
    "ELECTRON_MICROGRAPH", "HISTOLOGY", "DETAILED_SCIENTIFIC_ILLUSTRATION", "SIMPLE_SCIENTIFIC_DIAGRAM", "ANATOMICAL_DIAGRAM",
    "CHEMICAL_STRUCTURE", "CHEMICAL_APPARATUS_DIAGRAM", "CIRCUIT_DIAGRAM", "MATHEMATICAL_DIAGRAM", "GEOMETRIC_DIAGRAM",
    "GRAPH", "CHART", "MAP", "TABLE", "MIXED_FIGURE", "OTHER", "UNKNOWN"];
const REALISTIC = new Set(CATEGORIES.slice(0, 7));
const DETAILED = new Set(["DETAILED_SCIENTIFIC_ILLUSTRATION", "ANATOMICAL_DIAGRAM"]);
export const UNSETTLED = new Set(["MIXED_FIGURE", "OTHER", "UNKNOWN"]);
const AUTHENTIC = "APPROVED_AUTHENTIC_IMAGE", REFERENCE = "REFERENCE_GUIDED_GENERATION", DRAW = "DRAW_PICTURE";
/** How a picture of this category may be made for a new question. */
export function allowedMethods(category, { exact = false, reviewed = false } = {}) {
    if (exact) return ["SOURCE_CROP"];
    if (category === "TABLE") return ["STRUCTURED_TABLE"];
    if (REALISTIC.has(category)) return [AUTHENTIC, REFERENCE];
    if (UNSETTLED.has(category)) return reviewed ? [AUTHENTIC, REFERENCE] : [];
    return [DRAW, REFERENCE, AUTHENTIC];
}
/** The older reference kinds the picture tools use, for a category. */
export function referenceKind(category) {
    if (["PHOTOMICROGRAPH", "ELECTRON_MICROGRAPH", "HISTOLOGY"].includes(category)) return "micrograph";
    return { PHOTO: "photograph", REALISTIC_OBJECT: "photograph", REALISTIC_APPARATUS: "laboratory_apparatus",
        BIOLOGICAL_SPECIMEN: "biological_specimen", CHEMICAL_STRUCTURE: "chemical_structure", CIRCUIT_DIAGRAM: "circuit_diagram",
        MATHEMATICAL_DIAGRAM: "mathematical_diagram", GEOMETRIC_DIAGRAM: "mathematical_diagram", GRAPH: "graph", CHART: "graph",
        MAP: "map", TABLE: "table", MIXED_FIGURE: "mixed", OTHER: "unknown", UNKNOWN: "unknown" }[category] ?? "scientific_diagram";
}
/** A refusal the calling model can act on: the code and the methods that are allowed. */
export class FigureError extends UserFacingError {
    name = "FigureError";
    constructor(message, data) {
        super(`${message}\n${JSON.stringify(data)}`);
        this.structuredContent = data;
    }
}
export const typeMismatch = (figure, requestedMethod, exact = false) => new FigureError(
    `Source figure ${figure.id} (page ${figure.page}, question ${figure.question}) is ${figure.category}: it cannot be made with ${requestedMethod}. ${figure.status === "NEEDS_REVIEW" ? "What it shows is not settled yet: a person confirms it with review_source_figure first." : "Do not draw it, skip it or choose another question instead: prepare a picture from the reference crop (prepare_picture_request, or import_picture_candidate) and have it approved."}`,
    { code: "IMAGE_TYPE_MISMATCH", figureId: figure.id, sourceType: figure.category, requestedMethod,
        allowedMethods: allowedMethods(figure.category, { exact, reviewed: Boolean(figure.review) }), recoverable: true });

const parts = (v) => /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v ?? ""))?.slice(1).map(Number) ?? [0, 0, 0];
/** Jobs started with 0.16.0 or later are held to these rules; an older job goes on as it was, and is reported so. */
export function enforced(job) {
    const [a, b] = parts(job?.started_version ?? job?.plugin_version);
    return a > 0 || b >= 16;
}
export const sourcePdf = (job) => job?.kind === "paper" ? job.paper_pdf : job?.kind === "new_mcqs" ? job.textbook?.pdf ?? job.exam_image_count?.pdf ?? null : null;
export const isExact = (job) => job?.kind === "paper" && job.mode === "exact";
export const TEXTURE_LIMIT = 0.1;
/** Fine irregular tones over a real share of what is drawn: a photograph, a micrograph or a richly shaded picture. */
export const SOFT_LIMIT = 0.3;
export const looksPhotographic = (e) => e.tones >= 12 && (e.textured / Math.max(0.001, e.textured + e.sharp) >= TEXTURE_LIMIT || (e.soft ?? 0) / Math.max(0.001, e.textured + e.sharp) >= SOFT_LIMIT);
const MAX_SCAN_PAGES = 400;
/** Every page of the PDF scanned once, in order, one page in memory at a time. The result is kept by file content. */
export async function scanPdf(stateDir, path, pageCount, only = null) {
    const sha = hashBytes(await readFile(path));
    const dir = join(stateDir, "figure-scans"), file = join(dir, `${sha}${only ? `-${hashBytes(Buffer.from(only.join())).slice(0, 12)}` : ""}.json`);
    const kept = await readFile(file, "utf8").then(JSON.parse).catch(() => null);
    if (kept?.version === FIGURE_VERSION && kept.page_count === pageCount) return kept;
    const pages = [], failed = [];
    for (const [i, n] of (only ?? Array.from({ length: pageCount }, (_, k) => k + 1)).entries()) {
        if (i >= MAX_SCAN_PAGES) { failed.push(n); continue; }
        try { pages.push(await pageFigures(path, n)); }
        catch { failed.push(n); }
    }
    const kept_pages = withoutDecoration(pages);
    // A photograph is never taken for decoration, even one printed again on most pages.
    for (const p of kept_pages)
        for (const box of p.decoration)
            if (looksPhotographic(await pixelEvidence((await cropPdf(path, p.page, box)).png))) p.regions.push(box);
    const plain = ({ print: _, ...box }) => box;
    const scan = { version: FIGURE_VERSION, pdf_sha256: sha, page_count: pageCount, failed, ...(only ? { only } : {}),
        pages: kept_pages.map((p) => ({ page: p.page, has_text: p.has_text, decoration: p.decoration.filter((b) => !p.regions.includes(b)).map(plain),
            regions: p.has_text ? p.regions.map((box, i) => ({ id: `p${p.page}-${i + 1}`, box: plain(box) })) : [] })) };
    await mkdir(dir, { recursive: true, mode: 0o700 });
    // A page that failed may be read next time, so such a scan is not kept for other jobs.
    if (!failed.some((n) => n <= MAX_SCAN_PAGES)) await writeFile(file, JSON.stringify(scan), { mode: 0o600 });
    return scan;
}
/** The job's scan, made now when it has none. */
export async function jobScan(stateDir, job, pageCount, { retry = false } = {}) {
    const old = job.figure_scan;
    // A textbook is scanned only where the job takes questions from: its recorded examples and exercises.
    const only = figurePages(job), sameFile = old && hashBytes(await readFile(sourcePdf(job))) === old.pdf_sha256;
    const same = sameFile && String(old.only ?? "") === String(only ?? "");
    if (same && !(retry && old.failed.some((n) => n <= MAX_SCAN_PAGES))) return old;
    const scan = await scanPdf(stateDir, sourcePdf(job), pageCount, only);
    if (old && !sameFile) {
        // Another file under the same name: what was recorded and counted was about the old one.
        job.replaced_figures = [...(job.replaced_figures ?? []), { pdf_sha256: old.pdf_sha256, at: new Date().toISOString(), figures: job.figures ?? null }];
        delete job.figures;
        if (job.exam_image_count) { job.exam_image_count = { ...job.exam_image_count, needs_review: true }; delete job.exam_image_count.counted; }
    }
    job.figure_scan = scan;
    return scan;
}
/** People's decisions in a job file count only while their signature and what they were given for hold. */
export async function dropUnsigned(stateDir, job) {
    const { requireKey, verified } = await import("../approval/signing.js");
    if (figuresOf(job).some((f) => f.review?.human || f.waived?.human) || job.figures?.excluded?.some((e) => e.human)) await requireKey(stateDir);
    // What does not count is still kept on record: a replaced key must not wipe what a person decided.
    const setAside = (entry) => { if (entry.human) job.set_aside_decisions = [...(job.set_aside_decisions ?? []), entry]; };
    for (const f of figuresOf(job)) {
        for (const [field, decisions] of [["review", ["confirm_category", "not_needed"]], ["waived", ["waive"]]]) {
            const made = f[field];
            if (!made) continue;
            const p = await verified(stateDir, made.human, "figure"), s = p?.snapshot;
            const holds = p?.decision === "approve" && p.job_code === job.code && s.figure_id === f.id && s.crop_sha256 === f.crop_sha256 && decisions.includes(s.decision)
                && (s.decision !== "confirm_category" || s.category === f.category) && (s.decision !== "not_needed" || f.essential === false);
            if (holds) continue;
            setAside(made);
            f[field] = null;
            if (field === "review") Object.assign(f, { essential: true, status: "NEEDS_REVIEW", conflicts: ["the recorded decision has no valid signature of a person"] });
        }
    }
    if (job.figures?.excluded?.some((e) => e.reviewer)) {
        const keep = [];
        for (const e of job.figures.excluded) {
            const p = e.reviewer ? await verified(stateDir, e.human, "exclusion") : null;
            if (!e.reviewer || (p?.decision === "approve" && p.job_code === job.code && p.snapshot.region === e.region)) keep.push(e);
            else setAside(e);
        }
        job.figures.excluded = keep;
    }
    return job;
}
export const figuresOf = (job) => job?.figures?.items ?? [];
const excludedOf = (job) => job?.figures?.excluded ?? [];
export const findFigure = (job, id) => figuresOf(job).find((f) => f.id === String(id ?? "").trim().toLowerCase()) ?? null;
export function requireFigure(job, id) {
    const figure = findFigure(job, id);
    if (!figure)
        throw new FigureError(`${id} is not a recorded source figure of job ${job.code}.`, { code: "UNKNOWN_SOURCE_FIGURE", figureId: String(id), known: figuresOf(job).map((f) => f.id).slice(0, 60), recoverable: true });
    return figure;
}
/** The recorded figures a crop box shows. */
export const figuresAt = (job, page, box) => figuresOf(job).filter((f) => f.page === page && (insideShare(f.box, box) >= 0.5 || insideShare(box, f.box) >= 0.5));
const accounts = (box, entries) => entries.reduce((sum, e) => sum + (overlap(box, e.box)), 0) / ((box.right - box.left) * (box.bottom - box.top)) >= 0.8;
/** What of the source PDF is not accounted for yet. Empty means the inventory is complete as far as code can see. */
export function inventoryGaps(job) {
    const scan = job.figure_scan;
    if (!scan) return [{ kind: "not_scanned" }];
    const entries = [...figuresOf(job), ...excludedOf(job)];
    const seenByEye = new Set(job.figures?.pages_without_figures ?? []);
    const out = scan.failed.filter((page) => !seenByEye.has(page) && !entries.some((e) => e.page === page)).map((page) => ({ kind: "unreadable_page", page }));
    for (const p of scan.pages) {
        const own = entries.filter((e) => e.page === p.page);
        if (!p.has_text && !own.length && !seenByEye.has(p.page)) out.push({ kind: "scanned_page", page: p.page });
        for (const r of p.regions) if (!accounts(r.box, own)) out.push({ kind: "region", page: p.page, region: r.id, box: r.box });
    }
    // The person's or model's own count of picture questions must agree with the recorded figures.
    const counted = job.exam_image_count?.counted ?? [];
    for (const c of counted) {
        const next = Math.min(Infinity, ...counted.filter((o) => o.question === c.question && o.page > c.page).map((o) => o.page));
        if (!required(job, { tables: true }).some((f) => questionsOf(f).includes(String(c.question)) && f.page >= c.page && f.page < next))
            out.push({ kind: "counted_question", page: c.page, question: String(c.question) });
    }
    return out;
}
export const gapText = (g) => ({ not_scanned: "the source PDF was not scanned for figures", unreadable_page: `page ${g.page} could not be scanned: look at it, then list its figures or put it in pages_without_figures`,
    scanned_page: `page ${g.page} is a scan without text: list its figures, or put it in pages_without_figures after looking at it`,
    region: `page ${g.page}: region ${g.region} is not recorded as a figure or explained`,
    counted_question: `question ${g.question} (page ${g.page}) was counted as a picture question, but no needed figure is recorded for it` })[g.kind];
export const questionsOf = (f) => [f.question, ...(f.shared_with ?? [])].map(String);
/** The figures the job must make a picture for. Tables are made as tables and have their own count in the plan. */
export function required(job, { tables = false, all = false } = {}) {
    // A chapter has more figures than a job has questions: there a figure is owed once a saved question mirrors its question.
    const mirrored = !job?.textbook || all ? null : Object.values(job.saved ?? {}).map((q) => q.reference).filter(Boolean);
    const owed = (f) => !mirrored || mirrored.some((r) => belongs(job, f, r));
    // Said not to be needed, but no person has confirmed it yet: still owed.
    return figuresOf(job).filter((f) => owed(f) && (f.essential || f.status === "NEEDS_REVIEW") && (tables || f.category !== "TABLE"));
}
/** A textbook has "Example 3" beside question 3, and 2.1 beside 2.4: there the kind and the whole number are the name. */
const textbookKey = (value) => {
    const m = /^\W*(worked\s+example|example|question|q|problem)?\s*\.?\s*(\d{1,3}(?:\.\d{1,3})*)/i.exec(String(value ?? ""));
    return m ? `${/example/i.test(m[1] ?? "") ? "example " : ""}${m[2].split(".").map((n) => n.replace(/^0+(?=\d)/, "")).join(".")}` : String(value ?? "").trim().toLowerCase();
};
const keyIn = (job, value) => (job?.textbook ? textbookKey(value) : questionKey(value));
/** Whether a textbook figure belongs to the question a reference names. "3" for a figure of example 3, on its page, is meant for it. */
const belongs = (job, f, ref) => {
    const own = textbookKey(ref.question), names = questionsOf(f).map(textbookKey);
    // Each exercise counts from 1 again: a figure of question 1 there is not one of question 1 in the exercise on the next page.
    const parts = (job.textbook?.sections ?? []).filter((s) => s.kind !== "chapter" && s.from_page <= ref.page && ref.page <= s.to_page);
    const near = f.page === ref.page || (parts.length ? parts.some((s) => s.from_page <= f.page && f.page <= s.to_page) : Math.abs(f.page - ref.page) <= 3);
    return near && (names.includes(own) || (f.page === ref.page && own.startsWith("example ") && names.includes(own.slice(8))));
};
const questionKey = (value) => String(value ?? "").trim().replace(/^q(uestion)?\s*/i, "").replace(/^0+(?=\d)/, "").match(/^\d+/)?.[0] ?? String(value ?? "").trim().toLowerCase();
export const partKey = (value) => String(value ?? "").toLowerCase().replace(/^\s*(?:q(?:uestion)?\s*)?\d*/, "").match(/[a-z]+/g)?.join(".") ?? "";
/** One figure as the AI described it, checked against the pixels of its crop. */
export async function recordFigure(ctx, job, entry) {
    const pdf = sourcePdf(job);
    const region = entry.region ? job.figure_scan.pages.flatMap((p) => p.regions.map((r) => ({ ...r, page: p.page }))).find((r) => r.id === entry.region) : null;
    if (entry.region && !region) throw new UserFacingError(`Region ${entry.region} was not found by scan_source_figures.`);
    const page = region?.page ?? entry.page, box = entry.box ?? region?.box;
    if (!page || !box) throw new UserFacingError("Give each figure its region from scan_source_figures, or its page and box.");
    if (job.textbook && !figurePages(job).includes(page)) throw new UserFacingError(`Page ${page} is not in the job's recorded examples or exercises (record_textbook_sections). Only their figures are recorded.`);
    if (page > job.figure_scan.page_count) throw new UserFacingError(`Page ${page} does not exist in the source PDF.`);
    const inside = (job.figure_scan.pages.find((p) => p.page === page)?.regions ?? []).filter((r) => insideShare(r.box, box) >= 0.8);
    if (inside.length > 1 && !entry.multi_panel)
        throw new UserFacingError(`The box on page ${page} covers ${inside.length} separate figures (${inside.map((r) => r.id).join(", ")}): record one box for each figure. Only when they are panels of one figure of one question, send multi_panel true.`);
    const crop = await cropPdf(pdf, page, box);
    const evidence = await pixelEvidence(crop.png);
    const photographic = looksPhotographic(evidence);
    const described = classifyReference(`${entry.description} ${(entry.required_features ?? []).join(" ")}`).kind;
    const drawable = !REALISTIC.has(entry.category) && !UNSETTLED.has(entry.category);
    const conflicts = [];
    if (drawable && photographic) conflicts.push(`recorded as ${entry.category}, but its pixels have the fine irregular tones of a photograph or micrograph`);
    // A ruled table without photographic tones is a table, whatever its cells are about.
    if (drawable && !(entry.category === "TABLE" && !photographic && ruledBox(evidence)) && ["photograph", "micrograph", "biological_specimen", "laboratory_apparatus"].includes(described)) conflicts.push(`recorded as ${entry.category}, but described as a ${described.replace("_", " ")}`);
    if (inside.length > 1 && photographic) conflicts.push(`${inside.length} separate pictures recorded as panels of one figure`);
    if (entry.category === "TABLE" && !ruledBox(evidence)) conflicts.push("recorded as a TABLE, but it has no ruled rows");
    if (UNSETTLED.has(entry.category)) conflicts.push(`the category is ${entry.category}`);
    if (entry.confidence === "low") conflicts.push("the category was given with low confidence");
    if (!entry.essential) conflicts.push(`said not to be needed for its question${entry.not_essential_reason ? `: ${entry.not_essential_reason}` : ""}`);
    // The same figure with a corrected box keeps its id, so the first try is not left open beside it.
    const kin = figuresOf(job).find((o) => o.page === page && o.question === keyIn(job, entry.question) && insideShare(o.box, box) >= 0.6 && insideShare(box, o.box) >= 0.6);
    const id = kin?.id ?? `f${page}-${hashBytes(Buffer.from(`${page}:${[box.left, box.top, box.right, box.bottom].map((v) => Math.round(v * 200)).join()}`)).slice(0, 6)}`;
    const record = { id, pdf, pdf_sha256: job.figure_scan.pdf_sha256, page, box, question: keyIn(job, entry.question), part: partKey(entry.part) || null,
        shared_with: [...new Set((entry.shared_with ?? []).map((q) => keyIn(job, q)))], declared_category: entry.category,
        category: conflicts.length && drawable ? "UNKNOWN" : entry.category, description: entry.description,
        complexity: entry.complexity ?? null, required_features: entry.required_features ?? [], labels: entry.labels ?? [],
        leader_lines: entry.leader_lines ?? [], assessment_purpose: entry.assessment_purpose, essential: entry.essential,
        not_essential_reason: entry.essential ? null : entry.not_essential_reason ?? null,
        crop_sha256: hashBytes(crop.png), evidence, photographic, confidence: conflicts.length ? "low" : entry.confidence ?? "high",
        conflicts, status: conflicts.length ? "NEEDS_REVIEW" : "RECORDED", review: null, waived: null };
    if (!record.question) throw new UserFacingError(`The figure on page ${page} needs the number of the question that uses it.`);
    return { record, png: crop.png, preview: crop.preview };
}
const QUESTION_LINE = /^\s*(?:q(?:uestion)?\s*)?\d{1,3}(?:[.)]\s*|\s+)\S/im;
/** Ruled rows or a filled panel, as tables, answer grids and tip boxes have; a graph has one axis across. */
const ruledBox = (e) => e.rules >= 2 || e.panel;
/** A detected region that is not a question's figure. A photograph is never explained away without a person. */
export async function recordExclusion(ctx, job, entry, signed = null) {
    const region = job.figure_scan.pages.flatMap((p) => p.regions.map((r) => ({ ...r, page: p.page }))).find((r) => r.id === entry.region);
    if (!region) throw new UserFacingError(`Region ${entry.region} was not found by scan_source_figures.`);
    const crop = await cropPdf(sourcePdf(job), region.page, region.box);
    const evidence = await pixelEvidence(crop.png), photographic = looksPhotographic(evidence);
    const area = (region.box.right - region.box.left) * (region.box.bottom - region.box.top);
    // On a page of questions, a picture of some size is not decoration on the AI's word, and a box is ruled or filled.
    const asked = QUESTION_LINE.test(await pageText(sourcePdf(job), region.page).catch(() => "1 unread page"));
    const doubtful = photographic ? "looks like a photograph or micrograph" : !asked || area < 0.02 ? null
        : ["logo_or_watermark", "decoration"].includes(entry.reason) ? "is on a page of questions and is not repeated like a logo"
            : ["answer_space", "text_or_formula_box"].includes(entry.reason) && !ruledBox(evidence) && !(job.textbook && evidence.heading) ? "has no ruled lines or filled box" : null;
    let settled = !doubtful;
    if (!settled && entry.repeat_of) {
        const figure = requireFigure(job, entry.repeat_of);
        settled = (await perceptualSimilarity(await figureCrop(ctx, job, figure), crop.png)).score >= 0.9;
    }
    if (!settled && !signed) {
        if (entry.ask_person)
            return { region: entry.region, pdf: sourcePdf(job), page: region.page, box: region.box, crop_sha256: hashBytes(crop.png), reason: entry.reason, notes: entry.note ?? "",
                asks: `The assistant says this region of page ${region.page} is not a question's figure (${entry.reason.replaceAll("_", " ")}). Is that right?` };
        throw new FigureError(`Region ${entry.region} ${doubtful}, so it is not left out on your word. Record it as a figure. If it prints a recorded figure again, send repeat_of with that figure's id. If it really is not a question's figure, send it again with ask_person true: a person then decides on the approval page.`,
            { code: "SOURCE_FIGURE_REVIEW_REQUIRED", region: entry.region, page: region.page, recoverable: true });
    }
    if (!settled && signed.payload.snapshot.crop_sha256 !== hashBytes(crop.png)) throw new UserFacingError("the source PDF changed since");
    return { region: entry.region, page: region.page, box: region.box, reason: entry.reason, note: entry.note ?? null, photographic, repeat_of: entry.repeat_of ?? null, reviewer: settled ? null : signed.payload.reviewer.name, ...(settled ? {} : { human: signed }) };
}
/** Keeps a recorded figure's crop. Only after the record is accepted: a refused one must not replace the crop in use. */
export async function keepCrop(ctx, job, figure, png) {
    const dir = join(ctx.config.stateDir, "source-figures", job.code);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(join(dir, `${figure.id}.png`), png, { mode: 0o600 });
}
/** The stored crop of a figure, checked against its recorded hash. */
export async function figureCrop(ctx, job, figure) {
    const png = await readFile(join(ctx.config.stateDir, "source-figures", job.code, `${figure.id}.png`)).catch(() => null);
    if (!png || hashBytes(png) !== figure.crop_sha256) throw new UserFacingError(`The stored crop of source figure ${figure.id} is missing or changed. Record the figure again.`);
    return png;
}
/** May this figure's picture be drawn? Throws the structured refusal when not. */
export function assertMethod(job, figure, method) {
    const exact = isExact(job);
    if (figure.status === "NEEDS_REVIEW" || !allowedMethods(figure.category, { exact, reviewed: Boolean(figure.review) }).includes(method))
        throw typeMismatch(figure, method, exact);
}
/** A photograph's picture must itself look like one: a schematic saved as an image file is still a drawing. */
export async function drawnForPhoto(figure, png) {
    return REALISTIC.has(figure.category) && !looksPhotographic(await pixelEvidence(png)) && !(await rasterEvidence(png)).continuous_tone;
}
export const drawnError = (figure) => new FigureError(
    `The picture for source figure ${figure.id} (${figure.category}) is flat artwork: it has none of the tones of a photograph or micrograph. A drawing saved as an image file is still a drawing. Make a realistic picture from the reference crop, or import an authentic licensed one.`,
    { code: "IMAGE_TYPE_MISMATCH", figureId: figure.id, sourceType: figure.category, requestedMethod: "IMPORTED_DRAWING", allowedMethods: allowedMethods(figure.category), recoverable: true });
/** A detailed illustration may be drawn only with its detail: the labels and a fair share of the source's linework. */
export async function assertDetail(ctx, job, figure, png, labelCount) {
    if (!DETAILED.has(figure.category)) return;
    const [source, drawn] = [await pixelEvidence(await figureCrop(ctx, job, figure)), await pixelEvidence(png)];
    const lacks = [];
    if (labelCount < Math.ceil(figure.labels.length * 0.7)) lacks.push(`${labelCount} of ${figure.labels.length} labels`);
    const linework = (e) => e.sharp + e.textured;
    if (linework(drawn) < linework(source) * 0.4) lacks.push(`only ${Math.round(100 * linework(drawn) / linework(source))}% of the source's linework`);
    if (lacks.length)
        throw new FigureError(`The drawing is too simple for source figure ${figure.id}: it has ${lacks.join(" and ")}. Draw every required structure and label, or make it from the reference crop.`,
            { code: "IMAGE_TOO_SIMPLE", figureId: figure.id, sourceType: figure.category, requestedMethod: DRAW, allowedMethods: allowedMethods(figure.category), missing: lacks, recoverable: true });
}
/** Every node of a question with its own pictures and its part path ("" for the question itself). */
function pictureNodes(tree) {
    const out = [];
    const walk = (node, path) => {
        if (!node || typeof node !== "object") return;
        const { parts: kids, ...own } = node;
        const label = partKey(node.part_label ?? node.label);
        const here = label ? (path && !label.startsWith(`${path}.`) ? `${path}.${label}` : label) : path;
        out.push({ node, path: here, urls: [...treePictures(own)] });
        for (const kid of Array.isArray(kids) ? kids : []) walk(kid, here);
    };
    walk(tree, "");
    return out;
}
/** The figures a question's pictures were made for, from the server's own upload records. */
export async function mappedFigures(stateDir, job, tree) {
    const out = [];
    for (const { node, path, urls } of pictureNodes(tree))
        for (const url of urls) {
            const facts = await pictureFacts(stateDir, url);
            const ids = figuresOfPicture(job, facts, node.source_figure);
            out.push({ url, path, facts, figures: ids });
        }
    return out;
}
function figuresOfPicture(job, facts, claimed) {
    if (!facts) return [];
    const linked = facts.job && facts.job !== job.code ? [] : facts.figures?.length ? facts.figures.map((id) => findFigure(job, id)).filter(Boolean)
        : facts.box && facts.pdf === sourcePdf(job) ? figuresAt(job, facts.page, facts.box) : [];
    if (linked.length) return linked;
    const named = findFigure(job, claimed);
    return named ? [named] : [];
}
/**
 * Why a question's pictures do not fit the job's source figures, before it is saved or changed. reference: the source
 * question it mirrors ({page, question}); number: its own number in a paper job.
 */
export async function figureProblems(stateDir, job, tree, who, { reference = null, number = null } = {}) {
    if (!enforced(job) || !sourcePdf(job)) return [];
    const out = [], exact = isExact(job);
    const refuse = (message, data) => out.push({ text: `${who}: ${message}`, data: { ...data, question: who, recoverable: true } });
    const mapped = await mappedFigures(stateDir, job, tree);
    for (const { node } of pictureNodes(tree))
        if (node.source_figure && !findFigure(job, node.source_figure)) refuse(`source_figure ${node.source_figure} is not a recorded figure of this job.`, { code: "UNKNOWN_SOURCE_FIGURE", figureId: String(node.source_figure) });
    if (!mapped.length) return out;
    // A region a person was asked about does not hold up a draft: the tests still wait for the answer.
    const asked = new Set((await itemsOf(stateDir, { job_code: job.code })).filter((i) => i.kind === "exclusion" && i.status === "pending").map((i) => i.snapshot.region));
    const gaps = inventoryGaps(job).filter((g) => g.kind !== "counted_question" && !(g.kind === "region" && asked.has(g.region)));
    if (gaps.length) {
        refuse(`it has a picture, but the source PDF's figures are not all recorded (${gaps.length} open, e.g. ${gapText(gaps[0])}). Call scan_source_figures and record_source_figures first.`, { code: "SOURCE_INVENTORY_INCOMPLETE", open: gaps.length });
        return out;
    }
    const own = number ?? (reference ? keyIn(job, reference.question) : null);
    const mine = (f) => (job.textbook && number === null && reference ? belongs(job, f, reference) : questionsOf(f).includes(own));
    const near = (f) => number !== null || !reference?.page || Math.abs(f.page - reference.page) <= 3;
    const mirrored = own ? required(job, { all: true }).filter((f) => mine(f) && near(f)) : [];
    for (const { path, facts, figures } of mapped) {
        const common = figures.length ? questionsOf(figures[0]).filter((q) => figures.every((f) => questionsOf(f).includes(q))) : [];
        if (figures.length > 1 && !common.length) { refuse(`its picture stands for ${figures.map((f) => f.id).join(", ")}, which belong to different questions. Make one picture for each.`, { code: "SOURCE_FIGURE_MISMATCH", figureId: figures[0].id }); continue; }
        if (figures.length && !own) { refuse(`its picture was made for source figure ${figures[0].id}, so it needs the reference of the question it mirrors (question ${questionsOf(figures[0]).join(", ")}).`, { code: "REFERENCE_REQUIRED", figureId: figures[0].id }); continue; }
        if (!facts) continue; // refused by the approval check, which names the link
        if (facts.job && facts.job !== job.code) { refuse(`its picture was made for job ${facts.job}. Make this job's own picture.`, { code: "PICTURE_OF_ANOTHER_JOB" }); continue; }
        if (!figures.length) {
            // Not linked to a figure: fine for an original diagram, not for a question that mirrors a pictured one.
            const blocked = mirrored.find((f) => f.status === "NEEDS_REVIEW" || !allowedMethods(f.category, { exact, reviewed: Boolean(f.review) }).includes(facts.method));
            if (blocked) { const e = typeMismatch(blocked, facts.method, exact); refuse(e.message.split("\n")[0], e.structuredContent); }
            else if (facts.method === "SOURCE_CROP" && !exact) refuse("its picture is a crop of a PDF. A new question needs its own picture, not a copy.", { code: "SOURCE_COPY_NOT_ALLOWED", requestedMethod: "SOURCE_CROP" });
            continue;
        }
        for (const f of figures) {
            if (f.status === "NEEDS_REVIEW" || !allowedMethods(f.category, { exact, reviewed: Boolean(f.review) }).includes(facts.method)) {
                const e = typeMismatch(f, facts.method, exact);
                refuse(e.message.split("\n")[0], e.structuredContent);
            }
            else if (REALISTIC.has(f.category) && facts.candidate_id && !facts.expert)
                refuse(`the picture of source figure ${f.id} (${f.category}) was not approved by a subject expert.`, { code: "EXPERT_REVIEW_REQUIRED", figureId: f.id });
            else if (facts.candidate_id && facts.sha256 && await drawnForPhoto(f, await pictureBytes(stateDir, facts) ?? Buffer.alloc(0)).catch(() => true)) {
                const e = drawnError(f);
                refuse(e.message.split("\n")[0], e.structuredContent);
            }
            else if (DETAILED.has(f.category) && facts.method === DRAW && !(facts.figures ?? []).includes(f.id))
                refuse(`its drawing was not made for source figure ${f.id} (${f.category}), so its detail was never checked. Draw it with job_code and figure_ids.`, { code: "SOURCE_FIGURE_MISMATCH", figureId: f.id });
            else if (own && (!mine(f) || !near(f)))
                refuse(`its picture was made for source figure ${f.id} of question ${questionsOf(f).join(", ")} (page ${f.page}), but it mirrors question ${own}${reference?.page ? ` (page ${reference.page})` : ""}.`, { code: "SOURCE_FIGURE_MISMATCH", figureId: f.id });
            else if (number !== null && f.part && path && !(f.part === path || f.part.startsWith(`${path}.`) || path.startsWith(`${f.part}.`)))
                refuse(`the picture of source figure ${f.id} belongs to part ${f.part}, but it is on part ${path}.`, { code: "WRONG_PART_ATTACHMENT", figureId: f.id, expectedPart: f.part, part: path });
        }
    }
    return out;
}
/** Joins the refusals of several questions into one error; the first code leads. */
export function refuseFigures(problems, head = "Nothing saved.") {
    if (!problems.length) return;
    const data = { ...problems[0].data, problems: problems.map((p) => p.data).slice(0, 40) };
    throw new FigureError(`${head} Fix these pictures first:\n${problems.slice(0, 40).map((p) => `- ${p.text}`).join("\n")}`, data);
}
export const reviewKey = (figure, key, sha256) => `${figure}:${key}:${String(sha256).slice(0, 16)}`;
export const COMPARISON_CHECKS = ["category_match", "scientifically_correct", "structures_present", "complexity_adequate", "relative_positions",
    "labels_correct", "leader_lines_correct", "arrows_correct", "units_and_scale", "image_quality", "readable", "question_consistent",
    "answer_consistent", "answer_not_disclosed", "same_skill_assessed", "no_artefacts", "original"];
export const ALWAYS_CHECKED = ["category_match", "scientifically_correct", "structures_present", "complexity_adequate", "readable", "question_consistent", "answer_consistent", "answer_not_disclosed"];
/**
 * What the job made of each needed figure. saved: key -> {id}, trees: id -> the question as stored now, version: its
 * content hash. A figure is resolved only by an allowed picture on a saved question whose comparison with the source
 * passed for exactly this image and this version of the question.
 */
export async function figureCoverage(stateDir, job, trees, version) {
    const uses = new Map(), requests = await pictureRequestsOf(stateDir, job.code);
    for (const [key, saved] of Object.entries(job.saved ?? {})) {
        const tree = trees.get(saved.id);
        if (!tree) continue;
        const { reference } = saved;
        const bad = await figureProblems(stateDir, job, tree, key, { reference, number: job.kind === "paper" ? key : null });
        for (const m of await mappedFigures(stateDir, job, tree))
            for (const f of m.figures) uses.set(f.id, [...(uses.get(f.id) ?? []), { key, tree, facts: m.facts, bad: bad.some((b) => !b.data.figureId || b.data.figureId === f.id) }]);
    }
    const exact = isExact(job), figures = [];
    for (const f of required(job)) {
        const base = { id: f.id, category: f.category, page: f.page, question: f.question, part: f.part, questions: [] };
        if (f.waived) { figures.push({ ...base, state: "WAIVED", reason: `left out by ${f.waived.reviewer}: ${f.waived.note}` }); continue; }
        if (f.status === "NEEDS_REVIEW") { figures.push({ ...base, state: "CATEGORY_REVIEW", reason: `a person must confirm what it is: ${f.conflicts.join("; ")}` }); continue; }
        const own = uses.get(f.id) ?? [], valid = own.filter((u) => !u.bad);
        base.questions = own.map((u) => u.key);
        if (!valid.length) {
            const request = requests.filter((r) => r.figures.includes(f.id)).at(-1);
            figures.push(own.length ? { ...base, state: "INVALID", reason: "its picture does not fit the figure or the question" }
                : request ? { ...base, ...request.state } : { ...base, state: "MISSING", reason: "no question of the job has a picture for it" });
            continue;
        }
        if (exact) { figures.push({ ...base, state: "VERIFIED", reason: null }); continue; }
        const waiting = valid.filter((u) => { const r = job.picture_reviews?.[reviewKey(f.id, u.key, u.facts.sha256)]; return !(r?.passed && r.image_sha256 === u.facts.sha256 && r.question_version === version(u.tree)); });
        const failed = waiting.find((u) => { const r = job.picture_reviews?.[reviewKey(f.id, u.key, u.facts.sha256)]; return r && !r.passed && r.image_sha256 === u.facts.sha256; });
        figures.push(waiting.length ? { ...base, state: failed ? "COMPARISON_FAILED" : "COMPARISON_PENDING", generated: true,
            reason: failed ? `the comparison with the source failed for ${failed.key}` : `compare it with the source (review_question_picture): ${waiting.map((u) => u.key).join(", ")}` }
            : { ...base, state: "VERIFIED", generated: true, reason: null });
    }
    const gaps = inventoryGaps(job);
    const questions = new Set(required(job).filter((f) => !f.waived).map((f) => `${f.page}:${f.question}`)).size;
    const conflicts = job.kind === "new_mcqs" && questions > job.plan.count ? [`the source has figures of ${questions} questions to cover and the job only ${job.plan.count} questions`] : [];
    const unresolved = figures.filter((f) => !["VERIFIED", "WAIVED"].includes(f.state));
    return { enforced: true, inventory_complete: !gaps.length, gaps, conflicts, figures, unresolved,
        waived: figures.filter((f) => f.state === "WAIVED"), complete: !gaps.length && !unresolved.length && !conflicts.length,
        by_eye_only: [...(job.figure_scan?.pages ?? []).filter((p) => !p.has_text).map((p) => p.page), ...(job.figure_scan?.failed ?? [])].sort((a, b) => a - b) };
}
/** Candidates and requests under way for a job, with where each one stands. */
async function pictureRequestsOf(stateDir, code) {
    const { PictureRequests } = await import("./requests.js");
    const { CandidateStore, signedReview } = await import("./workflow.js");
    const { listCandidates } = await import("./approval.js");
    const out = [];
    for (const r of await new PictureRequests(stateDir).list(code)) {
        if (!r.figures?.length || r.status === "completed") continue;
        out.push({ figures: r.figures, at: r.created_at, state: r.status === "prepared" || r.status === "host_pending"
            ? { state: "GENERATION_PENDING", reason: `picture request ${r.request_id} is ${r.status}` }
            : { state: "PROVIDER_PENDING", reason: `picture request ${r.request_id} ${r.status === "failed" ? `failed (HTTP ${r.failure?.http_status})` : "has an unconfirmed outcome"}` } });
    }
    for (const c of await listCandidates(new CandidateStore(stateDir))) {
        if (c.provenance?.job_id !== code || !c.provenance.figures?.length) continue;
        out.push({ figures: c.provenance.figures, at: c.created_at, state: c.upload?.url ? { state: "ATTACHMENT_PENDING", generated: true, reason: "its approved picture is uploaded but on no saved question" }
            : c.upload?.pending ? { state: "PROVIDER_PENDING", generated: true, reason: "the upload's outcome is unconfirmed" }
                : await signedReview(stateDir, c) ? { state: "UPLOAD_PENDING", generated: true, reason: `candidate ${c.candidate_id} is approved and waits for upload` }
                    : c.rejected ? { state: "MISSING", reason: `${c.rejected.reviewer} did not approve candidate ${c.candidate_id}: ${c.rejected.note}. Make another one` }
                    : { state: "APPROVAL_PENDING", generated: true, reason: `candidate ${c.candidate_id} waits for a person: review_picture_candidate, then request_human_approval` } });
    }
    return out.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}
/** More source figures left than questions: a save that would make full coverage impossible. */
export async function figureCapacity(stateDir, job, rows, keys) {
    if (!enforced(job) || job.kind !== "new_mcqs" || job.textbook) return null;
    const covered = new Set(Object.values(job.saved).flatMap((q) => q.figures ?? []));
    for (const row of rows) for (const m of await mappedFigures(stateDir, job, row)) for (const f of m.figures) covered.add(f.id);
    const open = required(job).filter((f) => !f.waived && !covered.has(f.id));
    const left = job.plan.count - new Set([...Object.keys(job.saved), ...keys]).size;
    return open.length && open.length > left ? `${open.length} source figures still need a question with their picture (${open.slice(0, 12).map((f) => `${f.id} ${f.category}`).join(", ")}), but only ${left} questions would be left in the job.` : null;
}
