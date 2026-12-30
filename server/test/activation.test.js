// Whether an ordinary intern message starts the RigorUp work, with nothing else said. The 2026-12-29 failure: a course,
// a topic and two PDFs were answered with a web summary, because the only rule was one the model had to choose to open.
// These tests cover the code. test/host/run.js covers the real host. Runs offline: node --test server/test/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { MCP_ROUTING_INSTRUCTIONS, skillMarkdown } from "../dist/guidance.js";
import { pdfPaths, recogniseRequest } from "../dist/routing.js";
import { createServer } from "../dist/server.js";
import { notesPdf, referencePdf } from "./helpers/job.js";
import { COURSES, EXAM, FAILED_INPUT, NOTES, TREE } from "./host/fixtures.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const COURSE = "British Cambridge A Level Biology No Tier (9700)(draft)";
const WIN_EXAM = String.raw`C:\Users\Intern One\Downloads\16.1 exam questions.pdf`;
const WIN_NOTES = String.raw`D:\Notes\passage of information.pdf`;

const START = {
    "the message that failed": [FAILED_INPUT, "topic"],
    "the same message on one line": [FAILED_INPUT.replace(/\n+/g, " "), "topic"],
    "a status with a space before it": [`British Cambridge A Level Biology No Tier (9700) (draft)\nPassage of Information from Parents to Offspring\n${EXAM} : exam questions\n${NOTES} : revision note`, "topic"],
    "descriptions before the paths": [`${COURSE}\nInheritance\nexam questions: "${EXAM}"\nrevision notes: "${NOTES}"`, "topic"],
    "both PDFs on one line, unquoted, with spaces": [`${COURSE} Inheritance exam question pdf ${EXAM} revision notes ${NOTES}`, "topic"],
    "Windows paths": [`${COURSE}\nInheritance\n"${WIN_EXAM}" exam question pdf\n${WIN_NOTES} revision notes`, "topic"],
    "capitals and joined words": [`BRITISHCAMBRIDGE ALEVEL BIOLOGY NoTier (9700)(DRAFT)\npassageofinformation\n${EXAM} EXAMQUESTION PDF\n${NOTES} RevisionNotes`, "topic"],
    "small spelling mistakes": [`${COURSE}\nInheritence\n${EXAM} exam quetion pdf\n${NOTES} revison notes`, "topic"],
    "a course without its status": [`Cambridge IGCSE Biology (0610)\nPhotosynthesis\n/tmp/a.pdf exam questions\n/tmp/b.pdf revision notes`, "topic"],
    "attached PDFs with no description": [`${COURSE}\nInheritance\n/tmp/one.pdf\n/tmp/two.pdf`, null],
    "a question paper and its mark scheme": [`Cambridge IGCSE Biology (0610)(draft)\n/tmp/0610_s25_qp_42.pdf question paper\n/tmp/0610_s25_ms_42.pdf mark scheme`, "paper"],
    "a past paper for a diagnostic test": [`Edexcel IGCSE Physics (4PH1)(draft) diagnostic test /tmp/4PH1_paper.pdf past paper`, "diagnostic"],
    "an audit": [`Audit all questions in Cambridge IGCSE Biology (0610)(published), specification /tmp/spec.pdf, course structure /tmp/structure.pdf`, "qa"],
    "an open job": ["continue jb-1f9b00", "continue"],
    "an amount": [`${COURSE} Inheritance 20 questions ${EXAM} exam questions ${NOTES} revision notes`, "topic"],
    "a request that names RigorUp": [`Upload questions to RigorUp from /tmp/a.pdf`, null],
    "explanations asked for in the questions": [`${COURSE}\nCreate MCQs and explain every answer\n${EXAM} exam questions\n${NOTES} revision notes`, "topic"],
    "a board and level without a code": [`Cambridge IGCSE Biology photosynthesis /tmp/a.pdf exam questions /tmp/b.pdf revision notes`, "topic"],
    "a topic called summary statistics": [`Edexcel A Level Maths (9MA0)(draft)\nSummary statistics\n${EXAM} exam questions\n${NOTES} revision notes`, "topic"],
    "an answer key for the mark scheme": [`Cambridge IGCSE Biology (0610)(draft)\nquestion paper /tmp/qp.pdf\nanswer key /tmp/ms.pdf`, "paper"],
    "exam questions taken from past papers": [`${COURSE}\nInheritance\n${EXAM} exam questions from past papers\n${NOTES} revision notes`, "topic"],
    "a file whose name says summary": [`${COURSE}\nInheritance\n/tmp/exam.pdf exam questions\n/tmp/summary flashcards.pdf revision notes`, "topic"],
};
for (const [name, [message, workflow]] of Object.entries(START))
    test(`starts RigorUp work for ${name}`, () => {
        const found = recogniseRequest(message);
        assert.ok(found, "not recognised");
        assert.equal(found.workflow, workflow);
    });

