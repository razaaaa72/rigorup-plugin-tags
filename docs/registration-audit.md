# RigorUp registration audit

## Evidence

On 2026-12-28, local stdio discovery was run against each shipped CLI with
synthetic endpoints and a separate temporary state directory. No sign-in or
platform operation was performed. This verifies the executables, not the
Antigravity host's current discovery cache.

| Executable | Reported server | Version | Tools |
|---|---|---|---:|
| Workspace combined server | `rigorup` | 0.14.0 | 39 |
| Installed question server | `rigorup` | 0.13.0 | 35 |
| Installed standalone QA server | `rigorup-qa` | 2.0.0 | 12 |

The user reported `rigorup-qa_qa`, `rigorup_questions`, `rucheck_q` and
`rigorup_control` in the host. The control is a separate diagnostic surface;
its tools do not establish authoring capability. The installed QA plugin has
its own version number; it is not version 0.13.0 of the combined server.
Workspace and installed question servers share 35 names. The combined server
adds `workflow_guide`, `rigorup_readiness`, `job_status` and `recover_paper_job`.
All 12 standalone QA names also appear on the combined server.

## Combined server ownership

`server/dist/server.js` registers these 33 tools:

- Identity and routing: `sign_in`, `sign_out`, `whoami`, `workflow_guide`,
  `rigorup_readiness`.
- Course and resources: `find_course`, `get_course_tree`, `get_question`,
  `read_pdf`, `crop_pdf_picture`, `draw_picture`, `generate_similar_picture`,
  `configure_image_generation`.
- Jobs and papers: `start_job`, `record_exam_image_count`, `record_inventory`,
  `save_questions`, `save_question_trees`, `job_status`, `recover_paper_job`.
- Review and correction: `review_questions`, `check_review_answers`,
  `reopen_explanation_review`, `check_explanations`, `answer_parts`,
  `check_marking`, `fix_question`.
- Tests and diagnostics: `create_tests`, `start_diagnostic_job`,
  `record_diagnostic_blueprint`, `get_diagnostic_blueprint`,
  `check_diagnostic_blueprint`, `create_diagnostic_test`.

`server/dist/qa/tools.js` registers `start_audit`, `audit_status`,
`audit_questions`, `submit_answers`, `submit_checks`, `write_report` on the
combined server. The standalone QA server also exposes the shared identity,
course and PDF tools listed above. It does not own authoring or corrections.

There is no `save_nested_questions` registration. Use `save_question_trees`
for a paper question with nested parts and `save_questions` for a flat
question. Both use validated payloads; paper trees require a paper job and
inventory. Use the exact discovered tool name and server name.

## Reporting and routing limits

The standalone QA server marks `start_audit`, `audit_questions`,
`submit_answers`, `submit_checks` and `write_report` as read-only in tool
annotations; the combined server marks them as not read-only. Both use local
audit records and the report writes a local workbook. These annotations do not
mean either audit edits platform questions. `whoami`, `find_course`,
`get_course_tree` and `read_pdf` exist on both servers and cannot identify an
authoring server. Check the server version and authoring capabilities together.

The host controls skill activation and tool selection. Offline discovery and
mocked tests cannot prove that a particular model selected a tool in the host.
Record actual tool traces and the server version for each live compatibility
claim. A direct provider tool probe is not evidence of an end-to-end workflow.

## Remaining gaps found in review

- `resolveCourse` accepts an exact title with a missing status and accepts a
  direct ID without requiring qualification or syllabus evidence. Two identical
  archived titles need an explicit reviewer decision; a model supplied ID alone
  cannot establish that decision.
- `fix_question` can reach its write calls using a question ID without resolving
  the question's course through the confirmation check.
- `courseCodeCheck` returns a warning when the title has no bracketed code.
  Paper saves can therefore continue without verifying the syllabus code.
- Job version checks in 0.14.0 do not stop an older server from reading shared
  local state. Isolated runs need their own state directory and an explicit
  version check before any workflow.
- A job records the plugin version and course ID but does not bind its state
  to the API host, environment and organisation. A matching course ID on a
  different backend is insufficient evidence that the job belongs there.
- Flat question saves do not persist a pending intent before the backend
  request. An interrupted response can leave a draft without a local record
  of the submitted content. A retry must reconcile the original content
  before sending another write.
- The workspace checker verifies the count of tools and a subset of names;
  it should check the complete expected list, including the QA tools.

The existing offline suite passed 261 tests. This is baseline evidence before
any fixes to the gaps above. A direct FreeLLMAPI Nemotron 3 Ultra tool probe
returned `ok: false` with zero reported latency. The local gateway reported
its FreeLLMAPI circuit half-open; no end-to-end model result was established
by this probe. The user's earlier successful host calls remain separate
evidence. No fallback provider or paid evaluation was used.
