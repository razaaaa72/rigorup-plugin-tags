import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { UserFacingError } from "../errors.js";
/**
 * A question set: the questions one save call saved, kept on this computer (<stateDir>/sets.json) so create_tests
 * can make their tests. Its kind says which tests:
 * - "topic": new MCQs from exam questions and revision notes -> four Focused tests per sub-module;
 * - "practice": questions adapted from a past paper -> one "Month Year Paper N Code";
 * - "past_paper": questions copied from a past paper with its mark scheme -> one "Month Year Paper N Code".
 */
const FILE = "sets.json";
const KEEP = 200;
async function readAll(stateDir) {
    try {
        const data = JSON.parse(await readFile(join(stateDir, FILE), "utf8"));
        return Array.isArray(data?.sets) ? data.sets : [];
    }
    catch {
        return [];
    }
}
async function writeAll(stateDir, sets) {
    await mkdir(stateDir, { recursive: true, mode: 0o700 });
    const file = join(stateDir, FILE);
    const temp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
    await writeFile(temp, `${JSON.stringify({ sets: sets.slice(-KEEP) }, null, 1)}\n`, { mode: 0o600 });
    await rename(temp, file);
}
/** The kind of set a save makes. */
export function setKind(source, hasPaper) {
    if (source === "ai_generated")
        return hasPaper ? "practice" : "topic";
    return "past_paper";
}
/** Keeps a save's questions as a new set and returns its code. */
export async function recordSet(stateDir, { courseId, kind, paper, ids, reviewCode, aiDrafted = [], subModules = [], jobCode = null, extra = {} }) {
    const code = `qs-${randomBytes(3).toString("hex")}`;
    const sets = await readAll(stateDir);
    sets.push({ code, created_at: new Date().toISOString(), course_id: courseId, kind, paper: paper ?? null, ids, review_code: reviewCode ?? null, ai_drafted: aiDrafted, sub_modules: [...new Set(subModules)], job_code: jobCode, tests: [], ...extra });
    await writeAll(stateDir, sets);
    return code;
}
/** The sets for these codes, in the order given. */
export async function findSets(stateDir, codes) {
    const all = await readAll(stateDir);
    return codes.map((raw) => {
        const wanted = String(raw).trim().toLowerCase();
        const set = all.find((s) => s.code === wanted);
        if (!set)
            throw new UserFacingError(`No question set ${wanted} on this computer. Use the set codes the save tools gave.`);
        return set;
    });
}
/** All sets produced by a job, including sets created in separate saves. */
export async function setsForJob(stateDir, jobCode) {
    return (await readAll(stateDir)).filter((s) => s.job_code === jobCode);
}
/** Notes the tests made from these sets, so the same sets never make them twice. */
export async function addTests(stateDir, codes, tests) {
    const sets = await readAll(stateDir);
    for (const set of sets) {
        if (codes.includes(set.code))
            set.tests = [...(set.tests ?? []), ...tests];
    }
    await writeAll(stateDir, sets);
}
