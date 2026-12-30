import { readFile } from "node:fs/promises";
import { UserFacingError } from "../errors.js";
import { hashBytes } from "../pictures/workflow.js";
import { ask } from "./queue.js";
import { verified } from "./signing.js";
/** Whether a person said that a job's specification PDF is the official one: signed for these exact bytes. */
export const specificationHash = async (pdf) => hashBytes(await readFile(pdf));
export async function officialSource(stateDir, job) {
    const payload = job?.syllabus_pdf ? await verified(stateDir, job.official_source?.human, "specification") : null;
    if (payload?.decision !== "approve" || payload.snapshot.job_code !== job.code || payload.snapshot.sha256 !== await specificationHash(job.syllabus_pdf).catch(() => null)) return null;
    return { reviewer: payload.reviewer.name, at: payload.at };
}
export async function assertOfficialSource(ctx, job) {
    const { stateDir } = ctx.config;
    if (!job.syllabus_pdf) throw new UserFacingError('This job has no specification PDF, so no source can be confirmed. Send official_source "unverified".');
    if (await officialSource(stateDir, job)) return;
    const { subject, code } = job.blueprint?.identity ?? {};
    await ask(stateDir, { id: `specification:${job.code}`, kind: "specification", job_code: job.code, snapshot: { job_code: job.code, pdf: job.syllabus_pdf, sha256: await specificationHash(job.syllabus_pdf),
        asks: `Is this PDF the official specification for ${job.course_name ?? "the course"}${code ? ` (${[subject, code].filter(Boolean).join(" ")})` : ""}? File: ${job.syllabus_pdf}` } });
    throw new UserFacingError('Not recorded: that a reviewer confirmed the specification counts only when a person signs it. If the reviewer wants that, call request_human_approval and send this again. Otherwise send identity and coverage "uncertain" with official_source "unverified" and go on: the draft is made either way.');
}
