# RigorUp 0.14.0 release candidate

This candidate is local and has not been released. Keep the installed plugin
and its authentication unchanged until a release is approved.

## Server ownership

The combined authoring server exposes 39 tools. The standalone QA plugin
exposes shared identity, course and PDF tools plus the audit tools. A
successful whoami call alone does not identify the authoring server.
Use the server that exposes save_questions, save_question_trees and
create_tests, and check its version with rigorup_readiness. Audit tools can
also run on the combined server. There is no save_nested_questions tool.
Paper questions with nested parts use save_question_trees. Single questions
use save_questions. The host controls which registered server receives calls.

## Course confirmation

The resolver checks IDs against the signed-in organisation. Archived courses
and ambiguous searches require local confirmation. Check the title, board,
syllabus code, qualification, tier, status and ID against the intended course.
When prompted, run this command from the plugin checkout in your own terminal.

```sh
node server/scripts/confirm-course.js
```

Enter the verified full ID. The default state directory is
`~/.rigorup-mcp`. If the MCP configuration uses RIGORUP_STATE_DIR, pass that
directory as the first argument. The command requires a terminal and never
changes platform data. Changed candidate metadata invalidates confirmation.
The local confirmation file is a user-controlled record and cannot prove
who operated the terminal.

## Job compatibility

New jobs record the plugin version. Resuming a job or correcting a question
associated with a job from another or unknown version is blocked. Preserve
the local records and verify the original version before deciding how to
recover an older job. Do not recreate saved questions to bypass this check.

## Validation

The build and full offline suite passed 261 tests. The mocked suite covers
the Biology workflow, both reviews, Focused and Comprehensive tests,
diagnostics, QA workbook export, duplicates and recovery. The direct
workspace handshake checks version and all 39 tools. Live host selection
and full model workflows for this candidate remain unverified. Previous
Nemotron execution was reported by the user. The direct BYOM probe for
`nemotron-3-ultra-550b-a55b` returned HTTP 404 during this check.

## Update after release approval

1. Obtain the approved release checkout and confirm its version and commit.
   Keep the existing RigorUp state directory and authentication.
2. Quit Antigravity completely. From the approved checkout run
   `./update.sh --local` on macOS or `./update.ps1 -Local` in PowerShell.
   The script installs the committed checkout and verifies the enabled version.
   Use the normal update command without the local option only when the
   checkout tracks the approved release branch.
3. Reopen Antigravity in a new conversation. Verify readiness reports
   0.14.0 and that the selected server exposes the authoring tools. Inspect
   the separate QA registration if present. Do not uninstall it as part of
   this procedure.
4. Confirm the exact course before starting a write. Verify returned IDs,
   both review stages and the draft test IDs through the tool results.