const LEAVE = {
    "a plain question": "Explain meiosis.",
    "a summary": "Summarise this Biology PDF /tmp/biology.pdf",
    "a summary for a named course": `${COURSE}\nSummarise these notes for me\n${NOTES}`,
    "a summary asked for as a noun": `Give me a summary of ${NOTES} revision notes, Cambridge A Level Biology (9700)(draft)`,
    "flashcards": `Create flashcards for British Cambridge A Level Biology (9700) from ${NOTES}`,
    "studying": `Help me study for my Cambridge A Level Biology (9700) examination with ${NOTES} revision notes and ${EXAM} exam questions`,
    "local analysis": "Analyse these notes locally /tmp/notes.pdf",
    "an explicit no upload": `${COURSE}\n${EXAM} exam questions\n${NOTES} revision notes\nDo not upload anything.`,
    "local files only": `${COURSE} ${EXAM} exam questions ${NOTES} revision notes, local only please`,
    "another platform": `Make a Kahoot for Cambridge IGCSE Biology (0610) from /tmp/a.pdf exam questions`,
    "a question about a syllabus": "What does Cambridge A Level Biology (9700) cover?",
    "an unrelated PDF": "Read /tmp/invoice (2025).pdf and list the totals",
    "code": "Fix the failing unit test in server/test/a.test.js",
    "a draft document": "Improve this letter (draft) /tmp/letter.pdf",
    "a comparison of two papers": "Compare these two Cambridge A Level Biology (9700) papers /tmp/a.pdf /tmp/b.pdf",
    "a question about a paper": "Which topics are in this Cambridge A Level Biology (9700) past paper /tmp/a.pdf?",
    "help with one answer": `Solve question 3 of ${EXAM}, Cambridge A Level Biology (9700)(draft) exam questions`,
    "nothing": "",
};
for (const [name, message] of Object.entries(LEAVE))
    test(`leaves ${name} alone`, () => assert.equal(recogniseRequest(message), null));

test("keeps every PDF path exactly as typed", () => {
    assert.deepEqual(pdfPaths(FAILED_INPUT), [EXAM, NOTES]);
    assert.deepEqual(pdfPaths(FAILED_INPUT.replace(/\n+/g, " ")), [EXAM, NOTES]);
    assert.deepEqual(pdfPaths(`"${WIN_EXAM}" exam ${WIN_NOTES} notes`), [WIN_EXAM, WIN_NOTES]);
    assert.deepEqual(pdfPaths("/tmp/Newton's laws.pdf : notes"), ["/tmp/Newton's laws.pdf"]);
    assert.deepEqual(pdfPaths("no files"), []);
    assert.deepEqual(pdfPaths("https://example.test/a.pdf and http://example.test/b/c.pdf"), []);
    assert.deepEqual(pdfPaths(`exam questions / ${WIN_EXAM}`), [WIN_EXAM]);
    // A very long message must not hold up the chat.
    const started = performance.now();
    recogniseRequest("/a ".repeat(200_000));
    assert.ok(performance.now() - started < 1500);
});

