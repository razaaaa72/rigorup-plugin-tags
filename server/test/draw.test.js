import { seedPictureReceipts } from './helpers/picture-receipts.js';
// draw_picture: pictures for new questions, drawn on this computer and checked in code before upload.
// Runs offline: the Rigorup API is faked. Run from the repository root: node --test server/test/
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadImage } from "@napi-rs/canvas";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../dist/server.js";

const STORAGE = "https://sb.example.test/storage/v1/object";

function fakeContext() {
    const uploads = [];
    const ctx = {
        config: { env: "test", apiHost: "api.example.test", apiUrl: "https://api.example.test", supabaseUrl: "https://sb.example.test", supabaseAnonKey: "anon", stateDir: mkdtempSync(join(tmpdir(), "rigorup-draw-")) },
        session: {
            status: async () => ({ signedIn: true, profile: { userId: "u1", email: "reviewer@example.test", phone: null, role: "teacher", organizationId: "org1" } }),
        },
        api: {
            uploadPicture: async (png) => {
                uploads.push(png);
                return `${STORAGE}/public/question-images/u1/drawn-${uploads.length}.png`;
            },
        },
    };
    return { ctx, uploads };
}

async function draw(args) {
    const { ctx, uploads } = fakeContext();
    await seedPictureReceipts(ctx);
    const server = createServer(() => ctx, null);
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "draw-test", version: "1.0.0" });
    await client.connect(clientSide);
    const result = await client.callTool({ name: "draw_picture", arguments: args });
    const text = result.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
    const images = result.content.filter((c) => c.type === "image");
    return { result, text, images, uploads };
}

/** An enzyme-activity curve that peaks at `peak` °C. */
const curve = (peak) => ({
    kind: "line_graph",
    title: "Enzyme activity",
    x_axis: { label: "Temperature / °C", min: 0, max: 60, step: 10 },
    y_axis: { label: "Rate / a.u.", min: 0, max: 100, step: 20 },
    lines: [{ points: [{ x: 0, y: 5 }, { x: peak, y: 90 }, { x: 60, y: 10 }] }],
});

