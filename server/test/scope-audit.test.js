// Gaps found when 0.16.0 was checked against every requirement of the original request, by behaviour and not by name.
import assert from "node:assert/strict";
import { test } from "node:test";
import { comparisonsFor, fingerprint, mathsProblems, reasoningFlags, similarQuestions } from "../dist/questions/quality.js";
import { tableProblems } from "../dist/questions/tables.js";
import { generatedTags } from "../dist/questions/tags.js";
import { visualTags } from "../dist/questions/papers.js";
import { explained } from "./helpers/explained.js";
import { mcq, open, review, save, sourceWith, startJob, world } from "./helpers/figures.js";

test("a table gets its tags however it is written; a matrix, a sum and a modulus do not", () => {
    const tables = ["Read it.\n\na | b\n--- | ---\n1 | 2", "$\\begin{array}{|c|c|}\\hline a & b\\\\ \\hline 1 & 2\\\\ \\hline\\end{array}$"];
    for (const content of tables) {
        assert.ok(generatedTags({ content }, "X").includes("tablebasedquestion"), content);
        assert.deepEqual(visualTags({ content: "s", parts: [{ content: "p", parts: [{ content }] }] }), ["table", "tablebasedquestion"]);
        assert.deepEqual(tableProblems(content, "q"), []);
    }
    for (const content of ["$\\begin{array}{cc}1 & 2\\\\ 3 & 4\\end{array}$", "$\\begin{array}{r}12\\\\ +3\\\\ \\hline 15\\end{array}$", "$\\left[\\begin{array}{cc|c}1&2&3\\end{array}\\right]$", "If |a| = 5\n---\nand |b| = 3", "A heading\n---\ntext"])
        assert.ok(!generatedTags({ content }, "X").includes("table"), content);
    assert.match(tableProblems("<table><tr><td>1</td></tr></table>", "q").join(), /written in HTML/);
    assert.match(tableProblems("a | b\n--- | ---\n1 | 2 | 3", "q").join(), /has 3 cells/);
});

test("fractions and percentages have one form; years, phrases and units in words are left alone", () => {
    for (const bad of ["½ of the mass", "1/2 of it", "$1/2$", "25%", "a 25\\% rise", "$25%$", "3/4 of them", "2025/40"]) assert.ok(mathsProblems(bad, "q").length, bad);
    for (const good of ["$\\frac{1}{2}$ of the mass", "$25\\%$", "in 2025/26", "from 2025/2026", "1999/00 was", "open 24/7", "$5\\ \\text{km/h}$", "25 per cent", "and/or"]) assert.deepEqual(mathsProblems(good, "q"), [], good);
});

test("steps that say nothing, say the same twice or skip a hard question's stages are named", () => {
    const options = ["Friction", "Weight", "Lift", "Drag"], base = { question_type: "multiple_choice", answer_options: options.map((text) => ({ text })), correct_answers: [0], difficulty: "easy" };
    const good = explained(options), steps = /Step 1:[\s\S]*?(?=\n\nTherefore)/;
    assert.deepEqual(reasoningFlags({ ...base, explanation: good }, "q"), []);
    assert.match(reasoningFlags({ ...base, explanation: good.replace(steps, "Step 1: The surfaces rub, so a force opposes the motion.\n\nStep 2: The surfaces rub, so a force opposes the motion.") }, "q").join(), /two steps say the same/);
    assert.match(reasoningFlags({ ...base, explanation: good.replace(steps, "Step 1: Think.\n\nStep 2: Choose it.") }, "q").join(), /no step explains/);
    assert.match(reasoningFlags({ ...base, difficulty: "hard", explanation: good.replace(steps, "Step 1: The surfaces rub, so a force opposes the motion.") }, "q").join(), /single step/);
});

