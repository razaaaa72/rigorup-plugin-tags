import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileLock } from "../auth/lock.js";
import { UserFacingError } from "../errors.js";
/**
 * RigorUp for a practice run: the course is read from RigorUp as usual, and everything a run would write (questions,
 * pictures, tests) is kept in a file on this computer instead. Every method is named here on purpose: one this class
 * does not know is refused, so a write added to the real client later can never slip through to RigorUp.
 */
const READS = ["getCourseTree", "getCourseRubric", "findCourses", "getCourseById", "getCourseForTests", "getDiagnosticOrgType"];
const uuidOf = (...parts) => { const h = createHash("sha256").update(parts.join("/")).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const words = (text) => String(text ?? "").toLowerCase().split(/\s+/).filter(Boolean);
const nodes = (tree) => [tree, ...(Array.isArray(tree.parts) ? tree.parts.flatMap(nodes) : [])];
export function practiceApi(real, { stateDir, supabaseUrl }) {
    const dir = join(stateDir, "practice"), file = join(dir, "rigorup.json"), pictures = join(dir, "pictures");
    const base = `${supabaseUrl}/storage/v1/object/public/question-images/practice/`;
    const read = async () => {
        try { return JSON.parse(await readFile(file, "utf8")); }
        catch (error) { if (error.code === "ENOENT") return { questions: {}, passages: {}, tests: [] }; throw new UserFacingError("The practice record on this computer cannot be read."); }
    };
    const change = (work) => fileLock(stateDir, "practice.lock")(async () => {
        const all = await read(), out = await work(all), temp = `${file}.${randomUUID()}`;
        await mkdir(dir, { recursive: true, mode: 0o700 });
        await writeFile(temp, JSON.stringify(all), { mode: 0o600 });
        await rename(temp, file);
        return out;
    });
    // updated_at must differ after every change: it is how an edit notices that the question moved on.
    const stamp = (old) => new Date(Math.max(Date.now(), old ? Date.parse(old) + 1 : 0)).toISOString();
    const missing = { ok: false, problems: [], reason: "question_not_found", message: "That question is not in the practice record." };
    const stale = { ok: false, problems: [], reason: "stale", message: "Someone changed the question at the same time." };
    const moved = (before, request) => request.if_updated_at && Date.parse(request.if_updated_at) !== Date.parse(before.updated_at);
    const api = {
        practice: true,
        importQuestions: (request) => change((all) => ({ ok: true, warnings: [], saved: request.questions.map((row, index) => {
            const { question_type, key, passage_key, ...rest } = row, id = uuidOf(request.upload_id ?? randomUUID(), key ?? index), before = all.questions[id];
            const passage = (request.passages ?? []).find((p) => p.key === passage_key);
            if (passage) all.passages[uuidOf(request.upload_id ?? "", "passage", passage.key)] = passage.content ?? "";
            all.questions[id] = { id, type: question_type, status: "draft", ...rest, course_id: request.course_id ?? before?.course_id ?? null, paragraph_id: passage ? uuidOf(request.upload_id ?? "", "passage", passage.key) : null, updated_at: stamp(before?.updated_at) };
            return { index, id, created: !before };
        }) })),
        saveTree: (request) => change((all) => {
            const withIds = (node) => ({ ...node, id: node.id ?? randomUUID(), ...(Array.isArray(node.parts) ? { parts: node.parts.map(withIds) } : {}) });
            const tree = { ...withIds(request.tree), status: "draft", course_id: request.course_id, paragraph_id: request.passage ? randomUUID() : null, updated_at: stamp() };
            if (request.passage) all.passages[tree.paragraph_id] = request.passage.content ?? "";
            all.questions[tree.id] = tree;
            return { ok: true, id: tree.id, created: true, warnings: [] };
        }),
        updateTree: (request) => change((all) => {
            const before = all.questions[request.tree?.id];
            if (!before) return missing;
            if (moved(before, request)) return stale;
            all.questions[before.id] = { ...before, ...request.tree, updated_at: stamp(before.updated_at) };
            return { ok: true, id: before.id, created: false, warnings: [] };
        }),
        editParts: (id, request) => change((all) => {
            const tree = all.questions[id];
            if (!tree) return missing;
            if (moved(tree, request)) return stale;
            for (const { id: part, ...changes } of request.parts ?? []) {
                const node = nodes(tree).find((n) => n.id === part);
                if (!node) return missing;
                Object.assign(node, changes);
            }
            tree.updated_at = stamp(tree.updated_at);
            return { ok: true, id, warnings: [] };
        }),
        getQuestion: async (id) => (await read()).questions[id] ?? null,
        getTrees: async (ids) => { const { questions } = await read(); return ids.map((id) => questions[id]).filter(Boolean); },
        getQuestionRows: async (ids) => { const { questions } = await read(); return ids.filter((id) => questions[id]).map((id) => ({ id, course_id: questions[id].course_id, paragraph_id: questions[id].paragraph_id ?? null })); },
        getQuestionRow: async (id) => (await read()).questions[id] ?? null,
        getPassages: async (ids) => { const { passages } = await read(); return new Map(ids.filter((id) => id in passages).map((id) => [id, passages[id]])); },
        findQuestions: async (_organisation, title, courseId) => Object.values((await read()).questions).filter((q) => (!courseId || q.course_id === courseId) && words(title).every((w) => String(q.title ?? "").toLowerCase().includes(w)))
            .map((q) => ({ id: q.id, title: q.title ?? null, status: q.status, question_type: q.type ?? null, course_id: q.course_id, created_at: q.updated_at })).slice(0, 20),
        listCourseQuestions: async (courseId) => Object.values((await read()).questions).filter((q) => q.course_id === courseId),
        listPartRoots: async (courseId) => new Set(Object.values((await read()).questions).filter((q) => q.course_id === courseId && q.parts?.length).map((q) => q.id)),
        listTests: async (courseId) => (await read()).tests.filter((t) => t.course_id === courseId).map(({ id, description, status }) => ({ id, description, status })),
        getTestEvidence: async (courseId, ids) => (await read()).tests.filter((t) => t.course_id === courseId && ids.includes(t.id)),
        insertTest: (row) => change((all) => { const id = randomUUID(); all.tests.push({ ...row, id }); return { id }; }),
        publishTest: async () => { throw new UserFacingError("This is a practice run: nothing is published."); },
        uploadPicture: async (png) => {
            const name = `${createHash("sha256").update(png).digest("hex").slice(0, 32)}.png`;
            await mkdir(pictures, { recursive: true, mode: 0o700 });
            await writeFile(join(pictures, name), png, { mode: 0o600 });
            return base + name;
        },
        downloadPicture: async (url) => {
            const name = String(url).startsWith(base) ? String(url).slice(base.length) : null;
            if (!name || !/^[a-f0-9]{32}\.png$/.test(name)) throw new UserFacingError("This picture is not in the practice record.");
            return readFile(join(pictures, name));
        },
    };
    for (const name of READS) if (typeof real[name] === "function") api[name] = (...args) => real[name](...args);
    return new Proxy(api, { get(target, name) {
        if (name in target || typeof name === "symbol" || name === "then") return target[name];
        return () => { throw new UserFacingError(`"${String(name)}" is not available in a practice run. Nothing was sent to RigorUp.`); };
    } });
}
