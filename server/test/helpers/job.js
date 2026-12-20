// A question job for tests: a real reference PDF (read with read_pdf, as the AI must), start_job, and a verified
// reference for each new question. Not a test file itself.
import { writePdf } from "./pdf.js";

const text = (result) => result.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");

/** The printed words of reference question n, as it appears in the reference PDF. */
export const referenceWords = (n) => `Explain how reference process number ${n} changes the rate of the reaction described`;

/** A reference PDF of `count` numbered questions, ten per page. Returns its path. */
export function referencePdf(count = 60, name = "exam-questions.pdf") {
    const pages = [];
    for (let n = 1; n <= count; n++) {
        const page = Math.floor((n - 1) / 10);
        (pages[page] ??= []).push(`${n} ${referenceWords(n)}. [2]`);
    }
    return writePdf(name, pages.length ? pages : [[]]);
}

/** The reference for question n of a PDF made by referencePdf. */
export const referenceTo = (pdf, n) => ({ pdf, page: Math.floor((n - 1) / 10) + 1, question: String(n), quote: referenceWords(n) });

/**
 * Reads the reference PDF with read_pdf and starts a job. plan: start_job's arguments besides course and
 * reference_pdfs (e.g. {count: 3, easy: 3, medium: 0, hard: 0, images: 0, tables: 0, plan_reason: "test"}).
 * Returns {code, pdf, ref(n)}.
 */
export async function startTestJob(client, course, plan = {}, { pdf = referencePdf() } = {}) {
    const read = await client.callTool({ name: "read_pdf", arguments: { path: pdf, images: false } });
    if (read.isError)
        throw new Error(text(read));
    const started = await client.callTool({ name: "start_job", arguments: { course, reference_pdfs: [pdf], ...plan } });
    const code = /job_code "(jb-[0-9a-f]{6})"/.exec(text(started))?.[1];
    if (!code)
        throw new Error(`no job code in: ${text(started)}`);
    return { code, pdf, ref: (n) => referenceTo(pdf, n), text: text(started) };
}

const MARKDOWN_TABLE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const hasTable = (content) => String(content ?? "").split(/\r?\n/).some((line, i, lines) => i > 0 && MARKDOWN_TABLE.test(line) && lines[i - 1].trim().startsWith("|"));

/**
 * The client, with every save_questions call of new questions (source ai_generated) that sends no job_code made
 * inside a job of its own, as 0.9.0 requires: a job whose plan is exactly that call's questions (difficulty, pictures,
 * tables; a question with no difficulty is sent as medium), and a verified reference in a real PDF for each question
 * that has none (or only the old typed text). Tests written before jobs keep checking what they checked.
 */
export function withJobs(client) {
    const callTool = client.callTool.bind(client);
    const wrapped = async (request, ...rest) => {
        const args = request?.arguments ?? {};
        if (request?.name !== "save_questions" || (args.source ?? "ai_generated") !== "ai_generated" || args.job_code || !Array.isArray(args.questions))
            return callTool(request, ...rest);
        const rows = args.questions.map((row) => (row && typeof row === "object" ? { ...row, difficulty: row.difficulty ?? "medium" } : row));
        const count = (test) => rows.filter((r) => r && test(r)).length;
        const pdf = referencePdf(Math.max(rows.length, 1));
        const read = await callTool({ name: "read_pdf", arguments: { path: pdf, images: false } });
        if (read.isError)
            return read;
        const plan = {
            count: rows.length,
            easy: count((r) => r.difficulty === "easy"),
            medium: count((r) => r.difficulty === "medium"),
            hard: count((r) => r.difficulty === "hard"),
            images: count((r) => typeof r.image_url === "string" && r.image_url.trim() !== ""),
            tables: count((r) => hasTable(r.content)),
            plan_reason: "test fixture: the plan is exactly this save's questions",
        };
        const started = await callTool({ name: "start_job", arguments: { course: args.course, reference_pdfs: [pdf], ...plan } });
        const code = /job_code "(jb-[0-9a-f]{6})"/.exec(text(started))?.[1];
        if (!code)
            return started;
        const questions = rows.map((row, i) => (row && typeof row === "object" && (row.reference === undefined || typeof row.reference === "string") ? { ...row, reference: referenceTo(pdf, i + 1) } : row));
        return callTool({ ...request, arguments: { ...args, questions, job_code: code } }, ...rest);
    };
    return new Proxy(client, { get: (target, prop) => (prop === "callTool" ? wrapped : Reflect.get(target, prop)) });
}
