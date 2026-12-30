# Intelligent image workflow

> **0.16.0:** a person approves on the approval page (`request_human_approval`) and signs with a RigorUp password. Where this
> page says that an approval is recorded in chat or by `review_picture_candidate`, that call now only prepares the request.
> See [the workflow for interns](image-workflow-for-interns.md).

See [controlled runtime verification](controlled-runtime-verification.md) for the latest evidence and installation status. Historical findings below retain their original scope.

## Scope and evidence

Development stays on `fix/reference-image-workflow`. The runtime is shipped JavaScript in `server/dist`. The installed plugin, FreeLLMAPI, backend, frontend and production data were left untouched. No generation, platform upload or billing activation was performed.

The earlier work already provided PDF crops, diagrams, provider adapters, candidate storage, human review, exact stored PNG uploads and save-time checks for new URLs. The installed cache inspected at 0.13.2 lacks the new picture tools. The Antigravity CLI listed enabled RigorUp 0.13.0. The development manifest is 0.14.0. These are separate observations and do not establish which server an existing conversation has loaded. Start a new session after installation and inspect MCP discovery.

## Workflow

1. Inspect the PDF figure and classify its educational purpose. The classifier combines the supplied description with an optional raster signal. It is not a vision model. Uncertain figures and unsupported precise structures need review. Use structured tables and deterministic drawings where appropriate.
2. Call `prepare_picture_request` with a raster path or PDF crop, job, target, kind, brief, required features, prohibited changes and checklist. Description mode sends no source pixels to Google. Reference mode uses the saved crop. The local source and original file hashes are retained.
3. For a host route, obtain permission for the host's processing, claim once with `claim_host_picture_request`, invoke the host's native generator if available and import the saved raster using `import_prepared_picture`. Use only the saved crop for an authorised reference. Do not invent a generator or retry an uncertain call. The plugin cannot invoke a private host tool itself.
4. For Google, obtain explicit approval for the precise model, data and credible cost estimate before `generate_prepared_google_picture`. It makes one request with no fallback. The supplied budget is a reviewer attestation and cannot enforce a Google billing ceiling. The result is preview-only.
5. Inspect both images. A subject expert checks the actual assessed structures, orientation, labels, scale and question and answer using `review_picture_candidate`. For flagged regions the reviewer must also confirm originality. Never invent scale or magnification. Do not use a simulation as authentic experimental evidence.
6. After separate approval, `upload_picture_candidate` uploads the exact reviewed PNG. Attach the URL to the correct node and verify with `verify_picture_attachment`. Save checks the reviewed question and answer for tracked candidate URLs. Existing legitimate attachments remain usable in their existing questions.
7. For recovery, use `list_picture_requests` and `picture_request_status`. A pending request may have reached its provider. Check the upstream outcome before making another request. A stale lock after a process crash requires local investigation. Existing question and test recovery tools still apply.

New MCP tools are prepare_picture_request, picture_request_status, list_picture_requests, claim_host_picture_request, import_prepared_picture and generate_prepared_google_picture. Existing import, review, upload and save tools remain available.

## Provider and host compatibility

| Route | Evidence | Limits |
| --- | --- | --- |
| Antigravity native | Historical local synthetic specimens and previews exist. Previous reports describe native generation and local JPEGs. | No native generator was exposed to this session. Host invocation and image-specific quotas are unverified. Exact backend model unknown. Host-assisted import is tested offline. |
| Google Gemini Nano Banana 3 | Configured key returned HTTP 200 from the model metadata endpoint for `gemini-nano-banana-3`. Official documentation describes image generation and editing. | No generation was authorised. Billing tier, Interactions execution, quota and output quality remain unverified. Paid tier required in the published pricing table. |
| OpenAI | Existing adapter posts an image to the edits endpoint. Offline transport tests pass. | No live key or model access verified. Paid usage needs separate approval. |
| Black Forest Labs FLUX | Existing adapter sends a reference and polls the hosted FLUX.2 Pro route. Offline tests cover polling and URL restrictions. | No live generation or pricing verified. |
| Hugging Face | Existing adapter targets a configured image-to-image endpoint. Offline response tests pass. | Provider task and endpoint support vary. Dedicated endpoints can incur cost. |
| FreeLLMAPI | Existing adapter requires an explicit gateway model. | Historical gateway failures remain unresolved. No live image model or reference support established. |

Nemotron, Qwen, Gemini, Claude and other tool-calling hosts can use the same MCP handoff schema when their host forwards calls correctly. No live cross-model generation was verified. A reasoning model does not identify the image backend. Native generation and quotas depend on the host.

Prefer an available, authorised host route when it demonstrably generates a suitable image within included usage. Google is the next candidate for a controlled evaluation once billing and budget controls are verified. No route has been established as scientifically superior.

## Google readiness and cost

A metadata-only authenticated GET succeeded. No source image was sent and no generation endpoint was called. The metadata listed generateContent, countTokens and batchGenerateContent. This does not prove Interactions access or billing activation. The adapter uses the documented v1beta Interactions endpoint and API revision 2026-05-20. Its current output request is one 1K PNG. There is no search grounding or automatic retry.

