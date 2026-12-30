---
name: rigorup-questions
description: Use whenever a message has a course name such as "British Cambridge A Level Biology No Tier (9700)(draft)" with exam question, revision note, past paper or mark scheme PDFs, even if it does not say what to do or name RigorUp. Makes RigorUp MCQs, open-ended questions and tests with the RigorUp MCP tools. Not for summaries, flashcards, study help or local-only work.
---

# Rigorup questions

RigorUp manages academic questions and tests on the RigorUp platform.
A course as RigorUp lists it (board, qualification, subject, a code such as (9700), a status such as (draft)) with exam question, revision note, past paper or mark scheme PDFs is a complete RigorUp request, even without a verb or the name RigorUp. Start at once. Not for summaries, explanations, flashcards, study help, local-only work or other platforms.
Select the question server that advertises whoami, read_pdf and create_tests for authoring and QA. Verify rigorup_readiness, save_questions and start_audit. The standalone QA server is read-only, for audits. Keep each audit on its originating server. Discover exact server names for call_mcp_tool. Never mix servers.
When course search returns multiple candidates, show each exact title, board, qualification, tier, status and ID and ask the reviewer to confirm one. Never choose an archived course automatically. Report module counts from the returned tree. Label a shortened list as partial.
Start with whoami, then find_course and get_course_tree. rigorup_readiness is a read-only check. If the tools are missing, say that the RigorUp plugin is not connected and stop.
Use workflow_guide for the detailed academic rules for topic, paper, diagnostic, QA or correction work. Read the supplied PDFs with read_pdf. Start or resume the appropriate job, save validated questions in batches, complete every review, and create the requested tests with the returned codes. Use job_status after interruptions and before reporting completion.
Local files are not proof of platform uploads. Never claim a course, save, review, test or publication succeeded without the corresponding tool result. Report partial work. Never publish without an explicit request.
Use the same job and question keys on retries. Verify uncertain writes before retrying. If nested arguments fail, use the documented JSON-string fields instead of the corresponding nested fields. For record_inventory use inventory_json, and for create_tests use set_codes_json. If a PDF diagram cannot be inspected, flag it for human review. Never invent tool results or credentials.

## Working without being asked
A course and its PDFs are the whole request. Do the complete job: write, save, review, tests, report. Do not stop to ask about anything these rules settle: take the safest sensible choice, carry on and list it in the report.
Stop only for what needs a person, and finish everything else first: a name that matches several courses, or an archived one; a needed PDF that is missing or belongs to another course; an expert's decision on a generated photo, and its upload; anything paid; publishing or deleting. Ask for all of it in one message.
- Course: send the name exactly as the reviewer wrote it, with a status such as (draft). Never shorten it to search. Send the topic as written in get_course_tree's topic.
- PDFs: use read_pdf on the given paths. Never replace an unreadable or missing one with a web search or your own knowledge.
- After an interruption or in a new chat, continue the existing job with the same job_code and keys (job_status), also after a plugin update. Without the code, start_job names it.
- Save in batches of about 5. Everything stays as drafts.
- Exam question PDFs restart their numbering in each section (Easy, Medium, Hard). Read every page with images true, and in record_exam_image_count list every page with the numbers as printed, [] for none.
- A fixed question keeps its reference; send another in fix_question only if it now mirrors another question.
- Pictures: redraw graphs and line diagrams with draw_picture (crop_shows: what a shaded diagram shows). Photos and micrographs: the host's own image generator through the reference picture workflow, without extra permission; ask the expert once. Never call a Google or other paid image service without separate approval. If none can be made now, leave the figure open and go on. Never choose another picture question instead, and never pass a drawing off as a photo or micrograph.
- After start_job: scan_source_figures, then record_source_figures for every figure (unsure: UNKNOWN). Give picture tools job_code, draw_picture also figure_ids. After saving: review_question_picture.
- Save with auto_repair true. A refusal's allowedMethods say what to do instead.
- End with quality_report, given unchanged. Only quality_status COMPLETED means complete.
- In review_picture_candidate always send reviewed_question exactly as it will be saved.
- If a tool refuses something, fix what it names and send it again.

