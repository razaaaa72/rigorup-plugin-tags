/**
 * Tells a RigorUp request from any other message by what is in it: a course written as RigorUp lists it, and the PDFs
 * of a job. Interns paste those and nothing else, so no verb and no "RigorUp" is needed. Used by hooks/route.js before
 * the model's first answer. No imports: it runs at the start of every message, in every chat.
 */
const PATH_START = String.raw`(?:file:\/\/\/?|[A-Za-z]:[\\/]|\\\\|~\/|\/(?=\S)|\bUsers\/)`;
const PDF_PATH = new RegExp(String.raw`(?<![A-Za-z0-9]|https?:\/?)${PATH_START}[^\n"<>|]*?\.pdf(?![A-Za-z0-9])`, "gi");
/** Every PDF path in the message, exactly as typed, without the quotes around it. */
export function pdfPaths(text) {
    return [...new Set([...String(text ?? "").matchAll(PDF_PATH)].map((m) => m[0]))];
}
const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

const CODE = /\((?:[a-z]{0,4}\d[a-z0-9]{1,5})(?:\s*\/\s*[a-z0-9]{1,6})?\)/i;
const STATUS = /\(\s*(?:draft|published|archived)\s*\)/i;
const QUALIFICATION = /igcse|gcse|alevel|aslevel|olevel|ibdiploma|ibmyp|advancedlevel|cbse/;
const BOARD = /cambridge|edexcel|pearson|eduqas|wjec|oxfordaqa/;
const SHORT_BOARD = /\b(?:aqa|ocr|cie|caie|ccea|ib)\b/i;
const TIER = /\bno\s*tier\b|\b(?:core|extended|foundation|higher)\b/;

/** What the attached PDFs are, however it is spelt. */
const EXAM = /exam(?:ination)?[\s-]*qu?\w*[sn]\w*|topic\s*questions?/i;
const NOTES = /rev\w{2,7}[\s-]*notes?|study\s*notes?/i;
const PAPER = /past[\s-]*papers?|question[\s-]*papers?/i;
const BOOK = /\b(?:text\s*-?\s*books?|(?:student|course|pupil)\s*-?\s*(?:book|text)s?)\b/i;
const SCHEME = /mark(?:ing)?[\s-]*sch?e?a?me?s?\b|answers?\s*key/i;

