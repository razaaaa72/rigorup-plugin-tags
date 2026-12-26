import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { UserFacingError } from "../errors.js";
import { fileLock } from "../auth/lock.js";
/**
 * A question set: the questions one save call saved, kept on this computer (<stateDir>/sets.json) so create_tests
 * can make their tests. Its kind says which tests:
 * - "topic": new MCQs from exam questions and revision notes -> four Focused tests per sub-module;
 * - "practice": questions adapted from a past paper -> one "Month Year Paper N Code";
 * - "past_paper": questions copied from a past paper with its mark scheme -> one "Month Year Paper N Code".
 */
const FILE = "sets.json";

async function readAll(stateDir) {
    try {
        const data = JSON.parse(await readFile(join(stateDir, FILE), "utf8"));
        if (!Array.isArray(data?.sets)) throw new Error("Invalid sets file");
        return data.sets;
    }
    catch (error) {
        if (error.code === "ENOENT") return [];
        throw new UserFacingError("The local question-set records could not be read. Preserve the file and inspect it before retrying.");
    }
}
async function writeAll(stateDir, sets) {
    await mkdir(stateDir, { recursive: true, mode: 0o700 });
    const file = join(stateDir, FILE);
    const temp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
    await writeFile(temp, `${JSON.stringify({ sets: sets }, null, 1)}\n`, { mode: 0o600 });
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
    return fileLock(stateDir, "sets.lock")(async () => {
        const sets = await readAll(stateDir);
        let code;
        do { code = `qs-${randomBytes(3).toString("hex")}`; } while (sets.some((s) => s.code === code));
        sets.push({ code, created_at: new Date().toISOString(), course_id: courseId, kind, paper: paper ?? null, ids, review_code: reviewCode ?? null, ai_drafted: aiDrafted, sub_modules: [...new Set(subModules)], job_code: jobCode, tests: [], ...extra });
        await writeAll(stateDir, sets);
        return code;
    });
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
    return fileLock(stateDir, "sets.lock")(async () => {
        const sets = await readAll(stateDir);
        for (const set of sets) {
            if (codes.includes(set.code)) {
                set.tests = [...new Map([...(set.tests ?? []), ...tests].map((t) => [t.id, t])).values()];
                if (tests.some((t) => t.name === set.pending_test?.name)) delete set.pending_test;
            }
        }
        await writeAll(stateDir, sets);
    });
}

/** Persist only classification fields after the caller verifies the job and backend ownership. */
export async function repairSetClassifications(stateDir, repairs) {
    if (!repairs.length) return;
    return fileLock(stateDir, "sets.lock")(async () => {
        const sets = await readAll(stateDir);
        for (const { before, kind, paper } of repairs) {
            const current = sets.find((s) => s.code === before.code);
            if (!current || JSON.stringify(current) !== JSON.stringify(before))
                throw new UserFacingError("Question-set records changed during recovery. Retry the read-only check first.");
            current.kind = kind;
            current.paper = paper;
            current.inventory = true;
        }
        await writeAll(stateDir, sets);
    });
}

/** Record an intent before a platform insert so a timeout cannot trigger a blind duplicate. */
export async function setPendingTest(stateDir, codes, intent) {
    return fileLock(stateDir, "sets.lock")(async () => {
        const sets = await readAll(stateDir);
        for (const set of sets.filter((s) => codes.includes(s.code))) {
            if (intent && set.pending_test && JSON.stringify(set.pending_test) !== JSON.stringify(intent))
                throw new UserFacingError("A previous test creation is unresolved. Check the course Tests tab first.");
            if (intent) set.pending_test = intent;
            else delete set.pending_test;
        }
        await writeAll(stateDir, sets);
    });
}
