// Finds the topic a reviewer typed in the course tree, whatever its spacing, capitals, punctuation or number.
const plain = (s) => String(s ?? "").normalize("NFKD").toLowerCase().replace(/&/g, "and").replace(/[^\p{L}\p{N}]+/gu, "");
/** "16.1 Passage of information" -> the title without its number. */
const unnumbered = (s) => String(s ?? "").replace(/^\s*(?:(?:topic|chapter|unit|module)\s*)?\d+(?:\.\d+)*[.):]?\s+/i, "");
const names = (s) => new Set([plain(s), plain(unnumbered(s))].filter(Boolean));

function distance(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const next = [i];
        for (let j = 1; j <= b.length; j++)
            next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        row = next;
    }
    return row[b.length];
}
const CLOSE = 0.85;
/** kind "exact" or "close" with one match, "several" with the candidates, or "none". */
export function matchTopic(tree, topic) {
    const wanted = names(topic);
    const all = tree.modules.flatMap((m) => [{ level: "Module", node: m }, ...m.sub_modules.flatMap((s) => [
        { level: "Sub-module", node: s, module: m }, ...s.micro_modules.map((mm) => ({ level: "Micro-module", node: mm, module: m, sub: s }))])]);
    const exact = all.filter((x) => [...names(x.node.title)].some((n) => wanted.has(n)));
    // A module often has the same name as its only sub-module: the higher level holds them both.
    for (const level of ["Sub-module", "Module", "Micro-module"]) {
        const at = exact.filter((x) => x.level === level);
        if (at.length) return { kind: at.length === 1 ? "exact" : "several", matches: at };
    }
    const target = plain(unnumbered(topic));
    const scored = target.length < 5 ? [] : all.map((x) => {
        const name = plain(unnumbered(x.node.title));
        return { ...x, score: name ? 1 - distance(target, name) / Math.max(target.length, name.length) : 0 };
    }).filter((x) => x.score >= CLOSE).sort((a, b) => b.score - a.score);
    if (!scored.length) return { kind: "none", matches: [] };
    const best = scored.filter((x) => x.score === scored[0].score);
    return best.length === 1 ? { kind: "close", matches: best } : { kind: "several", matches: best };
}
const place = (x) => `${x.level} "${x.node.title}" [${x.node.id}]${x.sub ? `, in sub-module "${x.sub.title}" [${x.sub.id}]` : ""}${x.module ? `, in module "${x.module.title}" [${x.module.id}]` : ""}`;
export function topicLines(tree, topic) {
    const { kind, matches } = matchTopic(tree, topic);
    if (kind === "exact") return [`Topic match: ${place(matches[0])}. Use it.`];
    if (kind === "close") return [`Closest topic: ${place(matches[0])}. The name is spelt differently: use it if the PDFs are about it, and say so in the report.`];
    if (kind === "several") return ["Several topics match. Use the one the PDFs are about; if they do not settle it, ask the reviewer:", ...matches.map((x) => `- ${place(x)}`)];
    return [`No topic of this course matches "${String(topic).trim().slice(0, 100)}". Choose from the list by what the PDFs are about; do not guess.`];
}