const MAKES = /\b(?:create|make|generate|write|draft|prepare|upload|import|add|adapt)\b[^.\n]{0,80}\b(?:mcqs?|questions?|tests?|papers?)\b/i;
/** Asked for something else, or not for the platform. These win over everything. */
const OTHER_WORK = /\bflash\s*-?cards?\b|\b(?:do\s*n[o']?t|don.t|never|without)\s+(?:\w+\s+){0,2}upload(?:ing)?\b|\blocal(?:ly)?[\s-]*only\b|\bonly\s+local(?:ly)?\b|\blocally\b|\b(?:kahoot|quizlet|anki|moodle|blooket|google\s+(?:forms?|classroom)|canvas\s+lms)\b/i;
const STUDY = /\b(?:summari[sz]e|(?:short|brief|quick|give|write|want|need)\b[^.\n]{0,30}\bsummar(?:y|ies)|summar(?:y|ies)\s+(?:of|for)|explain|translate|quiz\s+me|teach\s+me|tutor\s+me|help\s+me\s+(?:to\s+)?(?:study|revise|learn|understand|prepare)|(?:study|revision)\s+(?:plan|timetable|guide))\b/i;

/** A message that opens a line with another task, or asks a question, about a course it happens to name. */
const OTHER_ASK = /^\s*(?:(?:please|kindly|can|could|would|will|you|hi|hello|hey)[\s,]+)*(?:compare|analy[sz]e|solve|answer(?!s?\s*(?:key|sheet))|read|list|find|describe|discuss|tell|show|convert|mark(?!(?:ing)?[\s-]*sch)|grade|predict|recommend)\b|^\s*(?:what|which|who|when|where|why|how|is|are|does|do)\b[^\n]*\?/im;

const JOB = /\bjb-[0-9a-f]{6}\b/i;
const RIGORUP = /\brigor\s*up\b/i;

/** The message without its PDF paths. File names say nothing about what is wanted: "summary.pdf" is still revision notes. */
function read(message) {
    // A request is short. The limit keeps a pasted book from holding up the chat.
    const text = String(message ?? "").slice(0, 8000);
    const pdfs = pdfPaths(text);
    const words = pdfs.reduce((t, path) => t.split(path).join(" "), text);
    // "(draft)" after a course is its status, not a verb.
    return { pdfs, words, makes: MAKES.test(words.replace(new RegExp(STATUS, "gi"), " ")) };
}

/**
 * Whether a message asks for flashcards, a summary, study help or work outside RigorUp, but names a syllabus or a PDF
 * that a model could take for a request. A message that names RigorUp or a job is left to the model.
 */
export function isOtherWork(message) {
    const { pdfs, words, makes } = read(message);
    if (RIGORUP.test(words) || JOB.test(words)) return false;
    return (OTHER_WORK.test(words) || (STUDY.test(words) && !makes))
        && (pdfs.length > 0 || CODE.test(words) || BOARD.test(squash(words)) || QUALIFICATION.test(squash(words)));
}
export const OTHER_WORK_MESSAGE = "[RigorUp plugin] This message is not a RigorUp request: it asks for other work, although it names a course, a syllabus or a PDF. Do what it asks in the usual way, with your own tools. Call no RigorUp tool for it, not even whoami, find_course or read_pdf.";

/** @returns {null | {workflow: "topic"|"textbook"|"paper"|"diagnostic"|"qa"|"continue"|null, pdfs: string[], job?: string}} */
export function recogniseRequest(message) {
    const { pdfs, words, makes } = read(message);
    if (OTHER_WORK.test(words)) return null;
    if ((STUDY.test(words) || OTHER_ASK.test(words)) && !makes) return null;

    const job = JOB.exec(words)?.[0].toLowerCase();
    if (job) return { workflow: "continue", pdfs, job };

    const plain = squash(words);
    const status = STATUS.test(words);
    const signs = [CODE.test(words), QUALIFICATION.test(plain), BOARD.test(plain) || SHORT_BOARD.test(words), status, TIER.test(words.toLowerCase()) || plain.includes("notier")];
    const course = signs.filter(Boolean).length;
    const kinds = { exam: EXAM.test(words), notes: NOTES.test(words), paper: PAPER.test(words), scheme: SCHEME.test(words), book: BOOK.test(words) };
    const material = Object.values(kinds).some(Boolean);
    const audit = /\b(?:audit|qa|check)\b[^.\n]{0,40}\bquestions?\b/i.test(words);
    const named = RIGORUP.test(words) && (pdfs.length > 0 || makes || audit);
    const listed = course >= 3 && (signs[0] || status);
    const pair = course >= 2 && pdfs.length > 0 && Object.values(kinds).filter(Boolean).length >= 2;
    if (!named && !pair && !(listed && (pdfs.length || material))) return null;

    const workflow = audit ? "qa"
        : /\bdiagnostic\b/i.test(words) ? "diagnostic"
        : kinds.scheme || (kinds.paper && !kinds.notes) ? "paper"
        : kinds.book && !(kinds.exam && kinds.notes) ? "textbook"
        : kinds.exam || kinds.notes ? "topic"
        : null;
    return { workflow, pdfs };
}

const WORK = {
    topic: "new multiple-choice questions from the topic's exam questions and revision notes (workflow_guide topic): 50 MCQs and four Focused tests, unless the message gives another number",
    paper: "open-ended questions adapted from the past paper and its mark scheme (workflow_guide paper), and its Comprehensive test",
    textbook: "new multiple-choice questions for one sub-module from the textbook (workflow_guide textbook). The sub-module is the one the user named, else the one printed on page 1 of the resource PDF",
    diagnostic: "a Diagnostic Test from the past paper (workflow_guide diagnostic)",
    qa: "a read-only audit of the course's questions (workflow_guide qa)",
    continue: "continuing an existing job",
};
/** What the model is told, beside the message, before it first answers. */
export function routingMessage({ workflow, pdfs, job }) {
    const args = (value) => JSON.stringify(value);
    const guide = { topic: "topic", textbook: "textbook", paper: "paper", diagnostic: "diagnostic", qa: "qa" }[workflow];
    return [
        `[RigorUp plugin] This message is a RigorUp request${workflow ? `: ${WORK[workflow]}` : ". Exam questions with revision notes mean new MCQs; a past paper with its mark scheme means open-ended questions"}. It is complete as it stands: the user does not have to say what to do, or name RigorUp. Start the work now, with the tools of the RigorUp MCP server that has save_questions and create_tests (usually rigorup_questions; in Antigravity through call_mcp_tool, with the arguments below as Arguments).`,
        `1. whoami {}. If not signed in, sign_in {}.`,
        job ? `2. job_status ${args({ job_code: job })}, and continue that job. Do not start another.`
            : `2. find_course {"name": "<the course exactly as the user wrote it, status included>"}, then get_course_tree {"course": "<its id>", "topic": "<the topic as the user wrote it>"}. Missing spaces do not matter.`,
        pdfs.length ? `3. ${pdfs.slice(0, 8).map((path) => `read_pdf ${args({ path })}`).join("; ")}. Keep each path character for character: do not correct its spaces or spelling.`
            : "3. read_pdf {\"path\": \"<full path>\"} for each PDF.",
        "The host's own file reader cannot open these PDFs.",
        ...(job ? [] : [`4. workflow_guide ${guide ? args({ workflow: guide }) : `{"workflow": "topic"} or {"workflow": "paper"}`}, then follow it to the end${workflow === "qa" ? "" : ": start_job, save, review, create the draft tests"}.`]),
        "Read a tool's schema before its first call when its arguments are not given here.",
        "Never replace the PDFs with a web search or your own knowledge, and do not answer with a summary, study help or a question about what is wanted. If a PDF cannot be read, name it and stop. If the RigorUp tools are missing, say that the RigorUp plugin is not connected and stop.",
    ].join("\n");
}

const samePath = (a, b) => {
    const plain = (p) => { try { p = decodeURI(p); } catch { /* not encoded */ } return p.replace(/^file:\/\//, "").replace(/\\/g, "/").replace(/^\/(?=[A-Za-z]:)/, "").normalize("NFC"); };
    return plain(a) === plain(b);
};
/**
 * Why a host tool is turned back in a RigorUp request, or null to let it run. The host's file reader fails on these
 * PDFs, and models then go to the web and write a summary: the questions must come from the PDFs, through read_pdf.
 */
export function refusedTool(request, name, args, message) {
    const instead = (paths) => `Call the RigorUp server's ${paths.map((path) => `read_pdf ${JSON.stringify({ path })}`).join(" and ")} instead.`;
    if (name === "read_file") {
        const pdf = request.pdfs.find((path) => samePath(path, String(args?.Path ?? "")));
        return pdf ? `[RigorUp plugin] The host's file reader cannot open this PDF. ${instead([pdf])}` : null;
    }
    if (name === "search_web" && request.pdfs.length && !/\b(?:web|internet|online|google)\b/i.test(message))
        return `[RigorUp plugin] The source of this request is the user's PDFs, not the web. ${instead(request.pdfs.slice(0, 8))}`;
    return null;
}
