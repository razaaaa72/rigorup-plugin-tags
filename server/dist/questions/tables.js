import { hasMarkdownTable } from "./tags.js";
/** The Markdown tables of a text: runs of lines that start with a pipe. */
function blocks(text) {
    const out = [];
    let current = null;
    for (const line of String(text ?? "").split(/\r?\n/)) {
        if (line.trim().startsWith("|")) (current ??= (out.push([]), out.at(-1))).push(line.trim());
        else current = null;
    }
    return out;
}
/** The cells of a row. A pipe inside $...$ or after a backslash is text. */
export function cells(line) {
    const out = [""];
    let maths = false;
    for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (c === "\\" && i + 1 < line.length) { out[out.length - 1] += c + line[++i]; continue; }
        if (c === "$" && (maths || line.indexOf("$", i + 1) > 0)) maths = !maths;
        if (c === "|" && !maths) out.push(""); else out[out.length - 1] += c;
    }
    if (!out[0].trim()) out.shift();
    if (out.length && !out.at(-1).trim() && /\|\s*$/.test(line)) out.pop();
    return out.map((c) => c.trim());
}
const RULE = /^:?-+:?$/;
/** Why the tables of a text would not show as tables, or show wrong. */
export function tableProblems(text, where) {
    const out = [];
    for (const rows of blocks(text)) {
        if (rows.length < 2 && !/\|.*\|/.test(rows[0].slice(1))) continue; // a sentence that starts with |x|
        const [head, rule, ...body] = rows.map(cells);
        if (!rule || !rule.length || !rule.every((c) => RULE.test(c))) {
            out.push(`${where}: a table has no | --- | line under its heading row, so it shows as text.`);
            continue;
        }
        if (rule.length !== head.length) out.push(`${where}: a table's | --- | line has ${rule.length} columns and its heading row ${head.length}.`);
        const uneven = body.findIndex((r) => r.length !== head.length);
        if (uneven >= 0) out.push(`${where}: row ${uneven + 1} of a table has ${body[uneven].length} cells; the heading row has ${head.length}.`);
        if (!body.length) out.push(`${where}: a table has a heading row and no data.`);
        if (head.length > 1 && head.every((c) => !c)) out.push(`${where}: a table's heading row is empty; name each column, with its unit.`);
    }
    return out;
}
/** Every text of a question a student reads: stems, options and parts. An explanation's table does not count. */
function studentTexts(node) {
    const options = Array.isArray(node?.answer_options) ? node.answer_options.map((o) => (typeof o === "string" ? o : o?.text)) : [];
    return [node?.content, ...options, ...(Array.isArray(node?.parts) ? node.parts.flatMap(studentTexts) : [])].filter((t) => typeof t === "string");
}
export const questionHasTable = (node, passage = null) => [...studentTexts(node), passage ?? ""].some(hasMarkdownTable);
export function treeTableProblems(node, where) {
    if (!node || typeof node !== "object") return [];
    const label = typeof node.part_label === "string" && node.part_label.trim() ? `${where} part ${node.part_label.trim()}` : where;
    const options = Array.isArray(node.answer_options) ? node.answer_options : [];
    return [...tableProblems(node.content, `${label} content`), ...options.flatMap((o, i) => tableProblems(o?.text, `${label} option ${String.fromCharCode(65 + i)}`)),
        ...tableProblems(node.explanation, `${label} explanation`), ...(Array.isArray(node.parts) ? node.parts.flatMap((p) => treeTableProblems(p, label)) : [])];
}