const PUNNETT = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">
<rect x="60" y="60" width="200" height="200" fill="none" stroke="black" stroke-width="3"/>
<line x1="160" y1="60" x2="160" y2="260" stroke="black" stroke-width="3"/>
<line x1="60" y1="160" x2="260" y2="160" stroke="black" stroke-width="3"/>
<text x="110" y="120" font-size="28" text-anchor="middle">Tt</text>
<text x="210" y="120" font-size="28" text-anchor="middle">Tt</text>
<text x="110" y="220" font-size="28" text-anchor="middle">tt</text>
<text x="210" y="220" font-size="28" text-anchor="middle">tt</text>
</svg>`;

test("four graphs become one picture labelled Image 1 to Image 4, uploaded once, with a preview to check", async () => {
    const { result, text, images, uploads } = await draw({ layout: "four", panels: [curve(20), curve(30), curve(40), curve(50)] });
    assert.ok(!result.isError, text);
    assert.equal(uploads.length, 1);
    assert.match(text, /Link: https:\/\/sb\.example\.test\/storage\/v1\/object\/public\/question-images\/u1\/drawn-1\.png/);
    assert.match(text, /Image 1 to Image 4/);
    assert.match(text, /"Image 1", "Image 2", "Image 3", "Image 4"/);
    assert.equal(images.length, 1, "the AI gets a preview to check");
    const png = await loadImage(uploads[0]);
    assert.ok(png.width >= 1000, `picture is ${png.width} px wide`);
});

test("a single bar chart or diagram can be drawn", async () => {
    const bars = {
        kind: "bar_chart",
        title: "Gases in polluted air",
        x_label: "Gas",
        y_axis: { label: "Concentration / ppm", min: 0, max: 50, step: 10 },
        bars: [{ label: "SO2", value: 40 }, { label: "NO2", value: 25 }, { label: "CO", value: 12 }],
    };
    for (const panel of [bars, { kind: "diagram", svg: PUNNETT }]) {
        const { result, text, uploads } = await draw({ layout: "single", panels: [panel] });
        assert.ok(!result.isError, text);
        assert.equal(uploads.length, 1);
    }
});

test("upload false only shows the preview", async () => {
    const { result, text, images, uploads } = await draw({ layout: "single", panels: [curve(30)], upload: false });
    assert.ok(!result.isError, text);
    assert.equal(uploads.length, 0);
    assert.equal(images.length, 1);
    assert.match(text, /Nothing uploaded/);
});

test("the four-picture layout needs exactly four pictures, the single layout one", async () => {
    let out = await draw({ layout: "four", panels: [curve(20), curve(30), curve(40)] });
    assert.ok(out.result.isError);
    assert.match(out.text, /exactly 4/);
    out = await draw({ layout: "single", panels: [curve(20), curve(30)] });
    assert.ok(out.result.isError);
    assert.match(out.text, /exactly 1/);
    assert.equal(out.uploads.length, 0);
});

test("two pictures that look the same are refused, so no question has two right answers", async () => {
    const { result, text, uploads } = await draw({ layout: "four", panels: [curve(20), curve(30), curve(40), curve(30)] });
    assert.ok(result.isError);
    assert.match(text, /Image 2 and Image 4/);
    assert.equal(uploads.length, 0);
});

test("a value outside its axes is refused", async () => {
    const wrong = curve(30);
    wrong.lines[0].points[1] = { x: 30, y: 120 };
    const { result, text, uploads } = await draw({ layout: "single", panels: [wrong] });
    assert.ok(result.isError);
    assert.match(text, /outside/);
    assert.equal(uploads.length, 0);
});

test("unsafe, blank or unreadable diagrams are refused", async () => {
    const cases = [
        [PUNNETT.replace("</svg>", "<script>alert(1)</script></svg>"), /script/],
        [PUNNETT.replace("</svg>", '<image href="https://example.test/cell.png" x="0" y="0" width="10" height="10"/></svg>'), /image/],
        [PUNNETT.replace(' viewBox="0 0 300 300"', ""), /viewBox/],
        [PUNNETT.replaceAll('font-size="28"', 'font-size="4"'), /too small/],
        ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><rect x="0" y="0" width="300" height="300" fill="white"/></svg>', /blank/],
    ];
    for (const [svg, problem] of cases) {
        const { result, text, uploads } = await draw({ layout: "single", panels: [{ kind: "diagram", svg }] });
        assert.ok(result.isError, `should refuse: ${problem}`);
        assert.match(text, problem);
        assert.equal(uploads.length, 0);
    }
});

test("fix_question can swap in a drawn picture, but not a link from outside Rigorup's storage", async () => {
    const { ctx } = fakeContext();
    const sent = [];
    ctx.api.updateTree = async (body) => {
        sent.push(body);
        return { ok: true, warnings: [] };
    };
    // fix_question opens the question first, to check what the fix changes.
    ctx.api.getQuestion = async (qid) => ({ id: qid, type: "multiple_choice", title: "Enzymes", content: "Which graph ...?", images: [], updated_at: "2026-12-13T10:00:00Z" });
    await seedPictureReceipts(ctx);
    const server = createServer(() => ctx, null);
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "fix-test", version: "1.0.0" });
    await client.connect(clientSide);
    const id = "bbbbbbbb-bbbb-4bbb-8bbb-000000000001";
    const fix = (url) => client.callTool({
        name: "fix_question",
        arguments: { question: id, if_updated_at: "2026-12-13T10:00:00Z", tree: { id, type: "multiple_choice", title: "Enzymes", content: "Which graph ...?", images: [{ url }] } },
    });
    const text = (r) => r.content.map((c) => c.text).join("\n");

    const outside = await fix("https://example.com/graph.png");
    assert.equal(outside.isError, true);
    assert.match(text(outside), /crop_pdf_picture, draw_picture or upload_picture_candidate/);
    assert.equal(sent.length, 0);

    const drawn = await fix(`${STORAGE}/public/question-images/u1/drawn-9.png`);
    assert.ok(!drawn.isError, text(drawn));
    assert.equal(sent.length, 1);
    assert.equal(sent[0].tree.images[0].url, `${STORAGE}/public/question-images/u1/drawn-9.png`);
});
