import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startJob, findJob, saveJob, JOB_VERSION } from "../dist/questions/jobs.js";

test("jobs reject other and unverified versions before resuming", async () => {
  const dir = await mkdtemp(join(tmpdir(), "job-version-"));
  try {
    const job = await startJob(dir, { courseId: "course", plan: {}, referencePdfs: [] });
    assert.equal(job.plugin_version, JOB_VERSION);
    const file = join(dir, "jobs.json");
    const data = JSON.parse(await readFile(file, "utf8"));
    data.jobs[0].plugin_version = "0.13.0";
    await writeFile(file, JSON.stringify(data));
    await assert.rejects(findJob(dir, job.code), /0\.13\.0/);
    delete data.jobs[0].plugin_version;
    await writeFile(file, JSON.stringify(data));
    await assert.rejects(findJob(dir, job.code), /unverified version/);
    await assert.rejects(saveJob(dir, data.jobs[0]), /verified version/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