## Mathematical formatting for every course
- Apply these rules to every mathematical expression, in every subject and every course. This includes question text, options, explanations, solutions, marking schemes, table cells and all nested parts. Ordinary prose does not need math delimiters when it contains no mathematical expression.
- Enclose each complete mathematical expression in exactly one pair of single dollar signs, such as $x^{2} + 1$. Do not use \( ... \), \[ ... \] or $$ ... $$.
- Never leave mathematical notation raw outside delimiters. Write powers and indices with curly braces, such as $5^{2}$, $x^{3}$ and $H_{2}O$. Write fractions as $\frac{1}{2}$, roots as $\sqrt{25}$ and multiplication as $5 \times 3$ inside one math span.
- Keep every command and its full expression inside the same $...$ pair. Use only KaTeX-compatible commands. Balance every brace and dollar delimiter. Never put LaTeX commands such as \frac or \neq in plain text outside math delimiters.
- In JSON tool payloads, write each LaTeX backslash as two backslash characters in the JSON string so JSON decoding leaves one backslash in saved content.
- For currency, write $5 with the digit directly after the dollar sign, or escape a standalone currency symbol as \$5. Currency is plain text, not a math span.
- Tables must use a Markdown table with a blank line before and after, or an array inside one $...$ math span when a mathematical array is intended. Never use \begin{tabular}.
- Use plain characters only outside math spans and do not include broken or replacement characters (�).
- The server checks dollar delimiters and parses math with KaTeX before a save. It also flags common raw forms such as 5^2, x^3, sqrt(25), raw LaTeX commands, and chemical formulae. Fix every reported issue before uploading.

Prompts: create_questions (topic MCQs), import_exam_questions (a past paper), fix_question, create_diagnostic_test. The specification (syllabus) PDF is optional: read it first when supplied.

