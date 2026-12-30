// A person at the approval page: opens it over HTTP as a browser does, ticks, types a password and submits. The sign-in
// answer is faked; nothing leaves this computer. Not a test file itself.
import { startApprovalPage } from "../../dist/approval/page.js";
/** A credential store kept in memory. */
export function memoryKeys() {
    let key = null;
    return { load: async () => key, loadOrCreate: async () => (key ??= "ab".repeat(32)), clear: () => { key = null; }, replace: () => { key = "cd".repeat(32); } };
}
export const TEACHER = { id: "t1", email: "teacher@example.test", phone: null, organization_id: "org1" };
/** Gives ctx an approval page; returns decide(), the person. */
export function person(ctx, { user = TEACHER, role = "teacher" } = {}) {
    const opened = [], logins = [];
    ctx.approvalKeys ??= memoryKeys();
    ctx.openBrowser = (url) => opened.push(url);
    const fetchImpl = async (url, init) => {
        const body = JSON.parse(init.body);
        logins.push({ url: String(url), identifier: body.identifier });
        if (body.password !== "right") return new Response(JSON.stringify({ detail: "Invalid credentials" }), { status: 401 });
        return new Response(JSON.stringify({ access_token: "a", refresh_token: "r", expires_at: 1, user, role }), { status: 200 });
    };
    ctx.startApproval = (deps) => startApprovalPage({ config: ctx.config, session: ctx.session, fetch: fetchImpl, ...deps });
    const unesc = (s) => s.replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
    /** Decides everything on the open page. pick(sectionHtml, n) may return "reject" or "later" for one item. */
    async function decide({ decision = "approve", expert = true, note = "", password = "right", pick = null, change = null } = {}) {
        const url = opened.at(-1), html = await (await fetch(url)).text();
        const form = new URLSearchParams({ csrf: /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? "", identifier: user.email, password });
        if (expert) form.set("expert", "yes");
        html.split("<section>").slice(1).forEach((section) => {
            const m = /name="g_(\d+)" value="([^"]+)"/.exec(section);
            if (!m) return;
            form.set(`g_${m[1]}`, m[2]); form.set(`d_${m[1]}`, pick?.(unesc(section), Number(m[1])) ?? decision); form.set(`n_${m[1]}`, note);
        });
        change?.(form);
        const res = await fetch(url, { method: "POST", body: form });
        return { status: res.status, html: unesc(await res.text()) };
    }
    /** Asks for the page as the AI does, then decides everything on it. */
    async function approve(call, options = {}) {
        const asked = await call("request_human_approval", options.job_code ? { job_code: options.job_code } : {});
        const out = await decide(options);
        if (out.status !== 200) throw new Error(`approval page: ${out.status} ${/role="alert">([^<]*)/.exec(out.html)?.[1] ?? out.html.slice(0, 200)}`);
        return { asked, ...out };
    }
    return { opened, logins, decide, approve, page: async () => (await fetch(opened.at(-1))).text(), get: (path = "", init) => fetch(opened.at(-1) + path, init) };
}
