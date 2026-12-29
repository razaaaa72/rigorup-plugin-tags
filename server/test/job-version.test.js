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

test("a job from an earlier compatible release continues, and keeps the version it was started in", async () => {
  const dir = await mkdtemp(join(tmpdir(), "job-upgrade-"));
  try {
    const job = await startJob(dir, { courseId: "course", plan: {}, referencePdfs: [] });
    const file = join(dir, "jobs.json");
    const write = async (version) => {
      const data = JSON.parse(await readFile(file, "utf8"));
      data.jobs[0].plugin_version = version;
      delete data.jobs[0].started_version;
      await writeFile(file, JSON.stringify(data));
    };
    await write("0.15.0");
    assert.equal((await findJob(dir, job.code)).code, job.code);
    await write("0.14.0");
    const resumed = await findJob(dir, job.code);
    await saveJob(dir, resumed);
    const stored = JSON.parse(await readFile(file, "utf8")).jobs[0];
    assert.equal(stored.plugin_version, JOB_VERSION);
    assert.equal(stored.started_version, "0.14.0");
    await saveJob(dir, await findJob(dir, job.code));
    for (const version of ["0.14.0-beta", "99.0.0", "0.9.9", "latest"]) {
      await write(version);
      await assert.rejects(findJob(dir, job.code), /belongs to/, version);
    }
    await write("99.0.0");
    await assert.rejects(findJob(dir, job.code), /update the plugin/i);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
