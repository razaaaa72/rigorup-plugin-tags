import assert from "node:assert/strict";
import { test } from "node:test";
import { UpdateChecker } from "../dist/update.js";

test("update checks report disabled, current, available and unavailable without installing", async () => {
  const disabled = new UpdateChecker({ current: "0.14.0" });
  await disabled.start();
  assert.equal(disabled.status().state, "disabled");
  const current = new UpdateChecker({ repo: "example", current: "0.14.0", listTags: async () => "abc refs/tags/v0.14.0" });
  await current.start();
  assert.deepEqual(current.status(), { state: "current", current: "0.14.0", latest: "0.14.0" });
  const newer = new UpdateChecker({ repo: "example", current: "0.13.0", listTags: async () => "abc refs/tags/v0.14.0" });
  await newer.start();
  assert.equal(newer.status().state, "update_available");
  assert.match(newer.takeNotice(true), /0.14.0/);
  const failed = new UpdateChecker({ repo: "example", current: "0.13.0", listTags: async () => { throw Error("offline"); } });
  await failed.start();
  assert.equal(failed.status().state, "unavailable");
});
