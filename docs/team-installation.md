# Team installation and recovery

## Install after an approved release

The current feature branch is a local development version. Do not install it
for the team until its release is approved. The existing installation and
sign-in are preserved by this development work.

1. Close Antigravity completely. Install Git, Node.js 22.13 or later and the
   Antigravity CLI. Verify `agy plugin list` works.
2. Keep the original plugin checkout. On the approved release branch, run
   `./update.sh` on macOS or `update.cmd` on Windows. The script pulls the
   current branch with fast-forward only, validates the runtime, installs the
   staged plugin and verifies the enabled version with `agy plugin list --json`.
   Only committed files enter the installation. Untracked and ignored files
   are excluded, and tracked changes must be committed first.
3. For an explicitly approved local checkout, use `./update.sh --local` or
   `./update.ps1 -Local` in PowerShell. These skip the pull and install the
   current commit.
4. Reopen Antigravity in a new conversation. Ask “Check whether RigorUp is
   working” and inspect the `rigorup_readiness` result. Supply the exact course
   to verify read-only backend access. Use `sign_in` if required, in the local
   browser page only.
5. Paste a course, a topic and its PDF paths without saying RigorUp. The work must start with a RigorUp tool. If the AI
   writes a summary, see [automatic activation](automatic-activation.md).
6. If the version is wrong, inspect `agy plugin list` and the source checkout's
   branch and version. The update notice depends on Git tag access. It does not
   install updates automatically. If installation is refused, use the official
   Antigravity plugin manager to inspect the existing installation before
   retrying. Do not delete the RigorUp state directory.

For Claude, use the existing RigorUp marketplace and update commands from the
README, then start a new session or reload plugins. Third-party marketplace
auto-update settings may be off. Confirm the loaded version and run readiness.

## Verify FreeLLMAPI and GPT-OSS-120B

1. Enable the RigorUp plugin and inspect the host's MCP tool list. Confirm
   `whoami`, `rigorup_readiness`, `job_status` and `save_questions` appear.
2. Ask “Who am I signed in as on RigorUp?” and inspect the actual `whoami`
   tool call and result. Ask for a specific course and inspect `find_course`
   or `get_course_tree`. A prose answer alone does not prove execution.
3. In the host or gateway's existing diagnostic view, inspect the routed
   provider, tool definitions, assistant tool calls, tool results and the
   following assistant turn. Check truncation and context limits. Use synthetic
   material and redact credentials. Never send confidential PDFs to an
   unapproved provider.
4. If the host emits text instead of a tool call, check its tool-calling
   configuration and provider documentation. If the route cannot execute
   tools, select an already approved compatible route or use a supported
   MCP client. Do not automatically switch to a paid model. A text-only route
   cannot be assumed to interpret diagrams.
5. Use `workflow_guide` for the appropriate academic workflow. Use JSON-string
   fallbacks when nested arguments are lost. Save in small batches, keeping
   the same job code and question keys. Review both stages, then create tests.
   Call `job_status` before claiming completion.

### Check the GPT-OSS-120B route

Select the existing approved GPT-OSS-120B route in the host. With synthetic,
nonconfidential input, ask “Check whether RigorUp is working,” then ask for
the identity and course structure of a course you can access. Inspect actual
`rigorup_readiness`, `whoami` and `get_course_tree` calls and results. Verify
that the following assistant turn uses the returned values. Ask for
`workflow_guide` to check a second tool round trip. For write workflows, use
an approved test environment only. These read-only checks cannot establish
that a model can complete a full generation or interpret images. If tool calls
are missing, inspect host and gateway diagnostics for the route's tool-call
format and truncation. Keep the current route unless the user approves a change.

## Recover an affected paper

For the reported job `jb-769c14`, use the computer and RigorUp account that
created it. Confirm the course and run `job_status` first. If it reports a
classification repair, call `recover_paper_job` with the job code. This changes
only verified local set metadata. It does not create or publish tests.
If verification fails, preserve the local records and investigate the
reported ownership, inventory or tag mismatch. Do not regenerate questions.

After successful verification, inspect the review state and call
`create_tests` with all of the job's set codes. Leave publication off. Run
`job_status` again and verify the Comprehensive test ID and draft status.
If a write was uncertain or an existing test changed, inspect the course Tests
tab before retrying. Local records alone cannot establish what another
computer created.
The server can recover a uniquely matching test using its stored question order.
If no matching test exists, set `confirm_absent: true` on `create_tests` or
`create_diagnostic_test` only after the reviewer has confirmed in the Tests tab
that the earlier insert did not occur. Conflicting matches require investigation.
For an uncertain tree save, retry the original content first. If the reviewer
confirms the question is absent in Teacher, retry with its number in
`confirm_absent_keys`. A conflicting recent match still blocks the retry.

## Offline developer checks

From the plugin root run `npm --prefix server run build`, then
`npm --prefix server test`. The build command checks the shipped JavaScript,
manifest versions and generated skills. This repository does not contain the
original TypeScript sources or compiler configuration. After changing guidance,
run `npm --prefix server run skill` before building. Tests use synthetic
fixtures and do not invoke a model or write to RigorUp.
