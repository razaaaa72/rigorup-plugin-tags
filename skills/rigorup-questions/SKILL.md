---
name: rigorup-questions
description: Put questions into a Rigorup course as drafts with the rigorup MCP tools — new multiple-choice questions from a resource PDF (e.g. Save My Exams) or from a past paper given on its own, or past papers copied with their mark schemes, parts and pictures. Use when the reviewer asks to create, import or save Rigorup questions.
---

# Rigorup questions

Rigorup MCP helps the Rigorup academic team put questions into a Rigorup course as drafts, using their own AI.
Three jobs:
1. New multiple-choice questions written from a resource PDF, or 55 written from a past paper given without its mark scheme, never copied (prompt create_questions): read_pdf -> write -> save_questions.
2. A past paper (or exam-style questions) given with its mark scheme, copied exactly with parts, mark schemes and pictures (prompt import_exam_questions): read_pdf -> crop_pdf_picture for each diagram -> save_question_trees (questions with parts) or save_questions (single questions).
3. Fixing a saved question (prompt fix_question): get_question (by id, link or title words) -> show the reviewer the change -> fix_question.
Always start with whoami (sign_in if needed) and get_course_tree for the module ids.
A course can be given by its name, link or id. If a tool lists several matching courses, ask the reviewer which one and use its id from then on.
Everything is saved as a draft. The reviewer then opens the Teacher dashboard -> Question database, filters Draft, reviews and publishes.
Every save creates new drafts: after a partial save, send only what was not saved, never the whole set again.
Never ask the reviewer for their password in chat: sign_in opens a local sign-in page for that.
Every result starts with the Rigorup environment (test or production); mention it when you report back.
The server sets every question's tags; never write tags_jsonb. Past papers, copied or used to write new questions: send paper (kind, month, year, paper_number, paper_code from the cover page) on every save call. New questions written from a resource PDF or a past paper: give every question its sub_module_id.

For new questions from a resource PDF, or from a past paper given without its mark scheme (55 new multiple-choice questions, never copies), use the create_questions prompt (it carries the team's generation rules). For a past paper given with its mark scheme, use the import_exam_questions prompt. To fix a saved question, use the fix_question prompt.

## Single questions (save_questions)
One object per question:
- key: short unique id, e.g. "q1". Problems come back by key.
- title: short descriptive title that does not give the answer away.
- content: the question text.
- question_type: "multiple_choice" (one correct answer), "multi_select" (more than one) or "open_ended".
- answer_options: [{"text": "..."}, ...] in A, B, C, D order. No empty or repeated options. [] for open_ended.
- correct_answers: positions of the correct options, counting from 0 (A = 0, B = 1, C = 2, D = 3). Exactly one for multiple_choice.
- difficulty: "easy", "medium" or "hard".
- explanation: the worked reasoning (see the prompt for the team's format).
- module_id, sub_module_id, micro_module_id: ids from get_course_tree. Give the most specific one you can; set all three when you know them.
- tags_jsonb: leave it out; the server sets the tags (see "Tags").
- image_url (optional): a link from crop_pdf_picture.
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
- Questions written from a resource PDF (save_questions, source "ai_generated"): the sub-module name in lowercase and, if it has several words, also without spaces ("air pollution", "airpollution"); plus "table" and "tablebasedquestion" when the content has a Markdown table. Every question needs its sub_module_id.
- New multiple-choice questions written from a past paper given without its mark scheme (save_questions, source "ai_generated"): the same sub-module tags, then the paper's month, year, paper number and paper code. Every question needs its sub_module_id; send paper on every call with kind "mcq", even when the paper has written answers.
- Questions copied from a past paper (save_questions with source "pdf_mapping", and save_question_trees): send paper on every call:
  {"kind": "mcq" or "open_ended", "month": "May/June", "year": "2025", "paper_number": "Paper 2", "paper_code": "0610/22"}
  kind "mcq" for a multiple-choice paper; "open_ended" for a paper of written answers with a mark scheme.
  Take month (the session as printed), year, paper number and paper code with its variant from the cover page. For codes like 0610/22, the first digit after the slash is the paper number.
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
- explanation (optional): a model answer.

## Pictures
- Every diagram, graph, table picture or photo a student needs must be cropped with crop_pdf_picture and its link put on the node that shows it. Never put a link you did not get from crop_pdf_picture.
- Find the box on the page picture from read_pdf. Include axis labels, keys and the figure's own labels; leave out the question text, the figure number line and the marks.
- Check the preview crop_pdf_picture returns. If something is cut off or extra text is in it, crop again (use upload false to try a box without uploading).
- A table that is text can be written as a Markdown table in content instead of a picture.

## Maths and formatting
- Inline maths: \( x^2 + 1 \) or $x^2 + 1$. Display maths: \[ ... \] or $$ ... $$. Use one kind of marker per expression; never mark twice like $\(x\)$.
- Every \( has a \), every \[ has a \], every $$ is closed.
- Tables: a Markdown table (header row, a | --- | separator row, every row starting and ending with |) with a blank line before and after, or \begin{array}; never \begin{tabular}.
- Write chemical formulae and units exactly, e.g. H\(_2\)O, m/s\(^2\).
- Plain characters only: no broken or replacement characters (�).
