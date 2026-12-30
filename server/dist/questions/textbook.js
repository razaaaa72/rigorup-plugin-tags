import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { UserFacingError } from "../errors.js";
import { readPdf, MAX_PAGES_TEXT_ONLY } from "../pdf/reader.js";
import { findJob, saveJob } from "./jobs.js";
import { contentSimilarity } from "./quality.js";
import { comparable, findSource, pageText, pdfKey, referenceAssociation } from "./sources.js";
/**
 * Textbook jobs (start_job kind "textbook"): new multiple-choice questions for one sub-module, from the parts of a
 * textbook that teach it. A textbook job is a topic job (job.kind "new_mcqs", so every rule for new questions holds)
 * with job.textbook beside it; nothing here applies to a job without job.textbook, so work from exam questions is
 * never asked for textbook chapters or exercises.
 *
 * - the sub-module: the reviewer's own words when they name one, else the name printed on page 1 of the resource PDF;
 *   it must be one titled sub-module of the course, and nothing is guessed between several;
 * - the sections: the chapter, worked examples and exercises of the book that belong to it, checked in the PDF;
 * - the references: inside the recorded sections, and neither copied nor changed only in their numbers.
 */
const STOP = new Set("a an and the of in on to for with by from or its it is are as at be into using use their between including other".split(" "));
export const contentWords = (text) => [...new Set(comparable(String(text ?? "").replace(/&/g, " and ")).split(" ").filter((w) => w && !STOP.has(w)))];
/** A title without its numbering and with "&" as "and": how two printings of one name are compared. */
const plainTitle = (text) => comparable(String(text ?? "").replace(/&/g, " and ")).replace(/^(?:(?:sub ?module|topic|unit|chapter|section) )?(?:\d+[a-z]? )*(?=\p{L})/u, "").trim();
const titled = (tree) => (tree?.modules ?? []).flatMap((m) => (m.sub_modules ?? []).filter((s) => s.title?.trim()).map((s) => ({ id: s.id, title: s.title.trim(), module: m.title?.trim() ?? "" })));
const listed = (items) => items.slice(0, 12).map((s) => `- ${s.title}${s.module ? ` (${s.module})` : ""} [${s.id}]`).join("\n");
const nearest = (all, name) => all.map((s) => ({ s, share: contentSimilarity(s.title, name) })).filter((x) => x.share > 0).sort((a, b) => b.share - a.share).slice(0, 6).map((x) => x.s);
/** The one sub-module of the course with this name (or id). Refuses, with the closest titles, instead of guessing. */
export function matchSubModule(tree, name, from) {
    const all = titled(tree), wanted = plainTitle(name);
    const byId = all.find((s) => s.id.toLowerCase() === String(name).trim().toLowerCase());
    if (byId) return byId;
    const same = wanted ? all.filter((s) => plainTitle(s.title) === wanted) : [];
    if (same.length === 1) return same[0];
    if (same.length > 1)
        throw new UserFacingError(`Not started. "${String(name).trim()}" (${from}) is the title of ${same.length} sub-modules. Ask the reviewer which module it is in, then send that sub-module's id as sub_module:\n${listed(same)}`);
    const near = nearest(all, name);
    throw new UserFacingError(`Not started. "${String(name).trim()}" (${from}) is not a sub-module of this course. ${near.length ? `The closest titles are below. Ask the reviewer which one is meant; never choose one yourself:\n${listed(near)}` : "Check that this is the right course (get_course_tree)."}`);
}
const LABEL = /^\W*sub[\s-]*modules?\b(?:\s*(?:name|title))?\s*[:–—-]\s*(.*)$/i;
const unmarked = (line) => line.replace(/[*_`#]+/g, "").trim();
/** The sub-module printed on page 1 of the resource PDF: its "Sub-Module: …" line, else the one course title found there. */
export function subModuleOnPage(tree, text) {
    const all = titled(tree), lines = String(text).split(/\r?\n/).map(unmarked).filter(Boolean);
    const at = lines.findIndex((l) => LABEL.test(l));
    if (at >= 0) {
        // A long name runs over to the next lines, and may stand below its label.
        const first = LABEL.exec(lines[at])[1].trim();
        const tries = [0, 1, 2].map((n) => [first, ...lines.slice(at + 1, at + 1 + n)].filter(Boolean).join(" ")).filter(Boolean);
        for (const name of tries) {
            const found = all.filter((s) => plainTitle(s.title) === plainTitle(name));
            if (found.length) return matchSubModule(tree, name, "page 1 of the resource PDF");
        }
        return matchSubModule(tree, first || tries[0] || "", "page 1 of the resource PDF");
    }
    const page = ` ${comparable(text.replace(/&/g, " and "))} `;
    const found = all.filter((s) => contentWords(s.title).length && page.includes(` ${plainTitle(s.title)} `));
    // "Momentum" inside "Conservation of momentum" is not a second name.
    const names = found.filter((s) => !found.some((o) => o !== s && plainTitle(o.title) !== plainTitle(s.title) && ` ${plainTitle(o.title)} `.includes(` ${plainTitle(s.title)} `)));
    if (names.length === 1) return names[0];
    if (names.length)
        throw new UserFacingError(`Not started. Page 1 of the resource PDF names ${names.length} sub-modules of this course. Ask the reviewer which one, then send it as sub_module:\n${listed(names)}`);
    throw new UserFacingError("Not started. Page 1 of the resource PDF names no sub-module of this course. Ask the reviewer for the sub-module's name, then send it as sub_module.");
}
/** The job's sub-module and where its name came from. What the reviewer wrote in chat goes first. */
export async function resolveSubModule(tree, { sub_module, resource_pdf }) {
    const text = resource_pdf ? await pageText(resource_pdf, 1) : "";
    if (sub_module?.trim()) {
        const chosen = matchSubModule(tree, sub_module, "the name given in chat");
        let note = null;
        if (resource_pdf && text.trim())
            try { const printed = subModuleOnPage(tree, text); if (printed.id !== chosen.id) note = `Page 1 of the resource PDF names another sub-module, "${printed.title}". The one given in chat is used; say so in the report.`; }
            catch { /* page 1 names none: the chat decides */ }
        return { ...chosen, source: "chat", note };
    }
    if (!resource_pdf)
        throw new UserFacingError("Not started. A textbook job is for one sub-module: send sub_module (the name the reviewer wrote), or resource_pdf, whose first page prints it. If the message has neither, ask the reviewer.");
    if (!text.trim())
        throw new UserFacingError("Not started. Page 1 of the resource PDF has no text (a scan). Look at it with read_pdf (images true) and send the sub-module name printed there, exactly, as sub_module. If it prints none, ask the reviewer.");
    return { ...subModuleOnPage(tree, text), source: "page 1 of the resource PDF", note: null };
}
/** The text of every page of the book, read once and kept by file. */
async function bookIndex(stateDir, path) {
    const source = await findSource(stateDir, path);
    if (!source) throw new UserFacingError("The textbook was not read on this computer, or changed since. Open it with read_pdf first.");
    const dir = join(stateDir, "textbook-index"), file = join(dir, `${createHash("sha256").update(`${source.path}:${source.file_stamp}`).digest("hex").slice(0, 32)}.json`);
    const kept = await readFile(file, "utf8").then(JSON.parse).catch(() => null);
    if (kept?.pages?.length === source.page_count) return kept.pages;
    const pages = [];
    for (let from = 1; from <= source.page_count; from += MAX_PAGES_TEXT_ONLY)
        pages.push(...(await readPdf(source.path, from, from + MAX_PAGES_TEXT_ONLY - 1, false)).pages.map((p) => p.text));
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(file, JSON.stringify({ pages }), { mode: 0o600 });
    return pages;
}
const bare = (line) => line.replace(/^[^\p{L}\p{N}(]+/u, "").trim();
const EXERCISE = /^(?:(?:end[- ]of[- ])?(?:chapter|unit|topic|section)(?:[- ]?end)?\s*[\d.]*\s*(?:questions|review|exercises?|problems|test|assessment)|(?:review|practice|revision|exam(?:ination)?(?:[- ]style)?|multiple[- ]choice|summary|short answer|structured|further|mixed)\s+(?:questions|exercises?|problems|practice)|exam practice|exercises?(?:\s+[\d.]+[a-z]?)?|questions|problems|problem set|test yourself|check your (?:understanding|progress)|(?:self|progress)[- ]?(?:check|assessment|test))\b[\s:.\d]*$/i;
const EXAMPLE = /^(?:worked\s+)?examples?\b(?:\s+[\d.]+)?(?!\s*,)/i;
const CONTENTS = (text) => { const lines = text.split(/\r?\n/).filter((l) => l.trim()); return lines.length > 8 && lines.filter((l) => /\s\d{1,4}$/.test(l.trim())).length / lines.length >= 0.4; };
/** Where the book deals with the sub-module: ranges of pages, best first, with the exercises and examples in and just after them. */
export function searchPages(pages, title, terms = []) {
    const words = contentWords(title), extra = terms.map((t) => comparable(t)).filter(Boolean), phrase = plainTitle(title);
    const marks = pages.map((text, i) => {
        const lines = text.split(/\r?\n/).map(bare).filter(Boolean), page = ` ${comparable(text.replace(/&/g, " and "))} `;
        const share = words.length ? words.filter((w) => page.includes(` ${w} `)).length / words.length : 0;
        const named = phrase && page.includes(` ${phrase} `), used = extra.filter((t) => page.includes(` ${t} `));
        const headings = lines.filter((l) => l.length <= 100 && words.length && words.every((w) => ` ${comparable(l)} `.includes(` ${w} `)));
        return { page: i + 1, index: CONTENTS(text), score: (named ? 4 : 0) + (share >= 0.6 ? 2 * share : 0) + used.length + (headings.length ? 4 : 0), headings,
            exercises: lines.filter((l) => l.length <= 70 && EXERCISE.test(l)), examples: lines.filter((l) => l.length <= 100 && EXAMPLE.test(l) && !/[.?]$/.test(l)) };
    });
    const hits = marks.filter((m) => m.score >= 2 && !m.index), ranges = [];
    for (const m of hits) {
        const last = ranges.at(-1);
        if (last && m.page - last.to_page <= 2) { last.to_page = m.page; last.score += m.score; }
        else ranges.push({ from_page: m.page, to_page: m.page, score: m.score });
    }
    const describe = (r) => {
        const own = marks.filter((m) => m.page >= r.from_page && m.page <= r.to_page + 3);
        const pick = (field) => own.flatMap((m) => m[field].map((text) => ({ page: m.page, text }))).slice(0, 12);
        return { ...r, score: Math.round(r.score * 10) / 10, headings: own.filter((m) => m.page <= r.to_page).flatMap((m) => m.headings.map((text) => ({ page: m.page, text }))).slice(0, 5), exercises: pick("exercises"), worked_examples: pick("examples") };
    };
    return { ranges: ranges.map(describe).sort((a, b) => b.score - a.score).slice(0, 8), contents_or_index_pages: marks.filter((m) => m.index && m.score >= 2).map((m) => m.page).slice(0, 12), pages_without_text: pages.flatMap((t, i) => (t.trim() ? [] : [i + 1])) };
}
/** The numbered questions and worked examples that begin on a page: {i, kind, number}. */
const START = /^(?:(worked\s+example|example|question|q|problem|exercise|activity)\s*\.?\s*)?(\d{1,3}(?:\.\d{1,3})*)\s*(?:[.):]\s*|\s+|(?=\([a-z])|$)(?=["'‘“]?\(?\p{L}|$)/iu;
/** "1 5x + 3 = 18": an item of a maths exercise, with no words of its own. It counts only beside its neighbours in number. */
const TERSE = /^(\d{1,3}(?:\.\d{1,3})*)\s*[.):]?\s+(?!.*\p{L}{4})(?=.*(?:[=+×÷√^<>−]|\d\s*\p{Ll}|\p{L}\s*[-/]))\S/u;
const kindOf = (word) => (/example/i.test(word ?? "") ? "example" : /exercise|activity/i.test(word ?? "") ? "heading" : "question");
const clean = (number) => String(number).split(".").map((n) => n.replace(/^0+(?=\d)/, "")).join(".");
function starts(lines) {
    const out = [];
    for (const [i, raw] of lines.entries()) {
        const line = bare(raw), m = START.exec(line), item = TERSE.exec(line);
        // "7 MOMENTUM AND IMPULSE" is a heading or the head of a page, not question 7.
        if (m && (kindOf(m[1]) !== "question" || /\p{Ll}{2}/u.test(line) || !/\p{L}/u.test(line))) out.push({ i, kind: kindOf(m[1]), number: clean(m[2]) });
        else if (item) out.push({ i, kind: "question", number: clean(item[1]), terse: true });
        else if (EXERCISE.test(line) && line.length <= 70) out.push({ i, kind: "heading", number: "" });
    }
    const last = (s) => Number(s?.kind === "question" ? s.number.split(".").at(-1) : NaN);
    return out.filter((s, at) => !s.terse || last(out[at + 1]) === last(s) + 1 || last(out[at - 1]) === last(s) - 1);
}
/** The printed text of the question or example a reference names, when the quote stands in exactly one of that name on the page. */
export function printedQuestion(text, question, quote) {
    const lines = String(text).split(/\r?\n/), label = /^(worked\s+example|example|question|q|problem)?\s*\.?\s*(\d{1,3}(?:\.\d{1,3})*)/i.exec(String(question ?? "").trim());
    if (!label) return null;
    const all = starts(lines), wanted = { kind: kindOf(label[1]), number: clean(label[2]) }, words = comparable(quote);
    const blocks = all.flatMap((s, at) => (s.kind === wanted.kind && s.number === wanted.number ? [lines.slice(s.i, all[at + 1]?.i ?? lines.length).join("\n")] : []))
        .filter((block) => words && ` ${comparable(block)} `.includes(` ${words} `));
    return blocks.length === 1 ? blocks[0] : null;
}
const associate = (text, question, quote) => Boolean(printedQuestion(text, question, quote));
const sectionsOf = (job) => job?.textbook?.sections ?? [];
const sectionAt = (job, page) => sectionsOf(job).filter((s) => page >= s.from_page && page <= s.to_page);
const pagesText = (job) => sectionsOf(job).map((s) => `${s.kind} "${s.title}" pages ${s.from_page}–${s.to_page}`).join("; ");
/** The pages whose figures a textbook job records: those with questions and worked examples. null: the whole PDF. */
export function figurePages(job) {
    if (!job?.textbook) return null;
    return [...new Set(sectionsOf(job).filter((s) => s.kind !== "chapter").flatMap((s) => Array.from({ length: s.to_page - s.from_page + 1 }, (_, i) => s.from_page + i)))].sort((a, b) => a - b);
}
/** What checkReference does differently in a textbook job: the page must be in a recorded section, and a worked example can be named. */
export function referenceOptions(job) {
    if (!job?.textbook) return {};
    return { associate, refuse: ({ page }) => (sectionAt(job, page).length ? null : `page ${page} is outside the sections recorded for "${job.textbook.sub_module.title}" (${pagesText(job) || "none yet"}). Mirror a question or worked example of those pages, or record the section first with record_textbook_sections.`) };
}
const RUN = 12;
/** Every printed question and worked example of the job's examples and exercises: a copy is a copy whichever one is named. */
async function printedBlocks(job) {
    const texts = await Promise.all((figurePages(job) ?? []).map((page) => pageText(job.textbook.pdf, page).catch(() => "")));
    return texts.flatMap((text) => {
        const lines = text.split(/\r?\n/), all = starts(lines);
        return all.flatMap((s, at) => (s.kind === "heading" ? [] : [lines.slice(s.i, all[at + 1]?.i ?? lines.length).join("\n")]));
    });
}
/** Why a new question is only a printed one again: the same wording, or the same with other numbers. */
export function copiedFrom(row, block) {
    const own = block.split(/\r?\n/), letter = (l, x) => new RegExp(`^\\W*${x}(?:[.)]\\s*|\\s+)\\S`).test(l);
    // "A ball …" opens a sentence; it is option A only when an option B follows.
    const option = own.findIndex((l, i) => i > 0 && letter(l, "A") && own.slice(i + 1).some((n) => letter(n, "B"))), stem = own.slice(0, option < 0 ? own.length : option).join(" ");
    // Numbers, units and formulas are left out: a question is not new because only they changed.
    const wording = (t) => String(t ?? "").replace(/\$[^$]*\$/g, " ").replace(/\d[\d.,]*\s*(?:[%°]|[a-zµΩ]{1,3}(?:\s*\/\s*[a-z]{1,3}|[²³])?(?![a-z]))?/gi, " ").replace(/^\s*(?:worked\s+)?example\b/i, " ");
    // "Solve the equation" is no one's wording: so few words are a copy only with the same values.
    const words = (t) => comparable(wording(t)).split(" ").filter((w) => w.length > 1).length, bareStem = stem.replace(/^\W*(?:(?:worked\s+)?example|question|q)?\s*[\d.]+[.):]?\s*/i, "");
    const squeezed = (t) => String(t ?? "").replace(/[\s$\\{}]/g, "").toLowerCase();
    if (words(stem) < 6 ? squeezed(bareStem).length > 3 && squeezed(row.content).includes(squeezed(bareStem)) : contentSimilarity(wording(row.content), wording(stem)) >= 0.75)
        return "it is the textbook's own question with little more than its numbers or a few words changed. Keep the concept, structure, difficulty and way of assessing, and write a new situation, wording and data.";
    const mine = comparable(row.content).split(" "), printed = ` ${comparable(block)} `;
    for (let i = 0; i + RUN <= mine.length; i++)
        if (printed.includes(` ${mine.slice(i, i + RUN).join(" ")} `)) return `it repeats ${RUN} or more words in a row from the textbook ("${mine.slice(i, i + RUN).join(" ")}"). Write it in new words.`;
    return null;
}
/** Why rows do not belong in a textbook job, before they are saved. */
export async function textbookProblems(job, rows, keys) {
    if (!job?.textbook) return [];
    const { sub_module } = job.textbook, out = [];
    if (!sectionsOf(job).length)
        throw new UserFacingError(`Nothing saved. Record the textbook's sections for "${sub_module.title}" first: search_textbook, read their pages with read_pdf, then record_textbook_sections.`);
    const blocks = await printedBlocks(job);
    for (const [i, row] of rows.entries()) {
        if (String(row.sub_module_id ?? "").toLowerCase() !== sub_module.id.toLowerCase())
            out.push(`${keys[i]}: this job is only for the sub-module "${sub_module.title}" (sub_module_id ${sub_module.id}). Replace the question with one of that sub-module.`);
        const copied = blocks.map((b) => copiedFrom(row, b)).find(Boolean);
        if (copied) out.push(`${keys[i]}: ${copied}`);
    }
    return out;
}
export const MATCHES = ["concept", "structure", "difficulty", "assessment"];
/** A textbook reference is "similar" only when the question matches it in all four respects. */
export function matchProblems(ref, check) {
    if (!ref?.aspects) return null;
    if (check.reference === "similar" && !MATCHES.every((m) => check.matches?.[m] === true))
        return `"similar" needs matches {concept, structure, difficulty, assessment}, each true after comparing with question ${ref.question}, page ${ref.page}. If one is false, send "not_similar" with a note.`;
    return null;
}
export const textbookLine = (job) => `Textbook job for "${job.textbook.sub_module.title}" (from ${job.textbook.sub_module.source}). Sections: ${pagesText(job) || "NOT recorded"}.`;
const MAX_SECTION_PAGES = 60;
const ASKS = /\?|\[\d+\]|\(\d+ marks?\)|\b(?:calculate|find|state|explain|describe|define|suggest|give|show|write|draw|sketch|plot|complete|name|list|identify|determine|estimate|solve|compare|discuss|assess|evaluate|analy[sz]e|outline|choose|copy|work out|prove|simplify|factori[sz]e|expand|express|use)\b/i;
/** One section, checked in the PDF. */
async function checkSection(source, pages, sub, section) {
    const { kind, title, from_page: from, to_page: to } = section, who = `${kind} "${title}" (pages ${from}–${to})`;
    if (to < from || to > source.page_count) return { problem: `${who}: the book has pages 1 to ${source.page_count}.` };
    if (to - from >= MAX_SECTION_PAGES) return { problem: `${who}: a section has at most ${MAX_SECTION_PAGES} pages. Record only what belongs to the sub-module.` };
    const all = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    const unread = all.filter((p) => !source.pages.includes(p));
    if (unread.length) return { problem: `${who}: pages ${unread.join(", ")} were not read with read_pdf.` };
    if (kind !== "chapter") {
        const unseen = all.filter((p) => !(source.visual_pages ?? []).includes(p));
        if (unseen.length) return { problem: `${who}: look at pages ${unseen.join(", ")} with read_pdf images true, so its figures and tables are seen.` };
    }
    const texts = all.map((p) => pages[p - 1]), text = texts.join("\n"), scans = all.filter((p) => !pages[p - 1].trim());
    if (scans.length === all.length) return { by_eye: true, relevance: "NOT_CONFIRMED", questions: null };
    if (texts[0].trim() && !` ${comparable(texts[0])} `.includes(` ${comparable(title)} `)) return { problem: `${who}: its title is not printed on page ${from}. Give the heading as printed there.` };
    const lines = text.split(/\r?\n/), found = starts(lines);
    // A numbered line is a question when something is asked: a chapter's numbered heading asks nothing.
    // "Solve these equations." printed once above a list asks for every bare item of it.
    const led = (i) => { while (found[i - 1]?.terse) i--; return found[i].terse && ASKS.test(lines.slice(Math.max(0, found[i].i - 6), found[i].i).join(" ")); };
    const asks = (s, i) => ASKS.test(lines.slice(s.i, found[i + 1]?.i ?? lines.length).join(" ")) || led(i);
    const questions = found.filter((s, i) => (kind === "examples" ? s.kind === "example" : s.kind === "question" && asks(s, i))).length;
    if (kind === "exercises" && !questions) return { problem: `${who}: no numbered question was found on these pages.` };
    if (kind === "examples" && !/\bexamples?\b/i.test(text)) return { problem: `${who}: no worked example was found on these pages.` };
    const words = contentWords(sub.title), page = ` ${comparable(text)} `, share = words.filter((w) => page.includes(` ${w} `)).length / Math.max(1, words.length);
    if (share < 0.6 && !section.why_relevant?.trim())
        return { problem: `${who}: these pages do not use the words of "${sub.title}". Record another section, or say in why_relevant how they teach or test that sub-module.` };
    return { by_eye: scans.length > 0, relevance: share >= 0.6 ? "CONFIRMED_IN_TEXT" : "STATED_BY_THE_MODEL", questions: kind === "chapter" ? null : questions };
}
const jobCode = z.string().regex(/^jb-[0-9a-f]{6}$/i).describe("The job_code start_job gave.");
async function textbookJob(ctx, code) {
    const job = await findJob(ctx.config.stateDir, code);
    if (!job.textbook) throw new UserFacingError(`Job ${job.code} is not a textbook job. It needs no textbook sections or exercises.`);
    return job;
}
export function registerTextbookTools(server, runTool) {
    server.registerTool("search_textbook", {
        title: "Find the sub-module in the textbook",
        description: 'Only for a textbook job (start_job kind "textbook"). Searches the whole textbook on this computer for the job\'s sub-module and lists the pages that deal with it, with their exercises and worked examples. Then read those pages with read_pdf and record them with record_textbook_sections.',
        inputSchema: { job_code: jobCode, terms: z.array(z.string().min(2).max(80)).max(20).default([]).describe("Other words the book may use for the sub-module, e.g. key terms from the resource PDF.") },
        annotations: { readOnlyHint: true },
    }, (args) => runTool(async (ctx) => {
        const job = await textbookJob(ctx, args.job_code), pages = await bookIndex(ctx.config.stateDir, job.textbook.pdf), sub = job.textbook.sub_module;
        const found = searchPages(pages, sub.title, args.terms), scans = found.pages_without_text.length;
        const data = { job_code: job.code, sub_module: { id: sub.id, title: sub.title }, page_count: pages.length, ...found, pages_without_text: found.pages_without_text.slice(0, 40), pages_without_text_count: scans };
        const text = scans === pages.length ? "This textbook is a scan without text, so it cannot be searched. Find the chapter from its contents pages with read_pdf (images true). References on scanned pages cannot be checked in code and do not count towards the 60%: tell the reviewer that a textbook with selectable text is needed."
            : found.ranges.length ? `Pages that deal with "${sub.title}", best first. A match of words is not proof: read the pages, keep only what belongs to this sub-module, and include the chapter's end-of-chapter exercises.`
                : `Nothing in the textbook uses the words of "${sub.title}". Look at its contents pages, then search again with the words the book uses (terms). If the book does not cover it, tell the reviewer.`;
        return { text: `${text}\n${JSON.stringify(data)}`, structuredContent: data };
    }));
    server.registerTool("record_textbook_sections", {
        title: "Record the textbook sections of the job",
        description: 'Only for a textbook job. Records the chapter that teaches the job\'s sub-module, its worked examples and its exercises (end-of-chapter questions included), after reading those pages with read_pdf (images true for examples and exercises). The server checks titles, questions and relevance in the PDF. Sending it again replaces the list. References must come from these pages.',
        inputSchema: {
            job_code: jobCode,
            sections: z.array(z.object({ kind: z.enum(["chapter", "examples", "exercises"]), title: z.string().min(2).max(200).describe("The heading exactly as printed on from_page."), from_page: z.number().int().min(1), to_page: z.number().int().min(1),
                why_relevant: z.string().max(400).optional().describe("Only when these pages use other words than the sub-module's title.") })).min(1).max(30),
            no_exercises_reason: z.string().max(400).optional().describe("Only when the chapter has no exercises: where you looked."),
        },
        annotations: { destructiveHint: false },
    }, (args) => runTool(async (ctx) => {
        const job = await textbookJob(ctx, args.job_code), book = job.textbook, source = await findSource(ctx.config.stateDir, book.pdf), pages = await bookIndex(ctx.config.stateDir, book.pdf);
        const kinds = new Set(args.sections.map((s) => s.kind));
        if (!kinds.has("chapter")) throw new UserFacingError("Nothing recorded. Include the chapter (or part of it) that teaches the sub-module.");
        if (!kinds.has("exercises") && !args.no_exercises_reason?.trim()) throw new UserFacingError("Nothing recorded. Include the chapter's exercises, end-of-chapter questions too. Only when it has none, send no_exercises_reason saying where you looked.");
        if (kinds.size === 1) throw new UserFacingError("Nothing recorded. The questions mirror worked examples or exercises: a chapter with neither cannot be used as reference material. Tell the reviewer.");
        const sections = [], problems = [];
        for (const s of args.sections) { const r = await checkSection(source, pages, book.sub_module, s); if (r.problem) problems.push(r.problem); else sections.push({ ...s, title: s.title.trim(), ...r }); }
        const inside = (page) => sections.some((s) => page >= s.from_page && page <= s.to_page);
        const lost = Object.entries(job.saved).filter(([, q]) => q.reference && !inside(q.reference.page)).map(([k, q]) => `${k} (page ${q.reference.page})`);
        if (lost.length) problems.push(`saved questions mirror pages these sections leave out: ${lost.slice(0, 20).join(", ")}. Keep those pages.`);
        if (problems.length) throw new UserFacingError(`Nothing recorded.\n${problems.map((p) => `- ${p}`).join("\n")}`);
        job.textbook = { ...book, sections, no_exercises_reason: args.no_exercises_reason?.trim() || null };
        await saveJob(ctx.config.stateDir, job);
        const data = { job_code: job.code, sub_module: book.sub_module, sections };
        const doubtful = sections.filter((s) => s.relevance !== "CONFIRMED_IN_TEXT"), scans = sections.filter((s) => s.by_eye);
        return { text: [textbookLine(job), ...(doubtful.length ? [`Relevance not confirmed in the text: ${doubtful.map((s) => `"${s.title}"`).join(", ")}. Say so in the report.`] : []), ...(scans.length ? [`Scanned pages in: ${scans.map((s) => `"${s.title}"`).join(", ")}. References there do not count as verified.`] : []),
            "Next: scan_source_figures and record_source_figures for the examples and exercises, then write the questions.", JSON.stringify(data)].join("\n"), structuredContent: data };
    }));
}
/** start_job kind "textbook": what the job record keeps. */
export async function textbookStart(args, tree) {
    const pdf = pdfKey(args.textbook_pdf), resource = args.resource_pdf ? pdfKey(args.resource_pdf) : null;
    const found = await resolveSubModule(tree, { sub_module: args.sub_module, resource_pdf: resource });
    const { note, ...sub_module } = found;
    return { note, textbook: { pdf, resource_pdf: resource, sub_module, sections: [], no_exercises_reason: null } };
}
