import { UserFacingError } from "../errors.js";
import { flagReasons } from "../questions/review.js";
import { ask } from "./queue.js";
import { digestOf, verified } from "./signing.js";
/**
 * A question copied exactly from a paper is never changed to suit a reviewer's doubt: a person decides whether it may
 * stand as printed. The signature holds for this version of the question and these remarks only.
 */
const remarksOf = (review, n) => digestOf({ result: review.results?.[n] ?? null, syllabus: review.syllabus?.[n] ?? null, check: review.checks?.[n] ?? null });
export async function acceptedAsPrinted(stateDir, job, key, version, review, n) {
    if (job?.kind !== "paper" || job.mode !== "exact" || !job.accepted?.[key]) return false;
    const payload = await verified(stateDir, job.accepted[key].human, "as_printed"), s = payload?.snapshot;
    return payload?.decision === "approve" && s.job_code === job.code && s.question_key === key && s.version === version && s.remarks === remarksOf(review, n);
}
/** Asks a person about each. items: {key, tree, version, review, n}. */
export async function askAsPrinted(stateDir, job, items) {
    for (const { key, tree, version, review, n } of items)
        await ask(stateDir, { id: `as_printed:${job.code}:${key}`, kind: "as_printed", job_code: job.code, snapshot: { job_code: job.code, question_key: key, version, remarks: remarksOf(review, n), question: tree,
            asks: `Question ${key} was copied from the paper. The review says: ${flagReasons(review, n)}. May it stay in the test as printed?` } });
}
export async function keepAsPrinted(job, signed) {
    if (job.mode !== "exact") throw new UserFacingError("only an exact copy keeps a question as printed");
    job.accepted = { ...job.accepted, [signed.payload.snapshot.question_key]: { human: signed } };
}
