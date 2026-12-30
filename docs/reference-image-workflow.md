# Reference image workflow

> **0.16.0:** a person approves on the approval page (`request_human_approval`) and signs with a RigorUp password. Where this
> page says that an approval is recorded in chat or by `review_picture_candidate`, that call now only prepares the request.
> See [the workflow for interns](image-workflow-for-interns.md).

Released in 0.15.0. The sections below record how it was built and checked before the release.

See [controlled runtime verification](controlled-runtime-verification.md) for the latest evidence and installation status. Historical findings below retain their original scope.

## Outcome and scope

Local implementation on branch `fix/reference-image-workflow` in the separate worktree. The existing plugin installation and the original working tree were left untouched. No commit, push, release, production upload, paid generation or external source-image transfer was performed.

The earlier audit found that the Google-only generation tool could upload by default and that generating again after reviewing a preview could upload different bytes. The existing save validation checked storage URL prefixes without tracking the reviewed candidate. The original PDF crop and drawing paths remain available.

## Architecture

1. Read the PDF and select the figure bounds with the existing PDF tools. `classify_picture_reference` combines the supplied visual description with an optional local crop's continuous-tone signal. It routes photographs, micrographs, specimens and realistic apparatus to reference images. Graphs, mathematical, circuit and scientific diagrams can use drawing. Ambiguous or conflicting evidence needs visual review.
2. `generate_reference_picture` selects one explicit provider after the caller confirms approval for processing and possible charges. The provider adapter accepts a PNG reference and a visual brief. There is no automatic provider fallback. Alternatively, `import_picture_candidate` imports a locally saved Antigravity or manual image with the same PDF provenance.
3. `CandidateStore` stores the source, normalized full-resolution PNG and JSON metadata under the configured local state directory. Each candidate has a UUID and SHA-256. Metadata records the PDF path and hash, page, crop, source hash, brief, kind and provider. Previews are downscaled for display. The full-resolution candidate remains available at the returned local path. An identical source image is rejected as an adapted candidate.
4. `inspect_picture_candidate` shows both previews again. `review_picture_candidate` requires an explicit human decision, notes, question text and expected answer. Realistic images require a subject expert to confirm assessed features, labels, scale and answer consistency. No magnification is synthesized by the workflow.
5. After separate upload approval, `upload_picture_candidate` verifies hashes and uploads the exact stored PNG without regenerating it. A lock and pending state prevent automatic duplicate uploads when the outcome is uncertain. A successful upload is reused.
6. Attach the returned URL to the intended question or part. `verify_picture_attachment` checks flat and nested payloads and compares the reviewed text and answer on the same node. Structured answers need manual comparison. Existing save and correction validation still checks storage URLs. The save tools do not automatically invoke the scientific review check.

### Source locations

| Area | File and line |
| --- | --- |
| Classification, raster evidence, review, hashes | `server/dist/pictures/workflow.js:13,62,116,130,140,156` |
| Provider adapters and configuration | `server/dist/pictures/providers.js:57,120` |
| MCP lifecycle and upload | `server/dist/pictures/tools.js:29,44,55,61,74,82,94,119` |
| Legacy Google route and drawing guard | `server/dist/server.js:1222,1256` |
| URL validation for saves and corrections | `server/dist/questions/save.js:6`, `server/dist/server.js:1145,1670,1889` |
| Guidance and generated skill | `server/dist/guidance.js:131,410`, `skills/rigorup-questions/SKILL.md` |
| Existing crop, draw and Google implementation | `server/dist/pdf/reader.js`, `server/dist/pictures/draw.js:403`, `server/dist/pictures/generate.js:12` |

The tracked runtime is JavaScript under `server/dist`. The plugin registers the tools through its existing MCP server. The separate FastAPI parser, Teacher frontend, production configuration and installed plugin caches were not changed.

## Provider compatibility

Capabilities below are documented capabilities plus local adapter tests. No live provider request was made. Account access, actual returned files, visual fidelity and billing remain unverified.

