import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { UserFacingError } from "../errors.js";
import { fileLock } from "../auth/lock.js";
import { compactNumbers } from "./papers.js";
import { featureCount, REFERENCE_SHARE } from "./quality.js";
/**
 * A question job: every save of one piece of work (e.g. 50 new MCQs from a topic's resources), kept on this
 * computer (<stateDir>/jobs.json) so its plan is checked across all of its saves, not save by save:
 * - the difficulty split (14 easy, 16 medium, 20 hard in the standard 50), never more of a level than planned;
 * - at least so many picture and table questions, and at least 60% mirroring a verified reference question;
 *   a save that would leave too few questions to reach them is refused;
 * - repeats of a question saved earlier in the job.
 * Its upload_id is sent with every save, so the backend gives a question sent again under the same key the same id
 * (question_import.derived_id): a retry after an error or a time-out updates the draft instead of copying it.
 */
const FILE = "jobs.json";
export const JOB_VERSION = "0.16.0";
/** The first release whose job records this one can continue. Raise it only when the record format changes. */
const OLDEST_JOB_VERSION = "0.14.0";
const versionParts = (version) => /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version ?? ""))?.slice(1).map(Number) ?? null;
function compareVersions(a, b) {
    const at = a.findIndex((n, i) => n !== b[i]);
    return at < 0 ? 0 : a[at] - b[at];
}
const isNewer = (version) => Boolean(versionParts(version)) && compareVersions(versionParts(version), versionParts(JOB_VERSION)) > 0;
/** Jobs of this release and of the earlier ones with the same record format; unversioned, older and newer ones are not. */
const continues = (version) => Boolean(versionParts(version)) && !isNewer(version) &&
    compareVersions(versionParts(version), versionParts(OLDEST_JOB_VERSION)) >= 0;

async function readAll(stateDir) {
    try {
        const data = JSON.parse(await readFile(join(stateDir, FILE), "utf8"));
        if (!Array.isArray(data?.jobs)) throw new Error("Invalid jobs file");
        return data.jobs;
    }
    catch (error) {
        if (error.code === "ENOENT") return [];
        throw new UserFacingError("The local job records could not be read. Preserve the file and inspect it before retrying.");
    }
}
async function writeAll(stateDir, jobs) {
    await mkdir(stateDir, { recursive: true, mode: 0o700 });
    const file = join(stateDir, FILE);
    const temp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
    await writeFile(temp, `${JSON.stringify({ jobs: jobs }, null, 1)}\n`, { mode: 0o600 });
    await rename(temp, file);
}
export const LEVELS = ["easy", "medium", "hard"];
/** The standard split: 14 easy, 16 medium, 20 hard of 50, in proportion for another count. */
export function standardSplit(count) {
    if (count === 50)
        return { easy: 14, medium: 16, hard: 20 };
    const easy = Math.round(count * 0.28);
    const medium = Math.min(count - easy, Math.round(count * 0.32));
    return { easy, medium, hard: count - easy - medium };
}
/**
 * A job's plan from start_job's arguments. Any change to the standard split, pictures or tables needs the
 * reviewer's reason; the 60% reference share never changes.
 */
