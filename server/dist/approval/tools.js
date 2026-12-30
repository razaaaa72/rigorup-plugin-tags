import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { UserFacingError } from "../errors.js";
import { cropPdf } from "../pdf/reader.js";
import { findJob, saveJob } from "../questions/jobs.js";
import { figureCrop, findFigure, recordExclusion, sourcePdf } from "../pictures/figures.js";
import { CandidateStore, needsExpert, hashBytes } from "../pictures/workflow.js";
import { ask, consume, findItem, itemsOf } from "./queue.js";
import { verified } from "./signing.js";
import { confirmCandidate } from "../questions/course-selection.js";
import { keepAsPrinted } from "./flags.js";
import { specificationHash } from "./specification.js";
/** What a person's decision does, by kind. Each one checks again that what it was given for is still there. */
export function approvalHandlers(ctx) {
    const { stateDir } = ctx.config, store = new CandidateStore(stateDir);
    const by = (signed) => ({ reviewer: signed.payload.reviewer.name, note: signed.payload.note || signed.payload.snapshot.notes || "", at: signed.payload.at, human: signed });
    const figureOf = async (item) => {
        const job = await findJob(stateDir, item.job_code), figure = findFigure(job, item.snapshot.figure_id);
        if (!figure || figure.crop_sha256 !== item.snapshot.crop_sha256) throw new UserFacingError("the figure was recorded again since");
        return { job, figure };
    };
    return {
        picture: {
            pictures: async (item) => { const c = await store.load(item.snapshot.candidate_id, item.snapshot.sha256); return [c.source, c.png]; },
            needsExpert: (item) => needsExpert(item.snapshot.reference_kind),
            apply: (item, signed) => store.review(item.snapshot.candidate_id, item.snapshot.sha256, signed),
            rejected: (item, signed) => store.reject(item.snapshot.candidate_id, item.snapshot.sha256, signed.payload),
        },
        figure: {
            pictures: async (item) => { const { job, figure } = await figureOf(item); return [await figureCrop(ctx, job, figure)]; },
            apply: async (item, signed) => {
                const { job, figure } = await figureOf(item), { decision, category } = item.snapshot, made = { ...by(signed), decision };
                if (decision === "waive") figure.waived = made;
                else if (decision === "not_needed") Object.assign(figure, { essential: false, not_essential_reason: made.note, status: "CONFIRMED", review: made });
                else Object.assign(figure, { category, status: "CONFIRMED", review: made, conflicts: [] });
                await saveJob(stateDir, job);
            },
        },
        exclusion: {
            pictures: async (item) => [(await cropPdf(item.snapshot.pdf, item.snapshot.page, item.snapshot.box)).png],
            apply: async (item, signed) => {
                const job = await findJob(stateDir, item.job_code), made = await recordExclusion(ctx, job, { region: item.snapshot.region, reason: item.snapshot.reason, note: item.snapshot.notes }, signed);
                const before = job.figures ?? { version: 1, items: [], excluded: [], pages_without_figures: [] };
                job.figures = { ...before, excluded: [...before.excluded.filter((e) => e.region !== made.region), made] };
                await saveJob(stateDir, job);
            },
        },
        retry: {
            apply: async (item, signed) => {
                const job = await findJob(stateDir, item.job_code), { [item.snapshot.question_key]: _, ...rest } = job.attempts ?? {};
                job.attempts = rest;
                job.retries = [...(job.retries ?? []), { key: item.snapshot.question_key, reviewer: signed.payload.reviewer.name, at: signed.payload.at }].slice(-200);
                await saveJob(stateDir, job);
            },
        },
        specification: {
            pictures: async (item) => (await specificationHash(item.snapshot.pdf)) === item.snapshot.sha256 ? [(await cropPdf(item.snapshot.pdf, 1, { left: 0, top: 0, right: 1, bottom: 1 })).png] : [],
            apply: async (item, signed) => {
                const job = await findJob(stateDir, item.job_code);
                if ((await specificationHash(item.snapshot.pdf)) !== item.snapshot.sha256) throw new UserFacingError("the specification PDF changed since");
                job.official_source = by(signed);
                await saveJob(stateDir, job);
            },
        },
        course: { apply: async (item, signed) => confirmCandidate(stateDir, signed.payload.choice) },
        as_printed: {
            apply: async (item, signed) => {
                const job = await findJob(stateDir, item.job_code);
                await keepAsPrinted(job, signed);
                await saveJob(stateDir, job);
            },
        },
        paid_image: {
            pictures: async (item) => {
                const s = item.snapshot, png = s.image_path ? await readFile(s.image_path) : (await cropPdf(s.pdf, s.page, s.box)).png;
                return hashBytes(png) === s.source_sha256 ? [png] : [];
            },
            apply: async () => { },
        },
    };
}
/** What every "a person must decide" answer says next. */
export const ASK_NEXT = "Nothing is decided yet. Prepare the job's other decisions too, then call request_human_approval once for all of them.";
/**
 * One paid request to an outside image service, allowed by a person on the approval page and used up by the call.
 * The AI saying "the reviewer agreed" is not enough to send a picture out or to spend money.
 */
