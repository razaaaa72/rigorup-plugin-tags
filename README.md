# Rigorup plugin for Antigravity (with team tags)

Create questions and import past papers into Rigorup as drafts, with your own AI, then make their
Focused and Comprehensive tests.
Works on Windows and Mac.

This is the Rigorup plugin 0.4.0 with these changes:

- **The plugin tags every question by the academic team's rules** (see [Tags](#tags)).
- **A past paper given without its mark scheme becomes 50 new MCQs** (see
  [A past paper on its own](#a-past-paper-on-its-own)).
- **New MCQs include picture questions** drawn by the plugin, and copied MCQ papers keep their
  picture options (see [Picture questions](#picture-questions)).
- **Every saved MCQ is checked again** by the AI without its answer key (see
  [Review after saving](#review-after-saving)).
- **A specimen paper is handled like a past paper**, tagged with the month `Specimen` (see [Tags](#tags)).
- **Every question is kept inside the course's syllabus**: a past paper must be for the course's
  syllabus code, every new question names the syllabus point it tests, and the review judges every
  saved MCQ in or out of the syllabus (see [Syllabus checks](#syllabus-checks)).
- **The AI makes the job's tests after the review**: four Focused tests per sub-module for a topic
  PDF, a "Practice Paper N (Px)" for a past paper on its own, and a test named by the paper's
  details for a copied past paper (see [Tests](#tests)).
- **Questions meet the Question Bank Quality Standards**: at least 60% of new questions mirror a
  question of the exam questions PDF or textbook, 50 questions with 3 picture and 3 table questions,
  a teaching explanation for students with no prior knowledge, and checks in code before saving
  (see [Quality standards](#quality-standards)).

Install it instead of the original plugin, not beside it: both are called "rigorup".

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
- *Create questions for Photosynthesis from the notes C:\SME\photosynthesis.pdf and the exam questions C:\SME\photosynthesis-questions.pdf in IGCSE Biology, with the textbook C:\Books\biology.pdf* (50 new MCQs)
- *Import C:\Papers\p2.pdf with its mark scheme C:\Papers\p2-ms.pdf into IGCSE Biology*
- *Create questions from the past paper C:\Papers\0610_s25_qp_22.pdf in IGCSE Biology* (50 new MCQs)
- *Create questions from C:\SME\experiments.pdf in IGCSE Psychology (0266), with the syllabus C:\Specs\0266_syllabus.pdf*
- *Fix question "Falling ball": part (b) is worth 3 marks*

Everything is saved as a **draft**. Review and publish it on the Teacher dashboard:
Question database, filter Draft.

## Tags

The plugin sets every question's tags itself; tags the AI writes are replaced.

| What you upload | Tags on every question |
|---|---|
| MCQs written from a topic PDF | the sub-module name in lowercase, and without spaces if it has several words (`air pollution`, `airpollution`); plus `table` and `tablebasedquestion` for a question with a table, and `image` and `imagebasedquestion` for a picture question |
| MCQ past paper | month, year, paper number, paper code: `May/June`, `2025`, `Paper 2`, `0610/22` |
| Open-ended past paper (question paper + mark scheme) | the same four, then `openendedquestion` |
| Specimen paper (on its own or with its mark scheme) | as for a past paper, with `Specimen` as the month and the year it is for: `Specimen`, `2027`, `Paper 2`, `0266/02` |
| New MCQs written from a past paper given on its own | the sub-module name (both forms), the table and image tags as for a topic PDF, then the paper's month, year, paper number and paper code; never `openendedquestion` |

For a past paper the AI reads the details from the cover page and asks you to confirm them before
saving, unless you give them in your message:

- *Import C:\Papers\0610_s25_qp_42.pdf with its mark scheme C:\Papers\0610_s25_ms_42.pdf into IGCSE Biology. Paper details: May/June, 2025, Paper 4, 0610/42.*

Wrong details (for example `Paper 4` with the code `0610/22`) are refused before anything is saved.
A Cambridge specimen code has no variant: `0266/02` is Paper 2.
Tags go on the whole question; parts get none.

## A past paper on its own

A past paper is copied exactly only when you give its mark scheme too (the answer key, for an MCQ
paper). Given **only the paper**, MCQ or open-ended, the AI does not copy it: it writes **50 new
multiple-choice questions** from the whole paper, without asking first. A specimen paper works the
same way: on its own it gives 50 new MCQs; with its mark scheme it is copied.

- At least 60% (30 of 50) closely mirror a paper question: same concept, structure, difficulty and
  approach, with new values, context and wording. The rest test the paper's other syllabus points.
  No paper question is copied word for word.
- Spread over the topics the paper covers. Each question goes under the sub-module it tests and is
  tagged with it. If you name one sub-module, the AI keeps to it.
- Same rules as for a topic PDF: 14 easy, 16 medium, 20 hard; four options; a teaching
  explanation; 3 table questions; 3 picture questions redrawn by the plugin from the paper's
  pictures with small changes (the paper's own pictures are never reused).
- Also tagged with the paper's four details from its cover, e.g. `May/June`, `2025`, `Paper 2`, `0610/22`.

## Picture questions

**New MCQs** (from a topic PDF or a past paper on its own): 3 of every 50 are picture questions.
Each one is based on a picture question of the reference material (the exam questions PDF first):
the AI redraws its graph or diagram so it is conceptually similar, with small changes, and rewords
the question; never an identical copy. Where the plugin can draw them, the AI may instead match
the number of picture questions in the exam questions PDF, and says so. Ask for a different number
in your message if you want one. The plugin draws the pictures itself:

- line graphs and bar charts from numbers, and simple line diagrams (Punnett squares, food webs,
  circuits, ray and force diagrams, apparatus outlines);
- never realistic drawings of cells, organs or organisms, and never photos.

Two forms:

- **One picture** with text options, e.g. a graph to read or interpret.
- **Four pictures in one**, labelled **Image 1** to **Image 4** by the plugin, with the options
  "Image 1" to "Image 4", e.g. *Which graph shows how enzyme activity changes with temperature?*

Before a picture is uploaded, the plugin checks it in code: the right number of pictures, none
blank, no two alike, every value inside its axes, text large enough (at least 2.5% of the picture's
width) and not overlapping, and no scripts, links or photos inside a diagram. If a check fails,
nothing is uploaded and the AI draws it again. The AI then looks at the picture itself before using it.
Picture questions are tagged `image` and `imagebasedquestion`, as well as the other tags for new MCQs. Questions copied from a past paper keep only the paper's tags, with or without a picture.

**Copied MCQ past papers** whose options A–D are pictures: the AI crops the four printed pictures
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

**Add the official syllabus PDF** to your message for an exact check: the AI then uses its subject
content as the only scope and quotes its section numbers. Without it, the AI works from its own
knowledge of the syllabus and says so in its report.

Limits: only the course code check is exact. The other two are the AI's judgement, so they make
out-of-syllabus questions much rarer, not impossible. A person still checks every draft.

## Quality standards

The plugin follows the academic team's *Question Bank Quality Standards*.

**Reference material.** For new MCQs from a topic, give the revision notes PDF and the topic's
**exam questions PDF**, and optionally a **textbook** (the AI takes the topic's end-of-chapter
exercises from it). Without an exam questions PDF the AI asks once; if there is none, the worked
examples and practice questions in the PDFs are the reference.

- **At least 60%** of the new questions (30 of 50) closely mirror one reference question each:
  same concept, structure, difficulty and assessment approach, with new values, context and
  wording. Each names its reference question (`reference`, e.g. `Exam questions p.3 Q4(b)`),
  which is kept on this computer and never saved in Rigorup.
- The rest test the other syllabus points of the PDFs. Nothing is invented beyond the PDFs and
  the syllabus.

**Distribution** (default; ask for other numbers in your message):

| Criteria | Standard generation |
|---|---|
| Total questions | 50 (14 easy, 16 medium, 20 hard) |
| Picture questions | 3 |
| Table questions | 3 |
| Mirroring a reference question | at least 30 (60%) |

**Explanations** (every question type, copied MCQs included). Each one teaches a student who knows
nothing about the topic, in this order: `Concept:` (the basic idea), `Key terms:` (definitions,
principles, formulas), `How to approach:`, `Given:` (values from the question), `To find:`, then
`Step 1:`, `Step 2:` … with the reason for each step and none skipped, and the last line
*Therefore, the correct answer is B. &lt;option text&gt;*. There is no "Why other options are
incorrect" section.

**Checks in code before saving.** The save is refused, with every problem listed, when:

- a multiple-choice explanation misses a heading, has fewer than 60 words, discusses the wrong
  options, or its last line does not give the answer key's letter and option text;
- a maths marker is broken: an unclosed `\(`, `\[` or `$$`, maths marked twice, `\begin{tabular}`,
  or the `�` character (a single `$` for money is fine);
- a new question repeats another in the same save, exactly or with only its numbers changed;
- fewer than 60% of a save of 10 or more new questions name their reference question (a smaller
  save, such as re-sending refused questions, is only counted);
- a `module_id` or `micro_module_id` is not the sub-module's own in the course.

Every save of new questions also reports the distribution, e.g. *50 new questions: 14 easy,
16 medium, 20 hard; 3 picture; 3 table; 31 reference-aligned (62%)*.

**The syllabus version** is checked too: if the syllabus PDF's exam years do not include the
session the questions are for, the AI stops and asks.

Limits: the code checks the structure of an explanation and its last line, not whether its
teaching is good, and counts reference questions without judging how closely each one is
mirrored. Grammar, ambiguity and difficulty are the AI's judgement. Explanations inside questions
with parts follow the template but are not checked in code. A person still checks every draft.

## Review after saving

After every save of multiple-choice questions, new or copied, the AI checks them again in the same
chat, without being asked:

1. The plugin opens each saved question from Rigorup, with its picture, hides the answer key and the
   explanation, and shows the options in a new order under new letters (P, Q, R, S).
2. The AI solves each question again; the plugin compares its answer with the saved key. The AI
   also judges each question "in" or "out" of the course's syllabus.
3. Every disagreement or unclear question is listed. The AI fixes a new question it wrote; it never
   changes a copied question to match its own answer, only one that was copied wrongly.
4. The final report gives the result, e.g. *48 of 50 agree with the answer key; flagged: …*.

Limits: the review runs in the chat that wrote the questions, so it is a careful self-check rather
than a fully independent one. Open-ended questions, and multiple-choice parts inside multi-part
questions, are not reviewed. A person still checks every draft before it is published.
The list of questions to review is kept on this computer in `.rigorup-mcp/reviews.json` in your
home folder.

## Tests

When the review is finished, the AI calls `create_tests` with the question set codes its saves gave
(`qs-…`, one per save). The plugin makes the tests by the academic team's rules, in the format the
Teacher dashboard saves, and publishes them:

| The job | Tests made |
|---|---|
| New MCQs from a topic PDF | For each sub-module of the questions, four Focused tests picked from the course's whole question bank, like the dashboard's Create New Test (MCQ, 100% on the sub-module): **Easy** (10 easy, 5 min), **Medium** (10 medium, 10 min), **Hard** (10 hard, 20 min), **Mixed** (4 easy + 6 medium + 10 hard, 35 min), named e.g. *Easy - Opportunity Cost - Sub Module* |
| 50 new MCQs from a past paper on its own | One Comprehensive test of all of them, 60 min, named *Practice Paper N (Px)*: N follows the highest Practice Paper number in the course, x is the paper number (Paper 2 → P2) |
| A past paper copied with its mark scheme | One Comprehensive test of all its questions in paper order, 60 min, named by its details, e.g. *May/June 2025 Paper 2 0610/22* |

Safety checks:

- Focused tests are made only after a review with nothing flagged. A focused test the bank cannot
  fill exactly (e.g. fewer than 10 hard questions in the sub-module) is not made, and one whose name
  already exists in the course is skipped; the report says which and why.
- A comprehensive test whose review still has a flag, or with an AI-drafted mark scheme, is saved as
  a **draft** for a person to check and publish on the Teacher dashboard (course → Tests).
- A paper's test is made once: the same question sets, or a name already in the course, are refused.
- Questions with a reading passage are left to the Teacher dashboard, which groups them itself.
- Tests are published while their questions are still drafts in the Question database, as on the
  dashboard: students see them as soon as a teacher assigns the test.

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
- **"No question set qs-… on this computer"**: the tests must be made on the computer that saved
  the questions. Otherwise make them on the Teacher dashboard.
