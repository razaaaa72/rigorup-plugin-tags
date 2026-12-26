# Compatibility and classification investigation

## Findings and scope

The previous `save_questions` path validated `payload_json.paper` but passed
`args.paper` to the set recorder. JSON-only adapted paper saves were recorded
as topic sets, so `create_tests` entered Focused selection. Offline regression
tests reproduced the failure. Version 0.14.0 classifies from the validated paper
job and retains its paper identity on every batch. Supplied metadata must match.

`recover_paper_job` repairs local set classification only after checking the
job, inventory, course, unique saved IDs, backend ownership and paper tags.
It preserves question IDs, reviews and mappings. `create_tests` also applies
this verification to supplied legacy sets. Missing or conflicting evidence
blocks repair. No live incident records were accessed.

The earlier skill descriptions depended heavily on explicit RigorUp wording.
The new routing instructions cover course codes, PDFs, uploads and continuation
in established RigorUp context. The MCP handshake now supplies concise routing
instructions; `workflow_guide` provides the detailed academic rules on demand.
The host remains responsible for selecting and executing tools. A server cannot
force a model to call a tool or prevent a host from inventing a chat response.

The installed Antigravity plugin and its recorded source checkout were both
0.13.0. The source checkout was clean on main at 99e2839, with its local
origin/main also at that commit. The remote main was ee0fc969 and the remote
v0.13.2 tag existed. The installed updater was configured to check for tags.
The checker only reports updates when its Git request succeeds. It does not
install them. The scripts pull the source branch and run `agy plugin install`.
There is no evidence establishing whether an update notice appeared in the
old session. The installed plugin was left untouched during this work.

## Capability matrix

| Model or provider | Discovery | Tool calls | Structured arguments | Multi-step | PDF | Vision | Resume | Evidence |
|---|---|---|---|---|---|---|---|---|
| Antigravity | Installed plugin and cached tools observed | Unverified live | Unverified live | Unverified | Server reads PDFs | Host dependent | Local records | Installed 0.13.0, checkout tested offline |
| FreeLLMAPI / GPT-OSS-120B | Gateway metadata advertises tools | Unverified live | Unverified live | Unverified | Server reads PDFs | Text input configured | Same state directory and working tools required | Local BYOM metadata reports 104857 context and 32768 output tokens, which are configuration values |
| Claude Code / Desktop | Manifest and launcher tested offline | Unverified live | Offline MCP tests only | Unverified | Server reads PDFs | Host dependent | Local records | Offline launcher and MCP tests only |
| Gemini | Unverified | Unverified | Unverified | Unverified | Server reads PDFs | Endpoint dependent | Requires working MCP | No live model evaluation |
| Claude | Unverified | Unverified | Unverified | Unverified | Server reads PDFs | Endpoint dependent | Requires working MCP | No live model evaluation |
| GPT / other OpenAI-compatible endpoints | Unverified | Unverified | Unverified | Unverified | Server reads PDFs | Endpoint dependent | Requires working MCP | No live model evaluation |
| DeepSeek, Qwen, Kimi, GLM, Llama | Unverified | Unverified | Unverified | Unverified | Server reads PDFs | Endpoint dependent | Requires working MCP | No live model evaluation |

The server supports native objects and validated JSON-string fallbacks for
question saves, tree saves, diagnostic blueprints and review arrays. JSON
parsing does not bypass academic validation. Smaller batches reduce output
pressure. Local job, set and review records are protected by local locks and
job revisions. These locks do not coordinate different computers. Backend
name checks provide additional protection but cannot guarantee distributed
exactly-once writes.

## References

- [Google Antigravity plugins](https://antigravity.google/docs/plugins/)
- [Claude Code plugin updates](https://code.claude.com/docs/en/plugins/install)
- [FreeLLMAPI API documentation](https://github.com/apollodb/FreeLLMAPI/blob/main/docs/api.md)
- [OpenAI GPT-OSS tool use](https://deploymentsafety.openai.com/gpt-oss/agentic-tool-use)
- [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk)

Upstream documentation describes intended behavior. It does not verify the
installed gateway's routing or any particular model response. No paid model
probes or live platform writes were performed. A synthetic Antigravity probe
with `gpt-oss-120b` selected returned `TOOL_UNAVAILABLE` without a visible
RigorUp `read_pdf` trace. The installed plugin was 0.13.0. The UI did not verify
which provider served that request. Version 0.14.0 remains untested in that host.