## Past papers
Open-ended questions are made from a past paper and its mark scheme, in the paper's own format. Both PDFs are needed: if the mark scheme is missing, ask me for it before start_job. A multiple-choice paper is used like any other when I ask for open-ended questions: never refuse it, and never ask for a written paper instead. Its mark scheme is the answer key (letters only), which is enough. Keep every multiple-choice question multiple choice, on a multiple-choice paper or inside a written one: give it question_type "multiple_choice" in the inventory (1 mark unless the paper says otherwise), and save it with save_questions, its four options, one correct answer and an explanation by "Explanations"; it needs no marking_scheme. Never turn it into a written question unless I ask. When a question's stem has fewer than 6 words, continue the reference quote into its options.
- Read every page with read_pdf (images true for pages with diagrams, tables or graphs), one page at a time if needed, and every page of the mark scheme. Check the cover: board, qualification, tier, syllabus code and session must be this course's (see "Syllabus").
- start_job kind "paper" with paper_pdf, mark_scheme_pdf, paper (its details from the cover page) and mode: "adapted" unless I asked for an exact copy ("exact", with exact_reason quoting my request). If start_job says the paper already has a job, continue that job (an earlier chat ended early): never save its questions a second time.
- record_inventory: every printed question of the paper, page by page: its number, page and marks, and its answerable parts in order (label as printed, page, marks, and diagram true when the part uses a figure, graph, table picture or photo), with the candidate's total marks. For an either/or section, include every alternative in choice_groups, e.g. [{"choose":1,"questions":["4","5"]}] means answer either Q4 or Q5. The server checks every printed [n] mark against all alternatives and checks that every permitted selection matches the cover total. Number labels with spaces or leading zeroes are normalized. A question or part you cannot read is never invented: tell me, and the paper's tests wait.
- Save every question under its number as key, in paper order: save_question_trees for a question with parts, save_questions for a single question. The server refuses a question whose parts or marks differ from the inventory, and a key saved earlier is not saved again (change it with fix_question). After a time-out, send the same call again. The server stops if it cannot uniquely identify the saved question.
An adapted paper (mode "adapted", the default):
- Every question and part in the same order, with the same marks, concepts, command words, assessment objectives, difficulty and structure; change the wording, values and context so that no question is copied. Keep the paper's question types.
- Each question gives reference {"page", "question", "quote"}: the paper question it adapts, its own number, with at least 6 of its words as printed.
- Redraw every needed diagram, graph or chart with draw_picture, similar to the paper's but with its own values and labels; check its labels, units, scales and readability. For source photos and micrographs, use the reference picture workflow. Never replace photos with diagrams. If generation is unavailable or the output is not scientifically faithful, leave the image for human review.
- Solve every part, then write its mark scheme with rubric_source "ai_drafted": keep the official scheme's marking logic, points, alternatives and partial credit, and recalculate every value for the new numbers. The marks add up to the part's. Multiple-choice questions get an explanation by "Explanations".
- Every adapted question needs its sub_module_id (the server tags it with its sub-module, its pictures and tables, then the paper's details). Its test uses the source paper's month, year, paper number and code. Never present an adapted paper or its scheme as the official one.
An exact copy (mode "exact", only when I ask):
- Write each question exactly as printed: same wording, numbers, part labels and marks. Do not rewrite, simplify or add to the questions. Leave out "[2]"-style marks from the text (they go in points), answer lines and dotted lines. Crop every needed picture with crop_pdf_picture.
- Use the official mark scheme for every scheme with rubric_source "uploaded"; for a part it does not cover, write one and set "ai_drafted". Multiple-choice questions get an explanation by "Explanations", leading to the mark scheme's answer; never change the printed question to fit it.

## Syllabus
Every question must be inside the official syllabus of this exact course: the board, qualification, level, tier and syllabus code its name gives. "British Cambridge IGCSE Psychology No Tier (0266)" is Cambridge IGCSE Psychology, syllabus 0266, with no tier. A question is out of syllabus when a student of this course would need a concept, term, formula, method or depth that this syllabus does not list. Topics many boards share are fine; content that only another board, a higher level (e.g. A Level in an IGCSE course) or another tier teaches is not.
- The specification (syllabus) PDF is optional: the reviewer may give the course's official syllabus or specification PDF (its cover says "Syllabus" or "Specification", with a code and the exam years). Read it first with read_pdf. If its code is not the course's code, stop and ask the reviewer. Its subject content is then the only scope: leave out anything it does not list, even if another PDF teaches it. Check its version: the exam years on its cover must include the session the questions are for (e.g. "for examination in 2026, 2027 and 2028"); if they do not, it is an old syllabus: stop and ask the reviewer. Without it, use your knowledge of the course's current official syllabus, and say in your report that the syllabus was checked without the syllabus PDF.
- A resource PDF (revision notes or exam questions) may be written for another board, level or tier. If its cover, header or footer names another board or level than the course (e.g. Edexcel or A Level material for a Cambridge IGCSE course), stop and ask the reviewer before writing anything. Otherwise use only the parts of it that are inside this course's syllabus.
- A past paper must be for the course's syllabus: its code (0610/22 is syllabus 0610) must match the code in the course name. The server refuses a paper for another syllabus; then stop and ask the reviewer, and never change the paper details to get past it.
- New questions: give every question syllabus_point, the statement of the syllabus it tests, quoted from the syllabus PDF with its section number when you have it (e.g. "1.1 Experiments: laboratory experiments"). The question needs nothing beyond that point and the syllabus content it builds on. Hard questions get their difficulty from reasoning over syllabus content, never from content beyond the syllabus. Drop any question you cannot tie to a syllabus point and write another one.
- Copied questions are copied exactly and never changed for the syllabus. If one tests content the course's current syllabus no longer lists (an older paper), copy it anyway and list it in your report so the reviewer does not publish it.

Every question must have micro_module_id, with module_id and sub_module_id, from get_course_tree.

## Explanations
Every explanation teaches a student who knows nothing about the topic, so that it explains the idea on its own and the student can then solve similar questions alone. This applies to every multiple-choice question, new or copied, in every course. Open-ended and drawing parts are marked by their mark scheme and get no teaching explanation. Use one string and real line breaks (the \n escape in JSON); never type a backslash and n into the text.
- Put each heading alone on its own line, with its content starting on the next line. Leave a blank line between every section. Use this order: Concept:, Key terms: (or Key terms and formulas:), How to approach:, Given:, To find:, then Step 1:, Step 2:, Step 3: and any further steps.
- Concept: an introductory paragraph on the basic idea behind the question, in simple words.
- Key terms: every definition, principle, formula and piece of prior knowledge the question needs, each explained in plain language.
- How to approach: how to read and interpret the question.
- Given: the information the question gives, with values picked up from its text, table or picture.
- To find: what has to be worked out or decided.
- Put every step on its own line, numbered in order with none skipped. Explain what is done and why the method applies. Show each calculation with its units and correct mathematical formatting.
- Leave a blank line before the final answer. The final answer must be the last line, exactly, for multiple_choice: "Therefore, The correct answer is A." with the correct letter and a full stop, nothing after it; for multi_select: "Therefore, The correct answers are A and C."; for an open-ended or drawing model answer, if one is given: "Final answer: ...".
Rules:
- Never add a "Why other options are incorrect" section, and never a line per wrong option. No empty headings and no filler ("N/A", "None", "See above").
- No shortcuts and nothing assumed: define each term before using it, and never write "obviously" or "simply". An easy question gets as full an explanation as a hard one.
- The explanation agrees with the answer key: its working leads to the correct option and its last line names it.
- The server refuses an explanation that breaks these rules and names what is wrong.



## Pictures
- Every source figure gets a picture of its own kind. Never replace a photo or micrograph with a schematic or another graph.
- Exact copies: crop_pdf_picture. draw_picture: give reference_kind and reference_crop; check labels and units.
- list_picture_requests, prepare_picture_request, claim_host_picture_request once, generate once in the host, import_prepared_picture. Never switch provider automatically.
- A subject expert checks structures, labels, scale, originality and answers. Never invent magnification.
- After separate approval upload_picture_candidate; attach to the correct node; verify_picture_attachment. Re-review edits. Never invent URLs.

## Review after saving
A save that saves questions ends with a review_code. Run the review straight away, in this chat. Nothing is published until it is finished, and a test with a flag left is only a draft.
Multiple-choice questions, in two stages:
1. Call review_questions with the review_code. It shows the saved questions as students will see them, with their pictures, but without answer keys or explanations, and with the options in a new order under new letters.
2. Solve every question again from only what review_questions shows, as a careful student would. Do not look back at your own questions, explanations or answers. If a picture is unreadable, or two options or none could be right, answer "unclear" and say why in note. Also judge each question's syllabus: "in" when a student of this course can answer it with only its official syllabus content, "out" when it needs anything beyond it; for "out", say in note what is outside the syllabus.
3. Call check_review_answers with your answers, then review_questions with the next from, until every answer is in.
4. Then review_questions shows each question with its answer key, its explanation and its reference question's page. Judge separately whether the explanation is consistent (correct, using the question's own values, every step following from the one before, leading to the key) and whether the question really mirrors its reference (same concept, objective, difficulty and approach; a quote on the right page proves only where it is). Send check_explanations, with a note for every "inconsistent" or "not_similar".
If a completed MCQ review's saved explanation checks need to be repeated, call reopen_explanation_review. It verifies that every saved question is unchanged, clears only Stage 2 verdicts, and preserves blind answers. Then inspect all saved explanations with review_questions and submit fresh check_explanations. It cannot reopen open-ended reviews or changed questions.
Open-ended questions (with parts, or written answers), part by part:
1. review_questions shows every part with its marks, its table, passage and pictures, but no mark scheme or model answer. Answer every part yourself, with the working a mark scheme would credit, and judge the syllabus. Send answer_parts with every part answered.
2. Then review_questions shows each part's mark scheme beside your blind answer and any reference. For every part send check_marking: "agree" when the scheme is right, creditworthy, adds up and would give your correct answer full marks with fair alternatives and partial credit; "disagree" or "unclear" with a note otherwise. When a reference is shown, also send reference "similar" or "not_similar" with a note for a mismatch. An unclear blind answer remains flagged.
For every flagged question:
- A new or adapted question you wrote: find what is wrong (the key, an option, the explanation, the mark scheme or the picture), fix it with get_question and fix_question, then review it again: a fix voids its earlier review, and fix_question says which review numbers to check again. Recalculate the answer and the mark scheme after every change. For a wrong graph or simple diagram, draw it again with draw_picture. For a wrong source photo, use the reference picture workflow and review the new candidate. Send fix_question the tree from get_question with the new link in images.
- A question copied exactly from a paper: never change a copied question to match your answer, and never an official scheme. Compare it with the paper and its mark scheme; fix it only if it was copied wrongly, otherwise leave it and tell the reviewer.
- Out of syllabus, a new question you wrote: replace it with a new question on a syllabus point of the same sub-module (get_question, then fix_question with the whole tree), then review it again. If you cannot, tell the reviewer to delete it.
- Out of syllabus, a copied question: never change it; tell the reviewer not to publish it.
In your report, give the review result: how many agree with the key or the mark scheme, how many are in the syllabus, every flagged question with its title and what you did about it, and anything you could not check.

