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
