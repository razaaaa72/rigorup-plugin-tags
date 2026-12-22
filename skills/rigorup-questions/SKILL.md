---
name: rigorup-questions
description: Put questions into a Rigorup course as drafts with the rigorup MCP tools — new multiple-choice questions from a resource PDF (e.g. Save My Exams), or past papers kept in their own format (adapted, or copied exactly when asked) with parts, mark schemes and pictures — then review them and make their Focused or Comprehensive tests. Use when the reviewer asks to create, import or save Rigorup questions or tests.
---

# Rigorup questions

Rigorup MCP helps the Rigorup academic team put questions into a Rigorup course as drafts, using their own AI.
Four jobs:
1. New multiple-choice questions written from a resource PDF, with the topic's exam questions PDF and, if given, a textbook as references, never copied word for word (prompt create_questions): read_pdf every reference PDF -> start_job (the plan: 50 questions, 14 easy, 16 medium, 20 hard, at least 3 picture and 3 table questions, at least 60% mirroring a verified reference question) -> write (draw simple graphs and diagrams, or use generate_similar_picture for a photographic source when the reviewer approves sending that crop to Google) -> save_questions with the job_code -> review in two stages -> create_tests.
2. A past paper, kept in its own format (prompt import_exam_questions): read every page -> start_job kind "paper" -> record_inventory (every question, part, mark and diagram of the paper, checked page by page) -> pictures (draw simple diagrams for an adapted paper, generate a similar but distinct photograph from the paper crop only after the reviewer approves Google processing, and crop source visuals for an exact copy) -> save_question_trees (questions with parts) or save_questions (single questions), each question under its number as key -> review (multiple choice: answers, then explanations; open-ended: every part answered blind, then each mark scheme checked) -> create_tests. By default the paper is adapted: every question and part kept in order with the same marks, concepts and difficulty, new wording, values and context, appropriately recreated visuals and an AI-drafted mark scheme. Adapted MCQ tests are named "Practice Paper N (Px)". Open-ended paper tests, adapted or exact, use the source details "<month> <year> <paper number> <code>". An exact copy only when the reviewer asks for one. A past paper is never turned into 50 multiple-choice questions, and a multiple-choice paper stays multiple choice unless the reviewer agrees to another format.
3. Fixing a saved question (prompt fix_question): get_question (by id, link or title words) -> show the reviewer the change -> fix_question. A fix voids the question's review: check it again with review_questions.
4. A course-wide Diagnostic Test (prompt create_diagnostic_test): read the paper and applicable official syllabus -> start_diagnostic_job -> record_diagnostic_blueprint -> save 20 original MCQs -> review every question in both stages -> create_diagnostic_test. This creates a 30-minute draft named exactly "Diagnostic Test" for eligible Coaching and Publisher organisations. Never use create_tests for this job.
Always start with whoami (sign_in if needed) and get_course_tree for the module ids.
A course can be given by its name, link or id. If a tool lists several matching courses, ask the reviewer which one and use its id from then on.
Questions are saved as drafts. The reviewer then opens the Teacher dashboard -> Question database, filters Draft, reviews and publishes.
After the review, create_tests makes the job's tests from the question set codes the saves gave (see "Tests"): a topic PDF gives four Focused tests per sub-module, an adapted MCQ paper one "Practice Paper N (Px)", and an open-ended paper one test named by its month, year, paper number and code. Tests stay drafts unless publication is explicitly requested with publish:true; one with anything unresolved stays a draft either way. Every MCQ explanation is checked before saving and again before its question can enter a test.
Within a job, reuse the same key for a retry. An uncertain tree save is reconciled by content, and the server stops if it cannot identify the saved question uniquely. Outside a job, after a partial save, send only what was not saved.
When a save gives a review_code, run the review at once in the same chat (see "Review after saving").
Never invent facts, page or question numbers, answers or missing source content: say what you could not read or verify, and leave it out of anything published.
Never ask the reviewer for their password in chat: sign_in opens a local sign-in page for that.
Every result starts with the Rigorup environment (test or production); mention it when you report back.
The server sets every question's tags; never write tags_jsonb. Past papers: send paper (kind, month, year, paper_number, paper_code from the cover page) on every save call. New questions and adapted paper questions: give every question its sub_module_id.
Every question must be inside the official syllabus of the exact course: the board, qualification, tier and syllabus code in its name, and the syllabus PDF when the reviewer gives one (see "Syllabus"). New questions need syllabus_point; a past paper must be for the course's syllabus code; the review also judges every saved question "in" or "out" of the syllabus.
Every question meets the Question Bank Quality Standards: references are checked in the PDF itself, every multiple-choice explanation follows "Explanations" (a teaching explanation for a student with no prior knowledge, headings and section spacing on separate lines, each step on its own line, ending "Therefore, The correct answer is A."), and the server refuses explanations that miss or misorder a heading or contradict the answer key, a typed \n, malformed or unwrapped maths, repeated new questions, mark schemes that do not add up, and module ids that do not match the course.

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

