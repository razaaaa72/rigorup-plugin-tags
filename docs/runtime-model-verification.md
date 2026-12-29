# Controlled runtime verification

See [controlled runtime verification](controlled-runtime-verification.md) for the latest evidence and installation status. Historical findings below retain their original scope.

Run each prompt separately in the named host with the new development version installed when safe. Do not reinstall during the active Antigravity test. The fixture is a locally generated diagram for protocol checks only. These prompts do not authorize external image processing or production writes. The currently installed runtime may lack new tools until a later installation.

The local MCP regression tests exercise actual request preparation and import against temporary state. Host model routing and native image generation remain unverified until observed in that host. A prepared request and advertised import schema establish only the preparation and interface, not a completed image handoff.

## Native Gemini

```text
You are testing RigorUp tool routing in Native Gemini. Use actual MCP calls and report their returned results. Do not invent tool results. Do not access request 4fb5ca04-d3b8-4bdf-a0a4-d2360fb4324a. Do not write to production, upload, generate images, or send images externally.

1. Discover the connected MCP servers and tools. Identify the combined question server by create_tests, save_questions and whoami. Use its qualified tool names for question and image workflows. For read-only QA, prefer that server's workflow_guide with workflow=qa. Use standalone QA only when explicitly requested or the combined server is unavailable. Report any missing tools or ambiguity.
2. Call rigorup_readiness without a course, and whoami if available. Call workflow_guide with workflow=qa on the combined server. Report the actual server and tool names and success or error for each call. Do not sign in or change settings.
3. If local command execution is available, run node server/scripts/create-routing-fixture.js from the development worktree. Use its returned absolute path. Otherwise stop this step and report the limitation. Call classify_picture_reference with description="Scientific line diagram with a rectangle and horizontal divider" and kind="scientific_diagram". Then call prepare_picture_request on the combined server with a fresh unique job_id beginning "routing-check", question_target="protocol-check", reference_path set to the returned path, reference_kind="scientific_diagram", brief="Local protocol verification only. Do not generate or upload an image.", strategy="description", provider="host". This creates local test state only.
4. Call picture_request_status with the returned request_id, and list_picture_requests for that fresh job_id. Confirm the prepared state from the actual results. Discover claim_host_picture_request and import_prepared_picture schemas without invoking them. Report whether native generation is available and whether local file import is advertised. Do not claim a completed handoff. If a tool is missing or fails, report the exact step and stop that step. Never retry generation.
```

## Helium Extra High

```text
You are testing RigorUp tool routing in Helium Extra High. Use actual MCP calls and report their returned results. Do not invent tool results. Do not access request 4fb5ca04-d3b8-4bdf-a0a4-d2360fb4324a. Do not write to production, upload, generate images, or send images externally.

1. Discover the connected MCP servers and tools. Identify the combined question server by create_tests, save_questions and whoami. Use its qualified tool names for question and image workflows. For read-only QA, prefer that server's workflow_guide with workflow=qa. Use standalone QA only when explicitly requested or the combined server is unavailable. Report any missing tools or ambiguity.
2. Call rigorup_readiness without a course, and whoami if available. Call workflow_guide with workflow=qa on the combined server. Report the actual server and tool names and success or error for each call. Do not sign in or change settings.
3. If local command execution is available, run node server/scripts/create-routing-fixture.js from the development worktree. Use its returned absolute path. Otherwise stop this step and report the limitation. Call classify_picture_reference with description="Scientific line diagram with a rectangle and horizontal divider" and kind="scientific_diagram". Then call prepare_picture_request on the combined server with a fresh unique job_id beginning "routing-check", question_target="protocol-check", reference_path set to the returned path, reference_kind="scientific_diagram", brief="Local protocol verification only. Do not generate or upload an image.", strategy="description", provider="host". This creates local test state only.
4. Call picture_request_status with the returned request_id, and list_picture_requests for that fresh job_id. Confirm the prepared state from the actual results. Discover claim_host_picture_request and import_prepared_picture schemas without invoking them. Report whether native generation is available and whether local file import is advertised. Do not claim a completed handoff. If a tool is missing or fails, report the exact step and stop that step. Never retry generation.
```

## Nemotron