export async function spendPermission(ctx, { provider, model = null, pdf = null, page = null, box = null, image_path = null, png, max_inr = null, job_code = null, notes = "" }) {
    if (ctx.config.practice) throw new UserFacingError("Nothing was sent: a practice run makes no paid request. Use the host's own image generator, or give a picture with import_picture_candidate.");
    const { stateDir } = ctx.config, source_sha256 = hashBytes(png), id = `paid:${provider}:${source_sha256.slice(0, 24)}`;
    const item = await findItem(stateDir, id), payload = item?.status === "approved" ? await verified(stateDir, item.decision?.signed, "paid_image") : null;
    const snapshot = { provider, model, source_sha256, pdf, page, box, image_path, max_inr, notes, asks: `Send this picture once to ${provider}${model ? ` (${model})` : ""} to make a similar one?${max_inr === null ? " The cost is not known to this plugin." : ` The assistant estimates it costs at most ${max_inr} INR; the provider decides the real cost.`}` };
    if (payload?.decision === "approve" && payload.snapshot.source_sha256 === source_sha256 && payload.snapshot.provider === provider && payload.snapshot.model === model && (payload.snapshot.max_inr === null || (max_inr !== null && max_inr <= payload.snapshot.max_inr)) && await consume(stateDir, id, item.digest))
        return payload;
    await ask(stateDir, { id, kind: "paid_image", job_code, snapshot });
    throw new UserFacingError(`Nothing was sent. Sending a source picture to ${provider} needs a person's permission on the approval page. ${ASK_NEXT}`);
}
export function registerApprovalTools(server, runTool, version, whenIdle) {
    // One page for each job: a person never signs for a job they were not asked about.
    const pages = new Map();
    server.registerTool("request_human_approval", {
        title: "Ask a person to decide",
        description: "Opens the approval page on this computer, where a person sees the waiting pictures and decisions of this job and signs with their own RigorUp password. Call it once when all are prepared, tell the reviewer it is open, and call it again to see the result. Only this page approves: what is said in chat does not. Never fill it in or ask for the password.",
        inputSchema: { job_code: z.string().regex(/^jb-[0-9a-f]{6}$/i).optional(), wait_seconds: z.number().int().min(0).max(50).default(0).describe("Wait this long for a decision before answering."),
            reopen: z.boolean().default(false).describe("true only when the person asks to see again what they left undecided.") },
        annotations: { destructiveHint: false, openWorldHint: false },
    }, (args) => runTool(async (ctx) => {
        const { stateDir } = ctx.config;
        let job_code = args.job_code?.toLowerCase();
        if (!job_code) {
            const jobs = [...new Set((await itemsOf(stateDir, { status: "pending" })).map((i) => i.job_code ?? null))];
            if (jobs.length > 1 && !jobs.includes(null)) throw new UserFacingError(`Decisions of several jobs wait: ${jobs.join(", ")}. Send the job_code of the job you are working on.`);
            job_code = jobs.length > 1 ? null : jobs[0];
        }
        let page = pages.get(job_code);
        const list = () => itemsOf(stateDir, { job_code });
        let items = await list();
        const show = (i) => ({ id: i.id, kind: i.kind, question: i.snapshot.question_key ?? null, figure_id: i.snapshot.figure_id ?? null, candidate_id: i.snapshot.candidate_id ?? null, status: i.status,
            ...(i.decision ? { reviewer: i.decision.reviewer, note: i.decision.note, ...(i.decision.choice ? { course_id: i.decision.choice } : {}), at: i.decision.at } : {}) });
        const answer = (text) => {
            const pending = items.filter((i) => i.status === "pending");
            const data = { status: pending.length ? "PENDING_HUMAN_APPROVAL" : "DECIDED", pending: pending.length, items: items.map(show).slice(-100) };
            return { text: `${text}\n${JSON.stringify(data)}`, structuredContent: data, images: [] };
        };
        if (!items.some((i) => i.status === "pending"))
            return answer(items.length ? "Nothing waits for a person. Approved pictures can be uploaded now; for each one not approved, do what the note says." : "Nothing waits for a person. Prepare a decision first, for example with review_picture_candidate.");
        if (!ctx.startApproval || !ctx.approvalKeys) throw new UserFacingError("The approval page is not available in this installation. The decisions stay pending: go on with other questions and tell the reviewer.");
        // What a person already saw and left for later does not open the page again by itself.
        if (!page?.isOpen() && !args.reopen && items.every((i) => i.status !== "pending" || i.shown_at))
            return answer("The person has already seen these and left them for later, so the page was not opened again. Go on with other work or end your turn. When they say they are ready, call this with reopen true.");
        // It always shows what waits for this job now.
        if (!page?.isOpen()) {
            try { await ctx.approvalKeys.loadOrCreate(); }
            catch { throw new UserFacingError("This computer's password store could not be opened, so approvals cannot be signed. Unlock it (macOS Keychain, Windows Credential Manager) and try again. The decisions stay pending."); }
            const handlers = Object.fromEntries(Object.entries(approvalHandlers(ctx)).map(([kind, h]) => [kind, { ...h, apply: (...a) => whenIdle(() => h.apply(...a)) }]));
            page = await ctx.startApproval({ handlers, version, job_code });
            pages.set(job_code, page);
            ctx.openBrowser?.(page.url);
        }
        const until = Date.now() + args.wait_seconds * 1000;
        while (Date.now() < until && items.some((i) => i.status === "pending")) { await sleep(500); items = await list(); }
        const left = items.filter((i) => i.status === "pending").length;
        return answer(left ? `The approval page is open in the reviewer's browser with ${left} waiting. If it did not open, they can visit ${page.url} on this computer. Tell them, go on with work that needs no decision, or end your turn; do not call this in a loop.` : "Everything is decided.");
    }));
}
