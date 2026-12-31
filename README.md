# Rigorup plugin for Antigravity and Claude (with team tags)

Create and review questions, make open-ended questions from past papers, build diagnostic drafts and audit existing courses
with your own AI, then make Focused and Comprehensive tests.
Available for Windows and Mac. Windows end-to-end validation is pending; see [the Windows check](docs/windows-validation.md).

This is the combined RigorUp plugin 0.16.0. One installation includes question authoring, paper imports,
diagnostic tests and read-only course QA.

**0.16.0** holds every picture of the source to its own kind: a photograph or micrograph cannot be skipped or replaced
with a drawing, no test is made while one is open, and each job ends with a quality report. See
[source pictures and the quality report](docs/source-picture-enforcement.md).

**0.15.1** starts by itself in Antigravity: a message with only the course, the topic and the PDFs is enough, with
spelling mistakes and without the word RigorUp. Flashcards, summaries and study help stay ordinary requests. See
[automatic activation](docs/automatic-activation.md).

**0.16.0** checks in the server that a photograph or micrograph gets a picture of its own kind, that
every explanation has the fixed format before any test is made, and that approvals come from a person who signs on a page.
It also makes questions for one sub-module from a textbook. See the [supervised trial](docs/supervised-trial.md),
[pictures for interns](docs/image-workflow-for-interns.md), [release notes](docs/v0.16.0-release.md) and [Windows check](docs/windows-validation.md).

**0.15.0** carries a job through on its own: give it the course and the PDFs, and it stops only for what needs a
person (a name that matches several courses, a missing PDF, an expert's approval of a generated photo, anything paid,
publishing). It counts picture questions correctly in PDFs whose sections restart at 1, verifies references beside
numbered lists, keeps a question's reference when it is fixed, and continues jobs started in 0.14.0.

**0.14.0** fixes adapted paper classification for JSON inputs, repairs verified legacy
set records, and adds read-only readiness and job verification. Use
`workflow_guide`, `rigorup_readiness`, `job_status` and `recover_paper_job`
when a host supports MCP tool calls. Local files never establish platform uploads.
See [team installation and recovery](docs/team-installation.md) and the
[compatibility investigation](docs/compatibility-investigation.md).


