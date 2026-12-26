import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { findJob, saveJob, startJob } from "../dist/questions/jobs.js";
import { findSets, recordSet } from "../dist/questions/sets.js";

test("stale job updates cannot overwrite another session's progress", async () => {
  const dir = await mkdtemp(join(tmpdir(), "rigorup-continuity-"));
  const job = await startJob(dir, { courseId: "course", plan: { count: 2 } });
  const a = await findJob(dir, job.code), b = await findJob(dir, job.code);
  a.saved.q1 = { id: "one" };
  b.saved.q2 = { id: "two" };
  await saveJob(dir, a);
  await assert.rejects(saveJob(dir, b), /changed|another session/i);
  assert.deepEqual(Object.keys((await findJob(dir, job.code)).saved), ["q1"]);
});

test("corrupt local records are preserved and writes fail closed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "rigorup-corrupt-"));
  const jobs = join(dir, "jobs.json"), sets = join(dir, "sets.json");
  await writeFile(jobs, "{broken");
  await writeFile(sets, "{broken");
  await assert.rejects(startJob(dir, { courseId: "course" }), /could not be read/i);
  await assert.rejects(recordSet(dir, { courseId: "course", kind: "topic", ids: ["one"] }), /could not be read/i);
  assert.equal(await readFile(jobs, "utf8"), "{broken");
  assert.equal(await readFile(sets, "utf8"), "{broken");
});

test("concurrent set creation preserves every set", async () => {
  const dir = await mkdtemp(join(tmpdir(), "rigorup-sets-"));
  const codes = await Promise.all(Array.from({ length: 12 }, (_, i) =>
    recordSet(dir, { courseId: "course", kind: "topic", ids: [String(i)] })));
  assert.equal((await findSets(dir, codes)).length, 12);
});