export function jobPlan({ count = 50, easy, medium, hard, images, tables, examImages = 0, reason }) {
    const levels = [easy, medium, hard];
    const given = levels.filter((v) => v !== undefined).length;
    if (given && given < 3)
        throw new UserFacingError("Send easy, medium and hard together, or none of them for the standard split.");
    if ((given || images !== undefined || tables !== undefined) && !String(reason ?? "").trim())
        throw new UserFacingError("Changing the standard plan (difficulty split, pictures or tables) needs plan_reason: what the reviewer asked for. Without that, leave them out.");
    const split = given ? { easy, medium, hard } : standardSplit(count);
    if (split.easy + split.medium + split.hard !== count)
        throw new UserFacingError(`easy + medium + hard is ${split.easy + split.medium + split.hard}; it must be ${count}.`);
    const standardImages = Math.min(count, Math.max(featureCount(count), examImages));
    const plan = {
        count,
        ...split,
        images: images ?? standardImages,
        tables: tables ?? Math.min(count, featureCount(count)),
        references: Math.ceil(count * REFERENCE_SHARE),
        exam_images: examImages,
        reason: given || images !== undefined || tables !== undefined ? String(reason).trim() : null,
    };
    if (plan.images > count || plan.tables > count)
        throw new UserFacingError(`A job of ${count} questions cannot have ${Math.max(plan.images, plan.tables)} picture or table questions.`);
    return plan;
}
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "50 questions: 14 easy, 16 medium, 20 hard; at least 3 picture questions, …". */
export function planText(plan) {
    const pictures = plan.images ? `at least ${plural(plan.images, "picture question")}${plan.exam_images > featureCount(plan.count) && plan.images === plan.exam_images ? ` (the exam questions PDF has ${plan.exam_images})` : ""}` : "no picture questions";
    const tables = plan.tables ? `at least ${plural(plan.tables, "table question")}` : "no table questions";
    return `${plural(plan.count, "question")}: ${plan.easy} easy, ${plan.medium} medium, ${plan.hard} hard; ${pictures}, ${tables}; at least ${plural(plan.references, "question")} mirror a verified reference question (60%).${plan.reason ? ` Changed from the standard plan because: ${plan.reason}` : ""}`;
}
export async function startJob(stateDir, { courseId, courseName, kind = "new_mcqs", plan, referencePdfs, extra = {} }) {
    const job = {
        code: `jb-${randomBytes(3).toString("hex")}`,
        created_at: new Date().toISOString(),
        course_id: courseId,
        course_name: courseName ?? null,
        kind,
        plugin_version: JOB_VERSION,
        plan,
        reference_pdfs: referencePdfs,
        upload_id: randomUUID(),
        revision: 0,
        saved: {},
        ...extra,
    };
    return fileLock(stateDir, "jobs.lock")(async () => {
        const jobs = await readAll(stateDir);
        while (jobs.some((j) => j.code === job.code)) job.code = `jb-${randomBytes(3).toString("hex")}`;
        jobs.push(job);
        await writeAll(stateDir, jobs);
        return job;
    });
}
export async function findJob(stateDir, code) {
    const wanted = String(code).trim().toLowerCase();
    const job = (await readAll(stateDir)).find((j) => j.code === wanted);
    if (!job)
        throw new UserFacingError(`No job ${wanted} on this computer. Use the job_code start_job gave (or start the job again on this computer).`);
    if (isNewer(job.plugin_version))
        throw new UserFacingError(`Job ${wanted} belongs to RigorUp ${job.plugin_version}, newer than this installation (${JOB_VERSION}). Update the plugin, then continue it.`);
    if (!continues(job.plugin_version))
        throw new UserFacingError(`Job ${wanted} belongs to ${job.plugin_version ? "RigorUp " + job.plugin_version : "an unverified version"}. Preserve its records and verify the original version before continuing.`);
    const { dropUnsigned } = await import("../pictures/figures.js");
    return dropUnsigned(stateDir, job);
}
/** The paper jobs of one course for the same paper (its four details) and mode that recorded an inventory, newest first. */
export async function paperJobsFor(stateDir, { courseId, paper, mode }) {
    const matches = (await readAll(stateDir))
        .filter((j) => j.kind === "paper" && j.course_id === courseId && j.mode === mode && j.inventory && JSON.stringify(j.paper) === JSON.stringify(paper))
        .reverse();
    if (matches.some(j => !continues(j.plugin_version)))
        throw new UserFacingError("A matching paper job belongs to another or unverified plugin version. Preserve it and verify the original version before continuing.");
    return matches;
}
/** The jobs of one course made from the same exam questions PDF that saved something and can continue, newest first. */
export async function topicJobsFor(stateDir, { courseId, examPdf, textbook = null }) {
    return (await readAll(stateDir))
        .filter((j) => j.kind === "new_mcqs" && j.course_id === courseId && (textbook ? j.textbook?.pdf === textbook.pdf && j.textbook.sub_module.id === textbook.sub_module.id : j.exam_image_count?.pdf === examPdf && !j.textbook) && Object.keys(j.saved ?? {}).length && continues(j.plugin_version))
        .reverse();
}
const COMPARISONS = ["picture_last_view", "picture_views", "picture_reviews"];
/** Adds to the picture comparisons of a job, and to nothing else. It leaves the revision alone, so a comparison made while questions are being saved neither fails nor makes that save fail; saveJob keeps what is written here. */
export async function noteComparison(stateDir, code, change) {
    return fileLock(stateDir, "jobs.lock")(async () => {
        const jobs = await readAll(stateDir), job = jobs.find((j) => j.code === code);
        if (!job) throw new UserFacingError(`No job ${code} on this computer.`);
        for (const [field, value] of Object.entries(change)) job[field] = typeof value === "string" ? value : { ...job[field], ...value };
        await writeAll(stateDir, jobs);
    });
}
/** Writes the job back (a newer copy of the same code replaces the older). */
export async function saveJob(stateDir, job) {
    if (!continues(job.plugin_version))
        throw new UserFacingError("This job has no verified version for this installation. Preserve its records and verify the original version before continuing.");
    return fileLock(stateDir, "jobs.lock")(async () => {
        const jobs = await readAll(stateDir);
        const at = jobs.findIndex((j) => j.code === job.code);
        if (at < 0 || (jobs[at].revision ?? 0) !== (job.revision ?? 0))
            throw new UserFacingError("This job changed in another session. Check job_status before retrying; do not resend under new keys.");
        const updated = { ...job, ...Object.fromEntries(COMPARISONS.filter((f) => jobs[at][f] !== undefined).map((f) => [f, jobs[at][f]])), plugin_version: JOB_VERSION, started_version: job.started_version ?? job.plugin_version, revision: (job.revision ?? 0) + 1 };
        jobs[at] = updated;
        await writeAll(stateDir, jobs);
        Object.assign(job, { revision: updated.revision, plugin_version: updated.plugin_version, started_version: updated.started_version });
    });
}
/** The counts of a job's saved questions (saved: key -> {difficulty, image, table, verified}). */
export function jobTotals(saved) {
    const items = Object.values(saved);
    const count = (test) => items.filter(test).length;
    return {
        saved: items.length,
        easy: count((q) => q.difficulty === "easy"),
        medium: count((q) => q.difficulty === "medium"),
        hard: count((q) => q.difficulty === "hard"),
        images: count((q) => q.image),
        tables: count((q) => q.table),
        references: count((q) => q.verified),
    };
}
/**
 * Why a save does not fit the job's plan, or []: incoming is {key: {difficulty, image, table, verified}}, which
 * replaces a saved question of the same key (a retry or a correction).
 */
