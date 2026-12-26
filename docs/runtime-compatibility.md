# Runtime compatibility check

## Findings

The installed Antigravity RigorUp plugin remains **0.13.0**. The development
checkout and isolated workspace bundle remain **0.14.0**. No installed plugin,
authentication settings, or production data were changed.

The user reported that native Gemini returned the correct synthetic PDF code
and GPT-OSS-120B returned `TOOL_UNAVAILABLE` with the same prompt. The
Antigravity plugin panel confirmed the installed version and its one configured
MCP server. The separate RigorUp QA plugin was also installed.

An isolated CLI trace with GPT-OSS-120B requested `read_pdf` from
`rigorup-qa`. Antigravity rejected that call as `invalid_args` because
`read_pdf` was not enabled for that server. This is evidence of server
misselection in that trace. It does not establish the cause of the earlier
GUI response. A separate single-tool control reached a permission check and
was denied before execution. No control result was obtained.

The local BYOM configuration advertised tool support for three FreeLLMAPI
models. Direct `test-tools` checks for GPT-OSS-120B, Qwen 3.6 27B and
Llama 3.3 70B all failed with a connection refusal at the configured local
gateway. Consequently, the provider request, `tool_choice`, `tool_calls`
and returned tool messages could not be inspected at the gateway. A selected
model name or configured capability flag does not prove the upstream route.
Fallback routing was enabled in the observed configuration.

The isolated plugin passed static Antigravity validation. Its server was
connected over stdio in an offline MCP test, which reported version 0.14.0,
discovered 39 tools and read a synthetic PDF. The interactive CLI requested
sign-in, and the desktop folder picker timed out before opening the workspace.
Discovery of all 39 tools **inside the Antigravity app** remains unverified.
The desktop installation was left unchanged.

## Compatibility matrix

| Model or surface | Observed evidence | Status |
|---|---|---|
| Native Gemini in Antigravity | User reports correct synthetic code on installed 0.13.0 | User-reported result; full tool trace not independently verified |
| GPT-OSS-120B through FreeLLMAPI | User reports TOOL_UNAVAILABLE; separate CLI trace selected the QA server and received invalid_args | No successful tool execution established; upstream route unverified |
| Qwen 3.6 27B through FreeLLMAPI | Direct tool check failed to connect to the local gateway | Not verified |
| Llama 3.3 70B through FreeLLMAPI | Direct tool check failed to connect to the local gateway | Not verified |
| Claude | Existing offline launcher and MCP regression tests | Live model execution not verified |
| Local 0.14.0 MCP server | Stdio discovery of 39 tools and successful synthetic read_pdf | Verified offline only |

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
and autonomous model activation remains unverified.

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
