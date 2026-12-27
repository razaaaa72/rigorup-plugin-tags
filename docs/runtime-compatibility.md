# Runtime compatibility check

## Runtime findings

The installed plugin remains 0.13.0 and the checkout remains 0.14.0.
The isolated project was created in Antigravity without replacing the
installed plugin. The local FreeLLMAPI desktop app was stopped. Starting
the existing app restored its listener on port 31415. An unauthenticated
model-list request returned 401. The existing BYOM client could reach the
gateway and run authenticated tool probes without exporting credentials.

## Compatibility matrix

| Model or surface | Evidence | Status |
|---|---|---|
| GPT-OSS-120B | Authenticated BYOM tool probe returned HTTP 429 with cooldown | Blocked |
| Qwen 3.6 27B | Same probe returned HTTP 429 with cooldown | Blocked |
| Llama 3.3 70B | Same probe returned HTTP 429 with cooldown | Blocked |
| Qwen 3.8 27B | BYOM tool probe returned HTTP 200 and ok=true | Partially working |
| Nemotron 3.5 Lightning | BYOM tool probe returned HTTP 200 and ok=true | Partially working |
| Qwen 3.8 Flash Next, Qwen 3.6 35B A3B, Gemma 4 26B A4B, Nemotron 3.5 Super VL, Nemotron 3 Nano Omni Reasoning | HTTP 422 on tool probe | Blocked |
| Qwen 3.5 397B, Mistral Small 3.2 24B | HTTP 429 with cooldown | Blocked |
| Nemotron 3 Ultra 550B A55B | HTTP 404 on tool probe | Blocked |
| Native Gemini | Isolated Antigravity conversation returned the matching fresh synthetic PDF code and a 0.13.0 update notice | Partially working; installed server indicated, workspace tool trace unverified |
| Claude | Offline regression coverage only | Unverified |
| Local 0.14.0 MCP | Offline stdio discovery of 39 tools and synthetic PDF read | Working offline |

A successful BYOM probe establishes a direct tool-calling response only.
It does not establish automatic selection of RigorUp tools, a completed
MCP exchange, or the upstream route when fallback is enabled. HTTP 422
and 404 do not establish that the model lacks function calling. No model
was conclusively classified as unsupported. The authenticated catalog
could not be independently enumerated through the available client.

## Changes and boundaries

The question skill, rule and MCP instructions distinguish the question server
from the read-only QA server and direct the host to use discovered server and
tool names. The QA skill also clarifies its scope. These instructions can
reduce misselection when a model receives them. They cannot force tool
registration, permission approval, model function calling, or provider
forwarding.

`record_inventory` accepts `inventory_json` as an object containing
`questions` and optional `choice_groups`. Send `total_marks` separately.
`create_tests` accepts `set_codes_json` as a JSON array of strings.
Use either the JSON alternative or the corresponding nested fields.
Both paths run the same validation and preserve the existing write safeguards.

Save replies now include structured confirmation counts and IDs. An import
response must contain a unique ID for every submitted question before it is
reported as confirmed. Lost or incomplete responses require checking the
question database before retrying. An unconfirmed outcome is not reported as
a successful save. The host can still make unsupported claims in chat, so
reviewers should use the tool result and `job_status` as evidence.

The Biology 9700 regression uses a representative archived course and real MCP
calls against a fake backend and synthetic PDFs. It checks course discovery, 50 saved questions, review,
four draft Focused tests, and rejection of an invalid save. The test driver
chooses tools explicitly. The original conversation was not replayed verbatim,
and autonomous model activation remains unverified. The full suite also covers
past-paper comprehensive tests, QA audits, duplicate rejection and interrupted
job recovery against mocked services.

## Engineering validation

The server previously accepted an HTTP success response without confirming
that each submitted question had a unique ID. The import client now checks
IDs and indexes, and distinguishes unconfirmed writes from refused writes.
Save tools return structured confirmation evidence alongside their existing
text. The server cannot prevent a host from fabricating a chat response.

Affected code includes `server/dist/api/client.js` around `importQuestions`,
`server/dist/questions/save.js` around `importReport`, and
`server/dist/server.js` around the save, inventory and test tools.
Routing guidance is in `server/dist/guidance.js` and `rules/rigorup.md`.
The generated skills are checked during the build.