[Official pricing](https://ai.google.dev/gemini-api/docs/pricing#gemini-nano-banana-3) lists standard input $1.50 per million tokens, text and thinking $7.50 per million and 1K image output $0.0336. Batch lists half those rates and $0.0168 per 1K image. Batch is a pricing comparison, not an implemented batch endpoint. INR figures below use an illustrative fixed exchange rate of ₹93.3745 per USD. Taxes and exchange fees are excluded.

| Images | Standard image output | Batch image output | Standard example total |
| ---: | ---: | ---: | ---: |
| 1 | ₹3.14 | ₹1.57 | ₹3.77 |
| 3 | ₹9.41 | ₹4.71 | ₹11.30 |
| 10 | ₹31.37 | ₹15.69 | ₹37.68 |
| 50 | ₹156.87 | ₹78.43 | ₹188.38 |
| 100 | ₹313.74 | ₹156.87 | ₹376.77 |
| 500 | ₹1,568.69 | ₹784.35 | ₹1,883.83 |
| 1,000 | ₹3,137.38 | ₹1,568.69 | ₹3,767.66 |

Example total assumes 2,000 input tokens and 500 text/thinking tokens per image. Actual token usage varies. Image output alone is not a maximum. No reliable hard ceiling for thinking charges was established, so the proposed ₹10 total budget is not yet guaranteed. No paid test was run. Before a live test, verify billing and a credible upper bound, then obtain explicit approval for Google to process `dicot_stem_ts_micrograph.png` from the authorised synthetic runtime folder. Never send original examination material without permission.

Google's pricing page distinguishes paid and free data use. Review [terms](https://ai.google.dev/gemini-api/terms), [billing](https://ai.google.dev/gemini-api/docs/billing) and [rate limits](https://ai.google.dev/gemini-api/docs/rate-limits) before team deployment. Account-specific limits and retention were not verified. Central server-side credentials and project-level spending controls are recommended for team use.

The proposed synthetic reference is `dicot_stem_ts_micrograph.png`, 1024 × 1024, 2,027,890 bytes. Its original file SHA-256 is `b13ff27558cd3d209141e27a4adc377f4379c17fac33f6d48604670b50a1caf3`. A reference-assisted request would send its normalized PNG pixels and the scientific brief to Google. Description mode sends only the brief. The tool binds approval to the normalized source hash and configured model.

## Originality and scientific checks

Exact normalized image hashes and global luminance correlation reject identical and many tone-adjusted copies. A local patch screen checks rotations and reflections and flags multiple highly correlated regions for explicit expert review. It is a heuristic, not proof of originality. It can miss scaled or cropped details and flag common textures. Thresholds are not calibrated for all subjects.

On the historical synthetic acorn reference and saved generated candidate, global similarity was 0.435 and the region screen found 3 of 14 eligible patches with maximum correlation 0.994. This is consistent with the reported repeated detail and warrants review. The historical preview's other embedded images matched the saved candidate, so they are not independent references. Synthetic texture tests cover reflected and independent images. No private source images were added to the repository.

Human review records the exact question and answer and requires confirmation of assessed features, labels, scale and answer consistency. A subject-expert designation is required for realistic images. The software cannot authenticate expertise or determine anatomical correctness. Independent blind solving and visual confirmation remain human or host tasks. Structured answers may require manual review.

## Offline verification

Run `npm --prefix server run skill`, `npm --prefix server run build` and `npm --prefix server test` from the plugin root. There are no lint or type-check scripts. Tests exercise MCP discovery, local request recovery, provider transport mocks, preview and upload gates, regional flags, and flat and nested attachment checks. A mocked 50-question run includes three image attachments, three tables and four draft Focused tests. These are simulated platform writes and review attestations. They do not establish live generation, real expert review, or platform rendering.

## macOS installation and rollback

These steps are for a separately authorised local installation. Close Antigravity with Cmd+Q. From this committed worktree run `./update.sh --local`. The installer validates the committed runtime and installs it through the Antigravity CLI. Reopen Antigravity in a new session, inspect the loaded MCP tools and run `rigorup_readiness`. Keep the RigorUp state directory and sign-in intact. No installation was performed for this work.

For rollback, create a separate worktree at the previous commit with `git worktree add --detach ../rigorup-rollback 83411a3`. Close Antigravity and run `./update.sh --local` from that checkout. Reopen and verify readiness. This changes the installed plugin only when explicitly run.

## Intern prompts

“Use the supplied revision notes to create the requested questions. Prepare realistic images where the learning objective needs them, show each candidate for subject review, and leave unresolved images pending. Resume existing work before generating anything again.”

Controlled host check

“Using only the authorised synthetic stem image, prepare one local candidate. If your native image generator supports reference input, invoke it once after permission, save the image locally and import it for review. Report the tool actually used and any failure. Do not upload or retry.”

## Remaining work

Live Google generation, host-native invocation across reasoning models, account quotas, and scientific review of genuine generated specimens remain unverified. No paid or native generation was run. Full automatic visual classification, validated chemistry rendering, robust multiscale object matching and authenticated expert approvals need further work. Production-side enforcement of provenance and review, student rendering and edit controls require backend and frontend verification. Existing local approval records cannot secure writes made directly outside this plugin. Team deployment needs security review, shared credential and budget controls, and an authorised staging integration test.
