---
name: rigorup-questions
description: Put questions into a Rigorup course as drafts with the rigorup MCP tools — new multiple-choice questions from a resource PDF (e.g. Save My Exams) or from a past paper given on its own, or past papers copied with their mark schemes, parts and pictures — then make their Focused or Comprehensive tests. Use when the reviewer asks to create, import or save Rigorup questions or tests.
---

# Rigorup questions

Rigorup MCP helps the Rigorup academic team put questions into a Rigorup course as drafts, using their own AI.
Three jobs:
1. New multiple-choice questions written from a resource PDF (with the topic's exam questions PDF and, if given, a textbook as references), or 50 written from a past paper given without its mark scheme, never copied word for word (prompt create_questions): read_pdf -> write (draw_picture for each picture question) -> save_questions -> review -> create_tests.
2. A past paper (or exam-style questions) given with its mark scheme, copied exactly with parts, mark schemes and pictures (prompt import_exam_questions): read_pdf -> crop_pdf_picture for each diagram -> save_question_trees (questions with parts) or save_questions (single questions) -> review of the multiple-choice questions -> create_tests.
3. Fixing a saved question (prompt fix_question): get_question (by id, link or title words) -> show the reviewer the change -> fix_question.
Always start with whoami (sign_in if needed) and get_course_tree for the module ids.
A course can be given by its name, link or id. If a tool lists several matching courses, ask the reviewer which one and use its id from then on.
Questions are saved as drafts. The reviewer then opens the Teacher dashboard -> Question database, filters Draft, reviews and publishes.
After the review, create_tests makes the job's tests from the question set codes the saves gave (see "Tests"): a topic PDF gives four Focused tests per sub-module, a past paper on its own one "Practice Paper N (Px)", a copied past paper one test named by its month, year, paper number and code.
Every save creates new drafts: after a partial save, send only what was not saved, never the whole set again.
When a save gives a review_code, run the review at once in the same chat: review_questions shows the saved multiple-choice questions without their answer keys; solve each again and send your answers with check_review_answers.
Never ask the reviewer for their password in chat: sign_in opens a local sign-in page for that.
Every result starts with the Rigorup environment (test or production); mention it when you report back.
The server sets every question's tags; never write tags_jsonb. Past papers, copied or used to write new questions: send paper (kind, month, year, paper_number, paper_code from the cover page) on every save call. New questions written from a resource PDF or a past paper: give every question its sub_module_id.
Every question must be inside the official syllabus of the exact course: the board, qualification, tier and syllabus code in its name, and the syllabus PDF when the reviewer gives one (see "Syllabus"). New questions need syllabus_point; a past paper must be for the course's syllabus code; the review also judges every saved multiple-choice question "in" or "out" of the syllabus.
Every question meets the Question Bank Quality Standards: at least 60% of new questions closely mirror a reference question (give each its reference), every multiple-choice explanation follows "Explanations" (a teaching explanation for a student with no prior knowledge, with no "Why other options are incorrect" section), and the server refuses explanations that miss a heading or contradict the answer key, broken maths markers, repeated new questions and module ids that do not match the course.

For new questions from a resource PDF (with the exam questions PDF and an optional textbook as references), or from a past paper given without its mark scheme (50 new multiple-choice questions, at least 60% mirroring a paper question, never word for word), use the create_questions prompt (it carries the team's generation rules and the 60% reference rule). For a past paper given with its mark scheme, use the import_exam_questions prompt. To fix a saved question, use the fix_question prompt. The reviewer may also give the course's syllabus PDF: read it first.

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
- key: short unique id, e.g. "q1". Problems come back by key.
- title: short descriptive title that does not give the answer away.
- content: the question text.
- question_type: "multiple_choice" (one correct answer), "multi_select" (more than one) or "open_ended".
- answer_options: [{"text": "..."}, ...] in A, B, C, D order. No empty or repeated options. [] for open_ended.
- correct_answers: positions of the correct options, counting from 0 (A = 0, B = 1, C = 2, D = 3). Exactly one for multiple_choice.
- difficulty: "easy", "medium" or "hard".
- explanation: required on every multiple_choice and multi_select question, new or copied: the teaching explanation in the format under "Explanations".
- syllabus_point (new questions, source "ai_generated", required): the statement of the syllabus the question tests (see "Syllabus"). The server keeps it for the review and does not save it in Rigorup.
- reference (new questions, source "ai_generated"): where the reference question this one closely mirrors is, e.g. "Exam questions p.3 Q4(b)", "Textbook ch.6 end-of-chapter Q12", "Paper Q7". Leave it out for a question that mirrors none. At least 60% of a save of 10 or more new questions need it (see "Reference material"). Kept on this computer; not saved in Rigorup.
- module_id, sub_module_id, micro_module_id: ids from get_course_tree. Give the most specific one you can; set all three when you know them. The server refuses a module or micro-module that is not the sub-module's own.
- tags_jsonb: leave it out; the server sets the tags (see "Tags").
- image_url (optional): a link from crop_pdf_picture or draw_picture. One picture per question.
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
- images: [{"url": "<link from crop_pdf_picture>"}] for pictures that belong to the stem.
- parts: the parts, in paper order.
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
Do not use fill_blank, matching or grid: write them as open_ended with the mark scheme instead.

## Tags
The server tags every question; tags you write are replaced.
- Questions written from a resource PDF (save_questions, source "ai_generated"): the sub-module name in lowercase and, if it has several words, also without spaces ("air pollution", "airpollution"); plus "table" and "tablebasedquestion" when the content has a Markdown table, and "image" and "imagebasedquestion" when it has a picture (image_url). Every question needs its sub_module_id.
- New multiple-choice questions written from a past paper given without its mark scheme (save_questions, source "ai_generated"): the same sub-module tags, then the paper's month, year, paper number and paper code. Every question needs its sub_module_id; send paper on every call with kind "mcq", even when the paper has written answers.
- Questions copied from a past paper (save_questions with source "pdf_mapping", and save_question_trees): send paper on every call:
  {"kind": "mcq" or "open_ended", "month": "May/June", "year": "2025", "paper_number": "Paper 2", "paper_code": "0610/22"}
  kind "mcq" for a multiple-choice paper; "open_ended" for a paper of written answers with a mark scheme.
  Take month (the session as printed), year, paper number and paper code with its variant from the cover page. For codes like 0610/22, the first digit after the slash is the paper number.
  A specimen paper is a past paper: send month "Specimen" and the year it is for ("For examination from 2027" -> "2027"). Its code has no variant: 0266/02 is Paper 2.
  Each question is tagged: month, year, paper number, paper code, and "openendedquestion" for an open-ended paper.

## Mark schemes
On every open_ended and drawing part (for save_questions, put these fields on the row instead of inside rubric):
"rubric": {
  "marking_scheme": [{"description": "one creditworthy point", "marks": 1, "ao": "AO1"}, ...],
  "rubrics_and_instructions": [{"text": "a marking note, e.g. Award at most 3 marks."}],
  "rubric_extras": {"also_accept": ["..."], "do_not_accept": ["..."], "indicative_content": ["..."]},
  "rubric_source": "uploaded" or "ai_drafted",
  "command_word": "Explain"
}
- From a real mark scheme: copy its points one per item with their marks, and set rubric_source "uploaded".
- No mark scheme: write one yourself from the syllabus and the marks, and set rubric_source "ai_drafted" so the reviewer checks it.
- The marks of the items should add up to the part's points. If the scheme lists more creditworthy points than marks, add a note "Award at most N marks."
- ao is optional; use it when the scheme or syllabus names the assessment objective.
- Levels-of-response questions: put each level descriptor in rubrics_and_instructions ("Level 3 (5–6 marks): ...") and the indicative content in indicative_content.
- explanation (optional): a model answer, written as under "Explanations".

## Explanations
Every explanation teaches a student who knows nothing about the topic, so that it explains the idea on its own and the student can then solve similar questions alone. This applies to every question type: multiple-choice questions, new or copied, and the model answer (explanation) of open-ended and drawing parts. One string, each heading at the start of its own line (\n between lines), in this order:
- Concept: an introductory paragraph on the basic idea behind the question, in simple words.
- Key terms: every definition, principle, formula and piece of prior knowledge the question needs, each explained in plain language.
- How to approach: how to read and interpret the question.
- Given: the information the question gives, with the values picked up from its text, table or picture.
- To find: what has to be worked out or decided.
- Step 1: ..., Step 2: ..., Step 3: ...: every step in order, none skipped, each saying what is done and why that formula, principle or method applies. Show every calculation with its units, e.g. (15.7 - 12.5) / 12.5 x 100 = 25.6%.
- Last line, for multiple_choice: "Therefore, the correct answer is B. <exact text of option B>"; for multi_select: "Therefore, the correct answers are A and C."; for an open-ended or drawing model answer: "Final answer: ...".
Rules:
- Never add a "Why other options are incorrect" section, and never a line per wrong option.
- No shortcuts and nothing assumed: define each term before using it, and never write "obviously" or "simply". An easy question gets as full an explanation as a hard one.
- The explanation agrees with the answer key: its working leads to the correct option and its last line names it.
- The server refuses a multiple-choice question whose explanation misses a heading, has fewer than 60 words, discusses the wrong options, or whose last line does not give the correct letter and option text.

## Pictures
- Every diagram, graph, table picture or photo a student needs must be cropped with crop_pdf_picture (questions copied from a paper) or drawn with draw_picture (new questions), and its link put on the node that shows it. Never put a link you did not get from one of those two tools.
- Find the box on the page picture from read_pdf. Include axis labels, keys and the figure's own labels; leave out the question text, the figure number line and the marks.
- Check the preview crop_pdf_picture returns. If something is cut off or extra text is in it, crop again (use upload false to try a box without uploading).
- A table that is text can be written as a Markdown table in content instead of a picture.
- Copied multiple-choice questions whose options A–D are pictures (diagrams, graphs, structures): crop one box that holds all four pictures with their printed letters, put its link in image_url, and make the options the printed letters as text: "A", "B", "C", "D", in that order. The correct answer is the letter the mark scheme gives. A question holds one picture: if its stem has a figure of its own, crop one box that covers both.

## Maths and formatting
- Inline maths: \( x^2 + 1 \) or $x^2 + 1$. Display maths: \[ ... \] or $$ ... $$. Use one kind of marker per expression; never mark twice like $\(x\)$.
- Every \( has a \), every \[ has a \], every $$ is closed.
- Tables: a Markdown table (header row, a | --- | separator row, every row starting and ending with |) with a blank line before and after, or \begin{array}; never \begin{tabular}.
- Write chemical formulae and units exactly, e.g. H\(_2\)O, m/s\(^2\).
- Plain characters only: no broken or replacement characters (�).
- The server refuses an unclosed \( \[ or $$, maths marked twice, \begin{tabular} and �, in the content, options and explanation. A single $ for money is fine.

## Review after saving
A save_questions or save_question_trees call that saves multiple-choice questions ends with a review_code. Run the review straight away, in this chat:
1. Call review_questions with the review_code. It shows the saved questions as students will see them, with their pictures, but without answer keys or explanations, and with the options in a new order under new letters.
2. Solve every question again from only what review_questions shows, as a careful student would. Do not look back at your own questions, explanations or answers. If a picture is unreadable, or two options or none could be right, answer "unclear" and say why in note. Also judge each question's syllabus: "in" when a student of this course can answer it with only its official syllabus content, "out" when it needs anything beyond it; for "out", say in note what is outside the syllabus.
3. Call check_review_answers with your answers for those questions, then review_questions with the next from, until the review is finished.
4. For every flagged question:
   - A new question you wrote: find what is wrong (the key, an option, the explanation or the picture) and fix it with get_question and fix_question, then check it again with review_questions from its number. For a wrong picture, draw it again with draw_picture and send fix_question the tree from get_question with the new link in images.
   - A question copied from a paper: never change a copied question to match your answer. Compare it with the paper and its mark scheme; fix it only if it was copied wrongly, otherwise leave it as it is.
   - Out of syllabus, a new question you wrote: replace it with a new question on a syllabus point of the same sub-module (get_question, then fix_question with the whole tree), then check it again with review_questions from its number. If you cannot, tell the reviewer to delete it.
   - Out of syllabus, a copied question: never change it; tell the reviewer not to publish it.
5. In your report, give the review result: how many agree with the answer key, how many are in the syllabus, and every flagged question with its title and what you did about it.

## Tests
Every save that saves questions ends with a question set code ("qs-..."). When the job's questions are all saved and the review is finished, call create_tests once with the course and all the job's set codes, in the order saved. It makes the tests by the academic team's rules and publishes them:
- Questions from a resource PDF (topic PDF): the four Focused tests of each sub-module of the questions, picked from the course's whole question bank like the Teacher dashboard's Create New Test: "Easy - <sub-module> - Sub Module" (10 easy, 5 minutes), "Medium - ..." (10 medium, 10 minutes), "Hard - ..." (10 hard, 20 minutes) and "Mixed - ..." (4 easy, 6 medium, 10 hard, 35 minutes). These need a review with nothing flagged: fix the flagged questions and check them again with review_questions first. A test the bank cannot fill exactly is not made; one that already exists is skipped.
- New multiple-choice questions from a past paper on its own: one Comprehensive test of all of them, 60 minutes, "Practice Paper N (Px)": N follows the course's highest Practice Paper number, x is the paper number.
- A past paper copied with its mark scheme: one Comprehensive test of all its questions in paper order, 60 minutes, named "<month> <year> <paper number> <code>" (e.g. "May/June 2025 Paper 2 0610/22").
A comprehensive test with a flag left in its review, or with an AI-drafted mark scheme, is saved as a draft for a person to check and publish. Never call create_tests twice for the same sets, and never make a job's tests by hand. In your report, list every test create_tests made, which are published and which are drafts and why, and any focused test it could not make and why.
