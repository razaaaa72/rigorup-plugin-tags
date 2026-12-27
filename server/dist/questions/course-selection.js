import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { fileLock } from "../auth/lock.js";
import { UserFacingError } from "../errors.js";

const file = dir => join(dir, "course-selection.json");
async function read(dir) {
    try { return JSON.parse(await readFile(file(dir), "utf8")); }
    catch (error) {
        if (error.code === "ENOENT") return {};
        throw new UserFacingError("Course confirmation records could not be read. Preserve them before retrying.");
    }
}
async function update(dir, change) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    return fileLock(dir, "course-selection.lock")(async () => {
        const data = await read(dir);
        change(data);
        const temp = file(dir) + "." + randomUUID();
        await writeFile(temp, JSON.stringify(data), { mode: 0o600 });
        await rename(temp, file(dir));
    });
}
export async function recordCandidates(dir, org, rows) {
    if (!dir || !rows.length) return;
    await update(dir, data => {
        const existing = data[org];
        if (!existing && rows.length === 1 && rows[0].status?.toLowerCase() !== "archived") return;
        const entry = data[org] ??= { candidates: {}, confirmed: [] };
        for (const row of rows) {
            const previous = entry.candidates[row.id.toLowerCase()];
            if (!previous && rows.length === 1 && row.status?.toLowerCase() !== "archived") continue;
            if (previous && JSON.stringify(previous) !== JSON.stringify(row))
                entry.confirmed = entry.confirmed.filter(id => id !== row.id.toLowerCase());
            entry.candidates[row.id.toLowerCase()] = row;
        }
    });
}
export async function checkCourseConfirmation(dir, org, id) {
    if (!dir) return;
    const entry = (await read(dir))[org];
    if (entry?.candidates[id] && !entry.confirmed.includes(id))
        throw new UserFacingError("This course was part of an ambiguous or archived search. Ask the reviewer to confirm the exact course in the local course confirmation command before continuing.");
}
export async function confirmCandidate(dir, id) {
    await update(dir, data => {
        const entries = Object.values(data).filter(entry => entry.candidates[id]);
        if (entries.length !== 1) throw new UserFacingError("The course ID must identify one recorded candidate.");
        if (!entries[0].confirmed.includes(id)) entries[0].confirmed.push(id);
    });
}
export async function candidatesForConfirmation(dir) { return read(dir); }
