import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { readPdf } from "../pdf/reader.js";
/**
 * The PDFs read with read_pdf on this computer (<stateDir>/sources.json: path, page count, the pages read), and the
 * check of a new question's reference against the PDF itself: the reference PDF is one of the job's, was read, the
 * page exists and was read, and the question's number and the quoted words are on that page now. A page with no
 * text (a scan) cannot be checked in code: the reference is kept for the review but does not count as verified.
 * Whether the new question really mirrors the reference is judged in the review (check_explanations), not here.
 */
const FILE = "sources.json";
/** Canonical question identifiers: "Q 0 1", "01" and "1" all identify question 1. */
export const questionNumber = (value) => {
    const compact = String(value ?? "").trim().replace(/^q(uestion)?\s*/i, "").replace(/\s+/g, "").toLowerCase();
    return /^\d+$/.test(compact) ? compact.replace(/^0+(?=\d)/, "") : compact;
};
/** The top-level question number at the start of a reference label, optionally followed by a part label. */
export function questionNumberFromText(value) {
    const text = String(value ?? "").trim().replace(/^q(uestion)?\s*/i, "");
    const match = /^(\d{1,3}(?:[ \t]+\d{1,3})?)/.exec(text);
    return questionNumber(match?.[1] ?? text);
}
const KEEP = 100;
export const MIN_QUOTE_WORDS = 6;
async function readAll(stateDir) {
    try {
        const data = JSON.parse(await readFile(join(stateDir, FILE), "utf8"));
        return Array.isArray(data?.sources) ? data.sources : [];
    }
    catch {
        return [];
    }
}
async function writeAll(stateDir, sources) {
    await mkdir(stateDir, { recursive: true, mode: 0o700 });
    const file = join(stateDir, FILE);
    const temp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
    await writeFile(temp, `${JSON.stringify({ sources: sources.slice(-KEEP) }, null, 1)}\n`, { mode: 0o600 });
    await rename(temp, file);
}
export const pdfKey = (path) => resolve(String(path ?? "").trim());
const fileStamp = async (path) => {
    const info = await stat(path);
    return `${info.size}:${info.mtimeMs}`;
};
/** Notes that these pages of a PDF were read (and, for each page, whether it had any text). */
export async function recordRead(stateDir, path, pageCount, pages) {
    const sources = await readAll(stateDir);
    const key = pdfKey(path);
    const stamp = await fileStamp(key);
    let source = sources.find((s) => s.path === key);
    if (!source || source.file_stamp !== stamp) {
        if (source) sources.splice(sources.indexOf(source), 1);
        source = { path: key, file_stamp: stamp, page_count: pageCount, pages: [], scanned: [], visual_pages: [] };
        sources.push(source);
    }
    source.page_count = pageCount;
    source.read_at = new Date().toISOString();
    source.pages = [...new Set([...source.pages, ...pages.map((p) => p.number)])].sort((a, b) => a - b);
    source.scanned = [...new Set([...(source.scanned ?? []).filter((n) => !pages.some((p) => p.number === n)), ...pages.filter((p) => !p.text.trim()).map((p) => p.number)])];
    source.visual_pages = [...new Set([...(source.visual_pages ?? []), ...pages.filter((p) => p.image).map((p) => p.number)])].sort((a, b) => a - b);
    await writeAll(stateDir, sources.filter((s) => s !== source).concat(source));
}
export async function findSource(stateDir, path) {
    const key = pdfKey(path);
    const source = (await readAll(stateDir)).find((s) => s.path === key);
    if (!source) return null;
    try { return source.file_stamp === await fileStamp(key) ? source : null; }
    catch { return null; }
}
/** Lower case, letters and digits only, one space between words: how quotes and page text are compared. */
export const comparable = (text) => String(text ?? "").normalize("NFKC").toLowerCase().replace(/[‘’´`]/g, "'").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** True for an exam paper: its cover prints the paper's total marks, which exam questions and revision notes never do. */
export async function isPastPaper(path) {
    const cover = (await pageText(path, 1).catch(() => "")).replace(/\s+/g, " ");
    return /\b(?:total|maximum) (?:number of )?marks? (?:for|available for|on) this (?:question )?paper\b/i.test(cover) ||
        (/\bgeneral instructions\b/i.test(cover) && /\bmax(?:imum|\.)? ?marks?\b/i.test(cover));
}
/**
 * True for an exam paper answered only by choosing options: its cover titles the paper "Paper 1 Multiple Choice" or
 * sends the answers to a multiple choice answer sheet. The paper's number says nothing (Paper 1 is written in some
 * subjects), nor does a mention of multiple choice alone (a mixed paper has it too).
 */
export async function isMcqPaper(path) {
    if (!(await isPastPaper(path)))
        return false;
    const cover = (await pageText(path, 1)).replace(/\s+/g, " ");
    return /\bpaper \d+[a-z]?[\s:–—-]*multiple[ -]choice\b/i.test(cover) || /\bmultiple[ -]choice answer sheet\b/i.test(cover);
}
/** The text of one page, read again from the PDF now. */
export async function pageText(path, page) {
    const read = await readPdf(pdfKey(path), page, page, false);
    return read.pages[0]?.text ?? "";
}

/** Count explicit figure references by question. PDF text cannot establish the full visual count. */
export async function examImageEstimate(stateDir, path) {
    const source = await findSource(stateDir, path);
    if (!source || source.pages.length < source.page_count)
        return { count: 0, needs_review: true };
    const questions = new Set();
    let number = null;
    for (let page = 1; page <= source.page_count; page++) {
        let text;
        try { text = await pageText(path, page); } catch { continue; }
        for (const line of text.split(/\r?\n/)) {
            const start = /^\s*(\d{1,3})(?:[.)]\s*|\s+)(?=\(?[A-Za-z])/u.exec(line);
            if (start) number = start[1];
            if (number && /\b(?:Fig(?:ure|\.)\s*\d|diagram|graph|photograph|photo)\b/i.test(line))
                questions.add(number);
        }
    }
    return { count: questions.size, needs_review: true };
}

const QUESTION_START = /^(\d{1,3}(?:[ \t]+\d{1,3})?)(?:[.)]\s*|\s+)(?=["'\u2018\u201C]?\(?[A-Za-z])/u;
/** A line that ends a question's stem: an option (B to D; "A" also starts sentences), printed marks or a section heading. */
const STEM_END = /^[B-D](?:[.)]\s*|\s+)\S|\[\d{1,2}(?: marks?)?\]|^(?:easy|medium|hard|section)\b/i;
/**
 * The lines that begin with a question number, with the numbered lists printed inside questions marked. A list is a
 * run 1, 2, … that follows a question's number with nothing between them that ends its stem. inQuestion: the page
 * may open in the middle of a question of the page before.
 */
function numberedLines(lines, inQuestion = false) {
    const starts = [];
    for (const [i, raw] of lines.entries()) {
        const match = QUESTION_START.exec(raw.trim());
        if (match) starts.push({ i, number: questionNumber(match[1]), length: match[0].length, list: false });
    }
    const joined = (from, to) => !lines.slice(from, to).some((line) => STEM_END.test(line.trim()));
    for (let at = 0; at < starts.length; at++) {
        if (starts[at].number !== "1" || !(at ? joined(starts[at - 1].i, starts[at].i) : inQuestion && joined(0, starts[at].i)))
            continue;
        let end = at;
        while (starts[end + 1]?.number === String(end + 2 - at) && joined(starts[end].i, starts[end + 1].i)) end++;
        if (end > at)
            for (let k = at; k <= end; k++) starts[k].list = true;
        at = end;
    }
    return starts;
}
/**
 * The picture questions of a visual review: pages [{page, questions}], texts page -> its text. The same number on a
 * later page is another question when that page range prints the number again as a question (each section of an exam
 * question PDF restarts at 1); otherwise it is the same question running over the page. A page without text cannot
 * show that, so there a number that comes back after a gap counts as new. Returns [{page, question}], first pages only.
 */
export function countPictureQuestions(pages, texts) {
    const printed = new Map([...texts].map(([page, text]) => [page,
        new Set(numberedLines(String(text).split(/\r?\n/), page > 1).filter((s) => !s.list).map((s) => s.number))]));
    const found = [];
    const last = new Map();
    for (const { page, questions } of [...pages].sort((a, b) => a.page - b.page)) {
        for (const question of new Set(questions)) {
            const before = last.get(question);
            const between = before === undefined ? [] : Array.from({ length: page - before }, (_, i) => before + 1 + i);
            if (before === undefined || between.some((p) => printed.get(p)?.has(String(question))) ||
                (page - before > 1 && between.some((p) => !String(texts.get(p) ?? "").trim())))
                found.push({ page, question });
            last.set(question, page);
        }
    }
    return found;
}
/** Locate a quote inside a uniquely identified question/part. Unrecognised PDF layouts need human review. */
export function referenceAssociation(text, question, quote) {
    const rawLabel = String(question).trim().replace(/^q(uestion)?\s*/i, "").replace(/[ \t]+(?=\()/g, "");
    const label = /^(\d{1,3}(?:[ \t]+\d{1,3})?)((?:\([a-z]+\))*)$/i.exec(rawLabel);
    if (!label) return false;
    const parts = [...label[2].matchAll(/\(([a-z]+)\)/gi)].map((m) => m[1].toLowerCase());
    const lines = String(text).split(/\r?\n/);
    const wanted = questionNumber(label[1]);
    const numbered = numberedLines(lines);
    // Lists inside questions are not questions, unless nothing else on the page carries the number.
    const useLists = !numbered.some((s) => !s.list && s.number === wanted);
    const roots = new Map(numbered.filter((s) => useLists || !s.list).map((s) => [s.i, s]));
    const starts = [];
    let number = null;
    let path = [];
    for (let i = 0; i < lines.length; i++) {
        let line = lines[i].trim();
        const root = roots.get(i);
        if (root) {
            number = root.number;
            path = [];
            line = line.slice(root.length);
            starts.push({ i, number, path: [] });
        }
        const part = /^\(([a-z]+)\)\s*/i.exec(line);
        if (part && number !== null) {
            const p = part[1].toLowerCase();
            const roman = /^(?:ii|iii|iv|v|vi|vii|viii|ix|x)$/.test(p) ||
                (p === "i" && path.length > 0 && path.at(-1) !== "h");
            path = roman && path.length ? [path[0], p] : [p];
            starts.push({ i, number, path: [...path] });
        }
    }
    const matches = starts.filter((s) => s.number === wanted && s.path.join('.') === parts.join('.'));
    if (matches.length !== 1) return false;
    const start = matches[0];
    const end = starts.find((s) => s.i > start.i && (s.number !== start.number || s.path.length <= start.path.length));
    const block = comparable(lines.slice(start.i, end?.i ?? lines.length).join(" "));
    const words = comparable(quote);
    return Boolean(words && ` ${block} `.includes(` ${words} `));
}
/**
 * The page a question began on, when the quote is on a page the question runs over to and its number is printed only
 * before. The last question begun before that page must be the one named, with its number in sequence, and the quote
 * must stand before any other question begins. A page not read, or without text, in between ends the search.
 */
async function continuedFrom(pdf, source, page, text, ref, associate) {
    const label = /^(\d{1,3})((?:\([a-z]+\))*)$/i.exec(ref.question.replace(/^q(uestion)?\s*/i, "").replace(/\s+/g, ""));
    if (!label) return null;
    const wanted = questionNumber(label[1]);
    const lines = text.split(/\r?\n/);
    const next = numberedLines(lines, true).find((s) => !s.list);
    // A question may open with a number or a symbol ("5 0.25 mol of…"): any line that starts with the number after the
    // wanted one, or with 1 (a new section), ends it too.
    const after = lines.findIndex((l) => { const n = /^\s*(\d{1,3})(?!\d|[.,]\d|\s*[%°×+=/-])/.exec(l)?.[1]; return n !== undefined && [String(Number(wanted) + 1), "1"].includes(String(Number(n))); });
    let block = lines.slice(0, Math.min(next?.i ?? lines.length, after < 0 ? lines.length : after));
    if (!` ${comparable(block.join(" "))} `.includes(` ${comparable(ref.quote)} `)) return null;
    for (let from = page - 1; from >= 1; from--) {
        if (!source.pages.includes(from)) return null;
        const before = await pageText(pdf, from).catch(() => "");
        if (!before.trim()) return null;
        const own = before.split(/\r?\n/);
        const starts = numberedLines(own, from > 1).filter((s) => !s.list);
        if (!starts.length) { block = [...own, ...block]; continue; }
        const open = starts.at(-1), previous = starts.at(-2);
        if (open.number !== wanted || (previous && !["1", String(Number(previous.number) + 1)].includes(open.number))) return null;
        return associate([...own.slice(open.i), ...block].join("\n"), ref.question, ref.quote) ? from : null;
    }
    return null;
}
/** A question printed in fewer words than a quote needs ("2 Why are resources finite?") may be quoted whole. */
const wholeQuestion = (text, { question, quote }) => {
    const flat = (v) => v.replace(/^\W+/, "").replace(/\s+/g, " ").trim(), whole = flat(`${question} ${quote}`), lines = text.split(/\r?\n/);
    return quote.split(/\s+/).length >= 3 && /[?.]$/.test(whole) && lines.some((line, i) => [line, `${line} ${lines[i + 1] ?? ""}`].some((l) => flat(l) === whole));
};
/**
 * Checks one reference. Returns {problem} (the save is refused), or {verified, note, ref}: verified false with a
 * note when the page is a scan. allowed: the job's reference PDFs (resolved paths).
 */
export async function checkReference(stateDir, reference, allowed, { associate = referenceAssociation, refuse = null } = {}) {
    if (typeof reference === "string" || !reference || typeof reference !== "object")
        return { problem: 'reference must be {pdf, page, question, quote}: the reference PDF\'s full path, the page, the question\'s number as printed (e.g. "4(b)") and at least 6 of its words quoted exactly from that page. A typed description such as "p.3 Q4" cannot be checked.' };
    const pdf = pdfKey(reference.pdf);
    const name = basename(pdf);
    const page = Number(reference.page);
    const ref = { pdf, page, question: String(reference.question ?? "").trim(), quote: String(reference.quote ?? "").trim() };
    if (!allowed.includes(pdf))
        return { problem: `${name} is not one of this job's reference PDFs (start_job's reference_pdfs). Mirror a question of the job's reference PDFs, or start a job with this PDF too.` };
    const source = await findSource(stateDir, pdf);
    if (!source)
        return { problem: `${name} was not read with read_pdf on this computer: read it with read_pdf first.` };
    if (!Number.isInteger(page) || page < 1 || page > source.page_count)
        return { problem: `page ${reference.page} does not exist: ${name} has ${source.page_count} pages.` };
    if (!source.pages.includes(page))
        return { problem: `page ${page} of ${name} was not read with read_pdf: read it first, then give the reference from what is printed there.` };
    const outside = refuse?.(ref);
    if (outside)
        return { problem: outside };
    if (!ref.question)
        return { problem: 'give question: the reference question\'s number as printed, e.g. "4(b)" or "12".' };
    let text;
    try {
        text = await pageText(pdf, page);
    }
    catch {
        return { problem: `${name} could not be opened again to check page ${page}; is it still at ${pdf}?` };
    }
    if (!text.trim())
        return { verified: false, ref, note: `page ${page} of ${name} has no text (a scan), so its reference cannot be checked in code: it does not count as a verified reference. The review compares it by eye.` };
    const words = comparable(ref.quote).split(" ").filter(Boolean);
    if (words.length < MIN_QUOTE_WORDS && !wholeQuestion(text, ref))
        return { problem: `quote at least ${MIN_QUOTE_WORDS} words of the reference question exactly as printed on page ${page} (got ${words.length}).` };
    const onPage = comparable(text);
    if (!` ${onPage} `.includes(` ${words.join(" ")} `))
        return { problem: `the quote is not on page ${page} of ${name}: quote the reference question's own words as printed there.` };
    if (!associate(text, ref.question, ref.quote)) {
        const from = await continuedFrom(pdf, source, page, text, ref, associate);
        if (from)
            return { verified: true, ref: { ...ref, continued_from: from }, note: null };
    }
    if (!associate(text, ref.question, ref.quote))
        return { verified: false, ref, note: `The quote could not be uniquely associated with question ${ref.question} on page ${page} of ${name}. Check the question and its layout by eye; it does not count as verified.` };
    return { verified: true, ref, note: null };
}
