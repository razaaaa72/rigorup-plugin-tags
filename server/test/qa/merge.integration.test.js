import assert from "node:assert/strict";
import { test } from "node:test";
import { connect, fakeContext, fakeRigorup, startAudit } from "./fake.js";

const COURSE = "11111111-1111-4111-8111-111111111111";
const TREE = {
    course_id: COURSE,
    course_name: "Cambridge IGCSE Biology (0610)",
    modules: [{ id: "m1", title: "Organisms", sub_modules: [{ id: "s1", title: "Cells", micro_modules: [] }] }],
};

 test("one MCP server exposes the QA workflow and keeps the question-plugin tools", async () => {
    const { api } = fakeRigorup({ tree: TREE });
    const { client } = await connect(fakeContext(api));
    const names = (await client.listTools()).tools.map((tool) => tool.name);

    for (const name of ["start_audit", "audit_status", "audit_questions", "submit_answers", "submit_checks", "write_report"])
        assert.ok(names.includes(name), `missing QA tool ${name}`);
    for (const name of ["save_questions", "create_tests", "create_diagnostic_test", "fix_question"])
        assert.ok(names.includes(name), `missing question-plugin tool ${name}`);
    for (const shared of ["sign_in", "sign_out", "whoami", "find_course", "get_course_tree", "read_pdf"])
        assert.equal(names.filter((name) => name === shared).length, 1, `${shared} must only be registered once`);

    const prompt = await client.getPrompt({ name: "qa_course", arguments: { course: COURSE } });
    const text = prompt.messages.map((message) => message.content.text).join("\n");
    assert.match(text, /blind answers/i);
    assert.match(text, /saved explanation/i);
    assert.match(text, /read-only/i);
});

test("QA tools that persist local audit state or reports do not claim to be side-effect free", async () => {
    const { api } = fakeRigorup({ tree: TREE });
    const { client } = await connect(fakeContext(api));
    const tools = new Map((await client.listTools()).tools.map((tool) => [tool.name, tool]));

    for (const name of ["start_audit", "audit_questions", "submit_answers", "submit_checks", "write_report"])
        assert.equal(tools.get(name)?.annotations?.readOnlyHint, false, `${name} persists local audit progress or a workbook`);
    assert.equal(tools.get("audit_status")?.annotations?.readOnlyHint, true);
});

test("QA course-name lookup uses the signed-in organisation id", async () => {
    const { api, db } = fakeRigorup({ tree: TREE });
    const { call } = await connect(fakeContext(api));
    const started = await startAudit(call, { course: TREE.course_name });
    assert.ok(!started.isError, started.text);
    assert.deepEqual(db.courseSearches, ["org1"]);
});
