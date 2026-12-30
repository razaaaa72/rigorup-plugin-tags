// A source PDF with real figures (photographs, micrographs, graphs, diagrams) and a faked Rigorup, for the picture
// rules. The "photographs" are made here: textured pixels, no copyrighted material. Not a test file itself.
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { createCanvas } from "@napi-rs/canvas";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../../dist/server.js";
import { explained } from "./explained.js";
import { notesPdf } from "./job.js";
import { person } from "./person.js";

export const COURSE = "11111111-1111-4111-8111-111111111111", MODULE = "22222222-2222-4222-8222-222222222222";
export const SUB = "33333333-3333-4333-8333-333333333333", MICRO = "55555555-5555-4555-8555-555555555555";
const TREE = [{ id: MODULE, title: "Science", sub_modules: [{ id: SUB, title: "Motion and cells", micro_modules: [{ id: MICRO, title: "Basics" }] }] }];

const random = (seed) => () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
/** Textured art, as a camera or a microscope gives. */
export function photo(seed, { grey = false, w = 420, h = 300 } = {}) {
    const c = createCanvas(w, h), g = c.getContext("2d"), r = random(seed);
    g.fillStyle = grey ? "#a8a8a8" : "#8a7a5a"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 14; i++) {
        const v = Math.floor(60 + r() * 130);
        g.fillStyle = grey ? `rgb(${v},${v},${v})` : `rgb(${v},${Math.floor(v * 0.8)},${Math.floor(v * 0.5)})`;
        g.beginPath(); g.ellipse(r() * w, r() * h, 20 + r() * 70, 15 + r() * 50, r() * 3, 0, 7); g.fill();
    }
    const im = g.getImageData(0, 0, w, h);
    for (let i = 0; i < im.data.length; i += 4) {
        const n = (r() - 0.5) * 70;
        for (let k = 0; k < 3; k++) im.data[i + k] = Math.max(0, Math.min(255, im.data[i + k] + n));
    }
    g.putImageData(im, 0, 0);
    return c;
}
export function graphArt(seed) {
    const c = createCanvas(420, 300), g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, 420, 300); g.strokeStyle = "#000"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(40, 20); g.lineTo(40, 260); g.lineTo(400, 260); g.stroke();
    g.beginPath(); g.moveTo(40, 260); g.lineTo(160, 200 - seed * 7); g.lineTo(280, 120); g.lineTo(390, 60 + seed * 5); g.stroke();
    return c;
}
export function diagramArt(seed) {
    const c = createCanvas(420, 300), g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, 420, 300); g.strokeStyle = "#000"; g.lineWidth = 2;
    for (let i = 0; i < 4; i++) { g.strokeRect(40 + i * 85, 80 + ((seed + i) % 3) * 30, 60, 60); g.beginPath(); g.moveTo(100 + i * 85, 120); g.lineTo(125 + i * 85, 120); g.stroke(); }
    return c;
}
const escape = (s) => String(s).replace(/([\\()])/g, "\\$1");
/** A PDF whose pages have text lines and pictures: {lines: [], art: [{canvas, x, y, w, h}]} in points from the bottom left. */
export function figurePdf(name, pages) {
    const objects = [null, null, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
    const add = (body) => objects.push(Buffer.isBuffer(body) ? body : Buffer.from(body));
    const stream = (dict, data) => Buffer.concat([Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`), data, Buffer.from("\nendstream")]);
    const kids = [];
    for (const { lines = [], art = [] } of pages) {
        const images = art.map(({ canvas }) => {
            const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height), rgb = Buffer.alloc(canvas.width * canvas.height * 3);
            for (let i = 0, j = 0; i < data.length; i += 4) { rgb[j++] = data[i]; rgb[j++] = data[i + 1]; rgb[j++] = data[i + 2]; }
            return add(stream(`/Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`, deflateSync(rgb)));
        });
        const ops = [...(lines.length ? ["BT /F1 11 Tf 14 TL 50 780 Td", ...lines.map((l, i) => `${i ? "T* " : ""}(${escape(l)}) Tj`), "ET"] : []),
            ...art.map(({ x = 90, y = 380, w = 400, h = 285 }, i) => `q ${w} 0 0 ${h} ${x} ${y} cm /I${i} Do Q`)].join("\n");
        const content = add(stream("", Buffer.from(ops)));
        kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> /XObject << ${images.map((n, i) => `/I${i} ${n} 0 R`).join(" ")} >> >> /Contents ${content} 0 R >>`));
    }
    objects[0] = "<< /Type /Catalog /Pages 2 0 R >>";
    objects[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
    const chunks = [Buffer.from("%PDF-1.4\n")], offsets = [];
    let at = chunks[0].length;
    const push = (b) => { chunks.push(b); at += b.length; };
    objects.forEach((body, i) => { offsets.push(at); push(Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(body), Buffer.from("\nendobj\n")])); });
    const xref = at;
    push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
    const path = join(mkdtempSync(join(tmpdir(), "rigorup-figures-")), name);
    writeFileSync(path, Buffer.concat(chunks));
    return path;
}
export const words = (n) => `Explain how reference process number ${n} changes the motion of the object described`;
const ART = { PHOTO: (n) => photo(n), PHOTOMICROGRAPH: (n) => photo(n, { grey: true }), ELECTRON_MICROGRAPH: (n) => photo(n + 50, { grey: true }), GRAPH: graphArt };
/** A source of `count` numbered questions; the first ones each have a page and a figure of the given category. */
export function sourceWith(categories, count) {
    const pages = categories.map((c, i) => ({ lines: [`${i + 1} ${words(i + 1)}. [2]`], art: [{ canvas: (ART[c] ?? diagramArt)(i + 1) }] }));
    for (let n = categories.length + 1; n <= count; n += 10)
        pages.push({ lines: Array.from({ length: Math.min(10, count - n + 1) }, (_, i) => `${n + i} ${words(n + i)}. [2]`) });
    const path = figurePdf("exam-questions.pdf", pages);
    const pageOf = (n) => n <= categories.length ? n : categories.length + 1 + Math.floor((n - categories.length - 1) / 10);
    return { path, pages: pages.length, ref: (n) => ({ pdf: path, page: pageOf(n), question: String(n), quote: words(n) }) };
}
/** A faked Rigorup that keeps questions, pictures and tests. */
export function world() {
    const stored = new Map(), inserts = [], uploads = [];
    const id = (a, b) => { const h = createHash("sha256").update(`${a}/${b}`).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };
    const ctx = {
        config: { env: "test", apiHost: "api.example.test", apiUrl: "https://api.example.test", supabaseUrl: "https://sb.example.test", supabaseAnonKey: "anon", stateDir: mkdtempSync(join(tmpdir(), "rigorup-world-")) },
        session: { status: async () => ({ signedIn: true, profile: { userId: "u1", email: "reviewer@example.test", role: "teacher", organizationId: "org1" } }) },
        api: {
            getCourseTree: async () => ({ course_id: COURSE, course_name: "British Edexcel GCSE Physics Foundation", modules: TREE }),
            importQuestions: async (request) => ({ ok: true, warnings: [], saved: request.questions.map((row, i) => {
                const { question_type, key, ...rest } = row, q = id(request.upload_id, key ?? i), created = !stored.has(q);
                stored.set(q, { id: q, type: question_type, ...rest, course_id: COURSE, module_id: MODULE, updated_at: "2026-12-30T10:00:00Z" });
                return { index: i, id: q, created };
            }) }),
            getQuestion: async (q) => (stored.has(q) ? structuredClone(stored.get(q)) : null),
            getTrees: async (ids) => ids.map((q) => stored.get(q)).filter(Boolean).map((q) => structuredClone(q)),
            getQuestionRows: async (ids) => ids.filter((q) => stored.has(q)).map((q) => ({ id: q, course_id: COURSE, paragraph_id: null })),
            editParts: async (q, request) => { for (const { id: _, ...p } of request.parts) Object.assign(stored.get(q), p); return { ok: true, warnings: [] }; },
            saveTree: async (request) => { const q = id("tree", stored.size); stored.set(q, { id: q, ...request.tree, course_id: COURSE, updated_at: "2026-12-30T10:00:00Z" }); return { ok: true, id: q, warnings: [] }; },
            updateTree: async (request) => { stored.set(request.tree.id, { ...stored.get(request.tree.id), ...request.tree }); return { ok: true, warnings: [] }; },
            getCourseForTests: async () => ({ id: COURSE, subject: "Physics", marking_schema: null, marking_schema_id: null, course_structure: { modules: TREE } }),
            listTests: async () => inserts.map((t, i) => ({ id: `test-${i + 1}`, description: t.description, status: t.status })),
            insertTest: async (row) => { inserts.push(row); return { id: `test-${inserts.length}` }; },
            publishTest: async () => { },
            getTestEvidence: async (_c, ids) => inserts.map((row, i) => ({ ...row, id: `test-${i + 1}` })).filter((row) => ids.includes(row.id)),
            uploadPicture: async (png) => { uploads.push(png); return `https://sb.example.test/storage/v1/object/public/question-images/u1/p${uploads.length}.png`; },
            downloadPicture: async (url) => uploads[Number(/p(\d+)\.png/.exec(url)[1]) - 1],
        },
    };
    ctx.human = person(ctx);
    return { ctx, stored, inserts, uploads, human: ctx.human };
}
export async function open(ctx) {
    const server = createServer(() => ctx, null), [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const client = new Client({ name: "figure-test", version: "1.0.0" });
    await client.connect(b);
    const call = async (name, args = {}) => {
        const r = await client.callTool({ name, arguments: args });
        return { ok: !r.isError, text: r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n"), data: r.structuredContent, images: r.content.filter((c) => c.type === "image").length };
    };
    call.human = ctx.human;
    return { client, call };
}
const TOPICS = ["trolley", "cyclist", "parachute", "lift", "satellite", "sprinter", "train", "drone", "sledge", "ferry", "rocket", "skater", "tractor", "glider", "crane", "swimmer", "bus", "comet", "tram", "canoe",
    "rower", "marble", "pendulum", "conveyor", "helicopter"];
const ASKS = [["speeds up while its driving force stays larger than friction", "resultant force"], ["keeps a steady velocity on level ground", "balanced forces"]];
/** A complete new question n; each has its own subject, answer and options. */
export function mcq(n, extra = {}) {
    const what = TOPICS[(n - 1) % TOPICS.length], [ask, answer] = ASKS[Math.floor((n - 1) / TOPICS.length) % ASKS.length];
    const options = [`${answer} of the ${what}`, `mass of the ${what}`, `colour of the ${what}`, `age of the ${what}`];
    return { key: `q${n}`, title: `Motion of a ${what} ${n}`, content: `A ${what} ${ask}. Which quantity explains this ${what} behaviour best?`, question_type: "multiple_choice", difficulty: "easy",
        answer_options: options.map((t) => ({ text: t })), correct_answers: [0], explanation: explained(options, [0]), sub_module_id: SUB, micro_module_id: MICRO, syllabus_point: `2.${n} Forces and motion`, ...extra };
}
/** Reads both PDFs, starts a job and records the page count. */
export async function startJob(call, source, plan) {
    const notes = notesPdf();
    for (const path of [source.path, notes]) {
        const r = await call("read_pdf", { path, images: false });
        if (!r.ok) throw new Error(r.text);
    }
    for (let from_page = 1; from_page <= source.pages; from_page += 4) await call("read_pdf", { path: source.path, images: true, from_page });
    const started = await call("start_job", { course: COURSE, exam_questions_pdf: source.path, revision_notes_pdf: notes, plan_reason: "test plan", tables: 0, ...plan });
    const code = /job_code "(jb-[0-9a-f]{6})"/.exec(started.text)?.[1];
    if (!code) throw new Error(started.text);
    return { code, text: started.text };
}
/** Records one figure per category on its own page; returns the figure ids in order. */
export async function recordAll(call, code, categories, change = (f) => f) {
    const scan = await call("scan_source_figures", { job_code: code });
    const regions = [...scan.data.regions];
    for (let from = scan.data.next_from; from !== null;) { const next = await call("scan_source_figures", { job_code: code, from }); regions.push(...next.data.regions); from = next.data.next_from; }
    const kind = { PHOTO: "A photograph of an object", PHOTOMICROGRAPH: "A light micrograph of tissue", ELECTRON_MICROGRAPH: "An electron micrograph of an organelle", GRAPH: "A line graph of two quantities" };
    const figures = categories.map((category, i) => change({ region: regions.find((r) => r.page === i + 1).id, question: String(i + 1), category, description: kind[category] ?? "A simple labelled line drawing", assessment_purpose: "Read the figure to answer the question." }, i));
    const recorded = await call("record_source_figures", { job_code: code, figures });
    return { scan, recorded, regions, ids: (recorded.data?.recorded ?? []).map((f) => f.id) };
}
export const SVG = (n) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect x="${20 + n}" y="30" width="120" height="${60 + n * 3}" fill="none" stroke="black" stroke-width="3"/><line x1="150" y1="60" x2="${250 + n}" y2="60" stroke="black" stroke-width="3"/><text x="260" y="65" font-size="18">P${n}</text></svg>`;
export const draw = (call, job_code, n, figure_ids, extra = {}) => call("draw_picture", { job_code, ...(figure_ids ? { figure_ids } : {}), layout: "single", panels: [{ kind: "diagram", svg: SVG(n) }], ...extra });
export const linkOf = (r) => /https:\/\/sb\.example\.test\S+?\.png/.exec(r.text)?.[0];
export const save = (call, job_code, questions, extra = {}) => call("save_questions", { course: COURSE, job_code, questions, ...extra });
/** Imports art as a candidate for the figure on page n; with question: has it approved for that question and uploaded. */
export async function candidate(call, source, code, n, canvas, { question = null, origin = "manual", expert = true, ...extra } = {}) {
    const image_path = join(mkdtempSync(join(tmpdir(), "rigorup-candidate-")), "candidate.png");
    writeFileSync(image_path, await canvas.encode("png"));
    const imported = await call("import_picture_candidate", { path: source.path, page: n, box: { left: 0.12, top: 0.18, right: 0.86, bottom: 0.57 }, reference_kind: "micrograph", visual_brief: "Keep the visible structures of the source figure.", image_path, origin, job_code: code, ...extra });
    if (!imported.ok || !question) return imported;
    const who = { candidate_id: imported.data.candidate_id, sha256: imported.data.sha256 };
    const reviewed = await call("review_picture_candidate", { ...who, question_key: String(question.key), assessed_features_preserved: true, labels_correct: true, scale_accurate: true, answer_consistent: true, originality_checked: true,
        question_text: question.content, expected_answer: question.answer_options[question.correct_answers[0]].text, notes: "Simulated expert approval in an offline test.",
        reviewed_question: { content: question.content, question_type: question.question_type, answer_options: question.answer_options, correct_answers: question.correct_answers } });
    if (!reviewed.ok) return reviewed;
    await call.human.approve(call, { expert });
    const uploaded = await call("upload_picture_candidate", { ...who, confirmed_upload: true });
    return { ...uploaded, url: uploaded.data?.url, ...who };
}
export const PASS = Object.fromEntries(["category_match", "scientifically_correct", "structures_present", "complexity_adequate", "relative_positions", "labels_correct", "leader_lines_correct", "arrows_correct", "units_and_scale", "image_quality", "readable", "question_consistent", "answer_consistent", "answer_not_disclosed", "same_skill_assessed", "no_artefacts", "original"].map((c) => [c, "pass"]));
export async function compare(call, job_code, key, checks = PASS) {
    const seen = await call("review_question_picture", { job_code, key });
    if (!seen.ok) return seen;
    return call("review_question_picture", { job_code, key, checks, note: "Compared the structures, labels and answer with the source." });
}
/** Both review stages of one save: every answer agrees with the key, except those of the review numbers in wrong. */
export async function review(call, saved, { wrong = [], checks = null } = {}) {
    const review_code = /review_code "(rv-[0-9a-f]{6})"/.exec(saved.text)[1], count = saved.data.confirmed_count;
    for (let from = 1; from <= count; from += 8) {
        const sheet = (await call("review_questions", { review_code, from })).text;
        const answers = sheet.split(/\n(?=Review \d+\.)/).flatMap((b) => { const n = /^Review (\d+)\./.exec(b)?.[1], choice = /^([P-Z])\) (?:resultant force|balanced forces) of the/m.exec(b)?.[1]; return n && choice ? [wrong.includes(Number(n)) ? { number: Number(n), choice: choice === "P" ? "Q" : "P", syllabus: "in", note: "Two options are correct." } : { number: Number(n), choice, syllabus: "in" }] : []; });
        const r = await call("check_review_answers", { review_code, answers });
        if (!r.ok) throw new Error(r.text);
    }
    if (checks) return checks(review_code);
    const r = await call("check_explanations", { review_code, checks: Array.from({ length: count }, (_, i) => ({ number: i + 1, explanation: "consistent", reference: "similar", same_as: [] })) });
    if (!r.ok) throw new Error(r.text);
    return /"(qs-[0-9a-f]{6})"/.exec(saved.text)[1];
}
