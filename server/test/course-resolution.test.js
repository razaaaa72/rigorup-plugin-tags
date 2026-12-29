import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveCourse, courseLine } from "../dist/server.js";

const courses = [
  { id: "66566252-6489-470e-9c7b-274b379c7d6a", title: "Biology 9700", board: "Cambridge", qualification: "A Level", tier: "No Tier", status: "archived" },
  { id: "f654cc29-4136-4971-b3e0-0b660fac6fa6", title: "Biology 9700", board: "Cambridge", qualification: "A Level", tier: "No Tier", status: "archived" }
];
const context = rows => ({
  session: { status: async () => ({ signedIn: true, profile: { organizationId: "org" } }) },
  api: { findCourses: async () => rows }
});

test("duplicate archived titles require an explicit course ID", async () => {
  await assert.rejects(resolveCourse(context(courses), "Biology 9700"), error =>
    courses.every(c => error.message.includes(c.id)) && /clarif|which|confirm/i.test(error.message));
  assert.equal(await resolveCourse(context(courses), courses[1].id), courses[1].id);
});

test("a partial name cannot silently select an archived course", async () => {
  await assert.rejects(resolveCourse(context([courses[0]]), "Biology"), /confirm|which|clarif/i);
});

test("course candidates include identifying metadata and ID", () => {
  const line = courseLine(courses[0]);
  for (const value of ["Biology 9700", "Cambridge", "A Level", "No Tier", "archived", courses[0].id])
    assert.ok(line.includes(value));
});

test("recorded ambiguous candidates cannot be used until locally confirmed", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { confirmCandidate } = await import("../dist/questions/course-selection.js");
  const dir = await mkdtemp(join(tmpdir(), "course-confirm-"));
  const ctx = { ...context(courses), config: { stateDir: dir } };
  try {
    await assert.rejects(resolveCourse(ctx, "Biology 9700"));
    await assert.rejects(resolveCourse(ctx, courses[0].id), /confirm/i);
    await confirmCandidate(dir, courses[1].id);
    assert.equal(await resolveCourse(ctx, courses[1].id), courses[1].id);
    await assert.rejects(resolveCourse(ctx, courses[0].id), /confirm/i);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("narrowing a search cannot bypass confirmation and changed metadata invalidates it", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { confirmCandidate, recordCandidates } = await import("../dist/questions/course-selection.js");
  const dir = await mkdtemp(join(tmpdir(), "course-narrow-"));
  const rows = courses.map(c => ({ ...c, status: "published" }));
  const ctx = { ...context(rows), config: { stateDir: dir } };
  try {
    await recordCandidates(dir, "org", rows);
    ctx.api.findCourses = async () => [rows[0]];
    await assert.rejects(resolveCourse(ctx, "Biology 9700"), /confirm/i);
    await confirmCandidate(dir, rows[0].id);
    assert.equal(await resolveCourse(ctx, "Biology 9700"), rows[0].id);
    await recordCandidates(dir, "org", [{ ...rows[0], qualification: "AS Level" }]);
    await assert.rejects(resolveCourse(ctx, rows[0].id), /confirm/i);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("explicit metadata resolves exact titles without selecting an archived or different qualification", async()=>{
  const rows=[
    {...courses[0],title:"Biology (9700)",status:"archived"},
    {...courses[1],title:"Biology (9700)",status:"published"},
    {id:"11111111-1111-4111-8111-111111111111",title:"Biology (9700)",board:"Cambridge",qualification:"AS Level",tier:"No Tier",status:"published"}
  ];
  let query;
  const ctx=context(rows);ctx.api.findCourses=async(_,q)=>{query=q;return rows;};
  await assert.rejects(resolveCourse(ctx,"Biology (9700)"),/confirm/i);
  assert.equal(await resolveCourse(ctx,"Biology (9700) | code=9700 | board=Cambridge | qualification=A Level | tier=No Tier | status=published"),rows[1].id);
  assert.equal(query,"Biology (9700)");
  await assert.rejects(resolveCourse(ctx,"Biology (9700) | qualification=Unknown"),/confirm/i);
});
test("explicit ID metadata must agree with the backend",async()=>{
  const row={...courses[0],status:"published"};
  const ctx=context([row]);ctx.api.getCourseById=async()=>row;
  assert.equal(await resolveCourse(ctx,`id=${row.id} | qualification=A Level`),row.id);
  await assert.rejects(resolveCourse(ctx,`id=${row.id} | qualification=AS Level`),/match/i);
  await assert.rejects(resolveCourse(ctx,"id=not-an-id"),/valid course ID/i);
});
test("a capped search cannot silently resolve an exact match",async()=>{
  const rows=Array.from({length:20},(_,i)=>({...courses[0],title:i===0?"Biology 9700":`Biology 9700 variant ${i}`,status:"published"}));
  await assert.rejects(resolveCourse(context(rows),"Biology 9700"),/confirm/i);
});

test("a course written with its status, as people paste it, resolves without a separate confirmation",async()=>{
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { createServer } = await import("../dist/server.js");
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const title="British Cambridge A Level Biology No Tier (9700)";
  const rows=[
    {...courses[0],title,status:"published"},{...courses[1],title,status:"draft"},
    {id:"11111111-1111-4111-8111-111111111111",title:"British Cambridge  AS Level  Biology  No Tier (9700)",status:"published"}
  ];
  const dir=await mkdtemp(join(tmpdir(),"course-status-"));
  const queries=[];
  const ctx={...context(rows),config:{stateDir:dir,env:"test"}};
  ctx.api.findCourses=async(_,q)=>{queries.push(q);return rows;};
  ctx.api.getCourseById=async(_,id)=>rows.find(r=>r.id===id)??null;
  try {
    const server=createServer(()=>ctx,null);
    const [a,b]=InMemoryTransport.createLinkedPair(); await server.connect(a);
    const client=new Client({name:"course-test",version:"1"}); await client.connect(b);
    const found=(await client.callTool({name:"find_course",arguments:{name:`${title}(draft)`}})).content.map(c=>c.text).join("\n");
    assert.match(found,new RegExp(`Exact match[^\\n]*\\n[^\\n]*${rows[1].id}`));
    assert.equal(await resolveCourse(ctx,`${title}(draft)`),rows[1].id);
    assert.equal(await resolveCourse(ctx,`${title} (Draft)`),rows[1].id);
    assert.equal(await resolveCourse(ctx,rows[1].id),rows[1].id);
    assert.ok(queries.every(q=>q===title));
    // The bare title still names two courses, and the other one was never chosen.
    await assert.rejects(resolveCourse(ctx,title),/confirm/i);
    await assert.rejects(resolveCourse(ctx,rows[0].id),/confirm/i);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
test("a status in the name never picks an archived course or one of two equal matches",async()=>{
  const title="Biology 9700";
  await assert.rejects(resolveCourse(context([courses[0]]),`${title} (archived)`),/confirm/i);
  const twins=courses.map(c=>({...c,status:"draft"}));
  await assert.rejects(resolveCourse(context(twins),`${title} (draft)`),/confirm/i);
});
