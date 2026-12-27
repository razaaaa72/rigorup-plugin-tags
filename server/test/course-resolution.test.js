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
