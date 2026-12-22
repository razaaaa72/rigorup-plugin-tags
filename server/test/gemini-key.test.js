// The Google key setup page runs only on loopback and stores credentials through the supplied key store.
import assert from "node:assert/strict";
import { test } from "node:test";
import { startGeminiKeySetupServer } from "../dist/auth/geminiKeyServer.js";

test("Gemini key setup accepts a key only through the one-time local form and never echoes it", async () => {
    const saved = [];
    const store = {
        save: async (key) => saved.push(key),
        clear: async () => {},
    };
    const setup = await startGeminiKeySetupServer({ env: "test", keyStore: store });
    try {
        const page = await fetch(setup.url);
        const html = await page.text();
        assert.equal(page.status, 200);
        assert.match(html, /only on this computer/i);
        assert.match(html, /Google Gemini API key/);
        const csrf = html.match(/name="csrf" value="([a-f0-9]+)"/)?.[1];
        assert.ok(csrf);
        const secret = "AIzaSyLocalTestKey_0123456789ABCDE";
        const response = await fetch(setup.url, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ csrf, action: "save", api_key: secret }),
        });
        const result = await response.text();
        assert.equal(response.status, 200);
        assert.equal(result.includes(secret), false);
        assert.deepEqual(saved, [secret]);
        await setup.done;
    }
    finally {
        setup.close();
    }
});

test("Gemini key setup can remove a saved key without accepting or showing a secret", async () => {
    let cleared = false;
    const setup = await startGeminiKeySetupServer({ env: "test", keyStore: { save: async () => {}, clear: async () => { cleared = true; } } });
    try {
        const html = await (await fetch(setup.url)).text();
        const csrf = html.match(/name="csrf" value="([a-f0-9]+)"/)?.[1];
        assert.ok(csrf);
        const response = await fetch(setup.url, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ csrf, action: "remove", api_key: "" }),
        });
        assert.equal(response.status, 200);
        assert.equal(cleared, true);
        await setup.done;
    }
    finally {
        setup.close();
    }
});