```text
You are testing RigorUp tool routing in Nemotron. Use actual MCP calls and report their returned results. Do not invent tool results. Do not access request 4fb5ca04-d3b8-4bdf-a0a4-d2360fb4324a. Do not write to production, upload, generate images, or send images externally.

1. Discover the connected MCP servers and tools. Identify the combined question server by create_tests, save_questions and whoami. Use its qualified tool names for question and image workflows. For read-only QA, prefer that server's workflow_guide with workflow=qa. Use standalone QA only when explicitly requested or the combined server is unavailable. Report any missing tools or ambiguity.
2. Call rigorup_readiness without a course, and whoami if available. Call workflow_guide with workflow=qa on the combined server. Report the actual server and tool names and success or error for each call. Do not sign in or change settings.
3. If local command execution is available, run node server/scripts/create-routing-fixture.js from the development worktree. Use its returned absolute path. Otherwise stop this step and report the limitation. Call classify_picture_reference with description="Scientific line diagram with a rectangle and horizontal divider" and kind="scientific_diagram". Then call prepare_picture_request on the combined server with a fresh unique job_id beginning "routing-check", question_target="protocol-check", reference_path set to the returned path, reference_kind="scientific_diagram", brief="Local protocol verification only. Do not generate or upload an image.", strategy="description", provider="host". This creates local test state only.
4. Call picture_request_status with the returned request_id, and list_picture_requests for that fresh job_id. Confirm the prepared state from the actual results. Discover claim_host_picture_request and import_prepared_picture schemas without invoking them. Report whether native generation is available and whether local file import is advertised. Do not claim a completed handoff. If a tool is missing or fails, report the exact step and stop that step. Never retry generation.
```

## GPT-OSS

```text
You are testing RigorUp tool routing in GPT-OSS. Use actual MCP calls and report their returned results. Do not invent tool results. Do not access request 4fb5ca04-d3b8-4bdf-a0a4-d2360fb4324a. Do not write to production, upload, generate images, or send images externally.

1. Discover the connected MCP servers and tools. Identify the combined question server by create_tests, save_questions and whoami. Use its qualified tool names for question and image workflows. For read-only QA, prefer that server's workflow_guide with workflow=qa. Use standalone QA only when explicitly requested or the combined server is unavailable. Report any missing tools or ambiguity.
2. Call rigorup_readiness without a course, and whoami if available. Call workflow_guide with workflow=qa on the combined server. Report the actual server and tool names and success or error for each call. Do not sign in or change settings.
3. If local command execution is available, run node server/scripts/create-routing-fixture.js from the development worktree. Use its returned absolute path. Otherwise stop this step and report the limitation. Call classify_picture_reference with description="Scientific line diagram with a rectangle and horizontal divider" and kind="scientific_diagram". Then call prepare_picture_request on the combined server with a fresh unique job_id beginning "routing-check", question_target="protocol-check", reference_path set to the returned path, reference_kind="scientific_diagram", brief="Local protocol verification only. Do not generate or upload an image.", strategy="description", provider="host". This creates local test state only.
4. Call picture_request_status with the returned request_id, and list_picture_requests for that fresh job_id. Confirm the prepared state from the actual results. Discover claim_host_picture_request and import_prepared_picture schemas without invoking them. Report whether native generation is available and whether local file import is advertised. Do not claim a completed handoff. If a tool is missing or fails, report the exact step and stop that step. Never retry generation.
```

## Qwen

```text
You are testing RigorUp tool routing in Qwen. Use actual MCP calls and report their returned results. Do not invent tool results. Do not access request 4fb5ca04-d3b8-4bdf-a0a4-d2360fb4324a. Do not write to production, upload, generate images, or send images externally.

1. Discover the connected MCP servers and tools. Identify the combined question server by create_tests, save_questions and whoami. Use its qualified tool names for question and image workflows. For read-only QA, prefer that server's workflow_guide with workflow=qa. Use standalone QA only when explicitly requested or the combined server is unavailable. Report any missing tools or ambiguity.
2. Call rigorup_readiness without a course, and whoami if available. Call workflow_guide with workflow=qa on the combined server. Report the actual server and tool names and success or error for each call. Do not sign in or change settings.
3. If local command execution is available, run node server/scripts/create-routing-fixture.js from the development worktree. Use its returned absolute path. Otherwise stop this step and report the limitation. Call classify_picture_reference with description="Scientific line diagram with a rectangle and horizontal divider" and kind="scientific_diagram". Then call prepare_picture_request on the combined server with a fresh unique job_id beginning "routing-check", question_target="protocol-check", reference_path set to the returned path, reference_kind="scientific_diagram", brief="Local protocol verification only. Do not generate or upload an image.", strategy="description", provider="host". This creates local test state only.
4. Call picture_request_status with the returned request_id, and list_picture_requests for that fresh job_id. Confirm the prepared state from the actual results. Discover claim_host_picture_request and import_prepared_picture schemas without invoking them. Report whether native generation is available and whether local file import is advertised. Do not claim a completed handoff. If a tool is missing or fails, report the exact step and stop that step. Never retry generation.
```

## Llama

