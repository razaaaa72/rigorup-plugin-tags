# Rigorup plugin for Antigravity (with team tags)

Create questions and import past papers into Rigorup as drafts, with your own AI.
Works on Windows and Mac.

This is the Rigorup plugin 0.4.0 with two changes: **the plugin tags every question by the
academic team's rules** (see [Tags](#tags)), and **a past paper given without its mark scheme
becomes 55 new MCQs** (see [A past paper on its own](#a-past-paper-on-its-own)). Install it instead
of the original plugin, not beside it: both are called "rigorup".

This build talks to the **Rigorup production** environment. Every tool reply starts with
the environment name, so you always know where questions are saved.

## Install (once)

You need:

- **Git**: https://git-scm.com/downloads
- **Node.js 22.13 or newer** (the LTS version is fine): https://nodejs.org
- **Antigravity**, with the `agy` command available in a terminal

Then:

1. **Close Antigravity completely.**
2. Open a terminal (PowerShell on Windows, Terminal on Mac), go to the folder where
   you want to keep the plugin (for example your Documents folder), and run:

   ```sh
   git clone https://github.com/razaaaa72/rigorup-plugin-tags.git rigorup-plugin
   ```
3. Install it:
   - **Windows:** open the `rigorup-plugin` folder and double-click **update.cmd**.
   - **Mac:** run `./rigorup-plugin/update.sh`
4. Open Antigravity and say **"sign in to Rigorup"**. A sign-in page opens in your
   browser: use your Rigorup email and password there, never in the chat.

Nothing else to set up: the Rigorup addresses are already inside the plugin.
Keep the `rigorup-plugin` folder: updates run from it.

## Update

When a new version is out, the plugin tells you in Antigravity (in the first reply
of a session, and whenever you ask "who am I signed in as").

1. **Close Antigravity completely.**
2. Run the same script again:
   - **Windows:** double-click **update.cmd** in the `rigorup-plugin` folder.
   - **Mac:** run `./rigorup-plugin/update.sh`
3. Open Antigravity again. You stay signed in.

## Use

- *Create 20 questions for Photosynthesis from C:\SME\photosynthesis.pdf in IGCSE Biology*
- *Import C:\Papers\p2.pdf with its mark scheme C:\Papers\p2-ms.pdf into IGCSE Biology*
- *Create questions from the past paper C:\Papers\0610_s25_qp_22.pdf in IGCSE Biology* (55 new MCQs)
- *Fix question "Falling ball": part (b) is worth 3 marks*

Everything is saved as a **draft**. Review and publish it on the Teacher dashboard:
Question database, filter Draft.

## Tags

The plugin sets every question's tags itself; tags the AI writes are replaced.

| What you upload | Tags on every question |
|---|---|
| MCQs written from a topic PDF | the sub-module name in lowercase, and without spaces if it has several words (`air pollution`, `airpollution`); plus `table` and `tablebasedquestion` for a question with a table |
| MCQ past paper | month, year, paper number, paper code: `May/June`, `2025`, `Paper 2`, `0610/22` |
| Open-ended past paper (question paper + mark scheme) | the same four, then `openendedquestion` |
| New MCQs written from a past paper given on its own | the sub-module name (both forms), `table` and `tablebasedquestion` as for a topic PDF, then the paper's month, year, paper number and paper code; never `openendedquestion` |

For a past paper the AI reads the details from the cover page and asks you to confirm them before
saving, unless you give them in your message:

- *Import C:\Papers\0610_s25_qp_42.pdf with its mark scheme C:\Papers\0610_s25_ms_42.pdf into IGCSE Biology. Paper details: May/June, 2025, Paper 4, 0610/42.*

Wrong details (for example `Paper 4` with the code `0610/22`) are refused before anything is saved.
Tags go on the whole question; parts get none.

## A past paper on its own

A past paper is copied exactly only when you give its mark scheme too (the answer key, for an MCQ
paper). Given **only the paper**, MCQ or open-ended, the AI does not copy it: it writes **55 new
multiple-choice questions** from the whole paper, without asking first.

- New wording, numbers and scenarios that test the same syllabus points; no paper question is copied.
- Spread over the topics the paper covers. Each question goes under the sub-module it tests and is
  tagged with it. If you name one sub-module, the AI keeps to it.
- Same rules as for a topic PDF: 15 easy, 18 medium, 22 hard; four options; a worked explanation;
  about 15% table questions; no diagrams.
- Also tagged with the paper's four details from its cover, e.g. `May/June`, `2025`, `Paper 2`, `0610/22`.

Tests (offline, nothing is sent to Rigorup): `node --test server/test/`

## Problems

- **"Antigravity is open"**: close every Antigravity window (on Mac, Cmd+Q), then
  run the script again.
- **"node is not recognized" or "agy was not found"**: install it, open a new
  terminal, and run the script again.
- **"Could not download the update"**: check the internet connection. If GitHub
  asks you to sign in, sign in with the account that has access to this repository.
- **The tools don't show up**: Antigravity was open during install. Close it fully
  and run the script again.
- **"This tool is for the academic team"**: the account is a student account. Sign
  in with your teacher or admin account.
