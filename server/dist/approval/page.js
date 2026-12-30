import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { envLine } from "../config.js";
import { loginWithPassword } from "../auth/login.js";
import katex from "../vendor/katex.cjs";
import { sign } from "./signing.js";
import { itemsOf, markShown, settle } from "./queue.js";
/**
 * The approval page: 127.0.0.1 only, one random address, open for an hour. It shows what waits and takes a person's
 * decisions, signed with their own RigorUp email and password. Neither reaches the AI, a file or a log, and the
 * sign-in is used only to know who decided.
 */
const MAX_BODY = 256 * 1024, HOUR = 60 * 60_000, MAX_TRIES = 10;
const token = () => randomBytes(24).toString("hex");
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
const esc = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
/** Escaped text with **bold** shown bold and its $…$ and \( … \) as maths (MathML, so the page needs no script and no font). */
function rich(text) {
    return String(text ?? "").split(/((?<!\\)\$(?:\\.|[^$\\])+\$|\\\([\s\S]+?\\\))/).map((piece, i) => {
        if (i % 2 === 0) return esc(piece);
        const tex = piece.startsWith("$") ? piece.slice(1, -1) : piece.slice(2, -2);
        try { return katex.renderToString(tex, { output: "mathml", throwOnError: true, trust: false }); }
        catch { return esc(piece); }
    }).join("").replace(/\*\*(?=\S)([^*]*[^*\s])\*\*/g, "<b>$1</b>");
}
const STYLE = `
:root{color-scheme:light}*{box-sizing:border-box}
body{margin:0;background:#f9fafb;color:#111827;font:15px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:min(960px,calc(100vw - 32px));margin:24px auto 64px}
h1{font-size:20px;margin:8px 0 4px}h2{font-size:16px;margin:0 0 8px}p{margin:0 0 8px;color:#374151}
.env{display:inline-block;padding:2px 8px;border-radius:6px;background:#f3f4f6;color:#374151;font-size:12px}
section{background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:20px;margin:16px 0}
.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px}figure{margin:0}figcaption{font-size:13px;color:#4b5563}
img{max-width:100%;max-height:420px;border:1px solid #d1d5db;border-radius:8px;background:#fff}
.q{white-space:pre-wrap;background:#f9fafb;border-radius:8px;padding:12px;margin:12px 0}
.course{display:block;padding:8px 0;font-weight:400}.key{font-weight:600}.choice{display:flex;gap:20px;flex-wrap:wrap;margin:12px 0 8px}
label{font-weight:500}input[type=text],input[type=password]{width:100%;height:40px;padding:0 12px;border:1px solid #9ca3af;border-radius:8px;font:inherit;margin:4px 0 12px}
button{width:100%;height:44px;border:0;border-radius:8px;background:#111827;color:#fff;font:inherit;font-weight:600;cursor:pointer}
input:focus-visible,button:focus-visible{outline:2px solid #6366f1;outline-offset:2px}
.error{padding:10px 12px;border-radius:8px;background:#fef2f2;color:#991b1b;margin:12px 0}.small{font-size:13px;color:#4b5563}
`;
const HEADERS = { "Connection": "close", "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" };
const html = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${STYLE}</style></head><body><main>${body}</main></body></html>`;
/** A question as saved, with its options, key and answers. */
function questionHtml(node, answers = true) {
    if (!node) return "";
    const options = (node.answer_options ?? []).map((o, i) => `${String.fromCharCode(65 + i)}) ${rich(typeof o === "string" ? o : o?.text)}`).join("\n");
    const key = (node.correct_answers ?? []).map((i) => String.fromCharCode(65 + Number(i))).join(", ");
    const written = [node.model_answer, node.expected_answer, node.rubric?.model_answer, key ? null : node.explanation].filter((t) => typeof t === "string" && t.trim());
    const marks = node.marking_scheme ?? node.rubric?.marking_scheme ?? [];
    return `<div class="q">${node.part_label ? `<b>(${esc(node.part_label)})</b> ` : ""}${rich(node.content)}${options ? `\n\n${options}` : ""}${answers && key ? `\n\n<span class="key">Correct answer: ${esc(key)}</span>` : ""}${
        answers && written.length ? `\n\n<span class="key">Answer:</span> ${written.map(rich).join("\n")}` : ""}${answers && marks.length ? `\n\n<span class="key">Mark scheme:</span>\n${marks.map((m) => rich(typeof m === "string" ? m : `${m?.point ?? m?.text ?? m?.description ?? JSON.stringify(m)}${m?.marks ? ` [${m.marks}]` : ""}`)).join("\n")}` : ""}</div>${(node.parts ?? []).map((p) => questionHtml(p, answers)).join("")}`;
}
const KINDS = {
    picture: { title: "A picture for a question", approve: "Approve this picture", pictures: ["Source figure", "New picture"],
        means: "Approving means you compared the two pictures and: the structures the question needs are right, labels and scale are right, it is a different specimen or object and not a copy, and the answer shown is right for the new picture. It is then uploaded to RigorUp." },
    figure: { title: "A figure of the source PDF", approve: "Yes, record this", pictures: ["Source figure"], means: "" },
    exclusion: { title: "A region of the source PDF", approve: "Yes, it is not a question's figure", pictures: ["Region"], means: "" },
    course: { title: "Choose the course", approve: "Use the course chosen above", pictures: [], means: "Its content is read for the questions, and drafts are saved to it." },
    retry: { title: "A question refused several times", approve: "Yes, try again", pictures: [], means: "" },
    specification: { title: "The official specification of a course", approve: "Yes, this is the official specification", pictures: ["Page 1"], means: "Approving means you know this PDF is the exam board's own current specification for this course." },
    as_printed: { title: "A copied question the review doubts", approve: "Yes, keep it as printed", pictures: [], means: "Approving means you compared it with the paper and accept it in the test although the review doubts it." },
    paid_image: { title: "A paid image request", approve: "Yes, send it once", pictures: ["Picture that would be sent"], means: "Approving sends this crop to the provider named below, once. It can cost money on that provider's account." },
};
function itemHtml(item, n, path, kept) {
    const s = item.snapshot, kind = KINDS[item.kind], was = kept.get(`d_${n}`) ?? "later";
    const radio = (value, text) => `<label><input type="radio" name="d_${n}" value="${value}"${was === value ? " checked" : ""}> ${text}</label>`;
    return `<section><h2>${n + 1}. ${kind.title}${s.question_key ? ` (${esc(s.question_key)})` : ""}</h2>
