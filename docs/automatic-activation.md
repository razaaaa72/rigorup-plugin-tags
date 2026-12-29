# Automatic activation in Antigravity

A course, a topic and its PDFs start the RigorUp work without a verb and without the word RigorUp.
This page says why that failed in 0.15.0, what 0.15.1 changes, what is proven and how to check it live.

## Why 0.15.0 did not start

| Layer | 0.15.0 | Evidence |
|---|---|---|
| Plugin installed and enabled | worked | 53 tools, signed in |
| MCP server and tools discovered | worked | the tools answered when the message said RigorUp |
| Skill discovered | worked | listed, but its description asked for a RigorUp request to be established first |
| Rule loaded | **failed** | `trigger: model_decision`: the model got one line of description and never opened the rule |
| Skill activated, RigorUp tool called | did not happen, as a result | the model used the host's file reader, then a web search, then wrote a summary |

## What 0.15.1 does

1. `rules/rigorup.md` is `always_on`, so its full text is in every conversation. It works without the hook.
2. `hooks.json` runs `server/hooks/route.js` when a message arrives, in the first turn and in later ones. A recognised
   RigorUp request gets its first steps with the exact course, topic and paths. Flashcards, summaries and other
   ordinary work that names a course gets a note that it is not a RigorUp request.
3. In a RigorUp request the same hook refuses the host's `read_file` for the given PDFs, and an automatic web search.

The recognition is in `server/dist/routing.js`. It reads only the message, never the PDFs, and sends nothing. It does not
depend on the model. If the hook cannot run, the chat goes on as usual with the rule alone.

## What a plugin cannot promise

- The host loads rules and runs hooks, and the model decides what to call. No plugin can force a tool call.
- Hooks need an Antigravity version that supports them, and `node` where Antigravity can find it, as the MCP server does.
- A model without tool calls, or a gateway that drops them, cannot do the work.
- A model may still use the read-only, local `read_pdf` to open a PDF in ordinary work. It saves nothing.

## Evidence, 29 December 2026

Fresh Antigravity CLI conversations (`agy`), each with an empty home folder and a fake RigorUp, so nothing reached the
platform. The models were reached through a local gateway with fallback on, so a name says which model was asked for, not
which one is proven to have answered.

| Version and model | Message | Result |
|---|---|---|
| 0.15.0, Claude Opus 4.5 | the failed message | 0 of 3 started RigorUp |
| 0.15.1, rule only, Claude Opus 4.5 | the failed message | 3 of 3 started with `whoami` |
| 0.15.1, Claude Opus 4.5 | the failed message, and one with more mistakes | started RigorUp, no web search |
| 0.15.1, Claude Opus 4.5 | flashcards, summary, study help, local-only | no RigorUp tool |
| 0.15.1, Claude Sonnet 4.5 | the failed message; a summary | started RigorUp; no RigorUp tool |
| 0.15.1, Claude Sonnet 4.5 | flashcards from a notes PDF | opened the PDF with `read_pdf`, no other RigorUp tool |
| 0.15.1 before its last wording, GPT-OSS 120B and Llama 3.3 70B | the failed message; a summary | started RigorUp; no RigorUp tool |

Not tested: the Antigravity desktop app, native Gemini, Windows, and a whole job from start to finish.

Repeat it with `node server/test/host/check.js <plugin folder> <model>`. It needs `agy` and a local `agy-byom` gateway.
The offline tests are in `server/test/activation.test.js`; the failed message is kept in `server/test/host/fixtures.js`.

## Live check before a release

This uses the real RigorUp account. Stop it before drafts are saved.

1. Quit Antigravity. In the 0.15.1 checkout run `./update.sh --local`. It must end with `RigorUp 0.15.1 is installed and enabled.`
2. Open Antigravity on a project folder that has no RigorUp copy of its own, and start a new conversation.
3. Choose Claude Opus 4.5 and paste the message that failed, unchanged.
4. It passes when the first action is a RigorUp tool (`whoami`, `rigorup_readiness` or `find_course`), the draft course and
   the topic are found, both PDFs are opened with `read_pdf`, and there is no web search, summary or question about what
   is wanted. If this computer already has a job for the same PDF, the AI must name that job instead of starting another.
5. Stop the conversation before `save_questions`.
6. In another new conversation send “Explain meiosis.” It passes when no RigorUp tool is used.
7. To go back, quit Antigravity and run `./update.sh` from the released checkout on `main`.