For new questions from a resource PDF, use create_questions. For a past paper, use import_exam_questions. To fix a saved question, use fix_question. For a course-wide Diagnostic Test, use create_diagnostic_test. Read the course's syllabus PDF first when supplied.

## Past papers
A past paper keeps its own format. It is never turned into 50 multiple-choice questions, and a multiple-choice paper stays multiple choice: ask me before changing a paper into another format.
- Read every page with read_pdf (images true for pages with diagrams, tables or graphs), one page at a time if needed, and the mark scheme if I gave one. Check the cover: board, qualification, tier, syllabus code and session must be this course's (see "Syllabus").
- start_job kind "paper" with paper_pdf, mark_scheme_pdf (if given), paper (its details from the cover page) and mode: "adapted" unless I asked for an exact copy ("exact", with exact_reason quoting my request).
- record_inventory: every question of the paper, page by page: its number, page and marks, and its answerable parts in order (label as printed, page, marks, and diagram true when the part uses a figure, graph, table picture or photo), with the paper's total marks. The server checks it against the PDF's text (every page read, each question on its page, each page's printed [n] marks one for one, the total, every Fig.) and refuses a gap. A question or part you cannot read is never invented: tell me, and the paper's test waits.
- Save every question under its number as key, in paper order: save_question_trees for a question with parts, save_questions for a single question. The server refuses a question whose parts or marks differ from the inventory, and a key saved earlier is not saved again (change it with fix_question). After a time-out, send the same call again. The server stops if it cannot safely reconcile the save. The server checks the saved content and stops if it cannot uniquely identify the question.
An adapted paper (mode "adapted", the default):
- Every question and part in the same order, with the same marks, concepts, command words, assessment objectives, difficulty and structure; change the wording, values and context so that no question is copied. Keep the paper's question types (multiple choice stays multiple choice; written parts stay written).
- Each question gives reference {"page", "question", "quote"}: the paper question it adapts, its own number, with at least 6 of its words as printed.
- Redraw every needed diagram, graph or chart with draw_picture, similar to the paper's but with its own values and labels; check its labels, units, scales and readability. For source photos and micrographs, use generate_similar_picture only after reviewer approval for Google processing. If the key is not set up, call configure_image_generation to open the local key form. Never replace photos with diagrams. If Google generation is unavailable or the output is not scientifically faithful, stop and report the image for human review.
- Solve every part, then write its mark scheme with rubric_source "ai_drafted": with the official scheme given, keep its marking logic, points, alternatives and partial credit, and recalculate every value for the new numbers; without it, write it from the syllabus and the marks. The marks add up to the part's. Multiple-choice questions get an explanation by "Explanations".
- Every adapted question needs its sub_module_id (the server tags it with its sub-module, its pictures and tables, then the paper's details). An adapted MCQ paper test is "Practice Paper N (Px)". An open-ended paper test uses the source paper's month, year, paper number and code. Never present an adapted paper or its scheme as the official one.
An exact copy (mode "exact", only when I ask):
- Write each question exactly as printed: same wording, numbers, part labels and marks. Do not rewrite, simplify or add to the questions. Leave out "[2]"-style marks from the text (they go in points), answer lines and dotted lines. Crop every needed picture with crop_pdf_picture.
- Use the official mark scheme for every scheme with rubric_source "uploaded"; with no mark scheme given, every scheme is "ai_drafted" for the reviewer to check. Multiple-choice questions get an explanation by "Explanations", leading to the mark scheme's answer; never change the printed question to fit it.

## Diagnostic tests
Use this workflow for "Create diagnostic test <paper path> for <full course name>". It creates a real Rigorup diagnostic draft for an eligible Coaching or Publisher organisation. It is separate from Focused, Comprehensive and standard 50-question jobs.

1. Call whoami and sign_in if needed. Resolve the exact course with get_course_tree. Ask if the course is ambiguous. Read every page of the reference paper and any supplied official syllabus or course-structure PDF with read_pdf. Confirm board, qualification, subject, code, tier, examination years and official assessment objectives using the applicable official syllabus. Use official guidance and the course structure to supplement it. The paper supplies style and difficulty only. Never invent a syllabus statement, weighting or objective. If essential information is missing, ask for the applicable official syllabus and flag what remains unverified.
2. Call start_diagnostic_job. Before writing, call record_diagnostic_blueprint with the curriculum identity and 20 ordered syllabus points mapped to course sub-modules. Cite exact syllabus page quotes where available. Spread questions across the widest reasonable range of important topics. Follow official weightings where documented. Record uncertainty when evidence is unavailable. If the host turns nested tool arguments into null, send the full blueprint as a JSON string in blueprint_json and leave identity, identity_evidence and questions null.
3. Write 20 independently constructed, unique text-only MCQs. Q1–Q8 are Medium, Q9–Q20 Hard. Medium needs 2–3 meaningful reasoning steps and Hard at least 3. Use four distinct plausible options, one correct answer, five correct answers in each saved position, and no consecutive identical positions. Avoid copied or superficially modified questions, ambiguous ranges, equivalent options and "all/none of the above". No images, diagrams, graphs, maps, tables or passages.
4. Solve each stem before drafting distractors. Verify the syllabus, formulas, units, signs, rounding, scientific facts and every option. Derive numerical distractors from real mistakes. Run calculations with an available computation tool and report only checks actually performed. Solve each question again without its key.
5. Use readable Unicode in prose, titles, questions and options. Put every mathematical expression in one single-dollar KaTeX span as required by "Mathematical formatting for every course". Reject HTML, MathML, code fences and corrupted Unicode. Follow the full "Explanations" format below. Medium questions need at least two meaningful steps and Hard questions at least three.
6. Save with save_questions, source ai_generated, the diagnostic job_code, keys q1–q20, syllabus_point and sub_module_id matching the blueprint. Do not attach a reference question. If the host turns nested arguments into null, send the complete save object as a JSON string in payload_json and leave questions, passages and paper null. Run review_questions and check_review_answers for every saved question without looking at its key, then review the key and explanation with check_explanations. If the host turns review arrays into null, use answers_json or checks_json with a JSON string array, and leave answers or checks null. Flag unclear answers or syllabus disagreements. Fix and re-review changed questions. A second pass by the same AI cannot guarantee correctness.
7. Call get_diagnostic_blueprint. Review curriculum identity, the official source and coverage against the saved questions. Call check_diagnostic_blueprint with honest verdicts and a note. Mark missing evidence or uncertain coverage as uncertain. Repeat this check after edits.
8. Call create_diagnostic_test with the job_code. It creates one 30-minute draft named exactly "Diagnostic Test" with is_diagnostic set. Review unresolved evidence in Teacher before publishing. Report the draft ID, coverage, uncertainties and checks actually performed. Never claim live rendering or academic accuracy was verified without evidence.

## Explanations
Every diagnostic MCQ explanation teaches a student who knows nothing about the topic, following the full MCQ teaching template. Put each heading alone on its own line, start its content on the next line, and leave a blank line between every section. Use the exact headings Concept:, Key terms:, How to approach:, Given: and To find:, then put every step on its own line (Step 1:, Step 2:, Step 3: and any later steps). Leave a blank line before the final answer. The explanation must have at least 60 words and enough reasoning for a student to solve a similar question. Medium needs at least two meaningful steps and Hard at least three. The final line is exactly "Therefore, The correct answer is A." with the correct letter and a full stop, nothing after it. Keep the capital T in The. Never mention option letters or positions in the explanation body or discuss other options. Follow the mathematical formatting rules for every course. Never type a backslash and n into the text where a real line break is required. Never add a "Why other options are incorrect" section.

## Syllabus
Every question must be inside the official syllabus of this exact course: the board, qualification, level, tier and syllabus code its name gives. "British Cambridge IGCSE Psychology No Tier (0266)" is Cambridge IGCSE Psychology, syllabus 0266, with no tier. A question is out of syllabus when a student of this course would need a concept, term, formula, method or depth that this syllabus does not list. Topics many boards share are fine; content that only another board, a higher level (e.g. A Level in an IGCSE course) or another tier teaches is not.
- The syllabus PDF: the reviewer may give the course's official syllabus or specification PDF (its cover says "Syllabus" or "Specification", with a code and the exam years). Read it first with read_pdf. If its code is not the course's code, stop and ask the reviewer. Its subject content is then the only scope: leave out anything it does not list, even if another PDF teaches it. Check its version: the exam years on its cover must include the session the questions are for (e.g. "for examination in 2026, 2027 and 2028"); if they do not, it is an old syllabus: stop and ask the reviewer. Without it, use your knowledge of the course's current official syllabus, and say in your report that the syllabus was checked without the syllabus PDF.
- A resource PDF (revision notes, an exam questions PDF or a textbook) may be written for another board, level or tier. If its cover, header or footer names another board or level than the course (e.g. Edexcel or A Level material for a Cambridge IGCSE course), stop and ask the reviewer before writing anything. Otherwise use only the parts of it that are inside this course's syllabus.
- A past paper must be for the course's syllabus: its code (0610/22 is syllabus 0610) must match the code in the course name. The server refuses a paper for another syllabus; then stop and ask the reviewer, and never change the paper details to get past it.
- New questions: give every question syllabus_point, the statement of the syllabus it tests, quoted from the syllabus PDF with its section number when you have it (e.g. "1.1 Experiments: laboratory experiments"). The question needs nothing beyond that point and the syllabus content it builds on. Hard questions get their difficulty from reasoning over syllabus content, never from content beyond the syllabus. Drop any question you cannot tie to a syllabus point and write another one.
- Copied questions are copied exactly and never changed for the syllabus. If one tests content the course's current syllabus no longer lists (an older paper), copy it anyway and list it in your report so the reviewer does not publish it.
- The review checks every saved multiple-choice question against the syllabus again, "in" or "out" (see "Review after saving").

## Single questions (save_questions)
One object per question:
- key: short unique id, e.g. "q1"; in a paper job, the question's number on the paper, e.g. "7". Problems come back by key. Within a job the same key always means the same question: a retry under it updates the draft, never a copy.
- title: short descriptive title that does not give the answer away.
- content: the question text.
- question_type: "multiple_choice" (one correct answer), "multi_select" (more than one) or "open_ended".
- answer_options: [{"text": "..."}, ...] in A, B, C, D order. No empty or repeated options. [] for open_ended.
- correct_answers: positions of the correct options, counting from 0 (A = 0, B = 1, C = 2, D = 3). Exactly one for multiple_choice.
- difficulty: "easy", "medium" or "hard".
- explanation: required on every multiple_choice and multi_select question, new or copied: the teaching explanation in the format under "Explanations".
- syllabus_point (new questions, source "ai_generated", required): the statement of the syllabus the question tests (see "Syllabus"). The server keeps it for the review and does not save it in Rigorup.
- reference (new questions, source "ai_generated"): the reference question this one closely mirrors, as an object: {"pdf": "<full path of a reference PDF of the job>", "page": 3, "question": "4(b)", "quote": "<at least 6 of its words, exactly as printed>"}. The server checks that the quote belongs to the uniquely identified question or part on that page. Ambiguous layouts and scans do not count as verified. Leave it out for a question that mirrors none. At least 60% of the job's questions need a verified one (see "Reference material"). Kept on this computer; not saved in Rigorup.
- module_id, sub_module_id, micro_module_id: ids from get_course_tree. Give the most specific one you can; set all three when you know them. The server refuses a module or micro-module that is not the sub-module's own.
- tags_jsonb: leave it out; the server sets the tags (see "Tags").
- image_url (optional): a link from crop_pdf_picture, draw_picture or generate_similar_picture. One picture per question.
- open_ended only: points (whole number) and the mark scheme fields listed under "Mark schemes".
- passage_key (optional, source "pdf_mapping" only): the key of a shared passage in passages: [{"key": "p1", "content": "..."}]. Every passage must be used by at least one question.
No other fields: the backend refuses unknown ones.

## Questions with parts (save_question_trees)
Send each exam question as a tree. The root node:
- type: "composite" when the question is only a stem with parts; otherwise the type of its own answer.
- title: short descriptive title, e.g. "Forces on a falling ball".
- content: the stem (the text before the first part). May be "" for a composite with no stem.
- module_id, sub_module_id, micro_module_id: ids from get_course_tree. Parts take them from the root unless they set their own.
- difficulty: "easy", "medium" or "hard". Leave tags_jsonb out: the server sets the tags (see "Tags").
- images: [{"url": "<link from a supported picture tool>"}] for pictures that belong to the stem.
- parts: the parts, in paper order.
Beside the tree, in a paper job: key (the question's number on the paper) and, for an adapted paper, reference {"page", "question", "quote"}: the paper question it adapts (its own number).
Each part:
- part_label: "a", "b", "i", "ii"... without brackets. Unique among its siblings.
- type: "open_ended", "multiple_choice", "multi_select", "drawing" or "composite" (a part that only holds sub-parts).
- content: the part's own text only. Never repeat the stem.
- points: the marks printed for the part (whole number). A part that has its own answer and sub-parts uses own_points for its own marks instead; a composite has neither.
- images: [{"url": "..."}] for pictures that belong to this part.
- multiple_choice / multi_select: answer_options [{"text": "..."}] and correct_answers (positions from 0).
- open_ended and drawing: a rubric (see "Mark schemes").
- drawing (plot, sketch, draw, label, complete a diagram): response_spec {"task": "plot" | "sketch" | "draw" | "label" | "complete_diagram", "base_image": "<link from crop_pdf_picture, if the student draws on a printed grid or diagram>", "instructions": "..."}. A drawing part has no parts.
- parts: sub-parts, same format. At most 4 levels deep and 200 nodes in one question.
A shared source text, case study or extract goes once in passage: {"content": "..."} beside the tree, not in the question text.
Do not use fill_blank, matching or grid (their support in Rigorup is not verified): write them as open_ended with the mark scheme instead. A matching task: open_ended whose content lists both columns (a Markdown table) and asks for each pair, e.g. "1 – C"; its mark scheme gives every correct pair with its marks, as the paper awards them.

## Tags
The server tags every question; tags you write are replaced.
- Questions written from a resource PDF (save_questions, source "ai_generated"): the sub-module name in lowercase and, if it has several words, also without spaces ("air pollution", "airpollution"); plus "table" and "tablebasedquestion" when the content has a Markdown table, and "image" and "imagebasedquestion" when it has a picture (image_url). Every question needs its sub_module_id.
- Questions of an adapted paper (a paper job, mode "adapted"): the same sub-module tags, then "table"/"tablebasedquestion" and "image"/"imagebasedquestion" when the question or any of its parts has a table or picture, then the paper's month, year, paper number and paper code (and "openendedquestion" for an open-ended paper). Every question needs its sub_module_id; send paper on every call.
- Questions copied from a past paper (an exact copy: save_questions with source "pdf_mapping", and save_question_trees): send paper on every call:
  {"kind": "mcq" or "open_ended", "month": "May/June", "year": "2025", "paper_number": "Paper 2", "paper_code": "0610/22"}
  kind "mcq" for a multiple-choice paper; "open_ended" for a paper of written answers with a mark scheme.
  Take month (the session as printed), year, paper number and paper code with its variant from the cover page. For codes like 0610/22, the first digit after the slash is the paper number.
  A specimen paper is a past paper: send month "Specimen" and the year it is for ("For examination from 2027" -> "2027"). Its code has no variant: 0266/02 is Paper 2.
  Each question is tagged: month, year, paper number, paper code, "openendedquestion" for an open-ended paper, then the table and picture tags when the question or any of its parts has one.

## Mark schemes
On every open_ended and drawing part (for save_questions, put these fields on the row instead of inside rubric):
"rubric": {
  "marking_scheme": [{"description": "one creditworthy point", "marks": 1, "ao": "AO1"}, ...],
  "rubrics_and_instructions": [{"text": "a marking note, e.g. Award at most 3 marks."}],
  "rubric_extras": {"also_accept": ["..."], "do_not_accept": ["..."], "indicative_content": ["..."]},
  "rubric_source": "uploaded" or "ai_drafted",
  "command_word": "Explain"
}
- An exact copy with the official mark scheme: copy its points one per item with their marks, and set rubric_source "uploaded". Never change an official scheme to match your own answer.
- An adapted paper: always rubric_source "ai_drafted", never "uploaded": the scheme is new. With the official scheme given, keep its marking logic, points and partial credit, and recalculate every value, unit and answer for the new numbers. Without it, write the scheme from the syllabus and the marks. Solve every part yourself first.
- No mark scheme given: write one yourself from the syllabus and the marks, and set rubric_source "ai_drafted" so the reviewer checks it.
- The marks of the items add up to the part's points (the server refuses a scheme that gives fewer). If the scheme lists more creditworthy points than marks, add a note "Award at most N marks." List the correct alternatives in also_accept.
- ao is optional; use it when the scheme or syllabus names the assessment objective.
- Levels-of-response questions: put each level descriptor in rubrics_and_instructions ("Level 3 (5–6 marks): ...") and the indicative content in indicative_content.
- explanation (optional): a short model answer ending "Final answer: ...", never a teaching explanation.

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
- The server refuses a multiple-choice question whose explanation misses a heading or has them out of order, puts heading content on the heading line, misses a blank line between sections, has an empty heading, skips or merges steps, has fewer than 60 words, discusses the wrong options, names another answer than the key, or whose last line is not exactly the form above with the key's letter.

## Pictures
- Every diagram, graph, table picture or photo a student needs must be put on the node that shows it. Use crop_pdf_picture for exact copies. For adapted questions, use draw_picture for graphs and simple diagrams. For a photo, photomicrograph, specimen or realistic apparatus image, use generate_similar_picture with a crop from the source PDF only after the reviewer explicitly approves sending the crop to Google's Gemini API. If no key is configured, call configure_image_generation and let the reviewer enter it in the local browser page. This may incur Google charges. Never replace a photo or micrograph with a schematic, and never use the original crop as the adapted image.
- A generated adapted image must be original and visibly different while preserving the relevant subject, scientific stage or phenomenon and the useful composition. Do not add labels or text unless the question needs them. Check the returned preview against the source and question. If a structure, stage, label or other assessed detail looks wrong or unclear, do not save it. Stop and report that the image needs human review.
- Never invent a link. Picture links must come from crop_pdf_picture, draw_picture or generate_similar_picture.
- Find the box on the page picture from read_pdf. Include axis labels, keys and the figure's own labels; leave out the question text, the figure number line and the marks.
- Check the preview crop_pdf_picture returns. If something is cut off or extra text is in it, crop again (use upload false to try a box without uploading).
- A table that is text can be written as a Markdown table in content instead of a picture.
- Copied multiple-choice questions whose options A–D are pictures (diagrams, graphs, structures): crop one box that holds all four pictures with their printed letters, put its link in image_url, and make the options the printed letters as text: "A", "B", "C", "D", in that order. The correct answer is the letter the mark scheme gives. A question holds one picture: if its stem has a figure of its own, crop one box that covers both.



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
- A new or adapted question you wrote: find what is wrong (the key, an option, the explanation, the mark scheme or the picture), fix it with get_question and fix_question, then review it again: a fix voids its earlier review, and fix_question says which review numbers to check again. Recalculate the answer and the mark scheme after every change. For a wrong graph or simple diagram, draw it again with draw_picture. For a wrong source photo, use generate_similar_picture only after reviewer approval for Google processing. Send fix_question the tree from get_question with the new link in images.
- A question copied exactly from a paper: never change a copied question to match your answer, and never an official scheme. Compare it with the paper and its mark scheme; fix it only if it was copied wrongly, otherwise leave it and tell the reviewer.
- Out of syllabus, a new question you wrote: replace it with a new question on a syllabus point of the same sub-module (get_question, then fix_question with the whole tree), then review it again. If you cannot, tell the reviewer to delete it.
- Out of syllabus, a copied question: never change it; tell the reviewer not to publish it.
In your report, give the review result: how many agree with the key or the mark scheme, how many are in the syllabus, every flagged question with its title and what you did about it, and anything you could not check.

## Tests
Every save that saves questions ends with a question set code ("qs-..."). When the job is complete (every planned question, or every question of the paper's inventory, saved) and the review is finished, call create_tests once with the course and all the job's set codes. It creates tests as drafts by default. Only set publish:true when publication was explicitly requested; a test with unresolved review, inventory, or scheme issues stays a draft even when publish:true:
- Questions from a resource PDF (topic PDF): the four Focused tests of each sub-module of the questions, picked from the course's whole question bank like the Teacher dashboard's Create New Test: "Easy - <sub-module> - Sub Module" (10 easy, 5 minutes), "Medium - ..." (10 medium, 10 minutes), "Hard - ..." (10 hard, 20 minutes) and "Mixed - ..." (4 easy, 6 medium, 10 hard, 35 minutes). These need a complete job and a review with nothing flagged. A test the bank cannot fill exactly is not made; one that already exists is skipped.
- An adapted MCQ paper: one Comprehensive test of all its questions in the paper's order, 60 minutes, "Practice Paper N (Px)": N follows the course's highest Practice Paper number, x is the paper number.
- An open-ended paper, adapted or exact: one Comprehensive test of all its questions in the paper's order, 60 minutes, named "<month> <year> <paper number> <code>" (e.g. "May/June 2025 Paper 4 0610/42").
- An exact MCQ paper: one Comprehensive test of all its questions in the paper's order, 60 minutes, named "<month> <year> <paper number> <code>".
A paper's test is not made until every question of its inventory is saved. A comprehensive test with a flag left in its review, an unreviewed question, an AI-drafted mark scheme, or paper pages that could not be checked in code is saved as a draft for a person to check and publish. Questions with a reading passage are fine: each shows its own passage. Never call create_tests twice for the same sets, and never make a job's tests by hand. In your report, list every test create_tests made, which are drafts and why, and any focused test it could not make and why.