<input type="hidden" name="g_${n}" value="${item.digest}">
${kind.pictures.length ? `<div class="pair">${kind.pictures.map((name, i) => `<figure><img alt="${name}" src="${path}/img/${item.digest}/${i}"><figcaption>${name}</figcaption></figure>`).join("")}</div>` : ""}
${s.asks ? `<p><b>${esc(s.asks)}</b></p>` : ""}${(s.courses ?? []).map((c) => `<label class="course"><input type="radio" name="c_${n}" value="${esc(c.id)}"${kept.get(`c_${n}`) === c.id ? " checked" : ""}> <b>${esc(c.title)}</b> (${esc(c.details)}) <span class="small">${esc(c.id)}</span></label>`).join("")}${s.question ? questionHtml(s.question) : s.question_text ? `<div class="q">${rich(s.question_text)}\n\n<span class="key">Answer:</span> ${rich(s.expected_answer)}</div>` : ""}
${s.notes ? `<p class="small">The assistant's own note: ${esc(s.notes)}</p>` : ""}${s.synthetic ? `<p class="small"><b>The new picture is computer-generated</b>, not a real photograph or micrograph.</p>` : ""}${s.originality_warning ? `<p class="error">Parts of the new picture resemble the source closely. Check that it is not a copy.</p>` : ""}
<p class="small">${kind.means}</p>
<div class="choice">${radio("approve", kind.approve)}${radio("reject", "No")}${radio("later", "Decide later")}</div>
<label for="n_${n}">Note (needed for No)</label><input type="text" id="n_${n}" name="n_${n}" maxlength="500" value="${esc(kept.get(`n_${n}`) ?? "")}"></section>`;
}
function formPage(env, path, csrf, items, message = null, form = new URLSearchParams()) {
    // Answers already given come back beside the same item, found by its digest: a changed item starts undecided.
    const kept = new Map([["expert", form.get("expert")], ["identifier", form.get("identifier")]]);
    for (let n = 0; form.has(`g_${n}`); n++) {
        const at = items.findIndex((i) => i.digest === form.get(`g_${n}`));
        if (at >= 0) for (const f of ["c", "d", "n"]) kept.set(`${f}_${at}`, form.get(`${f}_${n}`));
    }
    return html("Approve for RigorUp", `<span class="env">${esc(env)}</span><h1>${items.length} ${items.length === 1 ? "decision waits" : "decisions wait"} for you</h1>
