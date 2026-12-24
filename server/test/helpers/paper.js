import { treeLeaves } from "../../dist/questions/papers.js";
import { writePdf } from "./pdf.js";

const text = (r) => r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
const call = (client, name, args) => client.callTool({ name, arguments: args });
export const paperQuote = (n) => `Explain the main scientific process in specimen question ${n} using evidence`;

/** Build a real, readable paper and inventory for integration tests. */
export async function startPaperFixture(client, course, paper, items, { mode = "exact", scheme = false } = {}) {
    const inventory = items.map((item, i) => {
        const n = String(i + 1);
        const leaves = item.tree ? treeLeaves(item.tree) : [];
        const parts = leaves.filter((l) => l.tokens.length).map((l) => ({
            label: l.tokens.map((t) => `(${t})`).join(""), page: 2, marks: l.points,
        }));
        const type = item.question_type ?? item.tree?.type;
        return { number: n, page: 2, ...(["multiple_choice", "multi_select"].includes(type) ? { question_type: type } : {}), marks: leaves.length ? leaves.reduce((s, l) => s + l.points, 0) : Number(item.points ?? 1), ...(parts.length ? { parts } : {}) };
    });
    // Only a written paper is accepted: multiple-choice items sit beside one written question, as in a mixed paper.
    if (inventory.every((q) => q.question_type))
        inventory.push({ number: String(items.length + 1), page: 2, marks: 1 });
    const pdf = writePdf("paper.pdf", [
        [`Examination paper ${paper.paper_code}`, `The total mark for this paper is ${inventory.reduce((s, q) => s + q.marks, 0)}.`],
        inventory.map((q) => `${q.number} ${paperQuote(q.number)}.`),
    ]);
    // Every paper job needs its mark scheme; without `scheme` the PDF has no usable points.
    const lines = [`Mark scheme ${paper.paper_code}`];
    if (scheme) {
        for (const [i, item] of items.entries()) {
            const leaves = item.tree ? treeLeaves(item.tree) : [];
            for (const leaf of leaves) {
                const rubric = leaf.node.rubric ?? leaf.node;
                const label = leaf.tokens.map((t) => `(${t})`).join("");
                for (const [n, point] of (rubric.marking_scheme ?? []).entries()) {
                    const prefix = n === 0 ? `${i + 1} ${label} ` : "";
                    lines.push(`${prefix}${point.description} [${point.marks}]`);
                }
            }
        }
    }
    const schemePdf = writePdf("mark-scheme.pdf", [lines]);
    for (const path of [pdf, schemePdf]) {
        const read = await call(client, "read_pdf", { path, images: false });
        if (read.isError) return { error: read };
    }
    const started = await call(client, "start_job", { course, kind: "paper", paper_pdf: pdf, mark_scheme_pdf: schemePdf, paper, mode,
        ...(mode === "exact" ? { exact_reason: "The reviewer requests an exact copy." } : {}) });
    if (started.isError) return { error: started };
    const job = /job_code "(jb-[0-9a-f]{6})"/.exec(text(started))?.[1];
    const recorded = await call(client, "record_inventory", { job_code: job, questions: inventory, total_marks: inventory.reduce((s, q) => s + q.marks, 0) });
    if (recorded.isError) return { error: recorded };
    return { job, pdf, reference: (n) => ({ pdf, page: 2, question: String(n), quote: paperQuote(n) }) };
}

/** One-call convenience for older tests that focus on validation or tags. */
export async function savePaperFixture(client, name, args, options = {}) {
    const writtenDefaults = (node) => {
        if (!node || typeof node !== "object") return node;
        const result = { ...node };
        if (Array.isArray(node.parts)) result.parts = node.parts.map(writtenDefaults);
        if (["open_ended", "drawing"].includes(node.type ?? node.question_type) && !node.rubric && !node.marking_scheme && !node.parts?.length)
            result.rubric = { marking_scheme: [{ description: "One point", marks: node.points ?? 1 }], rubric_source: "ai_drafted" };
        return result;
    };
    const items = args.questions.map((q) => q.tree ? { ...q, tree: writtenDefaults(q.tree) } : writtenDefaults(q));
    const mode = options.mode ?? (args.source === "pdf_mapping" || name === "save_question_trees" ? "exact" : "adapted");
    const scheme = options.scheme ?? items.some((q) => JSON.stringify(q).includes('"uploaded"'));
    const fixture = await startPaperFixture(client, args.course, args.paper, items, { mode, scheme });
    if (fixture.error) return fixture.error;
    const questions = items.map((q, i) => ({
        ...q, key: String(i + 1),
        ...(mode === "adapted" ? { reference: fixture.reference(i + 1) } : {}),
    }));
    return call(client, name, { ...args, job_code: fixture.job, questions });
}

/** Legacy tag/format tests use actual paper jobs and PDF inventories. Safety tests use the raw client. */
export function withPaperFixtures(client) {
    const original = client.callTool.bind(client);
    const wrapped = (request, ...rest) => {
        const args = request?.arguments;
        if (args?.paper && !args.job_code && Array.isArray(args.questions) &&
            ["save_questions", "save_question_trees"].includes(request.name))
            return savePaperFixture({ callTool: original }, request.name, args);
        return original(request, ...rest);
    };
    return new Proxy(client, { get: (target, prop) => prop === "callTool" ? wrapped : Reflect.get(target, prop) });
}
