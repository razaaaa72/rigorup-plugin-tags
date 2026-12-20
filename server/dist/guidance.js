/**
 * Instructions the AI reads. The rules mirror the backend checks (backend/app/services/question_import.py for rows,
 * the save_question_tree database function for trees) so most questions pass first time.
 * skills/rigorup-questions/SKILL.md is written from skillMarkdown() by `npm run skill`; a test keeps them in step.
 */
export const SERVER_INSTRUCTIONS = `Rigorup MCP helps the Rigorup academic team put questions into a Rigorup course as drafts, using their own AI.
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
Every question meets the Question Bank Quality Standards: at least 60% of new questions closely mirror a reference question (give each its reference), every multiple-choice explanation follows "Explanations" (a teaching explanation for a student with no prior knowledge, with no "Why other options are incorrect" section), and the server refuses explanations that miss a heading or contradict the answer key, broken maths markers, repeated new questions and module ids that do not match the course.`;
export const QUESTION_RULES = `## Single questions (save_questions)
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
Every explanation teaches a student who knows nothing about the topic, so that it explains the idea on its own and the student can then solve similar questions alone. This applies to every question type: multiple-choice questions, new or copied, and the model answer (explanation) of open-ended and drawing parts. One string, each heading at the start of its own line (\\n between lines), in this order:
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
- Inline maths: \\( x^2 + 1 \\) or $x^2 + 1$. Display maths: \\[ ... \\] or $$ ... $$. Use one kind of marker per expression; never mark twice like $\\(x\\)$.
- Every \\( has a \\), every \\[ has a \\], every $$ is closed.
- Tables: a Markdown table (header row, a | --- | separator row, every row starting and ending with |) with a blank line before and after, or \\begin{array}; never \\begin{tabular}.
- Write chemical formulae and units exactly, e.g. H\\(_2\\)O, m/s\\(^2\\).
- Plain characters only: no broken or replacement characters (�).
- The server refuses an unclosed \\( \\[ or $$, maths marked twice, \\begin{tabular} and �, in the content, options and explanation. A single $ for money is fine.`;
/** Keeping every question inside the exact course's syllabus (the course-code check is in questions/syllabus.js). */
export const SYLLABUS_RULES = `## Syllabus
Every question must be inside the official syllabus of this exact course: the board, qualification, level, tier and syllabus code its name gives. "British Cambridge IGCSE Psychology No Tier (0266)" is Cambridge IGCSE Psychology, syllabus 0266, with no tier. A question is out of syllabus when a student of this course would need a concept, term, formula, method or depth that this syllabus does not list. Topics many boards share are fine; content that only another board, a higher level (e.g. A Level in an IGCSE course) or another tier teaches is not.
- The syllabus PDF: the reviewer may give the course's official syllabus or specification PDF (its cover says "Syllabus" or "Specification", with a code and the exam years). Read it first with read_pdf. If its code is not the course's code, stop and ask the reviewer. Its subject content is then the only scope: leave out anything it does not list, even if another PDF teaches it. Check its version: the exam years on its cover must include the session the questions are for (e.g. "for examination in 2026, 2027 and 2028"); if they do not, it is an old syllabus: stop and ask the reviewer. Without it, use your knowledge of the course's current official syllabus, and say in your report that the syllabus was checked without the syllabus PDF.
- A resource PDF (revision notes, an exam questions PDF or a textbook) may be written for another board, level or tier. If its cover, header or footer names another board or level than the course (e.g. Edexcel or A Level material for a Cambridge IGCSE course), stop and ask the reviewer before writing anything. Otherwise use only the parts of it that are inside this course's syllabus.
- A past paper must be for the course's syllabus: its code (0610/22 is syllabus 0610) must match the code in the course name. The server refuses a paper for another syllabus; then stop and ask the reviewer, and never change the paper details to get past it.
- New questions: give every question syllabus_point, the statement of the syllabus it tests, quoted from the syllabus PDF with its section number when you have it (e.g. "1.1 Experiments: laboratory experiments"). The question needs nothing beyond that point and the syllabus content it builds on. Hard questions get their difficulty from reasoning over syllabus content, never from content beyond the syllabus. Drop any question you cannot tie to a syllabus point and write another one.
- Copied questions are copied exactly and never changed for the syllabus. If one tests content the course's current syllabus no longer lists (an older paper), copy it anyway and list it in your report so the reviewer does not publish it.
- The review checks every saved multiple-choice question against the syllabus again, "in" or "out" (see "Review after saving").`;
/** What to do after a save that gives a review_code (review_questions, check_review_answers). */
export const REVIEW_RULES = `## Review after saving
A save_questions or save_question_trees call that saves multiple-choice questions ends with a review_code. Run the review straight away, in this chat:
1. Call review_questions with the review_code. It shows the saved questions as students will see them, with their pictures, but without answer keys or explanations, and with the options in a new order under new letters.
2. Solve every question again from only what review_questions shows, as a careful student would. Do not look back at your own questions, explanations or answers. If a picture is unreadable, or two options or none could be right, answer "unclear" and say why in note. Also judge each question's syllabus: "in" when a student of this course can answer it with only its official syllabus content, "out" when it needs anything beyond it; for "out", say in note what is outside the syllabus.
3. Call check_review_answers with your answers for those questions, then review_questions with the next from, until the review is finished.
4. For every flagged question:
   - A new question you wrote: find what is wrong (the key, an option, the explanation or the picture) and fix it with get_question and fix_question, then check it again with review_questions from its number. For a wrong picture, draw it again with draw_picture and send fix_question the tree from get_question with the new link in images.
   - A question copied from a paper: never change a copied question to match your answer. Compare it with the paper and its mark scheme; fix it only if it was copied wrongly, otherwise leave it as it is.
   - Out of syllabus, a new question you wrote: replace it with a new question on a syllabus point of the same sub-module (get_question, then fix_question with the whole tree), then check it again with review_questions from its number. If you cannot, tell the reviewer to delete it.
   - Out of syllabus, a copied question: never change it; tell the reviewer not to publish it.
5. In your report, give the review result: how many agree with the answer key, how many are in the syllabus, and every flagged question with its title and what you did about it.`;
/** What to do after the review: the job's tests (create_tests). */
export const TEST_RULES = `## Tests
Every save that saves questions ends with a question set code ("qs-..."). When the job's questions are all saved and the review is finished, call create_tests once with the course and all the job's set codes, in the order saved. It makes the tests by the academic team's rules and publishes them:
- Questions from a resource PDF (topic PDF): the four Focused tests of each sub-module of the questions, picked from the course's whole question bank like the Teacher dashboard's Create New Test: "Easy - <sub-module> - Sub Module" (10 easy, 5 minutes), "Medium - ..." (10 medium, 10 minutes), "Hard - ..." (10 hard, 20 minutes) and "Mixed - ..." (4 easy, 6 medium, 10 hard, 35 minutes). These need a review with nothing flagged: fix the flagged questions and check them again with review_questions first. A test the bank cannot fill exactly is not made; one that already exists is skipped.
- New multiple-choice questions from a past paper on its own: one Comprehensive test of all of them, 60 minutes, "Practice Paper N (Px)": N follows the course's highest Practice Paper number, x is the paper number.
- A past paper copied with its mark scheme: one Comprehensive test of all its questions in paper order, 60 minutes, named "<month> <year> <paper number> <code>" (e.g. "May/June 2025 Paper 2 0610/22").
A comprehensive test with a flag left in its review, or with an AI-drafted mark scheme, is saved as a draft for a person to check and publish. Never call create_tests twice for the same sets, and never make a job's tests by hand. In your report, list every test create_tests made, which are published and which are drafts and why, and any focused test it could not make and why.`;
/**
 * A prompt value, or what to do without it. Clients such as Antigravity run a prompt
 * without asking for its arguments, so every one of them can be missing.
 */