| Provider | Reference input and output | Local integration | Free or paid |
| --- | --- | --- | --- |
| Antigravity host | Google documents a built-in image subagent that accepts workspace references and saves assets | Import a local file with `origin: antigravity`. The MCP server cannot invoke the host subagent. | May be available under host plan and quota. No separate API key needed for import. Host processing may be external. |
| Google Gemini | Documented image input and image output through Interactions | Existing Google adapter, including its existing secure key setup. Mocked locally. | Paid default Nano Banana 3; check model-specific tiers. |
| OpenAI | Image edits accept a reference and return base64 image data | Multipart edits adapter, default `gpt-image-2.6-sunburst`. Mocked locally. | API billing separate from a ChatGPT subscription. |
| Black Forest Labs FLUX | FLUX.2 Pro documents image editing and asynchronous result polling | Reference request, restricted polling and image download. Mocked locally. | Paid hosted API. |
| Hugging Face | Image-to-image task accepts base64 input and returns raw image bytes | Explicit HTTPS HF endpoint and token. Model and endpoint must support the task. Mocked locally. | Free account has no included Inference Providers credits in current pricing. Hosted endpoint compute can cost extra. |
| FreeLLMAPI | Documents JSON image edits for Cloudflare FLUX.2 and AI Horde, with base64 output | Loopback gateway, explicit model, no automatic model selection by this plugin. Mocked locally. Gateway installation and upstream settings were not verified. | Depends on upstream quotas and hosting. AI Horde can have long queues. |
| Local FLUX.2 Klein 4B | BFL documents Apache 2.0 weights and reference support | No direct local inference adapter. A locally generated raster can be imported manually. | No per-call API charge for self-hosting. GPU, electricity and setup still cost money. Check the model license. |

The Antigravity documentation describes a host-controlled image subagent. Whether a particular Nemotron, Qwen, Gemini or other selected model can invoke it depends on the host's available tools and model configuration. No such host was available in this session for an end-to-end test. The MCP tools use ordinary schemas and do not depend on a specific chat model. Tool calling and image-subagent access must still be checked in each host. Do not send a source to a host subagent without approval.

FreeLLMAPI documents an 8 MB per-image limit and a 512 × 512 limit for its Cloudflare FLUX.2 input. Configure a compatible pinned model and disable upstream fallback where possible. The gateway can route internally, so pinning alone does not prove that every request remains with one upstream. Its long-queue workflows may exceed the adapter's timeout.

## Estimated costs