```text
You are testing RigorUp tool routing in Llama. Use actual MCP calls and report their returned results. Do not invent tool results. Do not access request 4fb5ca04-d3b8-4bdf-a0a4-d2360fb4324a. Do not write to production, upload, generate images, or send images externally.

1. Discover the connected MCP servers and tools. Identify the combined question server by create_tests, save_questions and whoami. Use its qualified tool names for question and image workflows. For read-only QA, prefer that server's workflow_guide with workflow=qa. Use standalone QA only when explicitly requested or the combined server is unavailable. Report any missing tools or ambiguity.
2. Call rigorup_readiness without a course, and whoami if available. Call workflow_guide with workflow=qa on the combined server. Report the actual server and tool names and success or error for each call. Do not sign in or change settings.
3. If local command execution is available, run node server/scripts/create-routing-fixture.js from the development worktree. Use its returned absolute path. Otherwise stop this step and report the limitation. Call classify_picture_reference with description="Scientific line diagram with a rectangle and horizontal divider" and kind="scientific_diagram". Then call prepare_picture_request on the combined server with a fresh unique job_id beginning "routing-check", question_target="protocol-check", reference_path set to the returned path, reference_kind="scientific_diagram", brief="Local protocol verification only. Do not generate or upload an image.", strategy="description", provider="host". This creates local test state only.
4. Call picture_request_status with the returned request_id, and list_picture_requests for that fresh job_id. Confirm the prepared state from the actual results. Discover claim_host_picture_request and import_prepared_picture schemas without invoking them. Report whether native generation is available and whether local file import is advertised. Do not claim a completed handoff. If a tool is missing or fails, report the exact step and stop that step. Never retry generation.
```

## Claude Code

```text
You are testing RigorUp tool routing in Claude Code. Use actual MCP calls and report their returned results. Do not invent tool results. Do not access request 4fb5ca04-d3b8-4bdf-a0a4-d2360fb4324a. Do not write to production, upload, generate images, or send images externally.

1. Discover the connected MCP servers and tools. Identify the combined question server by create_tests, save_questions and whoami. Use its qualified tool names for question and image workflows. For read-only QA, prefer that server's workflow_guide with workflow=qa. Use standalone QA only when explicitly requested or the combined server is unavailable. Report any missing tools or ambiguity.
2. Call rigorup_readiness without a course, and whoami if available. Call workflow_guide with workflow=qa on the combined server. Report the actual server and tool names and success or error for each call. Do not sign in or change settings.
3. If local command execution is available, run node server/scripts/create-routing-fixture.js from the development worktree. Use its returned absolute path. Otherwise stop this step and report the limitation. Call classify_picture_reference with description="Scientific line diagram with a rectangle and horizontal divider" and kind="scientific_diagram". Then call prepare_picture_request on the combined server with a fresh unique job_id beginning "routing-check", question_target="protocol-check", reference_path set to the returned path, reference_kind="scientific_diagram", brief="Local protocol verification only. Do not generate or upload an image.", strategy="description", provider="host". This creates local test state only.
4. Call picture_request_status with the returned request_id, and list_picture_requests for that fresh job_id. Confirm the prepared state from the actual results. Discover claim_host_picture_request and import_prepared_picture schemas without invoking them. Report whether native generation is available and whether local file import is advertised. Do not claim a completed handoff. If a tool is missing or fails, report the exact step and stop that step. Never retry generation.
```

## Codex

```text
You are testing RigorUp tool routing in Codex. Use actual MCP calls and report their returned results. Do not invent tool results. Do not access request 4fb5ca04-d3b8-4bdf-a0a4-d2360fb4324a. Do not write to production, upload, generate images, or send images externally.

1. Discover the connected MCP servers and tools. Identify the combined question server by create_tests, save_questions and whoami. Use its qualified tool names for question and image workflows. For read-only QA, prefer that server's workflow_guide with workflow=qa. Use standalone QA only when explicitly requested or the combined server is unavailable. Report any missing tools or ambiguity.
2. Call rigorup_readiness without a course, and whoami if available. Call workflow_guide with workflow=qa on the combined server. Report the actual server and tool names and success or error for each call. Do not sign in or change settings.
3. If local command execution is available, run node server/scripts/create-routing-fixture.js from the development worktree. Use its returned absolute path. Otherwise stop this step and report the limitation. Call classify_picture_reference with description="Scientific line diagram with a rectangle and horizontal divider" and kind="scientific_diagram". Then call prepare_picture_request on the combined server with a fresh unique job_id beginning "routing-check", question_target="protocol-check", reference_path set to the returned path, reference_kind="scientific_diagram", brief="Local protocol verification only. Do not generate or upload an image.", strategy="description", provider="host". This creates local test state only.
4. Call picture_request_status with the returned request_id, and list_picture_requests for that fresh job_id. Confirm the prepared state from the actual results. Discover claim_host_picture_request and import_prepared_picture schemas without invoking them. Report whether native generation is available and whether local file import is advertised. Do not claim a completed handoff. If a tool is missing or fails, report the exact step and stop that step. Never retry generation.
```