function given(value, fallback) {
    return value?.trim() || fallback;
}
const ASK_COURSE = "named in my message (its name, link or id; if I haven't given one, ask me for it before doing anything else)";
const ASK_PDF = "I attached or named in my message (if there is none, ask me for the full path before doing anything else)";
/** The syllabus PDF line of a prompt, when the reviewer gave one. */
function syllabusLine(value) {
    return value?.trim() ? `Syllabus PDF: ${value.trim()}. Read it first and use it as the scope (see "Syllabus").\n` : "";
}
function questionCount(value) {
    const count = Number.parseInt(value ?? "", 10);
    return Number.isFinite(count) && count > 0 ? count : 50;
}
/** The team's rules for writing new multiple-choice questions, from a resource PDF or a past paper. */
function mcqTeamRules(n) {
    const pictures = featureCount(n);
    const tables = featureCount(n);
    const sequence = n === 50
        ? `Generate exactly 50 unique questions in this exact difficulty order:
- 1–10 easy (10), 11–20 medium (10), 21–30 hard (10), 31–34 easy (4), 35–40 medium (6), 41–50 hard (10).
Totals: 14 easy, 16 medium, 20 hard.`
        : n === 55
            ? `Generate exactly 55 unique questions in this exact difficulty order:
- 1–11 easy (11), 12–22 medium (11), 23–33 hard (11), 34–37 easy (4), 38–44 medium (7), 45–55 hard (11).
Totals: 15 easy, 18 medium, 22 hard.`
            : `Generate exactly ${n} unique questions, about 28% easy, 32% medium and 40% hard, in mixed runs rather than one block per difficulty.`;
    return `# Team rules

## Role
You are a senior British curriculum examination question designer and assessment specialist. Use the reference PDFs (see "Reference material") as the only content reference, within the course's syllabus. Quality comes before quantity: every question is academically accurate, syllabus-aligned, exam-relevant, technically error-free and educationally valuable. Every question must be inside the course's official syllabus (see "Syllabus") and match its terminology, command words, cognitive demand and exam style. Never copy a complete question from the PDF.

## Qualification, level and tier
- Generate only for the qualification (O Level, IGCSE, GCSE, AS, A Level) and, if the course name states one, the tier (Foundation, Higher, Core, Extended). Do not invent a tier.
- Use only concepts, terms, command words, units and formulae of the course's syllabus. Nothing outside the syllabus, and nothing that is not in the reference PDFs.
- Ignore PDF material for other boards, levels or tiers and, in a resource PDF, for other sub-modules.

## Content
- Stay within the reference PDFs and, for a resource PDF, within the sub-module. At least 60% of the questions closely mirror a reference question (see "Reference material"); the rest test the remaining syllabus points of the PDFs with scenarios grounded in them. Never verbatim, and no invented facts or data.
- Every question tests a distinct concept, skill, calculation or variation, across knowledge, understanding, application, reasoning and problem-solving. No repeats: the server refuses a new question that repeats another of the save, even with only its numbers changed.
- Clear wording, correct grammar and spelling, and every piece of information needed to answer; one reading only.
- Never mention the PDF or a source document in a question or explanation.
- Picture questions follow "Picture questions" below; every other question is self-contained text (and a Markdown table where useful).
- Never use the phrase "Critical Thinking".

## Count and difficulty
${sequence}
- Easy (AO1): recall, definitions, direct single-step calculations. Exactly 1 logical step.
- Medium (AO2): application, interpretation, choosing a method. 2 to 3 steps.
- Hard (AO3): multi-step reasoning, evaluation, combining syllabus concepts, unfamiliar scenarios. At least 3 steps; not solvable by substitution alone. The difficulty comes from reasoning over syllabus content, never from content beyond the syllabus.

## Table questions
- Exactly ${tables} of the ${n} questions use a table (the standard is 3 of every 50; if I ask for a different number, use mine). Spread them out.
- The table must be needed to answer. Data complete, consistent and accurate.
- Put the table inside content: the context sentence, a blank line, the Markdown table (header row, | --- | separator, rows all with the same number of columns, no | or line breaks inside a cell), a blank line, then the question.

## Picture questions
- Exactly ${pictures} of the ${n} questions ${pictures === 1 ? "is a picture question" : "are picture questions"} (the standard is 3 of every 50; if I ask for a different number, use mine). Spread them out.
- Base each one on a picture question of the reference material, the exam questions PDF first: redraw its graph, chart or diagram with draw_picture so it is conceptually similar, with minor modifications (other values, labels or layout), keeping its accuracy, relevance and assessment objective, and reword its question. Never an identical copy. When no reference picture suits draw_picture, choose a syllabus point that a graph, chart or simple diagram suits: rates and other data, results, populations, Punnett squares and genetic crosses, food chains and webs, circuits, ray and force diagrams, apparatus outlines.
- Secondary: where draw_picture can redraw them, you may match the number of picture questions in the exam questions PDF instead, keeping each one's concept with a new picture and new wording; say so in your report.
- Draw every picture with draw_picture and put the link it returns in image_url. Never crop or reuse a picture from the PDF.
- Two forms:
  - One picture with text options (layout "single"), e.g. a graph the student reads or interprets.
  - Four pictures in one (layout "four"), e.g. "Which graph shows ...?". The tool labels them Image 1 to Image 4; the options are exactly "Image 1", "Image 2", "Image 3", "Image 4" in that order, so the correct letter is the correct image's number. Each wrong image shows a realistic student error.
- Only what draw_picture draws accurately: line graphs and bar charts from numbers, and simple line diagrams in SVG (boxes, lines, arrows, labels). Never realistic drawings of cells, organs, organisms or apparatus, and never photos.
- The picture must be needed to answer, and the stem must not repeat what the picture shows.
- Check the preview draw_picture returns: exactly one image (or one reading) answers the question; every wrong image is wrong for a reason you can name; labels, numbers and units are readable and right. If anything is wrong, draw it again and use only the new link.
- The explanation refers to the pictures by name, e.g. "Image 3 is correct because ...".

## Solve first
For every question: pick the reference question it mirrors and put where it is in reference (for the other questions, an unused syllabus point of the PDFs); put the syllabus statement in syllabus_point; write the title and stem; solve it completely and check every number, unit, sign and rounding; write the explanation; then write 4 options with realistic misconceptions as distractors and put the correct one in its planned position; check that exactly one option is correct and matches the explanation.

## Explanation
Follow "Explanations" in the question rules below: Concept, Key terms, How to approach, Given, To find, then every step with its reason, and the last line "Therefore, the correct answer is B. <exact option text>". The difficulty sets how many steps the question needs, never how much the explanation teaches. Refer to table values and pictures by name in Given and the steps.

## Options
- Exactly 4 options (A–D), one unambiguously correct. No duplicates, overlapping ranges, "All of the above" or "None of the above".
- Distractors are realistic student errors (inverted formula, unit error, misread table, confused concept) at the question's difficulty.
- Spread the correct letter evenly across A–D, never the same letter twice in a row, no pattern.

## Tags
- Do not write tags: the server tags every question with its sub-module name, "table" and "tablebasedquestion" for table questions, and "image" and "imagebasedquestion" for picture questions. Give every question its sub_module_id. From a past paper, also send paper on every call (see "From a past paper").

## Final check before saving
The exact count and difficulty order; at least 60% of the questions mirror a reference question and give reference; every question has a title that does not reveal the answer; zero content outside the syllabus or the PDFs, and every question has its syllabus_point; no two questions alike; table count and format; picture count, every picture checked and its link from draw_picture; every question has its sub_module_id (and, from a past paper, paper on every call and no question copied word for word); every explanation has all the headings of "Explanations", teaches from no prior knowledge, has no wrong-options section, and its last line matches the correct option; balanced answer letters; all maths correct and every maths marker closed.

# Question format
Map the team format to save_questions fields: "question" -> content, "options" A–D -> answer_options in that order, "correct_option" -> correct_answers (A = 0, B = 1, C = 2, D = 3), "difficulty" -> lowercase, number -> key ("q1", "q2", ...), the syllabus point -> syllabus_point, the reference question -> reference. question_type is "multiple_choice".`;
}
/** Picture and table questions of a set of n new MCQs: 3 of 50 by the Quality Standards, at least 1. */
function featureCount(n) {
    return n === 50 ? 3 : Math.max(1, Math.round(n * 0.06));
}
/** The reference material and the 60% rule for new questions (Quality Standards 2.1). */
function referenceRules(n) {
    const need = Math.ceil(n * 0.6);
    return `## Reference material
- Use every reference PDF I give: the revision notes or resource PDF, the topic's exam questions PDF and, if I give one, a textbook. Read them all before writing. Each must be for this course's board, level and tier (see "Syllabus").
- If I gave no exam questions PDF, ask me once whether there is one before writing. Without one, the worked examples and practice questions in the PDFs are the reference questions.
- A textbook: find the chapters on this sub-module (from a past paper, on its topics) and take the topic-relevant questions of their end-of-chapter exercises as reference questions too.
- At least ${need} of the ${n} questions (60%) closely mirror one reference question each: same concept, structure, difficulty and assessment approach, with changed values, context and wording so that nothing is copied word for word. Put where the reference question is in reference, e.g. "Exam questions p.3 Q4(b)" or "Textbook ch.6 end-of-chapter Q12". The 60% holds when the reference questions come from the textbook.
- The other questions test the remaining syllabus points of the PDFs, grounded in their content; leave their reference out. Nothing beyond the PDFs and the syllabus: no invented facts, data or hallucinated details.
- The server refuses a save of 10 or more new questions in which fewer than 60% give reference.`;
}
/** What changes when new questions are written from a past paper given without its mark scheme. */
function fromPastPaper(n) {
    return `## From a past paper
A past paper given without its mark scheme is not imported: write ${n} new multiple-choice questions from it instead. Where these rules differ from the team rules, these win.
- The whole paper is the content reference and its questions are the reference questions (see "Reference material"; revision notes or a textbook I give are extra references): every section and every question type, written-answer questions included. Spread the questions over the topics the paper covers, roughly in proportion to its marks; if I named a sub-module, keep to that one.
- At least ${Math.ceil(n * 0.6)} of the ${n} questions (60%) closely mirror a paper question: same concept, structure, difficulty and assessment approach, with changed values, context and wording; give reference, e.g. "Paper Q7(b)". The rest test the paper's other syllabus points. A paper question, its options and its context are never word for word in a new question. Every question is multiple choice.
- Give each question the sub_module_id (and micro_module_id, if one fits) of the sub-module it tests, from get_course_tree. Leave out topics that match no sub-module; if none matches, stop and ask me.
- Never crop or reuse the paper's diagrams, graphs or photos: a question that needs a picture gets a new one from draw_picture, redrawn from the paper's picture with minor modifications (see "Picture questions").
- Paper details: from the cover page take the month as printed, the year, the paper number and the paper code with its variant, and send paper on every save_questions call, with kind "mcq" even when the paper has written answers, e.g. {"kind": "mcq", "month": "May/June", "year": "2025", "paper_number": "Paper 2", "paper_code": "0610/22"}. The server tags every question with its sub-module name, "table" and "tablebasedquestion" for table questions, "image" and "imagebasedquestion" for picture questions, then those four details. Ask me only if the cover is missing or unreadable.
- When you report back, also list the sub-modules used with how many questions each, how many mirror a paper question, and the tags.`;
}
export function createQuestionsPrompt(args) {
    const n = questionCount(args.count);
    return `Create multiple-choice questions for the Rigorup course ${given(args.course, ASK_COURSE)} from the PDF ${given(args.pdf, ASK_PDF)}.
Exam questions PDF: ${given(args.exam_questions, "as named in my message (if none, see \"Reference material\")")}.
Textbook: ${given(args.textbook, "none, unless my message names one")}.
Sub-module: ${args.sub_module?.trim() || "for a resource PDF, infer it from the PDF and tell me which one you chose; for a past paper, the one each question tests"}.
${syllabusLine(args.syllabus)}${args.notes?.trim() ? `Notes from the reviewer: ${args.notes.trim()}\n` : ""}
The PDF is a resource (study material, e.g. a Save My Exams module) or a past paper (an exam board cover page with a paper code such as 0610/22; a specimen paper counts as a past paper). If the PDF is a past paper, also follow "From a past paper" below. My message may also give the course's syllabus PDF (see "Syllabus").

Steps:
1. Call whoami. If I am not signed in, call sign_in and wait for me to finish in the browser.
2. Call get_course_tree with the course name, link or id (if it lists several courses, ask me which one). Find the sub-module (and micro-module, if one fits) and use their ids on every question; from a past paper, each question gets the sub-module it tests. If none matches, stop and ask me.
3. If I gave the syllabus PDF, read it first (see "Syllabus"). Then read the whole PDF and every other reference PDF (the exam questions PDF; the textbook's chapters on the sub-module) with read_pdf (images false is enough for text; use images true for pages with tables or diagrams), and check each is for this course's board, level and tier.
4. Write the questions following "Syllabus", "Reference material", the team rules and the question format below; draw each picture question's picture with draw_picture.
5. Call save_questions with source "ai_generated" (from a past paper, with paper on every call). If some are refused, fix only those and send only those again. Check the distribution line the save gives against the plan.
6. Run the review for every review_code the saves gave (see "Review after saving").
7. Make the tests: call create_tests with all the set codes the saves gave (see "Tests").
8. Tell me the environment, how many were saved, the distribution (difficulty, picture, table, how many mirror a reference question and which reference PDFs you used), any warnings, the review result, whether the syllabus was checked with or without the syllabus PDF, and the tests made.

${SYLLABUS_RULES}

${referenceRules(n)}

${fromPastPaper(n)}

${mcqTeamRules(n)}

${QUESTION_RULES}

${REVIEW_RULES}

${TEST_RULES}`;
}
export function importExamPrompt(args) {
    const scheme = args.mark_scheme?.trim();
    const header = `Import the questions of the paper ${given(args.paper, ASK_PDF)} into the Rigorup course ${given(args.course, ASK_COURSE)} as drafts.`;
    const notes = `${syllabusLine(args.syllabus)}${args.notes?.trim() ? `Notes from the reviewer: ${args.notes.trim()}\n` : ""}`;
    const importSteps = `Steps:
1. Call whoami. If I am not signed in, call sign_in and wait for me to finish in the browser.
2. Call get_course_tree with the course name, link or id (if it lists several courses, ask me which one). Place each question under the most specific module, sub-module and micro-module that fits (set the ids on the root).
3. If I gave the syllabus PDF, read it first (see "Syllabus"). Read the paper with read_pdf, a few pages at a time, with images true so you see the diagrams and layout. Read the mark scheme the same way. Import no questions from the cover page, instructions or blank pages.
4. Check the paper is for this course's syllabus: its code must match the course's (see "Syllabus"). From the cover page, take the paper details: kind ("mcq" for a multiple-choice paper, "open_ended" for written answers with a mark scheme), month as printed (e.g. "May/June"; "Specimen" for a specimen paper), year (e.g. "2025"), paper number (e.g. "Paper 2") and paper code with its variant (e.g. "0610/22"). They become every question's tags. If I did not give them in my message, show them to me and wait for my yes before the first save.
5. For every diagram, graph or picture a student needs, call crop_pdf_picture and check the preview.
6. Write each question exactly as printed: same wording, numbers, part labels and marks. Do not rewrite, simplify or add to the questions. Leave out "[2]"-style marks from the text (they go in points), answer lines and dotted lines. Write every multiple-choice question's explanation by "Explanations", leading to the mark scheme's answer; never change the printed question to fit it.
7. Save, with the same paper details on every call. Questions with parts, mark schemes or pictures: save_question_trees, up to 10 questions per call, in paper order. A question that is only one multiple-choice item can go to save_questions with source "pdf_mapping".
8. If some questions are refused, fix only those and send only those again. Never send saved questions again.
9. Run the review for every review_code the saves gave (see "Review after saving").
10. When every question of the paper is saved, make its test: call create_tests with all the paper's set codes, in paper order (see "Tests").
11. Tell me the environment, how many questions were saved, which were refused and why, any warnings, the tags used, which mark schemes are AI-drafted, the review result, any question outside the course's current syllabus, whether the syllabus was checked with or without the syllabus PDF, and the test made.`;
    if (scheme)
        return `${header}
Mark scheme: ${scheme}. Use it for every mark scheme and set rubric_source "uploaded"; for a part it does not cover, write one from the syllabus and the marks and set rubric_source "ai_drafted".
${notes}
${importSteps}

${SYLLABUS_RULES}

${QUESTION_RULES}

${REVIEW_RULES}

${TEST_RULES}`;
    return `${header}
First check what my message gives:
- The paper and its mark scheme (the answer key, for a multiple-choice paper): import the paper exactly, by the steps below. Use the mark scheme for every mark scheme and set rubric_source "uploaded"; for a part it does not cover, write one from the syllabus and the marks and set rubric_source "ai_drafted".
- Only the paper, with no mark scheme: do not import it. Write 50 new multiple-choice questions from it instead, by "Only the paper" further down, and skip the import steps.
${notes}
${importSteps}

# Only the paper
Steps:
1. Call whoami. If I am not signed in, call sign_in and wait for me to finish in the browser.
2. Call get_course_tree with the course name, link or id (if it lists several courses, ask me which one).
3. If I gave the syllabus PDF, read it first (see "Syllabus"). Read the whole paper with read_pdf, a few pages at a time (images true for pages with tables or diagrams), and check its code matches the course's.
4. Write the questions following "Syllabus", "Reference material", "From a past paper", the team rules and the question format below; draw each picture question's picture with draw_picture.
5. Call save_questions with source "ai_generated" and paper on every call. If some are refused, fix only those and send only those again. Check the distribution line the save gives against the plan.
6. Run the review for every review_code the saves gave (see "Review after saving").
7. Make the tests: call create_tests with all the set codes the saves gave (see "Tests").
8. Tell me the environment, how many were saved, the distribution (difficulty, picture, table, how many mirror a paper question), any warnings, the review result, whether the syllabus was checked with or without the syllabus PDF, and the tests made.

${SYLLABUS_RULES}

${referenceRules(50)}

${fromPastPaper(50)}

${mcqTeamRules(50)}

${QUESTION_RULES}

${REVIEW_RULES}

${TEST_RULES}`;
}
export function fixQuestionPrompt(args) {
    return `Fix the Rigorup question ${given(args.question, "named in my message (its id, link or words from its title; if I haven't given one, ask me before doing anything else)")}.
What to fix: ${given(args.fix, "as described in my message (if it isn't clear, ask me)")}.

Steps:
1. Call whoami. If I am not signed in, call sign_in and wait for me to finish in the browser.
2. Call get_question. If it lists several questions, show them and ask me which one.
3. If it is locked (on a live assignment), stop and tell me. If it is in use, change only text, model answers and mark schemes.
4. Show me the change: for each part, before and after. Wait for my yes.
5. Call fix_question with if_updated_at from get_question. Use parts for text, marks, model answers and mark schemes; use tree only when parts must be added, removed or reordered, or a type or options change.
6. If it is refused as stale, call get_question again and redo the change on the new version. If it is refused as invalid, fix what it names and send again.
7. Tell me the environment and what changed.

${QUESTION_RULES}`;
}
/** The skill file for clients that read skills (Antigravity plugin, Claude Code). */
export function skillMarkdown() {
    return `---
name: rigorup-questions
description: Put questions into a Rigorup course as drafts with the rigorup MCP tools — new multiple-choice questions from a resource PDF (e.g. Save My Exams) or from a past paper given on its own, or past papers copied with their mark schemes, parts and pictures — then make their Focused or Comprehensive tests. Use when the reviewer asks to create, import or save Rigorup questions or tests.
---

# Rigorup questions

${SERVER_INSTRUCTIONS}

For new questions from a resource PDF (with the exam questions PDF and an optional textbook as references), or from a past paper given without its mark scheme (50 new multiple-choice questions, at least 60% mirroring a paper question, never word for word), use the create_questions prompt (it carries the team's generation rules and the 60% reference rule). For a past paper given with its mark scheme, use the import_exam_questions prompt. To fix a saved question, use the fix_question prompt. The reviewer may also give the course's syllabus PDF: read it first.

${SYLLABUS_RULES}

${QUESTION_RULES}

${REVIEW_RULES}

${TEST_RULES}
`;
}
//# sourceMappingURL=guidance.js.map