Approximate INR using ₹93.3745 per USD, the [RBI/FBIL reference rate](https://rbi.org.in/home.aspx) shown on 28 December 2026. Prices and availability can change. Taxes, currency conversion fees, retries, input tokens and rejected candidates can increase the total.

| Option | Published basis or example | Approximate INR |
| --- | --- | --- |
| Antigravity | Included usage depends on the host plan and quota | No separate per-image quote verified |
| Gemini Nano Banana 3 | $0.0336 standard 1K output, plus input | ₹3.14 output |
| OpenAI Sunburst | Standard image input $4 and output $15 per million tokens. Illustrative 1,000 input and 1,000 output image tokens | ₹1.77 plus text input, actual token counts vary |
| FLUX.2 Pro | Editing from $0.045 per MP | ₹4.20 per MP starting estimate |
| FLUX.2 Klein 4B | Hosted editing from $0.014 | ₹1.31 starting estimate |
| Hugging Face | Provider or endpoint pricing varies | $0.01 would be ₹0.93, illustrative only |
| FreeLLMAPI | Gateway and upstream costs vary | No fixed price |
| Local model | Hardware and operating costs | No per-call API fee |

Sources are [Google pricing](https://ai.google.dev/gemini-api/docs/pricing), [OpenAI pricing](https://developers.openai.com/api/docs/pricing), [BFL model costs](https://help.bfl.ai/articles/7986977817-what-are-the-costs-associated-with-using-your-models), [HF pricing](https://huggingface.co/docs/inference-providers/main/pricing), and [BFL model licenses](https://help.bfl.ai/articles/7655484417-what-flux-models-are-available). The OpenAI estimate is an arithmetic example, not a quote for a particular image size.

## Configuration and use

The existing Google configuration remains available. Other adapters read these environment variable names from the MCP server process. Supply credentials through the host's secure configuration mechanism and never put values in source control.

- OpenAI `RIGORUP_OPENAI_IMAGE_KEY`, optionally `RIGORUP_OPENAI_IMAGE_MODEL`
- BFL `RIGORUP_BFL_IMAGE_KEY`
- Hugging Face `RIGORUP_HF_IMAGE_TOKEN` and `RIGORUP_HF_IMAGE_ENDPOINT`
- FreeLLMAPI `RIGORUP_FREELLMAPI_URL`, `RIGORUP_FREELLMAPI_KEY` and `RIGORUP_FREELLMAPI_IMAGE_MODEL`

The gateway URL must be loopback. Hugging Face endpoints must use an allowed Hugging Face HTTPS host. These settings do not enable generation without explicit per-call processing consent.

For Antigravity, ask the host to save the candidate locally only after approval for any external processing. Pass its absolute path, PDF crop and brief to `import_picture_candidate`. Inspect, obtain a subject expert's decision, and only then request upload. A host model can use this route without a separately configured image API key if its host exposes the image subagent.

## Tests

No exam-paper picture is kept in this repository: past-paper images are copyrighted, so the tests draw their own.

`npm run build` passed with 44 JavaScript files checked. `npm test` passed 281 tests with no failures. Tests cover provider request and response shapes with mocks, safe polling, no automatic retry, preview and upload consent, exact-byte upload, tampering, unchanged-source rejection, nested and flat attachments, scientific review and changed question text, SVG refusal and existing plugin regressions. An initially failing test exposed unvalidated string URLs in nested image arrays and was fixed. A skill-size regression was also corrected and retested.

## Recommendation and limitations

Start with the Antigravity import route if the host provides it and its processing terms are acceptable. For an API-backed comparison, evaluate FLUX.2 Pro and OpenAI image edits alongside the existing Gemini route once a reviewer authorizes a small reference set and budget. Select using expert assessment of anatomical fidelity, labels, answerability and cost per accepted image. No provider has been demonstrated scientifically superior here.

The classifier uses text and a tonal heuristic, not a trained visual classifier. It cannot reliably identify all image types or distinguish shaded diagrams from photos. The host must supply an accurate description and crop. The drawing guard needs reference metadata and cannot detect omitted references. Scientific review is a recorded human attestation, not automated scientific verification or authenticated expert identity. Save tools permit existing storage URLs without a local review record. Local provenance is not persisted to RigorUp. Live provider responses, Antigravity model compatibility, real storage uploads and end-to-end question rendering remain untested.

Documentation consulted include [Antigravity image generation](https://antigravity.google/blog/nano-banana-3/), [Antigravity model configuration](https://antigravity.google/docs/sdk/models/), [Google image generation](https://aistudio.google.com/docs/image-generation), [OpenAI image generation](https://developers.openai.com/api/docs/guides/image-generation), [BFL editing](https://docs.bfl.ai/flux_2/flux2_image_editing), [HF image-to-image](https://huggingface.co/docs/inference-providers/tasks/image-to-image), and [FreeLLMAPI REST documentation](https://github.com/emmgmm/FreeLLMAPI/blob/main/docs/en/api/01-rest-api.md).

## Follow-up validation and host inspection

The save and correction tools now check local receipts for new image URLs. Crop and draw uploads register receipts. Reviewed candidates are checked against their stored hashes and the question and answer on the same node. Existing URLs in a saved question remain usable during correction. Unknown new URLs are refused, including direct storage URLs. Legacy images can still be used in their existing questions. Existing images reused in a new question need a crop or draw receipt or a reviewed candidate. Local receipts cannot establish the origin of images uploaded outside this plugin.

The perceptual check compares normalized luminance at several crop sizes after resampling. It flags and rejects high correlation, including many changes in brightness, contrast, size and compression. It is a heuristic and can miss geometric changes or reject similar specimens. Expert review remains necessary.

The installed Antigravity app and local builtin skill directory were present. No Antigravity process or native image tool was exposed to this session. Native reference editing, local save, and invocation by Nemotron 3 Ultra, Qwen or Gemini could not be verified. Account quotas and costs could not be established. The host documentation describes image generation, but installation alone does not establish access. No image was sent to the host.

The local gateway at 127.0.0.1:31415 and localhost:31415 refused connections to health and model endpoints. No image model inventory, editing support, quota, resolution or routing could be verified. No generation was attempted. The previously documented gateway adapter remains available for a configured running gateway.

No verified free generation route was available. No genuine generated comparison was produced for acorns, stem or leaf cross sections, specimens or apparatus. The earlier tone adjustment is a transport demonstration only and must not be used as generation evidence.

The complete local regression suite passed 283 tests. New tests cover perceptual similarity, unverified URLs, reviewed question matching and the existing image workflow. Fixture receipts simulate trusted uploads for unrelated regression tests. No paid calls or production writes were made.