export function capacityProblems(job, incoming) {
    const plan = job.plan;
    const after = jobTotals({ ...job.saved, ...incoming });
    const added = jobTotals(Object.fromEntries(Object.entries(incoming).filter(([k]) => !job.saved[k])));
    const out = [];
    if (after.saved > plan.count)
        return [`this save would make ${after.saved} questions; the job has ${plan.count}. Start another job for more questions.`];
    for (const level of LEVELS)
        if (after[level] > plan[level])
            out.push(`the ${plural(added[level], `${level} question`)} would make ${after[level]}; the plan has ${plan[level]}.`);
    const left = plan.count - after.saved;
    const need = (have, want, one, many) => {
        const short = want - have;
        if (short > left)
            out.push(`${short} more ${short === 1 ? `${one} is` : `${many} are`} needed, but only ${left} would be left in the job.`);
    };
    need(after.images, plan.images, "picture question", "picture questions");
    need(after.tables, plan.tables, "table question", "table questions");
    need(after.references, plan.references, "question with a verified reference", "questions with a verified reference");
    return out;
}
/** Where a job stands: complete, and what is still missing. */
export function jobState(job) {
    const plan = job.plan;
    const t = jobTotals(job.saved);
    const missing = [];
    if (t.saved < plan.count)
        missing.push(`${t.saved} of ${plan.count} saved`);
    for (const level of LEVELS)
        if (t[level] !== plan[level] && t.saved >= plan.count)
            missing.push(`${t[level]} ${level} of ${plan[level]}`);
    if (t.images < plan.images)
        missing.push(`${t.images} of ${plan.images} picture questions`);
    if (t.tables < plan.tables)
        missing.push(`${t.tables} of ${plan.tables} table questions`);
    if (t.references < plan.references)
        missing.push(`${t.references} of ${plan.references} verified references`);
    return { complete: !missing.length, missing, totals: t };
}
/** "Job jb-1a2b3c: 20 of 50 saved. easy 6/14, medium 8/16, hard 6/20; pictures 1/3; tables 1/3; references 12/30. …" */
export function jobLine(job) {
    const plan = job.plan;
    const { complete, missing, totals: t } = jobState(job);
    return `Job ${job.code}: ${t.saved} of ${plan.count} saved. easy ${t.easy}/${plan.easy}, medium ${t.medium}/${plan.medium}, hard ${t.hard}/${plan.hard}; pictures ${t.images}/${plan.images}; tables ${t.tables}/${plan.tables}; references ${t.references}/${plan.references}. ${complete ? "The job is complete." : `Still to do: ${missing.join("; ")}.`}`;
}
/** Where a paper job stands: every question of its inventory saved, and the numbers still missing. */
export function paperState(job) {
    const numbers = job.inventory?.questions.map((q) => q.number) ?? [];
    const missing = numbers.filter((n) => !job.saved[n]);
    return { complete: Boolean(job.inventory) && !missing.length, missing, numbers };
}
/** "Job jb-1a2b3c: 1 of 2 questions of the paper saved. Still to save: 2." */
export function paperLine(job) {
    const { missing, numbers } = paperState(job);
    return `Job ${job.code}: ${numbers.length - missing.length} of ${numbers.length} questions of the paper saved. ${missing.length ? `Still to save: ${compactNumbers(missing)}.` : "Every question of the paper is saved."}`;
}
/** The paper job that saved a question, if one did on this computer. */
/** A saved question's key in its job. */
export const keyOfQuestion = (job, id) => Object.entries(job?.saved ?? {}).find(([, q]) => String(q.id).toLowerCase() === String(id).toLowerCase())?.[0] ?? null;
export async function paperJobOf(stateDir, id) {
    const wanted = String(id).toLowerCase();
    const job = (await readAll(stateDir)).find((job) => job.kind === "paper" && Object.values(job.saved ?? {}).some((q) => String(q.id).toLowerCase() === wanted));
    return job ? findJob(stateDir, job.code) : null;
}

export async function jobOfQuestion(stateDir, id) {
    const wanted = String(id).toLowerCase();
    const job = (await readAll(stateDir)).find((job) => Object.values(job.saved ?? {}).some((q) => String(q.id).toLowerCase() === wanted));
    return job ? findJob(stateDir, job.code) : null;
}
