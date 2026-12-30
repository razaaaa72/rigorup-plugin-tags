// The 0.16.0 acceptance run: 50 multiple-choice questions, 14 with pictures (6 graphs, 4 diagrams, 2 photographs,
// 2 micrographs), 3 tables. First the failure of September (drawings in place of the photographs), then the way out.
// Everything outside this computer is faked: no picture provider, no Rigorup.
import assert from "node:assert/strict";
import { test } from "node:test";
import { candidate, compare, COURSE, draw, linkOf, mcq, open, photo, recordAll, review, save, sourceWith, startJob, world } from "./helpers/figures.js";

const CATEGORIES = [...Array(6).fill("GRAPH"), ...Array(4).fill("SIMPLE_SCIENTIFIC_DIAGRAM"), "PHOTO", "PHOTO", "PHOTOMICROGRAPH", "ELECTRON_MICROGRAPH"];
const level = (n) => (n <= 14 ? "easy" : n <= 30 ? "medium" : "hard");
const table = (n) => `\n\n| Time (s) | Speed ($\\text{m s}^{-1}$) |\n| --- | --- |\n| 1 | ${n} |\n| 2 | ${n * 2} |`;

test("50 questions, 14 pictures: drawings for the photographs fail, compatible approved pictures pass", async () => {
    const w = world(), { call } = await open(w.ctx), source = sourceWith(CATEGORIES, 50);
    const { code } = await startJob(call, source, { count: 50, easy: 14, medium: 16, hard: 20, images: 14, tables: 3 });
    const { ids, recorded } = await recordAll(call, code, CATEGORIES);
    assert.equal(recorded.data.inventory_status, "COMPLETE", recorded.text);
    assert.equal(recorded.data.needed, 14);
    const counted = await call("record_exam_image_count", { job_code: code, note: "Looked at every page.", pages: Array.from({ length: source.pages }, (_, i) => ({ page: i + 1, questions: i < 14 ? [i + 1] : [] })) });
    assert.ok(counted.ok, counted.text);
    const q = (n, extra = {}) => { const base = mcq(n, { difficulty: level(n), reference: source.ref(n), ...extra }); return n >= 20 && n <= 22 ? { ...base, content: base.content + table(n) } : base; };

    // ── The failure: fifteen drawings, no photograph or micrograph.
    const drawn = {};
    for (let n = 1; n <= 10; n++) { const r = await draw(call, code, n, [ids[n - 1]]); assert.ok(r.ok, r.text); drawn[n] = linkOf(r); }
    for (let n = 11; n <= 15; n++) {
        if (n <= 14) assert.equal((await draw(call, code, n, [ids[n - 1]])).data.code, "IMAGE_TYPE_MISMATCH");
        drawn[n] = linkOf(await draw(call, code, n, null));
    }
    assert.equal(w.uploads.length, 15);
    const failed = await save(call, code, Array.from({ length: 50 }, (_, i) => q(i + 1, drawn[i + 1] ? { image_url: drawn[i + 1] } : {})));
    assert.equal(failed.ok, false);
    assert.deepEqual(failed.data.problems.map((p) => p.sourceType), ["PHOTO", "PHOTO", "PHOTOMICROGRAPH", "ELECTRON_MICROGRAPH"]);
    assert.equal(w.stored.size, 0);
    // The photographs' questions swapped for text ones, with four extra graphs to keep the number: refused too.
    const swapped = await save(call, code, Array.from({ length: 50 }, (_, i) => { const n = i + 1; return n <= 10 ? q(n, { image_url: drawn[n] }) : n >= 40 && n <= 43 ? q(n, { image_url: drawn[n - 29] }) : q(n); }));
    assert.equal(swapped.data.code, "SOURCE_FIGURES_WOULD_BE_DROPPED", swapped.text);

    // ── What can be saved is saved; the photographs wait and nothing is called complete.
    const first = await save(call, code, Array.from({ length: 50 }, (_, i) => i + 1).filter((n) => n <= 10 || n > 14).map((n) => q(n, n <= 10 ? { image_url: drawn[n] } : {})));
    assert.ok(first.ok, first.text);
    const sets = [await review(call, first)];
    for (let n = 1; n <= 10; n++) assert.ok((await compare(call, code, `q${n}`)).ok);
    const waiting = await call("quality_report", { job_code: code });
    assert.equal(waiting.data.quality_status, "PENDING_IMAGE_GENERATION");
    assert.deepEqual(waiting.data.image_coverage.map((c) => [c.category, c.required, c.approved, c.pending]), [["ELECTRON_MICROGRAPH", 1, 0, 1], ["GRAPH", 6, 6, 0], ["PHOTO", 2, 0, 2], ["PHOTOMICROGRAPH", 1, 0, 1], ["SIMPLE_SCIENTIFIC_DIAGRAM", 4, 4, 0]]);
    assert.equal((await call("create_tests", { course: COURSE, set_codes: sets })).ok, false);

    // ── The way out: realistic candidates, an expert's approval (simulated), upload of exactly those bytes.
    const rows = [];
    for (let n = 11; n <= 14; n++) {
        const own = { ...q(n), content: `The picture is computer-generated. ${q(n).content}` }, c = await candidate(call, source, code, n, photo(1000 + n, { grey: n > 12 }), { question: own });
        assert.ok(c.url, c.text);
        rows.push({ ...own, image_url: c.url });
    }
    const second = await save(call, code, rows);
    assert.ok(second.ok, second.text);
    sets.push(await review(call, second));
    assert.equal((await call("create_tests", { course: COURSE, set_codes: sets })).data.code, "IMAGE_COVERAGE_INCOMPLETE", "saved is not compared");
    for (let n = 11; n <= 14; n++) assert.ok((await compare(call, code, `q${n}`)).ok);
    const flags = (await call("job_status", { job_code: code })).data.questions_flagged_as_alike;
    for (const f of flags) await call("resolve_quality_flag", { job_code: code, key: f.split(" ")[0], decision: "distinct", note: "Read both: they test different things." });
    const made = await call("create_tests", { course: COURSE, set_codes: sets });
    assert.ok(made.ok, made.text);
    assert.deepEqual(w.inserts.map((t) => [t.description.split(" - ")[0], t.test_data.questionOrder.length, t.status]), [["Easy", 10, "draft"], ["Medium", 10, "draft"], ["Hard", 10, "draft"], ["Mixed", 20, "draft"]]);
    const report = await call("quality_report", { job_code: code, model: "offline test" });
    assert.equal(report.data.quality_status, "COMPLETED", report.text);
    assert.equal(report.data.saved_questions, 50);
    assert.equal(report.data.verified_references, 50);
    assert.ok(report.data.image_coverage.every((c) => c.pending === 0));
    assert.match(report.text, /official specification: NO/);
    assert.equal([...w.stored.values()].filter((t) => t.tags_jsonb.includes("tablebasedquestion")).length, 3);
    assert.equal([...w.stored.values()].filter((t) => t.tags_jsonb.includes("imagebasedquestion")).length, 14);
    if (process.env.SHOW_REPORT) console.log(report.text);
});