- **The plugin tags every question by the academic team's rules** (see [Tags](#tags)).
- **Read-only QA audits check every course question** and export a workbook containing only questions
  with supported errors (see [QA audits](#qa-audits)).
- **What each job needs** (0.13.0; the specification is optional, except in a QA audit):

  | Job | PDFs needed |
  |---|---|
  | Multiple-choice questions and their Focused tests | the topic's exam questions and revision notes |
  | Open-ended questions | the past paper and its mark scheme |
  | Diagnostic test | the past paper |
  | QA audit of a course | the specification and the course structure |

- **A multiple-choice paper can be used for open-ended questions** (0.13.2): give it with its mark scheme like any
  other past paper. Its questions stay multiple choice (see [Which paper to use](#which-paper-to-use)).
- **No sets of new MCQs from past papers** (0.13.0): a past paper is refused as the exam questions or revision notes
  of new MCQs, and no Practice Paper tests are made.
- **A paper interrupted by a crash is continued, not made twice** (0.13.1): see [If a chat stops](#if-a-chat-stops-with-an-error).
- **A past paper keeps its own format** (0.9.0): every question and part is accounted for, and by
  default the paper is adapted with new wording, values and an AI-drafted mark scheme. Its test uses the
  source paper's details. An exact copy is made only when you ask (see [Past papers](#past-papers)).
- **New MCQs include picture questions** drawn by the plugin (see [Picture questions](#picture-questions)).
- **Adapted photos and micrographs can be recreated** as original, visibly different images: with the image
  generator of your own AI app, or optionally with Google Gemini. The source crop is sent to Google only after you approve it. The API key is
  entered through a local browser form and stored in the operating system credential store.
- **Every saved question is checked again**: MCQs without their answer key, then their explanation
  and reference; open-ended questions part by part, blind, then against their mark scheme (see
  [Review after saving](#review-after-saving)).
- **A specimen paper is handled like a past paper**, tagged with the month `Specimen` (see [Tags](#tags)).
- **Every question is kept inside the course's syllabus**: a past paper must be for the course's
  syllabus code, every new question names the syllabus point it tests, and the review judges every
  saved MCQ in or out of the syllabus (see [Syllabus checks](#syllabus-checks)).
- **Every question must have a micro-module** (0.12.9): a question without one is not saved, new or copied,
  and no test is made from saved questions that lack one. In a sub-module with no micro-modules, add one
  in Teacher first.
- **A new test never reuses a name in a course with many tests** (0.12.8): every existing test is read before a
  name is chosen, not only the first page the database returns.
- **QA audits load every question of a course** (0.12.7); they stopped at the first 500 when the database
  capped a page.
- **Papers are no longer refused over how a question's number is printed** (0.12.6): a number alone above a
  picture or formula, `1.` and `Question 1` are recognised, and a table row such as `11 to 20` is not taken for a
  missing question 11. A paper saved one question per call can also get its test: `create_tests` takes up to 200 set
  codes (it was 30), and the last 200 reviews are kept (it was 50).
- **Diagnostic questions can hold maths** (0.12.4): one check refused every `$...$` while another required
  it, so no diagnostic with maths or units could be saved. Both now follow the shared maths rules.
- **Measurements are not mistaken for missing questions** (0.12.3): a paper's inventory is no longer refused
  over "45 minutes" on the cover or "15 m" on a diagram.
- **Paper questions that open with a quotation mark are recognised** (0.12.2), so their inventory and
  references pass the paper checks.
- **Focused tests use only the job's own questions** (0.12.1), and an explanation that fails the format
  is reported instead of stopping the test.
- **Claude desktop app support** (0.12.0): install the same skills and Rigorup MCP server from this
  repository's Claude plugin marketplace. Antigravity keeps its existing installer and MCP configuration.
- **The AI makes the job's tests after the review**: four Focused tests per sub-module for new MCQs,
  and a test named by the paper's details for a past paper. Tests stay drafts unless publication is explicitly requested, and unresolved checks
  always keep them as drafts (see [Tests](#tests)).
- **Saved MCQ explanations can be safely re-reviewed**: Stage 2 checks can be reopened only after
  confirming the saved questions are unchanged (see [Review after saving](#review-after-saving)).
- **Questions meet the Question Bank Quality Standards**: new MCQs are made as a job whose plan
  (50 questions, 14/16/20, at least 3 picture and 3 table questions, at least 60% mirroring a
  reference question) is checked across all its saves; every reference is checked in the PDF
  itself; explanations follow the teaching template and end "Therefore, The correct answer is A."
  (see [Quality standards](#quality-standards)).
- **Tree-based MCQs receive the same explanation checks**: malformed explanations are refused when
  saving, fixing, or making tests from saved questions. Open-ended paper tests use the source
  paper's month, year, paper number and code, including adapted papers. Diagnostic tests are always
  named *Diagnostic Test*.

Use one Rigorup installation for both authoring and QA. If the standalone `rigorup-qa` plugin is
installed, remove it before installing this combined plugin so shared MCP tools are not duplicated.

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

## Install in the Claude desktop app

You need:

- **Node.js 22.13 or newer** (the LTS version is fine): https://nodejs.org
- **Claude desktop app** for Mac or Windows
- A **Rigorup teacher or admin account**

Remove the standalone `rigorup-qa` plugin or server from Claude first, if you added it.

### Code tab (recommended)

This installs the question tools and both skills. In a **local** session in the Code tab, send these
two messages, one at a time:

```text
/plugin marketplace add razaaaa72/rigorup-plugin-tags
/plugin install rigorup@rigorup-plugins
```

If the app does not accept `/plugin`, run the same steps in a terminal with the `claude` command:

```sh
claude plugin marketplace add razaaaa72/rigorup-plugin-tags
claude plugin install rigorup@rigorup-plugins
```

Then start a new local session and say **"sign in to Rigorup"**. Finish sign-in in the browser, never
in the chat. Check that the `rigorup-questions` and `rigorup-qa` skills and the Rigorup tools appear
before starting a job or audit.

To update, run these in a terminal, then start a new session:

```sh
claude plugin marketplace update rigorup-plugins
claude plugin update rigorup@rigorup-plugins
```

### Chat tab

The Chat tab can use the tools through Claude's local MCP server settings. The two skills are not
installed this way; the server still sends Claude its own instructions and prompts.

1. Clone this repository to a folder you will keep.
2. In Claude, open **Settings > Developer > Edit Config**.
3. Add `rigorup` inside `mcpServers`, keeping anything already there, with the full path to your copy
   (on Windows, write each `\` in the path as `\\`):

   ```json
   {
     "mcpServers": {
       "rigorup": {
         "command": "node",
         "args": ["/full/path/to/rigorup-plugin-tags/server/claude-launcher.js"]
       }
     }
   }
   ```
4. Quit Claude completely and open it again.

To update, run `git pull` in that folder and restart Claude.

The Claude launcher reads the Rigorup environment settings from the existing `mcp_config.json` and
starts the same question server as Antigravity. It turns off the Antigravity-only update notice.
`update.sh` and `update.cmd` update Antigravity only.

Questions save as drafts. Tests stay drafts unless publication was explicitly requested and checks
passed. Every tool reply identifies the configured RigorUp environment. Review drafts in Teacher
before publishing.

## Use

- *Create questions for Photosynthesis in IGCSE Biology from the exam questions C:\SME\photosynthesis-questions.pdf and the revision notes C:\SME\photosynthesis.pdf* (50 new MCQs; say "20 questions" for fewer)
- *Create open-ended questions from C:\Papers\0610_s25_qp_42.pdf and its mark scheme C:\Papers\0610_s25_ms_42.pdf in IGCSE Biology* (an adapted paper; its test is named from the month, year, paper number and code)
- *Copy C:\Papers\p4.pdf exactly, with its mark scheme C:\Papers\p4-ms.pdf, into IGCSE Biology* (an exact copy)
- Add *with the specification C:\Specs\0610_syllabus.pdf* to any of these if you have it.
- *Fix question "Falling ball": part (b) is worth 3 marks*
- *Create diagnostic test "C:\Papers\biology.pdf" for "Cambridge IGCSE Biology (0610)"*
  The past paper is enough; you can add the specification.
- *Audit all questions in Cambridge IGCSE Biology (0610), with the specification C:\Specs\0610_syllabus.pdf and the course structure C:\Courses\0610_structure.pdf*

Questions and diagnostic tests are saved as **drafts**. Review them on the Teacher dashboard.
Some Focused and Comprehensive tests can be published after validation.

## Diagnostic tests

Use the example above or the `create_diagnostic_test` prompt. The plugin resolves the course,
reads the supplied PDFs and records a syllabus coverage blueprint before saving 20 original,
text-only MCQs. Questions 1–8 are Medium and 9–20 Hard. Each has four options, one correct
answer, and a full beginner-friendly explanation with the required headings, at least 60 words,
and separate numbered steps. Correct positions occur five times each, with no consecutive
repeats. The final explanation line names the correct option letter exactly.

The workflow reviews each saved question with its key hidden, checks the explanation, then
reviews curriculum identity and coverage. Without the specification the coverage
is recorded as uncertain, and the draft is still made.
An eligible Coaching or Publisher organisation gets one **draft** test with
`is_diagnostic = true` and a 30-minute limit. The plugin never publishes diagnostics.
Its test name is always exactly **Diagnostic Test**, even if the tool call includes a custom name.
An edit invalidates the affected review and requires another coverage check. A timeout during
test creation must be checked in Teacher before retrying.

Some host tool adapters cannot pass nested arrays or objects and may turn them into `null`.
For those calls, use the flat JSON-string inputs. Send the whole blueprint object through
`blueprint_json`, the save object through `payload_json`, the blind-review array through
`answers_json`, and the explanation-review array through `checks_json`. Leave the matching
nested fields `null`. The server parses and validates these strings using the same rules as
the regular nested inputs. For example, `payload_json` should contain
`{"questions":[...],"passages":[],"paper":null}`.
For a paper inventory, use `inventory_json` with `{"questions":[...],"choice_groups":[]}`
and send `total_marks` separately. For `create_tests`, use `set_codes_json` with an array
of set code strings. Do not send both forms of the same input.

See [runtime compatibility checks](docs/runtime-compatibility.md) for the tested
model evidence, isolated Antigravity workspace and offline gateway diagnostics.

The official syllabus and source identity still need academic verification. Text matching and
AI review cannot establish factual correctness, originality or appropriate difficulty. Review
the draft in Teacher before publishing.

## QA audits

Use the `qa_course` prompt or ask the assistant to audit a course. It needs the course's
**specification PDF** and its **course structure PDF**, and does not start until every page of both has
been read. An official paper mark-scheme PDF and a sub-module are optional.

Examples

- *Audit all questions in Cambridge IGCSE Biology (0610), using the specification C:\Specs\0610_syllabus.pdf and the course structure C:\Courses\0610_structure.pdf.*
- *Audit the Speed and Velocity sub-module of Cambridge IGCSE Physics (0625), using C:\Specs\0625_syllabus.pdf and C:\Courses\0625_structure.pdf.*

The audit loads every question the course has on the platform and checks them in batches, each one against
the specification and its module, sub-module and micro-module against the course structure. First, it records a concise independent answer for
every question while hiding saved answers and explanations. Once all blind answers are in, the
assistant may read the optional mark-scheme PDF and then checks every question in full, including the
explanation saved in RigorUp. The mark scheme is an answer source only for a matching question.

The result is one local Excel workbook with one `Error Questions` sheet and these columns:

1. Sr No.
2. Question ID
3. Question (no options)
4. Tags
5. Module & Sub-module
6. Reason of Error

The workbook includes one row for each question with one or more evidence-backed findings. Clean
questions are omitted. QA tools do not edit questions or tests in RigorUp. The workbook is written
locally, by default to `Documents/Rigorup QA/<course>/`. The final reply reports the path, question
count and error-row count. The audit cannot guarantee perfect academic accuracy.

## Tags

The plugin sets every question's tags itself; tags the AI writes are replaced.

| What you upload | Tags on every question |
|---|---|
| New MCQs | the sub-module name in lowercase, and without spaces if it has several words (`air pollution`, `airpollution`); plus `table` and `tablebasedquestion` for a question with a table, and `image` and `imagebasedquestion` for a picture question |
| Exact copy of a past paper | month, year, paper number, paper code: `May/June`, `2025`, `Paper 4`, `0610/42`; then `openendedquestion`, then the picture and table tags (a picture or table in any part counts) |
| Specimen paper | as for a past paper, with `Specimen` as the month and the year it is for: `Specimen`, `2027`, `Paper 2`, `0266/02` |
| Adapted paper | the sub-module name (both forms), the picture and table tags (nested parts included), then the paper's month, year, paper number, paper code and `openendedquestion` |

For a past paper the AI reads the details from the cover page and asks you to confirm them before
saving, unless you give them in your message:

- *Import C:\Papers\0610_s25_qp_42.pdf with its mark scheme C:\Papers\0610_s25_ms_42.pdf into IGCSE Biology. Paper details: May/June, 2025, Paper 4, 0610/42.*

Wrong details (for example `Paper 4` with the code `0610/22`) are refused before anything is saved.
A Cambridge specimen code has no variant: `0266/02` is Paper 2.
Tags go on the whole question; parts get none.

## Past papers

Open-ended questions are made from a past paper **and its mark scheme**; both PDFs are needed. A paper keeps its own
format, so multiple-choice questions stay multiple choice, in a multiple-choice paper or inside a written one.

### Which paper to use

Any past paper with its mark scheme, whatever its cover says:

| The paper | What you get |
|---|---|
| *Multiple Choice* (e.g. IGCSE Physics 0972/11) | every question in order as multiple choice, 1 mark each, with an explanation; the mark scheme's letters are the answer key |
| *Theory*, *Structured Questions*, or answers written on the paper | every question and part in order, with a mark scheme |

Both are tagged `openendedquestion` and make one test named by the paper's details, for example
*May/June 2023 Paper 1 0972/11*.

### If a chat stops with an error

*Agent execution terminated due to error* comes from Antigravity, not from this plugin. What was saved stays saved.
Open a new chat **on the same computer** and send the same request. If the paper's inventory was already recorded, the
plugin finds the job, lists what is still to save and gives its set and review codes, so the AI goes on from there. If the
error comes back, use *Copy debug info* and send it to the team. A new chat for each paper keeps chats short.

A paper is made a second time only when you ask for that.

### How it works

1. The AI reads every page and starts a paper job (`start_job` kind `paper`).
2. It records the paper's **inventory**: every printed question with its page and marks, every part
   with its label, marks and whether it uses a diagram, and the candidate's total. For an either/or
   section, the inventory lists every alternative and records its rule in `choice_groups`, for
   example `[{"choose":1,"questions":["4","5"]}]`. The plugin checks every printed `[n]` mark
   against all alternatives, then checks that each permitted choice matches the cover total. A
   question number such as `01`, `0 1` or `1` is treated as the same number. A gap (for example a
   missing part or a wrong total) is refused. A scanned page cannot be checked in code: it is listed,
   and the paper's test is left as a draft.
3. It saves every question under its number. The plugin refuses a question whose parts or marks
   differ from the inventory. After a timeout, the plugin reconciles by content and stops if the
   outcome is uncertain.
4. The review (see [Review after saving](#review-after-saving)), then Comprehensive draft tests in
   paper order, made only when every printed question in the inventory is saved and reviewed. A
   paper with either/or groups gets one test per permitted selection, up to 32 variants. Each test
   includes every compulsory question and only its selected alternative(s), so its total matches the
   paper. Larger choice spaces are refused before any test is made.

**Adapted paper** (the default): every question and part in the
same order with the same marks, concepts, command words and difficulty, but new wording, values and
context; pictures redrawn by the plugin; each question mirrors its own paper question (checked in
the PDF). Every mark scheme is AI-drafted (`ai_drafted`) and must add up to the part's marks; the
AI keeps the official scheme's marking logic and recalculates it for the new values. The test uses the
source details, such as *May/June 2025 Paper 4 0610/42*. Choice variants append the selected
question, such as *October/November 2024 Paper 1 9699/11 (Option Q4)*. It is saved as a draft for a person to
check because its scheme is AI-drafted. An adapted paper or scheme is never presented as the official one.

**Exact copy** (only when you ask for one): the questions exactly as printed, the official mark
scheme marked `uploaded` (or `ai_drafted` for a part it does not cover), pictures cropped from the
paper. The test is named by the paper's details.

Unreadable questions or sections are never invented: the AI reports them, and the test waits.

## Picture questions

For adapted photos, photomicrographs, specimen images or realistic apparatus, the AI uses
the image generator of its own app (e.g. Antigravity) to make an original, visibly different image, or
Google Gemini if you set it up and approve it. It preserves the relevant subject and
assessed feature, and never substitutes a schematic for a photo. The AI must show and compare the
source and generated previews. A person must approve a generated image on the approval
page, signing with a RigorUp password, before it is uploaded.

To use Google, ask the assistant to **configure image generation** first. A local browser
form accepts the Google Gemini API key and stores it in the operating system credential store. The
key is not sent through chat or to Rigorup. Each generation sends the selected PDF crop to Google
and may incur charges, so the assistant asks for your approval before sending it. Setup is optional
and does not affect the plugin's other tools. You can reopen the setup page to remove the saved key.

**New MCQs**: at least 3 of every 50 are picture questions, or as many as the
exam questions PDF has when that is more (the AI gives that count to `start_job`).
Each one is based on a picture question of the reference material (the exam questions PDF first):
the AI redraws its graph or diagram so it is conceptually similar, with small changes, and rewords
the question; never an identical copy. If a visual cannot be created accurately, the AI
chooses another picture question of the PDF and reports it. Ask for a different number in your message if you want one. The plugin draws
these types of pictures itself:

- line graphs and bar charts from numbers, and simple line diagrams (Punnett squares, food webs,
  circuits, ray and force diagrams, apparatus outlines);
- it does not draw realistic cells, organs or organisms, or photos. Those follow the
  reviewed image route above.

Two forms:

- **One picture** with text options, e.g. a graph to read or interpret.
- **Four pictures in one**, labelled **Image 1** to **Image 4** by the plugin, with the options
  "Image 1" to "Image 4", e.g. *Which graph shows how enzyme activity changes with temperature?*

Before a picture is uploaded, the plugin checks it in code: the right number of pictures, none
blank, no two alike, every value inside its axes, text large enough (at least 2.5% of the picture's
width) and not overlapping, and no scripts, links or photos inside a diagram. If a check fails,
nothing is uploaded and the AI draws it again. The AI then looks at the picture itself before using it.
Picture questions are tagged `image` and `imagebasedquestion`, as well as their other tags. Since
0.9.0 this holds for copied and adapted paper questions too, including a picture in a nested part.

**A copied paper's multiple-choice question** whose options A–D are pictures: the AI crops the four printed pictures
as one picture, and the options are the printed letters "A", "B", "C", "D". Answer options are
always text in Rigorup, so this is how picture options are stored.

## Syllabus checks

Three guards keep questions inside the course's official syllabus: its board, qualification, tier
and syllabus code, as the course name gives them (*British Cambridge IGCSE Psychology No Tier (0266)*).

1. **Course code check.** A past paper must be for the course's syllabus. Before saving anything,
   the plugin refuses a paper whose code is for another syllabus, such as a `0610/22` Biology paper
   in the `0266` Psychology course. A course whose name has no code in brackets cannot be checked;
   the save then says so.
2. **A syllabus point on every new question.** The AI must name the syllabus statement each new
   question tests (`syllabus_point`); a question without one is not saved. Hard questions get their
   difficulty from reasoning, never from content beyond the syllabus. A resource PDF written for
   another board or level stops the AI until the reviewer says what to do.
3. **A syllabus check in the review.** After saving, the AI judges every saved MCQ "in" or "out" of
   the syllabus. A new question judged out is replaced; a copied one is left as printed and reported,
   so the reviewer does not publish it.

**Add the specification (official syllabus) PDF** to your message for an exact check: the AI then uses its subject
content as the only scope and quotes its section numbers. Without it, the AI works from its own
knowledge of the syllabus and says so in its report.

Limits: only the course code check is exact. The other two are the AI's judgement, so they make
out-of-syllabus questions much rarer, not impossible. A person still checks every draft.

## Quality standards

The plugin follows the academic team's *Question Bank Quality Standards*.

**Reference material.** New MCQs need the topic's **exam questions PDF** and its **revision notes PDF**. A past
paper is refused here when its cover text shows it is one; a scanned cover, or one in another language, cannot be recognised in code.

- **At least 60%** of the new questions (30 of 50) closely mirror one reference question each:
  same concept, structure, difficulty and assessment approach, with new values, context and
  wording. Each names its reference question as `{pdf, page, question, quote}`. The plugin opens
  that page and checks that the question number and at least 6 quoted words are really there; a
  reference that fails is refused, and one on a scanned page is saved but not counted. References
  are kept on this computer and never saved in Rigorup.
- In the review, the AI judges separately whether each question really mirrors its reference: a
  quote on the right page proves where it is, not that the two questions are alike.
- The rest test the other syllabus points of the PDFs. Nothing is invented beyond the PDFs and
  the syllabus.

**Distribution** (default; ask for other numbers in your message):

| Criteria | Standard generation |
|---|---|
| Total questions | 50 (14 easy, 16 medium, 20 hard) |
| Picture questions | at least 3 (or the exam questions PDF's count, if higher) |
| Table questions | at least 3 |
| Mirroring a verified reference question | at least 30 (60%) |

New MCQs are made as a **job** (`start_job`). The plan is counted across all of the job's saves, so
it cannot be dodged by saving in small batches: a save that would break the split, the picture or
table count, or the 60% rule is refused, and every question needs a difficulty. The tests wait
until the job is complete. Jobs are kept on this computer in `.rigorup-mcp/jobs.json`.

**Explanations** (every MCQ, copied MCQs included; open-ended parts get a mark scheme instead). Each
one teaches a student who knows nothing about the topic. Put each heading on its own line, start its
content on the next line, and leave a blank line between sections. Use `Concept:`, `Key terms:`,
`How to approach:`, `Given:`, `To find:`, then numbered steps on separate lines, followed by a blank
line and exactly *Therefore, The correct answer is A.* (with the key's letter). There is no "Why
other options are incorrect" section.

**Mathematical formatting** is checked in every course, including science and humanities. Enclose
each complete mathematical expression in one pair of single `$...$` delimiters. Use curly braces for
exponents and subscripts, and KaTeX-compatible commands such as `\frac{}{}`, `\sqrt{}` and
`\times`. The plugin parses each expression with KaTeX and refuses common raw forms such as `5^2`,
`x^3` and `sqrt(25)`, malformed commands, unmatched delimiters and unbalanced braces. It checks
questions, options, explanations, marking schemes, tables and nested parts. Currency such as `$5`
remains plain text.

**Checks in code before saving and test creation.** The same explanation checks cover single MCQs,
MCQ roots and nested MCQ parts in question trees, edits, and saved questions loaded for tests. A
malformed explanation blocks the save or test, including when it came from an older question. The
save is refused, with every problem listed, when:

- a multiple-choice explanation misses a heading or has them out of order, has an empty or filler
  heading, skips or merges steps, has fewer than 60 words, discusses the wrong options, names
  another answer than the key, or its last line is not exactly *Therefore, The correct answer is A.*
  with the key's letter;
- the text has a typed `\n` (a backslash and n) instead of a real line break (LaTeX such as `\nu`
  or `\neq` is fine);
- a maths marker is broken: an unclosed `\(`, `\[`, `$$` or `$`, maths marked twice,
  `\begin{tabular}`, or the `�` character (write money as `\$5` or `$5`);
- a new question repeats another of the job, exactly, with only its numbers changed, or reworded
  almost word for word (same syllabus point and difficulty);
- a reference is not on the page it names, or the job's plan could no longer be met;
- a mark scheme gives fewer marks than its part, or an adapted paper's scheme claims to be official;
- a question has no `micro_module_id`, new or copied (its parts take the question's; a part moved to
  another sub-module needs its own). If a sub-module has no micro-modules, add one in Teacher first;
- a `module_id` or `micro_module_id` is not the sub-module's own in the course, including ids a part
  inherits from its question.

No test is made from saved questions that have no micro-module: they are named, to be fixed first. The
QA audit reports them too.

A fix (`fix_question`) is held to the same checks, and voids the question's earlier review: the AI
reviews it again before its tests are made.

Every save of new questions also reports the distribution, e.g. *50 new questions: 14 easy,
16 medium, 20 hard; 3 picture; 3 table; 31 reference-aligned (62%)*.

**The syllabus version** is checked too: if the syllabus PDF's exam years do not include the
session the questions are for, the AI stops and asks.

Limits: the code checks the structure of an explanation and its last line, not whether its
teaching is good, and checks where a reference is, not how closely it is mirrored (that is the
review's judgement). Grammar, ambiguity and real difficulty are the AI's judgement. Passing checks
and tests do not prove a question is academically correct. A person still checks every draft.

## Review after saving

After every save, new or copied, the AI checks the questions again in the same chat, without being
asked. Nothing is published until the review is finished.

**Multiple-choice questions, in two stages:**

1. The plugin opens each saved question from Rigorup, with its picture, hides the answer key and the
   explanation, and shows the options in a new order under new letters (P, Q, R, S). The AI solves
   each again; the plugin compares its answer with the saved key. The AI also judges each question
   "in" or "out" of the course's syllabus.
2. The plugin then shows each question with its key, its explanation and its reference page. The AI
   judges whether the explanation is consistent and whether the question really mirrors its
   reference.

**Open-ended questions, part by part:** the AI first answers every part blind (no mark scheme
shown), then the plugin shows each part's mark scheme beside the AI's answer, and the AI agrees or
flags each scheme (wrong, missing a point or alternative, marks that do not add up).

Every disagreement is flagged. The AI fixes a new or adapted question it wrote and reviews it again;
it never changes a copied question or an official mark scheme to match its own answer. A flag left
keeps the paper's test as a draft, and blocks Focused tests.

For a completed multiple-choice review, `reopen_explanation_review` can clear prior Stage 2 verdicts
and show the current saved explanations again. It confirms each question still matches the version
used for its blind answer. It preserves blind answers and syllabus judgments, and it cannot reopen
open-ended reviews or questions that changed.

Limits: the review runs in the chat that wrote the questions, so it is a careful self-check rather
than a fully independent one. A person still checks every draft before it is published.
The reviews are kept on this computer in `.rigorup-mcp/reviews.json` in your home folder.

## Tests

When the review is finished, the AI calls `create_tests` with the question set codes its saves gave
(`qs-…`, one per save). The plugin creates tests as drafts by default, in the format the Teacher
dashboard saves. Publication requires `publish: true` and an explicit request to publish. Unresolved
review or paper checks keep tests as drafts even when publication is requested:

| The job | Tests made |
|---|---|
| New MCQs | For each sub-module of the questions, four Focused tests picked only from the job's own questions, never from the rest of the course's bank: **Easy** (10 easy, 5 min), **Medium** (10 medium, 10 min), **Hard** (10 hard, 20 min), **Mixed** (4 easy + 6 medium + 10 hard, 35 min), named e.g. *Easy - Opportunity Cost - Sub Module* |
| A past paper, adapted or exact | One Comprehensive test of all compulsory questions plus the selected choice(s), in paper order, 60 min, named by its details, e.g. *May/June 2025 Paper 4 0610/42*. An either/or paper gets one draft per permitted selection, up to 32, with an option suffix in the name. |

Safety checks:

- Focused tests are made only when the job is complete and its review has nothing flagged. A paper's
  test is made only when every question of its inventory is saved and reviewed.
- A focused test the job's own questions cannot
  fill exactly (e.g. fewer than 10 hard questions in the sub-module) is not made, and one whose name
  already exists in the course is skipped; the report says which and why.
- A saved explanation that fails the required format stops every test, drafts included, for new and
  older questions alike. Nothing is deleted or changed: the answer names each question and marks it
  as pending review, `fix_question` corrects it, and it is reviewed again.
- A question the review flagged, or one that was not reviewed, stops a test too. A question copied exactly from a paper may stay
  as printed when a person signs for it on the approval page (`request_human_approval`).
- A comprehensive test with an AI-drafted mark scheme, or paper pages that could not be checked in
  code, is saved as a **draft** for a person to check and publish on the Teacher dashboard
  (course → Tests).
- A paper's test is made once: the same question sets, or a name already in the course, are refused.
- Questions with a reading passage can be in a comprehensive test: each shows its own passage, as
  in tests the dashboard makes.
- Once explicitly published, tests use the Teacher dashboard's regular publication behavior. The
  question drafts and test publication are separate states.

The question sets are kept on this computer in `.rigorup-mcp/sets.json` in your home folder, so make
the tests in the same chat and on the same computer as the save.

Tests of the plugin (offline, nothing is sent to Rigorup): `node --test server/test/`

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
- **"Nothing drawn. Fix these first"**: a picture failed the plugin's checks. The AI should draw
  it again; nothing was uploaded.
- **"Nothing saved. The paper's code … is for syllabus …"**: the paper is for another subject or
  board than the course. Check you have the right paper and the right course.
- **"Every new question needs syllabus_point"**: the AI left out the syllabus point it tests. It
  adds them and saves again; a question it cannot tie to the syllabus is replaced.
- **"Review: it could not be set up on this computer"**: the questions were saved, but the review
  list could not be written. Check those multiple-choice drafts by hand.
- **"Nothing made. Finish the review first"** or **"The review flagged …"**: the AI finishes the
  review, or fixes and checks again the flagged questions, then calls `create_tests` again.
- **"Not made: Hard - … : it needs 10 hard questions; the sub-module has 7"**: the course's bank is
  too small for that focused test. Add questions to the sub-module, then ask for the tests again.
- **"IMAGE_TYPE_MISMATCH"**: the AI tried to draw a photograph or micrograph. It makes a realistic one from the reference
  instead, or the figure waits for the reviewer.
- **"The source pictures … are not all covered"**: the message lists each open figure and what it waits for.
- **"REPAIR_LIMIT_REACHED"**: one question was refused three times for the same fault. Read what is wrong and tell the AI how
  to go on; the other questions are not affected.
- **"No question set qs-… on this computer"**: the tests must be made on the computer that saved
  the questions. Otherwise make them on the Teacher dashboard.
