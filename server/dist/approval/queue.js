import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { fileLock } from "../auth/lock.js";
import { UserFacingError } from "../errors.js";
import { digestOf } from "./signing.js";
/**
 * What waits for a person. The AI can put items here and read them; only the approval page can decide them.
 * Item: {id, kind, job_code, snapshot, digest, status: pending | approved | rejected | used, decision, at}.
 */
const file = (stateDir) => join(stateDir, "human-approvals.json");
async function readAll(stateDir) {
    let text;
    try { text = await readFile(file(stateDir), "utf8"); }
    catch (error) { if (error.code === "ENOENT") return []; throw error; }
    try { return JSON.parse(text).items ?? []; }
    catch { throw new UserFacingError(`The approval record ${file(stateDir)} is damaged. Keep a copy, move it away, then ask for the approvals again.`); }
}
const change = (stateDir, work) => fileLock(stateDir, "human-approvals.lock")(async () => {
    const items = await readAll(stateDir), out = await work(items);
    await mkdir(stateDir, { recursive: true, mode: 0o700 });
    const temp = `${file(stateDir)}.${randomUUID()}`;
    await writeFile(temp, JSON.stringify({ version: 1, items }), { mode: 0o600 });
    await rename(temp, file(stateDir));
    return out;
});
/** Asks a person. The same request stays as it is; a changed one replaces the old and waits again. */
export const ask = (stateDir, { id, kind, job_code = null, snapshot }) => change(stateDir, (items) => {
    const digest = digestOf({ id, kind, job_code, snapshot }), at = items.findIndex((i) => i.id === id);
    if (at >= 0 && items[at].digest === digest && items[at].status === "pending") return items[at];
    const item = { id, kind, job_code, snapshot, digest, status: "pending", decision: null, at: new Date().toISOString() };
    if (at < 0) items.push(item); else items[at] = item;
    return item;
});
export const settle = (stateDir, id, digest, status, decision) => change(stateDir, (items) => {
    const item = items.find((i) => i.id === id && i.digest === digest);
    if (!item) return null;
    Object.assign(item, { status, decision, settled_at: new Date().toISOString() });
    return item;
});
/** Uses up an approval, once: false when it is no longer there to use. */
export const consume = (stateDir, id, digest) => change(stateDir, (items) => {
    const item = items.find((i) => i.id === id && i.digest === digest && i.status === "approved");
    if (item) Object.assign(item, { status: "used", decision: { ...item.decision, used_at: new Date().toISOString() } });
    return Boolean(item);
});
/** Marks what the page showed, so the same undecided items do not open it again. */
export const markShown = (stateDir, digests) => change(stateDir, (items) => { for (const i of items) if (digests.includes(i.digest)) i.shown_at = new Date().toISOString(); });
/** job_code null: only what belongs to no job, such as the choice of a course; left out: everything. */
export async function itemsOf(stateDir, { job_code, status = null } = {}) {
    return (await readAll(stateDir)).filter((i) => (job_code === undefined || (i.job_code ?? null) === job_code) && (!status || i.status === status));
}
export const findItem = async (stateDir, id) => (await readAll(stateDir)).find((i) => i.id === id) ?? null;