test("alike questions are found by stem, by options in any order, and otherwise put before a reader", () => {
    const row = (content, options, k, point = "2.1 Friction") => ({ content, answer_options: options.map((text) => ({ text })), correct_answers: [k], syllabus_point: point });
    const a = row("What force acts on a book resting on a table when a person pushes it sideways gently?", ["Friction", "Weight", "Upthrust", "Lift"], 0);
    const key = (_, i) => `q${i + 1}`, alike = (b) => similarQuestions([a, b], key).length;
    assert.equal(alike({ ...a, answer_options: ["Drag", "Weight", "Upthrust", "Lift"].map((text) => ({ text })) }), 1, "one option changed");
    const told = row("A novel lies on a desk. Someone nudges it along. What opposes the motion?", ["Lift", "Upthrust", "Friction", "Weight"], 2);
    assert.equal(alike(told), 1, "the same options, moved");
    const table = "\n\n| Surface | Force needed for the block to start moving slowly |\n| --- | --- |\n| ice | 2 |";
    assert.equal(similarQuestions([row(`Which surface is roughest?${table}`, ["a", "b"], 0), row(`Find the mean pull.${table}`, ["c", "d"], 0)], key).length, 0, "a shared table is not a repeat");
    const reworded = row("A novel lies on a desk. Someone nudges it along. What opposes the motion?", ["Friction", "Tension", "Thrust", "Charge"], 0);
    assert.equal(alike(reworded), 0, "code cannot tell");
    const saved = { q1: { fp: fingerprint(a, "q1") }, q2: { fp: fingerprint(reworded, "q2") } };
    assert.deepEqual(comparisonsFor(saved, "q2").map((c) => c.key), ["q1"]);
    assert.deepEqual(comparisonsFor(saved, "q1"), []);
});

test("the second review stage compares questions for meaning: a repeat holds the job back until it is settled", async () => {
    const w = world(), { call } = await open(w.ctx), source = sourceWith([], 4);
    const { code } = await startJob(call, source, { count: 4, easy: 4, medium: 0, hard: 0, images: 0 });
    const q = (n) => mcq(n, { reference: source.ref(n), syllabus_point: n < 3 ? "2.1 Forces" : `2.${n} Forces` });
    const saved = await save(call, code, [1, 2, 3, 4].map(q));
    assert.ok(saved.ok, saved.text);
    let review_code;
    await review(call, saved, { checks: (c) => (review_code = c) });
    const sheet = await call("review_questions", { review_code, from: 1 });
    assert.match(sheet.text, /Earlier questions of this job to compare it with:\n- q1: /);
    const send = (second) => call("check_explanations", { review_code, checks: [1, 2, 3, 4].map((number) => ({ number, explanation: "consistent", reference: "similar", ...(number === 2 ? second : { same_as: [] }) })) });
    assert.match((await send({})).text, /Review 2: compare it with q1/);
    assert.match((await send({ same_as: ["q9"] })).text, /names q9/);
    const told = await send({ same_as: ["q1"] });
    assert.ok(told.ok, told.text);
    assert.match(told.text, /q2 tests the same thing as q1/);
    const before = await call("quality_report", { job_code: code });
    assert.notEqual(before.data.quality_status, "COMPLETED");
    assert.match(before.text, /q2: may repeat q1/);
    assert.ok((await call("resolve_quality_flag", { job_code: code, key: "q2", decision: "distinct", note: "One asks for the cause, the other for the size of the force." })).ok);
    const after = await call("quality_report", { job_code: code });
    assert.doesNotMatch(after.text, /q2: may repeat/);
    assert.equal(after.data.pairs_compared_for_meaning, 6, "every pair of the four");
    assert.match(after.text, /official specification: NO: the server was given no official specification/);
    assert.equal(after.data.official_specification_verified, false);
});

test("readiness names the host and claims nothing about its model", async () => {
    const { call } = await open(world().ctx), { data } = await call("rigorup_readiness", {});
    assert.equal(data.host.name, "figure-test");
    assert.equal(data.vision, "unknown");
    assert.match(data.host_picture_generation, /^unknown/);
});
