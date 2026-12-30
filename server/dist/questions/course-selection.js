import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { fileLock } from "../auth/lock.js";
import { UserFacingError } from "../errors.js";
import { ask } from "../approval/queue.js";

const file = dir => join(dir, "course-selection.json");
const normalize = value => String(value ?? "").trim().toLowerCase().replace(/\s+/g," ");
/** Letters and digits only, in any script: "Biology No Tier (9700)" and "biologyNoTier 9700" are the same name. */
const squash = value => String(value ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu,"");
const fields = new Set(["title","board","qualification","tier","status","code","id"]);

/** A course name, with the status people paste after it from a course list, e.g. "... (9700)(draft)". */
function namedCourse(name) {
    const match=/^(.*\S)\s*\((draft|published|archived)\)$/i.exec(name);
    return match ? {query:match[1],status:match[2],explicit:false} : {query:name,explicit:false};
}
/** Explicit qualifiers are separated by |, for example Biology 9700 | qualification=A Level. */
export function parseCourseSelector(input) {
    const pieces=String(input).split("|").map(x=>x.trim()).filter(Boolean);
    if(pieces.length<2 && !/^(title|board|qualification|tier|status|code|id)=/i.test(pieces[0]??""))
        return namedCourse(String(input).trim());
    const selector={explicit:true};
    for(const piece of pieces) {
        const match=/^([a-z]+)=(.+)$/i.exec(piece);
        const key=match?match[1].toLowerCase():"title", value=(match?match[2]:piece).trim();
        if(!fields.has(key) || !value || selector[key]) throw new UserFacingError("Use one title, code, board, qualification, tier, status or id per course selector.");
        selector[key]=value;
    }
    if(!selector.title && !selector.code && !selector.id)
        throw new UserFacingError("Include an exact course title, syllabus code or ID.");
    return {...selector,query:selector.title??selector.code??selector.id};
}
/** Searches by the words of the name; when joined words find nothing, by its syllabus code. */
export async function searchCourses(api,org,selector) {
    const rows=await api.findCourses(org,selector.query);
    const code=/\(([a-z]{0,4}\d[a-z0-9]{1,5})\)|\b(\d{4})\b/i.exec(selector.query);
    if(rows.length || !code || selector.id) return rows;
    return api.findCourses(org,code[1]??code[2]);
}
export function matchingCourses(rows,selector) {
    const title=selector.explicit?selector.title:selector.query;
    return rows.filter(row=>{
        if(title && normalize(row.title)!==normalize(title) && squash(row.title)!==squash(title)) return false;
        for(const key of ["board","qualification","tier","status"])
            if(selector[key] && normalize(row[key])!==normalize(selector[key])) return false;
        if(selector.id && normalize(row.id)!==normalize(selector.id)) return false;
        if(selector.code) {
            const escaped=selector.code.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
            if(!new RegExp("(^|[^a-z0-9])"+escaped+"([^a-z0-9]|$)","i").test(String(row.title??""))) return false;
        }
        return true;
    });
}
/** The course a name means: the only match, or the only one that is not archived. Null when a person must choose. */
export function onlyCourse(rows,selector) {
    if(rows.length>=20) return null;
    const matches=matchingCourses(rows,selector), live=matches.filter(row=>row.status?.trim().toLowerCase()!=="archived");
    return live.length===1 ? live[0] : null;
}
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
        if (rows.length > 1) entry.latest = rows.map((row) => row.id.toLowerCase());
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
    if (!entry?.candidates[id] || entry.confirmed.includes(id)) return;
    // Only the courses of the latest search, or this one alone when it came from an earlier one.
    await askCourse(dir, org, (entry.latest?.includes(id) ? entry.latest : [id]).map((c) => entry.candidates[c]));
    throw new UserFacingError(`This course was part of an ambiguous or archived search, so a person must confirm it. ${CHOOSE_NEXT}`);
}
export const CHOOSE_NEXT = "Call request_human_approval: the reviewer picks the course on that page in their browser. Then send the same call again with the course_id it gives.";
/** Puts the choice between these courses on the approval page. */
export const askCourse = (dir, org, rows) => ask(dir, { id: `course:${org}`, kind: "course", snapshot: { asks: "Which course are the questions for?",
    courses: rows.map((c) => ({ id: c.id.toLowerCase(), title: c.title, details: [c.board, c.qualification, c.tier, c.status].filter(Boolean).join(", ") })) } });
export async function confirmCandidate(dir, id) {
    await update(dir, data => {
        const entries = Object.values(data).filter(entry => entry.candidates[id]);
        if (entries.length !== 1) throw new UserFacingError("The course ID must identify one recorded candidate.");
        if (!entries[0].confirmed.includes(id)) entries[0].confirmed.push(id);
    });
}
