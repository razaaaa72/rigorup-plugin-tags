// The plugin's own tools over stdio with a fake RigorUp behind them, for real host conversations.
// Nothing here can reach RigorUp: there is no sign-in, no network client and no real address.
// The reviewer's PDF paths are kept exactly as typed, and read as synthetic PDFs, so no exam material leaves the computer.
import { appendFileSync, mkdirSync } from "node:fs";
import { basename } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "../../dist/server.js";
import { writePdf } from "../helpers/pdf.js";
import { COURSES, TREE } from "./fixtures.js";

const stateDir = process.env.RIGORUP_STATE_DIR;
const log = process.env.RIGORUP_CALL_LOG;
if (!stateDir || !log) throw new Error("RIGORUP_STATE_DIR and RIGORUP_CALL_LOG are needed.");
mkdirSync(stateDir, { recursive: true });

/** Real path as typed -> synthetic PDF. */
const pdfs = new Map(Object.entries(JSON.parse(process.env.RIGORUP_FAKE_PDFS ?? "{}")).map(([path, kind]) => [path, writePdf(basename(path), PAGES(kind))]));
function PAGES(kind) {
    if (kind === "notes") return [["Revision notes: passage of information from parents to offspring", "A gene is a length of DNA that codes for a polypeptide.", "An allele is an alternative form of a gene.", "Meiosis halves the chromosome number, so fertilisation restores it."]];
    if (kind === "scheme") return [["Mark scheme", "Question Answer Marks", "1 haploid 1", "2 meiosis 2"]];
    if (kind === "paper") return [["Cambridge International A Level", "BIOLOGY 9700/42", "Paper 4 A Level Structured Questions May/June 2025", "The total mark for this paper is 3."], ["1 State the term for a cell with one set of chromosomes. [1]", "2 Name the division that forms gametes and state its purpose. [2]"]];
    return [["Easy questions", "1 State what is meant by the term allele. [1]", "2 State what is meant by the term locus. [1]"], ["Hard questions", "1 Explain how independent assortment produces genetic variation. [4]"]];
}
const swap = (value, from, to) => typeof value === "string" ? value.split(from).join(to)
    : Array.isArray(value) ? value.map((v) => swap(v, from, to))
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, swap(v, from, to)])) : value;
const swapAll = (value, back) => [...pdfs].reduce((v, [typed, fake]) => (back ? swap(v, fake, typed) : swap(v, typed, fake)), value);

const words = (s) => String(s).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
let saved = 0;
const refuse = (name) => async () => { throw new Error(`${name} is not part of this check`); };
const api = new Proxy({
    findCourses: async (_org, name) => COURSES.filter((c) => words(name).every((w) => words(c.title).includes(w))),
    getCourseById: async (_org, id) => COURSES.find((c) => c.id === id) ?? null,
    getCourseTree: async (id) => ({ ...TREE, course_id: id }),
    getCourseForTests: async (id) => ({ id, title: COURSES.find((c) => c.id === id)?.title ?? "" }),
    getDiagnosticOrgType: async () => "publisher",
    listTests: async () => [], getTrees: async () => [], findQuestions: async () => [], getQuestionRows: async () => [],
    importQuestions: async ({ questions }) => ({ questions: questions.map((_, index) => ({ index, id: `00000000-0000-4000-8000-${String(++saved).padStart(12, "0")}` })) }),
}, { get: (target, name) => target[name] ?? (typeof name === "string" && name !== "then" ? refuse(name) : undefined) });
const config = { env: "test", apiHost: "fake.example.test", apiUrl: "https://fake.example.test", supabaseUrl: "https://sb.example.test", supabaseAnonKey: "synthetic", stateDir };
const profile = { userId: "u1", email: "reviewer@example.test", phone: null, role: "teacher", organizationId: "org1" };
const server = createServer(() => ({ config, api, session: { status: async () => ({ signedIn: true, profile }) }, openBrowser: async () => {} }), null);

const transport = new StdioServerTransport();
const send = transport.send.bind(transport);
const names = new Map();
transport.send = (message, options) => {
    if (names.has(message.id)) appendFileSync(log, JSON.stringify({ tool: names.get(message.id), ok: !(message.error || message.result?.isError) }) + "\n");
    return send(swapAll(message, true), options);
};
await server.connect(transport);
const receive = transport.onmessage;
transport.onmessage = (message, extra) => {
    if (message.method === "tools/call")
        names.set(message.id, message.params.name);
    return receive(swapAll(message, false), extra);
};
