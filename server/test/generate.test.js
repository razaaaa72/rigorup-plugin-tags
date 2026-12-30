// Google-backed similar-picture generation. Requests are mocked so tests never call a paid service.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { person } from "./helpers/person.js";
import { createServer } from "../dist/server.js";
import { writePdf } from "./helpers/pdf.js";

const STORAGE = "https://sb.example.test/storage/v1/object";
const SOURCE = writePdf("reference.pdf", [["Question 1", "Fig. 1 shows a specimen."]]);

async function imageBytes() {
    const canvas = createCanvas(512, 384);
    const context = canvas.getContext("2d");
    context.fillStyle = "#d7e5ef";
    context.fillRect(0, 0, 512, 384);
    context.fillStyle = "#325a45";
    context.beginPath();
    context.ellipse(256, 192, 130, 90, 0, 0, Math.PI * 2);
    context.fill();
    return canvas.encode("png");
}

async function generate({ confirmed = true, apiKey = "test-gemini-key", status = 200 } = {}) {
    const stateDir = mkdtempSync(join(tmpdir(),"rigorup-generate-test-"));
    const uploads = [];
    const requests = [];
    const png = await imageBytes();
    const ctx = {
        config: {
            env: "test",
            apiHost: "api.example.test",
            apiUrl: "https://api.example.test",
            supabaseUrl: "https://sb.example.test",
            supabaseAnonKey: "anon",
            stateDir,
            geminiApiKey: apiKey,
            geminiImageModel: "gemini-nano-banana-3",
        },
        session: {
            status: async () => ({ signedIn: true, profile: { userId: "u1", email: "reviewer@example.test", phone: null, role: "teacher", organizationId: "org1" } }),
        },
        api: {
            uploadPicture: async (bytes) => {
                uploads.push(bytes);
                return `${STORAGE}/public/question-images/u1/generated-${uploads.length}.png`;
            },
        },
        googleFetch: async (url, init) => {
            requests.push({ url, init, body: JSON.parse(init.body) });
            return new Response(status === 200 ? JSON.stringify({ output_image: { data: png.toString("base64") } }) : "{}", { status });
        },
    };
    const human = person(ctx);
    const server = createServer(() => ctx, null);
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "generate-test", version: "1.0.0" });
    await client.connect(clientSide);
    const request = () => client.callTool({
        name: "generate_similar_picture",
        arguments: {
            path: SOURCE,
            page: 1,
            box: { left: 0.1, top: 0.1, right: 0.9, bottom: 0.9 },
            visual_brief: "Create a realistic but clearly different plant cell micrograph for a school biology question.",
            confirmed_google_processing: confirmed,
        },
    });
    let result = await request();
    if (confirmed && apiKey) {
        // Permission to send and pay comes from the approval page, not from the argument.
        assert.match(result.content[0].text, /Nothing was sent/);
        assert.equal(requests.length, 0);
        await human.approve((name, args) => client.callTool({ name, arguments: args }));
        result = await request();
    }
    const text = result.content.filter((item) => item.type === "text").map((item) => item.text).join("\n");
    await client.close();
    rmSync(stateDir,{recursive:true,force:true});
    return { result, text, uploads, requests };
}

test("similar-picture tool previews the selected crop and generated PNG without uploading", async () => {
    const { result, text, uploads, requests } = await generate();
    assert.ok(!result.isError, text);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, "https://generativelanguage.googleapis.com/v1beta/interactions");
    assert.equal(requests[0].init.headers["x-goog-api-key"], "test-gemini-key");
    assert.equal(requests[0].body.model, "gemini-nano-banana-3");
    assert.equal(requests[0].body.input[0].type, "text");
    assert.match(requests[0].body.input[0].text, /original.*visibly different/i);
    assert.equal(requests[0].body.input[1].type, "image");
    assert.ok(requests[0].body.input[1].data.length > 100);
    assert.deepEqual(requests[0].body.response_format, { type: "image", mime_type: "image/png", image_size: "1K" });
    assert.equal(uploads.length, 0);
    assert.equal(result.content.filter((item) => item.type === "image").length, 2);
    assert.match(text, /Nothing uploaded|Nothing was uploaded|Preview only/i);
});

test("Google image processing requires explicit reviewer confirmation", async () => {
    const { result, text, uploads, requests } = await generate({ confirmed: false });
    assert.equal(result.isError, true);
    assert.match(text, /explicitly confirm.*Google/i);
    assert.equal(requests.length, 0);
    assert.equal(uploads.length, 0);
});

test("image-generation setup opens a local key form without asking for a key in chat", async () => {
    let opened = "";
    const ctx = {
        config: { env: "test", apiHost: "api.example.test", apiUrl: "https://api.example.test", supabaseUrl: "https://sb.example.test", supabaseAnonKey: "anon", stateDir: "/nonexistent" },
        startGeminiKeySetup: async () => ({ url: "http://127.0.0.1:43123/configure-gemini/test", done: new Promise(() => {}) }),
        openBrowser: (url) => { opened = url; },
    };
    const server = createServer(() => ctx, null);
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "generate-setup-test", version: "1.0.0" });
    await client.connect(clientSide);
    const result = await client.callTool({ name: "configure_image_generation", arguments: {} });
    const text = result.content.filter((item) => item.type === "text").map((item) => item.text).join("\n");
    assert.ok(!result.isError, text);
    assert.equal(opened, "http://127.0.0.1:43123/configure-gemini/test");
    assert.match(text, /key is never shown in chat/i);
});

test("a missing Gemini key or failed image response never uploads a picture", async () => {
    let result = await generate({ apiKey: "" });
    assert.equal(result.result.isError, true);
    assert.match(result.text, /GEMINI_API_KEY/);
    assert.equal(result.requests.length, 0);
    assert.equal(result.uploads.length, 0);

    result = await generate({ status: 429 });
    assert.equal(result.result.isError, true);
    assert.match(result.text, /Google image generation failed.*429/);
    assert.equal(result.uploads.length, 0);
});
