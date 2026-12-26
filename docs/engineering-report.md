# RigorUp 0.14.0 engineering report

## Summary

The paper classification defect and the plugin-side causes of unreliable model routing are addressed in the feature branch. The server verifies backend evidence for tracked work and exposes recovery and readiness tools. Actual host and provider tool execution remains outside the plugin's control. No live questions, tests, publications or paid evaluations were made. The installed plugin was left at 0.13.0.

## Findings and changes

| Problem | Root cause and evidence | Change |
|---|---|---|
| Adapted papers entered Focused test selection | `save_questions` validated paper details from `payload_json` but recorded the direct `paper` argument. A JSON-only save could therefore record a topic set. Offline tests reproduce both paths. | `server/dist/server.js` `save_questions` and `save_question_trees` use the validated job identity. `resolveSetContexts` checks the inventory, saved IDs, course ownership and tags before repairing local classifications. |
| Skills were recognized without tool execution | Routing depended on host discovery and long instructions. Antigravity reported that only the first 24 KB of the question skill was loaded. Local file creation supplied no platform evidence. The reported provider behavior could not be reproduced without a live model run. | Shorten the generated skill to 21,789 bytes and add concise MCP routing. `workflow_guide` supplies detailed rules on demand. `rigorup_readiness` and `job_status` distinguish observed evidence from unknown host capabilities. |
| Interrupted writes and duplicate tests | A timeout can leave a successful platform write without a local result. Local files could also be overwritten by concurrent sessions. | Record pending intents, reconcile unique backend matches, require reviewer-confirmed absence before retrying uncertain writes, and use local locks and job revisions. Read-only API calls have bounded retries. Writes are not blindly retried. |
| Installed version stayed at 0.13.0 | Read-only inspection found the installed plugin and recorded source checkout at 0.13.0. The remote contained a newer tag. The checker only notifies and does not install updates. Whether the old session displayed a notice is unknown. | Update scripts validate the committed archive, install it only when explicitly run, and verify the enabled version. Readiness reports the update check state. |

## Source changes

- `server/dist/server.js` contains classification, recovery, status, readiness, workflow guidance and test reconciliation. See `resolveSetContexts`, `jobProgress`, `save_questions`, `save_question_trees`, `create_tests` and `create_diagnostic_test`.
- `server/dist/questions/jobs.js`, `sets.js`, `review.js` and `auth/lock.js` protect local state, repair verified metadata and retain pending operations.
- `server/dist/api/client.js` reads test evidence and retries transient reads within bounds. `server/dist/update.js` reports update check state.
- `server/dist/guidance.js`, `skills/rigorup-questions/SKILL.md` and `rules/rigorup.md` improve routing and preserve detailed academic guidance through the guide. QA remains read-only.
- Plugin manifests, package metadata and lockfile now identify 0.14.0. `update.sh`, `update.ps1` and `server/scripts/verify-install.js` stage and verify the committed plugin. `server/scripts/check-runtime.js` verifies the Node minimum, versions, generated skills and JavaScript syntax.
- `server/test/` covers classification, legacy recovery, interrupted writes, duplicate prevention, status, discovery, readiness, update checks and installation verification. Documentation includes the changelog, this report and the team guides.

## Verification

The original offline baseline was 221 passing tests and 35 tools. The final suite passed 244 tests with no failures or skips. The shipped stdio server starts, discovers 39 tools and reads a synthetic PDF. The build checked 40 JavaScript files, manifest versions and generated skills. Shell syntax and diff checks passed. Antigravity plugin validation passed with a manifest-precedence warning and a generic-icon note. No Windows PowerShell execution was available on this machine. The repository ships JavaScript without the original TypeScript sources.

## Verification kit and Mac checks

The 0.13.3 patch does not apply cleanly to the current 0.14.0 worktree. It was applied in a temporary copy of the original 0.13.2 commit, and the relevant 40-question replay and version checks were reconciled into the current implementation. No version downgrade was made. All five installed direct dependency versions match the lockfile. The kit's isolated run reported 237 passes and one failure out of 238 tests, with the Claude launcher exceeding its five-second timeout. The current branch allows 15 seconds for that test and passes it in the full suite.

The kit's `--paper` check found no local record for `jb-769c14` in the default state directory. No matching `0972/11` paper was found in the local job metadata. No records were edited and no questions or tests were uploaded. The synthetic replay covers 40 questions, 35 sub-modules, four JSON batches, restart, legacy repair, original order, duplicate prevention and draft-only creation.

In Antigravity, the selected `gpt-oss-120b` model returned `TOOL_UNAVAILABLE` for the kit's synthetic PDF prompt. The visible conversation contained no RigorUp `read_pdf` tool trace. The installed plugin was 0.13.0 and was left unchanged. The UI did not establish the provider route for this invocation. The previous model selection was restored. This is a failed tool-execution probe, and the new 0.14.0 plugin has not been tested live with that model.

Independent AI reviews identified missing membership checks for completed tests, uncertain insert and publication handling, stale local writes, staged-archive validation, the Node PDF dependency minimum and a blocked tree-retry path. The implementation was updated and the offline suite rerun. The latest fixes were checked locally after the final review.

## Limits and next actions

The local locks cannot coordinate separate computers. A unique match depends on the backend's visible records. Review verdicts are local evidence, and untracked platform tests require dashboard inspection. Provider discovery, tool calls, model output quality, vision and multi-step execution require a real host and route. The plugin cannot force a host to execute tools. No live model round trip or production recovery was performed.

See [the compatibility matrix](compatibility-investigation.md) and [team installation and recovery](team-installation.md). Recover `jb-769c14` on its original computer after verifying the course and account. Use `job_status`, then `recover_paper_job`, and complete reviews before `create_tests` with every set code. Leave publication off and verify the resulting draft through `job_status`. Installation, live verification and release remain subject to the owner's approval.
