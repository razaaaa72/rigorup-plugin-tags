import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const MAX_BODY = 4096;
const FIVE_MINUTES = 5 * 60_000;
const token = () => randomBytes(24).toString("hex");
const escapeHtml = (value) => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const headers = {
    "Cache-Control": "no-store",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
};
function sameToken(a, b) {
    const left = Buffer.from(a);
    const right = Buffer.from(b);
    return left.length === right.length && timingSafeEqual(left, right);
}
function send(res, status, body) {
    res.writeHead(status, { ...headers, "Content-Type": "text/html; charset=utf-8" });
    res.end(body);
}
function page(env, path, csrf, error = "") {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Configure Google image generation</title><style>
:root{color-scheme:light}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f9fafb;color:#111827;font:15px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}main{width:min(440px,calc(100vw - 32px));background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:28px;box-shadow:0 4px 16px rgba(16,24,40,.05)}h1{font-size:19px;margin:0 0 10px}.env{display:inline-block;margin-bottom:14px;padding:2px 8px;border-radius:6px;background:#f3f4f6;color:#374151;font-size:12px}p{color:#4b5563;margin:10px 0}label{display:block;margin:18px 0 6px;font-size:13px;font-weight:600}input{width:100%;height:42px;padding:0 12px;border:1px solid #d1d5db;border-radius:8px;font:inherit}button{margin-top:16px;height:40px;padding:0 14px;border:0;border-radius:8px;background:#111827;color:white;font:inherit;font-weight:600;cursor:pointer}.remove{margin-left:8px;background:#f3f4f6;color:#374151}.error{margin-top:14px;padding:10px;background:#fef2f2;color:#991b1b;border-radius:8px}.note{font-size:12px;color:#6b7280}
</style></head><body><main><span class="env">${escapeHtml(env)}</span><h1>Configure Google image generation</h1><p>Enter a Gemini API key to enable realistic adapted images. The key is stored in this computer's OS credential store and is not sent to Rigorup.</p><p>Google receives a source image only when you ask the assistant to generate an image and approve that processing. Google may charge for each generation.</p>${error ? `<div class="error" role="alert">${escapeHtml(error)}</div>` : ""}<form method="post" action="${escapeHtml(path)}" autocomplete="off"><input type="hidden" name="csrf" value="${escapeHtml(csrf)}"><label for="api_key">Google Gemini API key</label><input id="api_key" name="api_key" type="password" minlength="20" maxlength="512" autocomplete="new-password" required autofocus><button type="submit" name="action" value="save">Save in OS credential store</button><button class="remove" type="submit" name="action" value="remove" formnovalidate>Remove saved key</button></form><p class="note">This page is available only on this computer and closes after five minutes.</p></main></body></html>`;
}
function resultPage(env, message) {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Google image generation configured</title></head><body><main><p>${escapeHtml(env)}</p><h1>${escapeHtml(message)}</h1><p>You can close this tab and return to your AI assistant.</p></main></body></html>`;
}
function readBody(req) {
    return new Promise((resolve) => {
        let size = 0;
        const chunks = [];
        req.on("data", (chunk) => {
            size += chunk.length;
            if (size > MAX_BODY) {
                resolve(null);
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        req.on("error", () => resolve(null));
    });
}

/** One-time loopback form for configuring a Google API key without sending it through the AI chat. */
export async function startGeminiKeySetupServer({ env, keyStore }) {
    const route = `/configure-gemini/${token()}`;
    const csrf = token();
    let port = 0;
    let finished = false;
    let settle;
    let timer;
    const done = new Promise((resolve) => (settle = resolve));
    const server = createServer(async (req, res) => {
        if (req.headers.host !== `127.0.0.1:${port}`)
            return send(res, 403, resultPage(env, "Forbidden."));
        if (finished)
            return send(res, 410, resultPage(env, "This setup page is closed."));
        const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
        if (url.pathname !== route)
            return send(res, 404, resultPage(env, "Not found."));
        if (req.method === "GET")
            return send(res, 200, page(env, route, csrf));
        if (req.method !== "POST")
            return send(res, 405, resultPage(env, "Method not allowed."));
        const raw = await readBody(req);
        if (raw === null)
            return send(res, 413, resultPage(env, "Request too large."));
        const form = new URLSearchParams(raw);
        if (!sameToken(form.get("csrf") ?? "", csrf))
            return send(res, 403, resultPage(env, "Forbidden."));
        if (form.get("action") === "remove") {
            await keyStore.clear();
            res.on("finish", () => close({ status: "removed" }));
            return send(res, 200, resultPage(env, "Saved Gemini API key removed."));
        }
        if (form.get("action") !== "save")
            return send(res, 400, page(env, route, csrf, "Choose whether to save or remove the key."));
        const apiKey = (form.get("api_key") ?? "").trim();
        if (!/^[A-Za-z0-9._-]{20,512}$/.test(apiKey))
            return send(res, 400, page(env, route, csrf, "Enter a valid Google API key. The key was not saved."));
        try {
            await keyStore.save(apiKey);
        }
        catch {
            return send(res, 500, page(env, route, csrf, "Could not store the key in the OS credential store. The key was not saved."));
        }
        res.on("finish", () => close({ status: "saved" }));
        return send(res, 200, resultPage(env, "Google image generation is configured."));
    });
    const close = (result = { status: "closed" }) => {
        if (finished)
            return;
        finished = true;
        clearTimeout(timer);
        server.close(() => settle(result));
    };
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
            server.off("error", reject);
            port = server.address().port;
            resolve();
        });
    });
    timer = setTimeout(() => close({ status: "expired" }), FIVE_MINUTES);
    timer.unref?.();
    return { url: `http://127.0.0.1:${port}${route}`, done, close };
}