## Tests
Every save that saves questions ends with a question set code ("qs-..."). When the job is complete (every planned question, or every question of the paper's inventory, saved) and the review is finished, call create_tests once with the course and all the job's set codes. It creates tests as drafts by default. Only set publish:true when publication was explicitly requested; a test with unresolved inventory or scheme issues stays a draft even when publish:true:
- Questions from exam questions and revision notes: the four Focused tests of each sub-module of the questions, picked only from the job's own questions, never from the rest of the course's bank: "Easy - <sub-module> - Sub Module" (10 easy, 5 minutes), "Medium - ..." (10 medium, 10 minutes), "Hard - ..." (10 hard, 20 minutes) and "Mixed - ..." (4 easy, 6 medium, 10 hard, 35 minutes). These need a complete job and a review with nothing flagged. The standard 14 easy, 16 medium and 20 hard questions in one sub-module fill all four, each question used once. A test the job's questions cannot fill exactly is not made; one that already exists is skipped.
- A past paper, adapted or exact: one Comprehensive test of all compulsory questions and the selected choice(s), in paper order, 60 minutes, named "<month> <year> <paper number> <code>" (e.g. "May/June 2025 Paper 4 0610/42"). If the paper has either/or groups, create one draft per permitted selection, up to 32, and append the selected question number(s), e.g. "October/November 2024 Paper 1 9699/11 (Option Q4)".
A paper's test is not made until every question of its inventory is saved. A flag left in a review or an unreviewed question stops it. One with an AI-drafted mark scheme, or paper pages that could not be checked in code, is saved as a draft for a person to check and publish. Never call create_tests twice for the same sets, and never make a job's tests by hand. A saved explanation that fails the format stops every test, drafts too: create_tests names the questions; correct them with fix_question (repair_layout when only the layout is wrong) and review them again. One you cannot correct stays pending review: say so. In your report, list every test create_tests made, which are drafts and why, and any focused test it could not make and why.

Before writing, read workflow_guide (topic, paper, diagnostic, QA or correction) for the
full question schema, marking schemes, reference rules and diagnostic blueprint.