/** Runs the command of hooks.json as Antigravity does: from the plugin folder, with the event on stdin. */
function hook(event) {
    const hooks = JSON.parse(readFileSync(join(root, "hooks.json"), "utf8"))["rigorup-routing"];
    const group = hooks.PreToolUse?.[0];
    if (event.toolCall && !new RegExp(`^(?:${group?.matcher ?? "$^"})$`).test(event.toolCall.name)) return {};
    const { command } = event.toolCall ? group.hooks[0] : hooks.PreInvocation[0];
    const [program, ...args] = command.split(" ");
    assert.equal(program, "node", "the same command must run on macOS and Windows");
    const run = spawnSync(process.execPath, args, { cwd: root, input: typeof event === "string" ? event : JSON.stringify(event), encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    return JSON.parse(run.stdout);
}
const invocation = (lastUserInput, extra = {}) => ({ hookEventName: "PreInvocation", invocationNum: 0, conversationId: "c1", rootConversationId: "c1", lastUserInput, ...extra });

test("the host is told about a RigorUp request before the model first answers", () => {
    const { injectSteps, ...rest } = hook(invocation(FAILED_INPUT));
    assert.deepEqual(rest, {});
    assert.equal(injectSteps.length, 1);
    const text = injectSteps[0].systemMessage.systemMessage;
    for (const needed of [/whoami/, /find_course/, /read_pdf/, /start_job/, /never.*web/i, /not connected/]) assert.match(text, needed);
    for (const path of [EXAM, NOTES]) assert.ok(text.includes(path), path);
    assert.ok(Buffer.byteLength(text) < 3000, `${Buffer.byteLength(text)} bytes`);
});
test("the host message gives the exact arguments, because the host lists tool names without them", async () => {
    const text = hook(invocation(FAILED_INPUT)).injectSteps[0].systemMessage.systemMessage;
    for (const path of [EXAM, NOTES]) assert.ok(text.includes(`read_pdf ${JSON.stringify({ path })}`), path);
    assert.match(text, /find_course \{"name": /);
    assert.match(text, /get_course_tree \{"course": .*"topic": /);
    assert.match(text, /workflow_guide \{"workflow": ?"topic"\}/);
    const windows = hook(invocation(`${COURSE}\nInheritance\n${WIN_EXAM} exam questions\n${WIN_NOTES} revision notes`)).injectSteps[0].systemMessage.systemMessage;
    assert.ok(windows.includes(JSON.stringify({ path: WIN_EXAM })));
    // The names in the message are the real ones.
    const tools = await (await connectTo(offline())).tools();
    for (const [tool, names] of Object.entries({ find_course: ["name"], get_course_tree: ["course", "topic"], read_pdf: ["path"], workflow_guide: ["workflow"], job_status: ["job_code"] }))
        for (const name of names) assert.ok(tools.find((t) => t.name === tool).inputSchema.properties[name], `${tool}.${name}`);
});
test("a call with a wrong argument name is told the right ones", async () => {
    const call = await connect();
    const wrong = await call("find_course", { course_name: COURSE });
    assert.equal(wrong.ok, false);
    assert.match(wrong.text, /find_course takes: name \(required\)/);
    assert.match(wrong.text, /not course_name/);
    const guide = await call("workflow_guide", { topic: "Inheritance" });
    assert.match(guide.text, /workflow \(required: "topic", "textbook", "paper", "diagnostic", "qa", "correction"\)/);
    assert.ok((await call("find_course", { name: COURSE })).ok);
});
test("a path the model tidied up is answered with the real file, never opened in its place", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rigorup-path-"));
    const real = join(dir, "Passageof InformationfromParents to Offspring.pdf");
    writeFileSync(real, readFileSync(notesPdf()));
    const call = await connect();
    const r = await call("read_pdf", { path: join(dir, "Passage of Information from Parents to Offspring.pdf"), images: false });
    assert.equal(r.ok, false);
    assert.ok(r.text.includes(real), r.text);
    const other = await call("read_pdf", { path: join(dir, "Photosynthesis.pdf"), images: false });
    assert.doesNotMatch(other.text, /Passageof/);
});
test("ordinary work that names a course is told to stay ordinary, because the rule alone did not hold", () => {
    // Seen with Opus 4.5 on 2026-12-29: flashcards2 of test/host/check.js called whoami, find_course and get_course_tree.
    const say = (message, extra) => hook(invocation(message, extra)).injectSteps?.[0].systemMessage.systemMessage;
    for (const message of [LEAVE.flashcards, LEAVE["a summary for a named course"], LEAVE.studying, LEAVE["an explicit no upload"], LEAVE["another platform"], "Create five flashcards on meiosis for my Cambridge A Level Biology (9700) exam.", "Summarise this Biology PDF /tmp/biology.pdf"]) {
        const text = say(message);
        assert.match(text ?? "", /not a RigorUp request/, message);
        assert.match(text, /no RigorUp tool/, message);
        assert.ok(text.length < 400);
    }
    // Nothing is said where no course, code or PDF could mislead the model, or where RigorUp itself is asked for.
    for (const message of ["Explain meiosis.", LEAVE.code, "Summarise my RigorUp job", "Explain why jb-1f9b00 stopped", "Which micro-modules does British Cambridge A Level Biology No Tier (9700)(draft) have?"]) assert.equal(say(message), undefined, message);
    assert.equal(say(LEAVE.flashcards, { invocationNum: 1 }), undefined);
    assert.doesNotMatch(say(FAILED_INPUT), /not a RigorUp request/);
});
test("the host message is sent once per request, never to subagents or for other chats", () => {
    assert.deepEqual(hook(invocation(FAILED_INPUT, { invocationNum: 1 })), {});
    assert.deepEqual(hook(invocation(FAILED_INPUT, { conversationId: "c2" })), {});
    assert.deepEqual(hook(invocation("Explain meiosis.")), {});
    assert.deepEqual(hook(invocation(undefined)), {});
    assert.deepEqual(hook("not json"), {});
});

const toolUse = (name, args, lastUserInput = FAILED_INPUT) => ({ hookEventName: "PreToolUse", toolCall: { id: "t1", name, args }, conversationId: "c1", rootConversationId: "c1", lastUserInput });
test("the host's own file reader and web search are turned back to read_pdf in a RigorUp request", () => {
    const read = hook(toolUse("read_file", { Path: NOTES }));
    assert.equal(read.decision, "deny");
    assert.ok(read.reason.includes(`read_pdf ${JSON.stringify({ path: NOTES })}`), read.reason);
    assert.equal(hook(toolUse("read_file", { Path: `file://${encodeURI(NOTES)}` })).decision, "deny");
    const web = hook(toolUse("search_web", { query: "passage of information from parents to offspring" }));
    assert.equal(web.decision, "deny");
    assert.ok(web.reason.includes(JSON.stringify({ path: EXAM })));
});
test("nothing else is turned back", () => {
    assert.deepEqual(hook(toolUse("read_file", { Path: "/tmp/SKILL.md" })), {});
    assert.deepEqual(hook(toolUse("read_file", {})), {});
    assert.deepEqual(hook(toolUse("run_command", { CommandLine: "ls" })), {});
    assert.deepEqual(hook(toolUse("read_file", { Path: NOTES }, `Summarise this Biology PDF ${NOTES}`)), {});
    assert.deepEqual(hook(toolUse("search_web", { query: "meiosis" }, "Explain meiosis.")), {});
    // The reviewer asked for it.
    assert.deepEqual(hook(toolUse("search_web", { query: "x" }, `${FAILED_INPUT}\nSearch the web for recent examples too.`)), {});
});

test("the routing rule is always loaded, small, and separate from the detailed guidance", () => {
    const rule = readFileSync(join(root, "rules", "rigorup.md"), "utf8");
    assert.match(rule, /^---\ntrigger: always_on\ndescription: .+\n---\n/);
    assert.ok(Buffer.byteLength(rule) < 4000, `${Buffer.byteLength(rule)} bytes`);
    assert.match(rule, /do(es)? not (have to|need to) (say|name|mention) RigorUp/i);
    for (const needed of [/exam question/i, /revision notes/i, /mark scheme/i, /whoami/, /read_pdf/, /web search/i, /flashcards/i, /not connected/i]) assert.match(rule, needed);
    // Seen with Opus 4.5: with the exceptions at the end, flashcards for a named course went to RigorUp.
    assert.ok(rule.indexOf("not a RigorUp request") > 0 && rule.indexOf("not a RigorUp request") < rule.indexOf("is a RigorUp request when"));
    // An unknown trigger makes the host drop the file without a word.
    for (const file of readdirSync(join(root, "rules")))
        assert.match(readFileSync(join(root, "rules", file), "utf8"), /^---\ntrigger: (always_on|model_decision)\n/, file);
});
test("no guidance waits for the reviewer to mention RigorUp", () => {
    for (const text of [MCP_ROUTING_INSTRUCTIONS, skillMarkdown(), readFileSync(join(root, "rules", "rigorup.md"), "utf8")])
        assert.doesNotMatch(text, /when RigorUp is established|when the user establishes RigorUp/i);
});

test("a topic job is continued in a new chat, not started twice", async () => {
    const { findJob, saveJob, topicJobsFor } = await import("../dist/questions/jobs.js");
    const stateDir = mkdtempSync(join(tmpdir(), "rigorup-repeat-"));
    const exam = referencePdf(3), notes = notesPdf();
    let trees = [{ id: "q1" }];
    const ctx = {
        config: { env: "test", apiHost: "api.example.test", stateDir },
        session: { status: async () => ({ signedIn: true, profile: { userId: "u1", role: "teacher", organizationId: "org1" } }) },
        api: { getCourseTree: async () => ({ ...TREE }), getCourseById: async () => COURSES[0], getTrees: async () => trees },
    };
    const call = await connectTo(ctx);
    for (const path of [exam, notes]) assert.ok((await call("read_pdf", { path, images: false })).ok);
    const args = { course: COURSES[0].id, exam_questions_pdf: exam, revision_notes_pdf: notes };
    const first = await call("start_job", args);
    assert.ok(first.ok, first.text);
    const code = /job_code "(jb-[0-9a-f]{6})"/.exec(first.text)[1];
    // Nothing saved yet: starting again loses nothing.
    assert.equal((await topicJobsFor(stateDir, { courseId: COURSES[0].id, examPdf: exam })).length, 0);
    const job = await findJob(stateDir, code);
    job.saved.q1 = { id: "q1", difficulty: "easy" };
    await saveJob(stateDir, job);
    const again = await call("start_job", args);
    assert.equal(again.ok, false);
    assert.match(again.text, new RegExp(`already have job ${code}`));
    assert.ok((await call("start_job", { ...args, again_reason: "50 more, please" })).ok);
    trees = []; // Its drafts were deleted in RigorUp.
    assert.ok((await call("start_job", args)).ok);
});

const offline = () => ({ config: { env: "test", apiHost: "api.example.test", stateDir: tmpdir() }, session: {}, api: {} });
async function connect(courses = COURSES) {
    const words = (s) => String(s).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const ctx = {
        config: { env: "test", apiHost: "api.example.test", stateDir: mkdtempSync(join(tmpdir(), "rigorup-activation-")) },
        session: { status: async () => ({ signedIn: true, profile: { userId: "u1", role: "teacher", organizationId: "org1" } }) },
        api: {
            findCourses: async (_o, name) => courses.filter((c) => words(name).every((w) => c.title.toLowerCase().includes(w))),
            getCourseById: async (_o, id) => courses.find((c) => c.id === id) ?? null,
            getCourseTree: async (id) => ({ ...TREE, course_id: id }),
        },
    };
    return connectTo(ctx);
}
async function connectTo(ctx) {
    const server = createServer(() => ctx, null);
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const client = new Client({ name: "activation-test", version: "1.0.0" });
    await client.connect(b);
    const call = async (name, args) => {
        const r = await client.callTool({ name, arguments: args });
        return { ok: !r.isError, text: r.content.map((c) => c.text).join("\n") };
    };
    call.tools = async () => (await client.listTools()).tools;
    return call;
}
test("a topic typed without its spaces is found in the course tree", async () => {
    const call = await connect();
    for (const topic of ["Passageof InformationfromParents to Offspring", "passage of information from parents to offspring", "16.1 Passage of Information, from Parents to Offspring", "PASSAGE-OF-INFORMATION FROM PARENTS TO OFFSPRING"]) {
        const r = await call("get_course_tree", { course: COURSES[0].id, topic });
        assert.ok(r.ok, r.text);
        assert.match(r.text, /Topic match: Sub-module "16\.1 Passage of information from parents to offspring" \[s161\], in module "16 Inheritance" \[m16\]/, topic);
    }
});
test("a misspelt topic is offered as the closest one, and an unknown topic is never guessed", async () => {
    const call = await connect();
    const close = await call("get_course_tree", { course: COURSES[0].id, topic: "Pasage of informaton from parents to offsprings" });
    assert.match(close.text, /Closest topic: Sub-module "16\.1 Passage/);
    const none = await call("get_course_tree", { course: COURSES[0].id, topic: "Thermodynamics" });
    assert.match(none.text, /No topic of this course matches "Thermodynamics"/);
    assert.match((await call("get_course_tree", { course: COURSES[0].id, topic: "Inheritance" })).text, /Topic match: Module "16 Inheritance" \[m16\]/);
    assert.doesNotMatch((await call("get_course_tree", { course: COURSES[0].id })).text, /topic/i);
});
test("a topic that is in the course twice is listed, not chosen", async () => {
    const tree = structuredClone(TREE);
    tree.modules[2].sub_modules.push({ id: "s172", title: "Passage of information from parents to offspring", micro_modules: [] });
    const { matchTopic } = await import("../dist/questions/topics.js");
    const found = matchTopic(tree, "Passageof Informationfrom Parents to Offspring");
    assert.equal(found.kind, "several");
    assert.equal(found.matches.length, 2);
});
test("a course name is found whatever its spacing, and never chosen between equals", async () => {
    const call = await connect();
    for (const name of ["British Cambridge A Level Biology No Tier (9700)(draft)", "British CambridgeA LevelBiology NoTier (9700) (Draft)", "british cambridge a-level biology no tier 9700 (draft)"]) {
        const r = await call("find_course", { name });
        assert.match(r.text, /Exact match/, name);
        assert.match(r.text, new RegExp(COURSES[0].id));
    }
    const both = await call("find_course", { name: "British CambridgeA LevelBiology NoTier (9700)" });
    assert.doesNotMatch(both.text, /Exact match/);
    assert.match(both.text, /2 courses/);
    const archived = await call("find_course", { name: "British CambridgeA LevelBiology NoTier (archived)" });
    assert.doesNotMatch(archived.text, /Exact match/);
});
test("a course search that was cut off, or names in another script, never settle on one course", async () => {
    const { matchingCourses, searchCourses } = await import("../dist/questions/course-selection.js");
    const many = Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, title: i ? `Cambridge Biology ${i} (9700)` : "Cambridge Biology (9700)", status: "draft" }));
    const api = { findCourses: async (_org, query) => (query === "9700" ? many : []) };
    assert.equal((await searchCourses(api, "org1", { query: "CambridgeBiology (9700)" })).length, 20);
    const rows = [{ id: "a", title: "\u0623\u062d\u064a\u0627\u0621 (0610)" }, { id: "b", title: "\u0641\u064a\u0632\u064a\u0627\u0621 (0610)" }];
    assert.deepEqual(matchingCourses(rows, { query: rows[0].title }).map((r) => r.id), ["a"]);
});
