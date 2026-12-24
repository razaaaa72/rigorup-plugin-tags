import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiClient } from "../dist/api/client.js";

const COURSE = "11111111-1111-4111-8111-111111111111";

function clientFor(respond) {
    const calls = [];
    const client = new ApiClient({
        config: {
            apiUrl: "https://api.example.test",
            supabaseUrl: "https://sb.example.test",
            supabaseAnonKey: "test-anon",
        },
        session: { getAccessToken: async () => "test-token" },
        fetch: async (url, init) => {
            calls.push({ url: String(url), init });
            const body = await respond(String(url), init);
            return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
        },
    });
    return { client, calls };
}

test("QA question listing, parts, passages and row refreshes use read-only GET requests", async () => {
    const { client, calls } = clientFor(async (url) => {
        const parsed = new URL(url);
        if (Number(parsed.searchParams.get("offset")) > 0)
            return [];
        if (parsed.pathname.endsWith("/questions") && parsed.searchParams.get("parent_id") === "is.null")
            return [{ id: "q1", course_id: COURSE, status: "published" }];
        if (parsed.pathname.endsWith("/questions") && parsed.searchParams.get("parent_id") === "not.is.null")
            return [{ root_id: "q1" }];
        if (parsed.pathname.endsWith("/paragraph_questions"))
            return [{ id: "passage1", content: "Shared passage." }];
        if (parsed.pathname.endsWith("/questions") && parsed.searchParams.has("id"))
            return [{ id: "q1", course_id: COURSE, content: "Question text." }];
        throw new Error(`Unexpected URL ${url}`);
    });

    const rows = await client.listCourseQuestions(COURSE, "sub1");
    assert.equal(rows[0].id, "q1");
    const roots = await client.listPartRoots(COURSE);
    assert.deepEqual([...roots], ["q1"]);
    const passages = await client.getPassages(["passage1"]);
    assert.equal(passages.get("passage1"), "Shared passage.");
    const row = await client.getQuestionRow("q1");
    assert.equal(row.content, "Question text.");

    assert.equal(calls.length, 6);
    for (const { init } of calls) {
        assert.equal(init.method, "GET");
        assert.equal(init.body, undefined);
    }
    const listQuery = new URL(calls[0].url).searchParams;
    assert.equal(listQuery.get("course_id"), `eq.${COURSE}`);
    assert.equal(listQuery.get("parent_id"), "is.null");
    assert.equal(listQuery.get("sub_module_id"), "eq.sub1");
});

test("a course is read to its last question when the database caps a page below the size asked for", async () => {
    const all = Array.from({ length: 1230 }, (_, i) => ({ id: `q${i}`, root_id: `r${i}` }));
    const { client } = clientFor(async (url) => {
        const offset = Number(new URL(url).searchParams.get("offset"));
        return all.slice(offset, offset + 500);
    });
    assert.equal((await client.listCourseQuestions(COURSE)).length, 1230);
    assert.equal((await client.listPartRoots(COURSE)).size, 1230);
});