<p>Only you can decide these: the AI assistant cannot fill in this page for you.</p>${message ? `<div class="error" role="alert">${esc(message)}</div>` : ""}
<form method="post" action="${path}">${items.map((item, n) => itemHtml(item, n, path, kept)).join("")}
<section><h2>Sign your decisions</h2><input type="hidden" name="csrf" value="${csrf}">
<p><label><input type="checkbox" name="expert" value="yes"${kept.get("expert") ? " checked" : ""}> I teach or am qualified in this subject. (Needed to approve photographs, micrographs, specimens and apparatus.)</label></p>
<label for="identifier">Your RigorUp email or phone</label><input id="identifier" name="identifier" type="text" autocomplete="username" maxlength="254" required value="${esc(kept.get("identifier") ?? "")}">
<label for="password">Password</label><input id="password" name="password" type="password" autocomplete="off" maxlength="256" required>
<button type="submit">Sign and save</button><p class="small">Your password goes only to RigorUp, to confirm who you are. It is not stored and the AI never sees it. This page closes an hour after it opened.</p></section></form>`);
}
function readBody(req) {
    return new Promise((resolve) => {
        let size = 0; const chunks = [];
        req.on("data", (c) => { size += c.length; if (size > MAX_BODY) { resolve(null); req.destroy(); return; } chunks.push(c); });
        req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        req.on("error", () => resolve(null));
    });
}
/**
 * deps: config, session, handlers {kind: {pictures(item), needsExpert(item), apply(item, signed), rejected(item, by)}},
 * version, job_code (only its decisions are shown), fetch, timeoutMs. Returns {url, done, close}; done resolves when the page closes.
 */
export async function startApprovalPage(deps) {
    const { config, handlers } = deps, stateDir = config.stateDir, path = `/approve/${token()}`, csrf = token(), env = envLine(config);
    let port = 0, busy = false, closed = false, tries = 0, finish;
    const done = new Promise((resolve) => { finish = resolve; });
    const waiting = () => itemsOf(stateDir, { job_code: deps.job_code, status: "pending" });
    const send = (res, status, body, type = "text/html; charset=utf-8") => { res.writeHead(status, { ...HEADERS, "Content-Type": type }); res.end(body); };
    const plain = (res, status, text) => send(res, status, html(text, `<h1>${esc(text)}</h1>`));
    async function decide(form) {
        const items = await waiting(), shown = [];
        for (let n = 0; form.has(`g_${n}`); n++) {
            const decision = form.get(`d_${n}`);
            if (!["approve", "reject"].includes(decision)) continue;
            // Only what this person saw: an item that changed or was settled since is not decided by this form.
            const item = items.find((i) => i.digest === form.get(`g_${n}`));
            if (!item) return { error: "Something changed while this page was open. Look at the new version below, then decide again." };
            const note = (form.get(`n_${n}`) ?? "").trim();
            if (decision === "reject" && note.length < 3) return { error: "Write a short note for each No, so the assistant knows what to change." };
            if (decision === "approve" && !form.get("expert") && await handlers[item.kind].needsExpert?.(item)) return { error: "Photographs, micrographs, specimens and apparatus need someone qualified in the subject. Tick the box above your name if that is you, or choose Decide later." };
            const choice = decision === "approve" && item.kind === "course" ? form.get(`c_${n}`) : undefined;
            if (choice !== undefined && !item.snapshot.courses.some((c) => c.id === choice)) return { error: "Choose one of the courses first." };
            // No one approves a picture this page could not show.
            const pictures = decision === "approve" && KINDS[item.kind].pictures.length ? await Promise.resolve(handlers[item.kind].pictures(item)).catch(() => []) : null;
            if (pictures && KINDS[item.kind].pictures.some((_, i) => !pictures[i])) return { error: "A picture of one item could not be shown, so it cannot be approved. Choose Decide later and tell the assistant." };
            shown.push({ item, decision, note, choice });
        }
        if (!shown.length) return { error: "Choose Approve or No for at least one item." };
        const attempt = await loginWithPassword(config, form.get("identifier").trim(), form.get("password"), deps.fetch);
        if (!attempt.ok) { tries += 1; return { error: attempt.message, status: 401 }; }
        const { profile } = attempt.result, here = await deps.session.status();
        if (!here.signedIn || (here.profile.organizationId ?? null) !== (profile.organizationId ?? null))
            return { error: "This account belongs to another organisation than the one the assistant is signed in to.", status: 403 };
        const reviewer = { user_id: profile.userId, name: profile.email ?? profile.phone ?? profile.userId, role: profile.role, organization_id: profile.organizationId ?? null };
        const results = [];
        for (const { item, decision, note, choice } of shown) {
            const payload = { v: 1, id: item.id, kind: item.kind, job_code: item.job_code, decision, choice, snapshot: item.snapshot, digest: item.digest, reviewer, subject_expert: form.get("expert") === "yes",
                note, at: new Date().toISOString(), env: config.env, api_host: config.apiHost, plugin_version: deps.version };
            try {
                const signed = await sign(stateDir, payload);
                await (decision === "approve" ? handlers[item.kind].apply(item, signed) : handlers[item.kind].rejected?.(item, signed));
                await settle(stateDir, item.id, item.digest, decision === "approve" ? "approved" : "rejected", { reviewer: reviewer.name, note, choice, at: payload.at, signed });
                results.push(`${item.snapshot.question_key ?? item.id}: ${decision === "approve" ? "approved" : "not approved"}`);
            }
            catch (error) { results.push(`${item.snapshot.question_key ?? item.id}: could not be saved (${error.name === "UserFacingError" || error.structuredContent ? error.message.split("\n")[0] : "try again"})`); }
        }
        return { results, reviewer };
    }
    const server = createServer(async (req, res) => {
        try {
            if (req.headers.host !== `127.0.0.1:${port}`) return plain(res, 403, "Forbidden");
            if (closed) return plain(res, 410, "This page has closed");
            const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`), image = url.pathname.startsWith(`${path}/img/`) ? url.pathname.slice(path.length + 5).split("/") : null;
            if (image && req.method === "GET") {
                const item = (await waiting()).find((i) => i.digest === image[0]), png = item && (await handlers[item.kind].pictures?.(item))?.[Number(image[1])];
                return png ? send(res, 200, png, "image/png") : plain(res, 404, "Not found");
            }
            if (url.pathname !== path) return plain(res, 404, "Not found");
            if (req.method === "GET") {
                const items = await waiting();
                await markShown(stateDir, items.map((i) => i.digest));
                return send(res, 200, formPage(env, path, csrf, items));
            }
            if (req.method !== "POST") return plain(res, 405, "Not allowed");
            const raw = await readBody(req);
            if (raw === null) return plain(res, 413, "Too large");
            const form = new URLSearchParams(raw);
            if (!same(form.get("csrf") ?? "", csrf)) return plain(res, 403, "Forbidden");
            const again = async (status, message) => send(res, status, formPage(env, path, csrf, await waiting(), message, form));
            if (!(form.get("identifier") ?? "").trim() || !form.get("password")) return again(400, "Enter your email or phone and your password.");
            if (busy) return again(409, "Saving already. Wait a moment.");
            if (tries >= MAX_TRIES) { close(); return plain(res, 429, "Too many failed sign-ins"); }
            busy = true;
            try {
                const out = await decide(form);
                if (out.error) return again(out.status ?? 400, out.error);
                const left = (await waiting()).length;
                if (!left) res.on("finish", () => close());
                return send(res, 200, html("Saved", `<section><h1>Saved</h1><p>Signed by ${esc(out.reviewer.name)}.</p><ul>${out.results.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>${left ? `<p><a href="${path}">${left} still to decide</a></p>` : "<p>You can close this tab and tell the assistant to continue.</p>"}</section>`));
            }
            finally { busy = false; }
        }
        catch { if (!res.headersSent) plain(res, 500, "Something went wrong. Reload the page."); }
    });
    const timer = setTimeout(() => close(), deps.timeoutMs ?? HOUR);
    timer.unref();
    function close() { if (closed) return; closed = true; clearTimeout(timer); server.close(); server.closeIdleConnections(); finish(); }
    await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
    server.unref();
    port = server.address().port;
    return { url: `http://127.0.0.1:${port}${path}`, done, close, isOpen: () => !closed };
}