`npm run build` verified 40 runtime JavaScript files. The full
`npm test` run passed **255 tests**, with zero failures or skips, using the
existing dependencies. Focused regressions cover malformed import responses,
lost responses, routing guidance, JSON alternatives, and workspace discovery.
The staged diff was reviewed manually. No independent AI review was performed.

For normal team installation guidance, see
[team installation](team-installation.md). The isolated procedure below leaves
the installed plugin unchanged.

## Prepare an isolated workspace

From the repository root, with the existing dependencies installed, run

```sh
node server/scripts/prepare-runtime-check.js /absolute/path/to/RigorUp_Check.cjs
```

The command prints a new temporary directory. Set `RIGORUP_CHECK_PARENT`
to an existing directory if the application cannot open the system temporary
directory. Open the printed folder as an Antigravity project. The workspace
bundles the local plugin under a distinct name and registers the supplied
single-tool control. It uses synthetic test endpoints, a separate state
directory, and disables update checks and the image API key. It does not
install, replace, or enable a global plugin. The global installed plugins can
still appear in the host alongside the workspace plugin.

Inspect the project's MCP panel for the workspace server and its tool list.
Use the host's normal permission flow. Call the workspace question server's
`whoami` to confirm 0.14.0 before testing the synthetic PDF. Do not sign in
to the synthetic backend. If the host denies a tool, stop and use its normal
approval UI. Do not bypass permissions. Close the test project when finished.
The printed directory can then be removed.

The provided diagnostic supports `--probe` and `--mcp`. Keep the expected
code out of the model prompt and require both the matching code and an actual
tool trace. Test only models whose routing and cost are known. Compare fresh
codes against the same prompt. If the gateway is unavailable, report the
connection failure and leave model compatibility unverified.

## Inspect an authorized gateway capture

The offline checker accepts a non-streaming OpenAI-compatible JSON
`{request, response}` pair, or an ordered array of pairs from one conversation,
on stdin.

```sh
node server/scripts/check-tool-exchange.js < sanitized-exchanges.json
```

Remove authorization headers, credentials, private messages and other
sensitive data before storing any capture. The checker prints counts and
structural issue codes without printing tool arguments, IDs or message
content. It can flag missing definitions, invalid JSON arguments, unmatched
or missing returned results and violations of a tool choice. It cannot prove the capture is
complete or that an upstream provider received it. Streaming and other API
formats need separate inspection. Never send proprietary captures to a
third-party service.

## Registration audit and updated isolated check

The global plugin directories contain `rigorup` 0.13.0 with server
`questions` and `rigorup-qa` with server `qa`. The latter is registered by
Antigravity as `rigorup-qa_qa`. Both expose identity and course tools, so a
successful identity or course call cannot establish authoring capability.
The displayed status report selected the QA server. Its summary alone cannot
establish which server the host would select for a later request.

A private backup of the relevant configuration and manifests was made in the
system temporary directory with restricted permissions. Authentication and
installed plugins were left untouched. Backups may contain credentials and
should remain private.

Generate a new test workspace with the command above. The workspace now
registers `rigorup_authoring` directly in `.agents/mcp_config.json`, with
synthetic endpoints and separate state. It does not register a second server
inside the plugin manifest directory. From the repository root run

```sh
node server/scripts/check-workspace-authoring.js /path/to/generated/workspace
```

The direct stdio handshake checks the server version, all 39 tools and the
required authoring and QA capabilities. This is independent of host discovery.
The desktop folder picker showed a disabled Open button for the new folder.
The updated workspace has not been verified inside Antigravity. Global
registrations may still be visible in the host. The host must select the
workspace authoring server by its capabilities and readiness version.

Course resolution now requires a confirmed ID for archived, partial or
ambiguous name matches. The returned candidate lines include available
metadata and IDs. The course tree prints counts computed from the returned
arrays and labels the full returned module list. The host can still shorten
its response, so routing instructions require it to label partial lists.

The build and full regression suite passed 258 tests. The mocked Biology
workflow exercises real MCP calls against a fake backend. The updated
workspace handshake discovered all 39 tools with no missing required tools.
Live model selection, host discovery and autonomous workflow execution for
this new workspace remain unverified. Previous direct provider probes do not
establish host execution.
