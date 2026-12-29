# Controlled runtime verification

## Evidence and boundaries

The reported native Antigravity test completed one reference-based generation and imported a 1024 × 1024 candidate. The user reports 96 seconds of generation and 127 seconds for the subagent. The reasoning model does not identify the image backend. Account billing and quota telemetry were unavailable.

Local read-only inspection found the completed request record, candidate record, source and candidate files, original JPEG and comparison. The candidate has no scientific review recorded. The saved subagent transcript contains one `generate_image` call with `ImagePaths` and the exact prepared source path. The duration and billing statements above are reported evidence. The transcript and file checks do not establish account charges or scientific accuracy. No candidate or request was changed.

## Originality comparison

The local benchmark compares the same saved bytes without changing metadata. Times and memory are from one ARM64 8 GiB run. Peak RSS covers the complete benchmark process.

| Pair | Global | Previous regional | Multiscale | Time and peak RSS |
| --- | --- | --- | --- | --- |
| Dicot stem | 0.749, clear | 0/13, max 0.977, clear | 4 coherent regions, scale 1, rotation 300°, mirrored, flagged | 227 ms global, 34 ms regional, 1,126 ms multiscale, 163 MiB peak |
| Acorn | 0.435, clear | 3/14, max 0.994, flagged | 6 coherent regions, scale 0.8, mirrored, flagged | 65 ms global, 23 ms regional, 685 ms multiscale, 183 MiB peak |

The dicot flag warrants a human look at the matched detail. Shared tissue structure may cause a false positive. The flag does not prove copying and a clear result does not prove originality. Coarse scales and angles can miss copies, particularly small or distorted ones. A flagged candidate requires explicit originality review. The existing candidate's review remains untouched.

Run `node server/scripts/benchmark-image-matching.js <source> <candidate>` locally. The synthetic regression suite covers transformed crops, rotation, mirroring, recolouring, independent textures and smooth gradients.

## Architecture and provider status

The combined MCP server prepares a local request, records a single host claim, imports a locally saved raster and retains hashes and provenance. It screens originality, requires scientific review and uploads exact reviewed bytes only after separate approval. Save and correction checks bind tracked images to their reviewed question nodes. The host must expose and invoke its own generator. The MCP server cannot call a private host subagent.

| Route | Evidence | Status |
| --- | --- | --- |
| Antigravity native | Saved invocation and completed import inspected locally | One successful historical handoff. Backend model and billing unknown. Host availability and quota vary. |
| Google Gemini | Earlier metadata request succeeded; adapter tests are mocked | No live generation authorised. Earlier estimate ₹3.70–₹4.75 per 1K image is not a guaranteed ceiling. |
| OpenAI, FLUX, Hugging Face | Existing adapter transport tests | Offline tested. Live availability and cost unverified. |
| FreeLLMAPI / AI Horde | Existing gateway adapter tests and earlier connectivity investigation | Investigation paused. No live generation or automatic fallback. |
| Precise diagrams | Deterministic local rendering and validation | Use for supported graphs, mathematical and circuit diagrams. Chemistry needs validated rendering. |

## Model status

| Host or model | Evidence and boundary |
| --- | --- |
| Antigravity native Gemini | Historical conversation reported the native handoff. The local transcript verifies the image tool call. Interactive routing remains host-dependent. |
| Helium Extra High | Interactive conversation observed running during this task. Its outcome is not a completed compatibility test. |
| Nemotron, Qwen | Earlier direct tool probes were partially successful on specific routes. End-to-end host routing remains unverified. |
| GPT-OSS-120B, Llama | Earlier gateway probes encountered rate limits. Interactive verification remains needed. |
| Claude Code, Codex | Offline MCP and protocol tests only. Interactive host selection remains unverified. |

Use `runtime-model-verification.md` for controlled host checks. Discovery alone does not establish invocation, image understanding or native generation. No new generation was requested here.

## Intern workflow

For ordinary requests, identify the course and resources, map each question to its own micro-module, and identify the visual learning objective. Check existing requests before preparing new ones. Ask for permission before host processing or paid generation. Claim once, import the saved file and compare it with the reference. Draft questions from the actual candidate. Show the candidate and question to a subject expert, then obtain separate upload approval. Verify the attachment on the intended question or part. Complete both review passes before creating tests. Explain pending work in plain language.

For local-only review, produce a local draft and previews without platform saves, uploads or test creation. The normal platform authoring workflow expects separate exam-question and revision-note PDFs. A single comparison PDF can support a local draft, but does not satisfy that platform job contract.

## Remaining dependencies

Expert identity is locally attested, not authenticated. Backend enforcement of provenance, approval and direct API writes remains necessary. Student rendering and nested editing need frontend integration verification. Chemistry rendering and visual classification need subject-specific validation. Model support depends on host tool forwarding and permissions. No production integration test, paid request or live generation was performed.

## Routing and installation

The combined server provides authoring, image and QA operations. Standalone QA 2.0.0 overlaps on 12 names and has different PDF and audit startup defaults. Prefer the combined server for new workflows. Keep standalone enabled for existing audits and explicit requests until interactive routing is verified. Never move an audit code between servers.

To update, quit the host normally, run the updater from a committed checkout, then open a new conversation and check discovery and readiness. Keep the state directory and Keychain entry. To go back, install the previous release tag the same way.

## Installation and verification results

The local installer `./update.sh --local` installed the committed development build `4817bd9` and was subsequently used to update the final parent-review guard and documentation. Both the combined 0.14.0 and standalone QA 2.0.0 registrations remain enabled. Antigravity was idle before normal quit and was reopened afterward. The installed server entry point is `server/dist/cli.js` under that directory.

A SHA-256 comparison of 4,396 tracked files found zero differences at installation. The installed server was then started independently over MCP stdio. Discovery returned 53 tools, including the authoring, QA, test and image tools. Readiness reported 0.14.0, signed in, production configuration. A read-only course lookup succeeded, the QA guide and synthetic PDF read succeeded, and classification selected the reference-image route. This proves the installed server responds, not that a new interactive host conversation has forwarded its calls. That check still requires a host conversation.

Read-only Biology 9700 checks found both a draft and a published A Level course. The bare exact title was refused as ambiguous. Each explicit ID with its matching status verified successfully in an isolated local state directory. Previously recorded ambiguous candidates still require local reviewer confirmation before use. No course was selected for authoring.

The full offline suite passed 304 tests. The installed multiscale and course tests passed 12 tests. Mocked workflows cover five questions with two images and one table, 50 questions with three images and three tables and four draft Focused tests, nested attachment checks, and uncertain upload and generation outcomes. These mocks do not prove platform rendering or real model behavior. The nested review fix checks each use of a candidate against its own question and answer. For parent images, pass the complete reviewed tree to review_picture_candidate as reviewed_question. Its content and child marking schemes are bound by a hash. Changes require a new review. A parent image without this binding cannot be saved.

The original job, set, review and specified candidate/request records matched the pre-install snapshot after verification. The Keychain entry was retained. No question or image upload, paid API request, push or release was performed by this task.
