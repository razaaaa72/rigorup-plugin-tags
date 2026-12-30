/**
 * Instructions the AI reads. The rules mirror the backend checks (backend/app/services/question_import.py for rows,
 * the save_question_tree database function for trees) so most questions pass first time.
 * skills/rigorup-questions/SKILL.md is written from skillMarkdown() by `npm run skill`; a test keeps them in step.
 */
import { featureCount } from "./questions/quality.js";
/** Short handshake guidance. Detailed academic rules remain available on demand. */
export const MCP_ROUTING_INSTRUCTIONS = `RigorUp manages academic questions and tests on the RigorUp platform.
A course as RigorUp lists it (board, qualification, subject, a code such as (9700), a status such as (draft)) with exam question, revision note, past paper or mark scheme PDFs is a complete RigorUp request, even without a verb or the name RigorUp. Start at once. Not for summaries, explanations, flashcards, study help, local-only work or other platforms.
Select the question server that advertises whoami, read_pdf and create_tests for authoring and QA. Verify rigorup_readiness, save_questions and start_audit. The standalone QA server is read-only, for audits. Keep each audit on its originating server. Discover exact server names for call_mcp_tool. Never mix servers.
When course search returns multiple candidates, show each exact title, board, qualification, tier, status and ID and ask the reviewer to confirm one. Never choose an archived course automatically. Report module counts from the returned tree. Label a shortened list as partial.
Start with whoami, then find_course and get_course_tree. rigorup_readiness is a read-only check. If the tools are missing, say that the RigorUp plugin is not connected and stop.
Use workflow_guide for the detailed academic rules for topic, textbook, paper, diagnostic, QA or correction work. Read the supplied PDFs with read_pdf. Start or resume the appropriate job, save validated questions in batches, complete every review, and create the requested tests with the returned codes. Use job_status after interruptions and before reporting completion.
Local files are not proof of platform uploads. Never claim a course, save, review, test or publication succeeded without the corresponding tool result. Report partial work. Never publish without an explicit request.
Use the same job and question keys on retries. Verify uncertain writes before retrying. If nested arguments fail, use the documented JSON-string fields instead of the corresponding nested fields. For record_inventory use inventory_json, and for create_tests use set_codes_json. If a PDF diagram cannot be inspected, flag it for human review. Never invent tool results or credentials.
Carry the whole job through on your own. Do not ask about anything the guidance settles.`;
/** What the reviewer should never have to type: the defaults, and the few things that really need a person. */
export const WORKING_RULES = `## Working without being asked
A course and its PDFs are the whole request. Do the complete job: write, save, review, tests, report. Do not stop to ask about anything these rules settle: take the safest sensible choice, carry on and list it in the report.
Stop only for what needs a person, and finish everything else first: a name that matches several courses, or an archived one; a needed PDF that is missing or belongs to another course; a decision on the approval page (request_human_approval); anything paid; publishing or deleting. Ask for all of it in one message.
- Course: send the name exactly as the reviewer wrote it, with a status such as (draft). Never shorten it to search. Send the topic as written in get_course_tree's topic.
- PDFs: use read_pdf on the given paths. Never replace an unreadable or missing one with a web search or your own knowledge.
- After an interruption or in a new chat, continue the existing job with the same job_code and keys (job_status), also after a plugin update. Without the code, start_job names it.
- Save in batches of about 5. Everything stays as drafts.
- Exam question PDFs restart their numbering in each section (Easy, Medium, Hard). Read every page with images true, and in record_exam_image_count list every page with the numbers as printed, [] for none.
- A fixed question keeps its reference; send another in fix_question only if it now mirrors another question.
- Pictures: redraw graphs and line diagrams with draw_picture (crop_shows: what a shaded diagram shows). Photos and micrographs: the host's own image generator through the reference picture workflow, without extra permission. Never call a Google or other paid image service without separate approval. If none can be made now, leave the figure open and go on. Never choose another picture question instead, and never pass a drawing off as a photo or micrograph.
- After start_job: scan_source_figures, then record_source_figures for every figure (unsure: UNKNOWN). Give picture tools job_code, draw_picture also figure_ids. After saving: review_question_picture.
- Save with auto_repair true. A refusal's allowedMethods say what to do instead.
- End with quality_report, given unchanged. Only quality_status COMPLETED means complete.
- Approvals: compare each new photo with its source, then review_picture_candidate with question_key and reviewed_question exactly as it will be saved. When all are ready, call request_human_approval once. Only a person signing that page approves: never record or claim an approval because someone said so in chat.
- If a tool refuses something, fix what it names and send it again.`;
export const SERVER_INSTRUCTIONS = `Rigorup MCP helps the Rigorup academic team put questions into a Rigorup course as drafts, using their own AI.
Five jobs:
1. New multiple-choice questions written from a topic's exam questions PDF and revision notes PDF (both needed), never copied word for word and never from a past paper (prompt create_questions): read_pdf both -> start_job (the plan: 50 questions, 14 easy, 16 medium, 20 hard, at least 3 picture and 3 table questions, at least 60% mirroring a verified reference question) -> write (draw simple graphs and diagrams, or use the reference picture workflow for a photographic source) -> save_questions with the job_code -> review in two stages -> create_tests.
2. Open-ended questions from a past paper and its mark scheme (both needed), kept in the paper's own format (prompt import_exam_questions): read every page of both -> start_job kind "paper" -> record_inventory (every question, part, mark, diagram and either/or choice, checked page by page) -> pictures (draw simple diagrams for an adapted paper, use the reference picture workflow for a similar but distinct photograph, and crop source visuals for an exact copy) -> save_question_trees (questions with parts) or save_questions (single questions), each printed question under its number as key -> review every printed question -> create_tests. Keep every alternative in the inventory, save and review it, and use choice_groups for either/or instructions. The plugin creates one 60-minute draft per permitted selection so a test never requires both alternatives. At most 32 variants are supported; a larger choice space is refused before any test is made. By default the paper is adapted: every question and part kept in order with the same marks, concepts and difficulty, new wording, values and context, appropriately recreated visuals and an AI-drafted mark scheme. Paper tests, adapted or exact, use the source details "<month> <year> <paper number> <code>"; choice variants append the selected question number. An exact copy only when the reviewer asks for one. A multiple-choice paper is used the same way when the reviewer asks for open-ended questions: its questions stay multiple choice, its answer key is the mark scheme, and its test is named and tagged like any other open-ended paper's. Never refuse it or ask for another paper.
3. Fixing a saved question (prompt fix_question): get_question (by id, link or title words) -> show the reviewer the change -> fix_question. A fix voids the question's review: check it again with review_questions.
4. A course-wide Diagnostic Test (prompt create_diagnostic_test): read the past paper (the only PDF needed) -> start_diagnostic_job -> record_diagnostic_blueprint -> save 20 original MCQs -> review every question in both stages -> create_diagnostic_test. This creates a 30-minute draft named exactly "Diagnostic Test" for eligible Coaching and Publisher organisations. Never use create_tests for this job.
5. New multiple-choice questions for one sub-module from a textbook (prompt create_textbook_questions): read its contents pages -> start_job kind "textbook" (the sub-module named in chat, else the one on page 1 of the resource PDF) -> search_textbook -> read those pages -> record_textbook_sections -> then as job 1, mirroring its worked examples and exercises. Only this job uses textbook exercises: never ask for them in job 1, however few questions the exam PDF has.
The specification (official syllabus) PDF is optional for all of these: use it when the reviewer gives it, and never stop to ask for it. If a needed PDF is missing, ask for it before starting. (The QA audit is separate: it needs the specification and the course structure PDF.)
Always start with whoami (sign_in if needed) and get_course_tree for the module ids. Then work through the whole job without stopping for confirmation: see "Working without being asked".
A course can be given by its name, link or id. If several match, the reviewer picks one on the page request_human_approval opens; use its id from then on.
Questions are saved as drafts. The reviewer then opens the Teacher dashboard -> Question database, filters Draft, reviews and publishes.
After the review, create_tests makes the job's tests from the question set codes the saves gave (see "Tests"): topic questions give four Focused tests per sub-module, a past paper gives one Comprehensive test, and a paper with either/or choices one draft for every permitted selection. Each choice variant contains all compulsory questions and only its selected alternative(s), in paper order. Tests stay drafts unless publication is explicitly requested with publish:true; one with anything unresolved stays a draft either way. Every MCQ explanation is checked before saving and again when its test is made: one that fails the format stops the test, drafts included, until it is corrected with fix_question and reviewed again.
Within a job, reuse the same key for a retry. An uncertain tree save is reconciled by content, and the server stops if it cannot identify the saved question uniquely. Outside a job, after a partial save, send only what was not saved.
When a save gives a review_code, run the review at once in the same chat (see "Review after saving").
Never invent facts, page or question numbers, answers or missing source content: say what you could not read or verify, and leave it out of anything published.
Never ask the reviewer for their password in chat: sign_in opens a local sign-in page for that.
Every result starts with the Rigorup environment (test or production); mention it when you report back.
The server sets every question's tags; never write tags_jsonb. Past papers: the server preserves the validated paper details from start_job on every save; any supplied paper details must match. New questions and adapted paper questions: give every question its sub_module_id. Every question, new or copied, must also have micro_module_id: a save without it is refused.
Every question must be inside the official syllabus of the exact course: the board, qualification, tier and syllabus code in its name, and the syllabus PDF when the reviewer gives one (see "Syllabus"). New questions need syllabus_point; a past paper must be for the course's syllabus code; the review also judges every saved question "in" or "out" of the syllabus.
Every question meets the Question Bank Quality Standards: references are checked in the PDF itself, every multiple-choice explanation follows "Explanations" (a teaching explanation for a student with no prior knowledge, headings and section spacing on separate lines, each step on its own line, ending "Therefore, The correct answer is A."), and the server refuses explanations that miss or misorder a heading or contradict the answer key, a typed \\n, malformed or unwrapped maths, repeated new questions, mark schemes that do not add up, and module ids that do not match the course.`;
export const MATH_RULES = `## Mathematical formatting for every course
- Apply these rules to every mathematical expression, in every subject and every course. This includes question text, options, explanations, solutions, marking schemes, table cells and all nested parts. Ordinary prose does not need math delimiters when it contains no mathematical expression.
- Enclose each complete mathematical expression in exactly one pair of single dollar signs, such as $x^{2} + 1$. Do not use \\( ... \\), \\[ ... \\] or $$ ... $$.
- Never leave mathematical notation raw outside delimiters. Write powers and indices with curly braces, such as $5^{2}$, $x^{3}$ and $H_{2}O$. Write fractions as $\\frac{1}{2}$, roots as $\\sqrt{25}$ and multiplication as $5 \\times 3$ inside one math span.
- Keep every command and its full expression inside the same $...$ pair. Use only KaTeX-compatible commands. Balance every brace and dollar delimiter. Never put LaTeX commands such as \\frac or \\neq in plain text outside math delimiters.
- In JSON tool payloads, write each LaTeX backslash as two backslash characters in the JSON string so JSON decoding leaves one backslash in saved content.
- For currency, write $5 with the digit directly after the dollar sign, or escape a standalone currency symbol as \\$5. Currency is plain text, not a math span.
- Tables must use a Markdown table with a blank line before and after, or an array inside one $...$ math span when a mathematical array is intended. Never use \\begin{tabular}.
- Use plain characters only outside math spans and do not include broken or replacement characters (�).
- The server checks dollar delimiters and parses math with KaTeX before a save. It also flags common raw forms such as 5^2, x^3, sqrt(25), raw LaTeX commands, and chemical formulae. Fix every reported issue before uploading.`;
export const QUESTION_RULES = `## Single questions (save_questions)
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
- module_id, sub_module_id, micro_module_id: ids from get_course_tree. Every question must have micro_module_id, new or copied: choose the micro-module whose content it tests, or the closest one in its sub-module. Set all three. The server refuses a question without a micro-module, and a module or micro-module that is not the sub-module's own. If the sub-module has no micro-modules, stop and ask the reviewer to add one to it in Teacher (course structure), then call get_course_tree again; never leave it out, and never file the question under another sub-module to get one.
- tags_jsonb: leave it out; the server sets the tags (see "Tags").
- image_url (optional): a link from crop_pdf_picture, draw_picture or upload_picture_candidate. One picture per question.
- open_ended only: points (whole number) and the mark scheme fields listed under "Mark schemes".
- passage_key (optional, source "pdf_mapping" only): the key of a shared passage in passages: [{"key": "p1", "content": "..."}]. Every passage must be used by at least one question.
No other fields: the backend refuses unknown ones.

## Questions with parts (save_question_trees)
Send each exam question as a tree. The root node:
- type: "composite" when the question is only a stem with parts; otherwise the type of its own answer.
- title: short descriptive title, e.g. "Forces on a falling ball".
- content: the stem (the text before the first part). May be "" for a composite with no stem.
- module_id, sub_module_id, micro_module_id: ids from get_course_tree, all three on the root. Every question must have micro_module_id. Parts take the root's ids unless they set their own; a part moved to another sub-module needs its own micro_module_id.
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
- New multiple-choice and diagnostic questions (save_questions, source "ai_generated"): the sub-module name in lowercase and, if it has several words, also without spaces ("air pollution", "airpollution"); plus "table" and "tablebasedquestion" when the content has a Markdown table, and "image" and "imagebasedquestion" when it has a picture (image_url). Every question needs its sub_module_id.
- Questions of an adapted paper (a paper job, mode "adapted"): the same sub-module tags, then "table"/"tablebasedquestion" and "image"/"imagebasedquestion" when the question or any of its parts has a table or picture, then the paper's month, year, paper number, paper code and "openendedquestion". Every question needs its sub_module_id; the job supplies the paper tags.
- Questions copied from a past paper (an exact copy: save_questions with source "pdf_mapping", and save_question_trees): the job supplies these paper details:
  {"kind": "open_ended", "month": "May/June", "year": "2025", "paper_number": "Paper 4", "paper_code": "0610/42"}
  Take month (the session as printed), year, paper number and paper code with its variant from the cover page. For codes like 0610/22, the first digit after the slash is the paper number.
  A specimen paper is a past paper: send month "Specimen" and the year it is for ("For examination from 2027" -> "2027"). Its code has no variant: 0266/02 is Paper 2.
  Each question is tagged: month, year, paper number, paper code, "openendedquestion", then the table and picture tags when the question or any of its parts has one.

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
- An adapted paper: always rubric_source "ai_drafted", never "uploaded": the scheme is new. Keep the official scheme's marking logic, points and partial credit, and recalculate every value, unit and answer for the new numbers. Solve every part yourself first.
- A part the official scheme does not cover: write its scheme yourself from the syllabus and the marks, and set rubric_source "ai_drafted" so the reviewer checks it.
- The marks of the items add up to the part's points (the server refuses a scheme that gives fewer). If the scheme lists more creditworthy points than marks, add a note "Award at most N marks." List the correct alternatives in also_accept.
- ao is optional; use it when the scheme or syllabus names the assessment objective.
- Levels-of-response questions: put each level descriptor in rubrics_and_instructions ("Level 3 (5–6 marks): ...") and the indicative content in indicative_content.
- explanation (optional): a short model answer ending "Final answer: ...", never a teaching explanation.

## Explanations
Every explanation teaches a student who knows nothing about the topic, so that it explains the idea on its own and the student can then solve similar questions alone. This applies to every multiple-choice question, new or copied, in every course. Open-ended and drawing parts are marked by their mark scheme and get no teaching explanation. Use one string and real line breaks (the \\n escape in JSON); never type a backslash and n into the text.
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
## Reference picture workflow
- For an authorised local figure, use inspect_picture_reference if the host supports vision. Pass observed kind and visible features to classify_picture_reference with the description and source crop. Otherwise request visual confirmation. Supply reference_kind and reference_crop to draw_picture for adapted diagrams. A continuous-tone crop needs review.
- For a realistic image, use the host's own image generator first (see "Working without being asked"). generate_reference_picture uses a configured provider and may cost money: only after the reviewer explicitly approves sending the crop, for each request, on the approval page. Never silently switch providers.
- If the host offers a built-in image subagent, it can save a candidate locally. Import the saved file with import_picture_candidate and origin antigravity. Host model and tool availability vary. The MCP server cannot invoke the host subagent.
- Inspect both images with inspect_picture_candidate. Compare assessed structures, labels, scale and the actual question and answer. Never invent magnification or scale. Then prepare it with review_picture_candidate and call request_human_approval once for the job: a subject expert compares and signs on that page. Nothing said in chat is an approval.
- Once request_human_approval shows it approved, call upload_picture_candidate with the candidate ID, hash and confirmed_upload true. Attach the returned URL to the correct flat question or tree node. Use verify_picture_attachment with that payload and prepare it again for approval after any change to the question or answer.
- If no suitable image can be made or approved now, leave that question for the reviewer and finish the others: its source figure stays open in the job. Only the reviewer can decide to go on without it (review_source_figure, waive). A real licensed photograph or micrograph can be imported with origin authentic, its credit and its licence. Never substitute an SVG or an original source crop for an adapted photograph.

- Every diagram, graph, table picture or photo a student needs must be put on the node that shows it. Use crop_pdf_picture for exact copies. For adapted questions, use draw_picture for graphs and simple diagrams. For a photo, photomicrograph, specimen or realistic apparatus image, use the reference picture workflow below. Never replace a photo or micrograph with a schematic, and never use the original crop as the adapted image.
- A generated adapted image must be original and visibly different while preserving the relevant subject, scientific stage or phenomenon and the useful composition. Do not add labels or text unless the question needs them. Check the returned preview against the source and question. If a structure, stage, label or other assessed detail looks wrong or unclear, do not save it. Stop and report that the image needs human review.
- Never invent a link. Picture links must come from crop_pdf_picture, draw_picture or upload_picture_candidate.
- Find the box on the page picture from read_pdf. Include axis labels, keys and the figure's own labels; leave out the question text, the figure number line and the marks.
- Check the preview crop_pdf_picture returns. If something is cut off or extra text is in it, crop again (use upload false to try a box without uploading).
- A table that is text can be written as a Markdown table in content instead of a picture.
- Copied multiple-choice questions whose options A–D are pictures (diagrams, graphs, structures): crop one box that holds all four pictures with their printed letters, put its link in image_url, and make the options the printed letters as text: "A", "B", "C", "D", in that order. The correct answer is the letter the mark scheme gives. A question holds one picture: if its stem has a figure of its own, crop one box that covers both.

${MATH_RULES}`;
/** Keeping every question inside the exact course's syllabus (the course-code check is in questions/syllabus.js). */
export const SYLLABUS_RULES = `## Syllabus
Every question must be inside the official syllabus of this exact course: the board, qualification, level, tier and syllabus code its name gives. "British Cambridge IGCSE Psychology No Tier (0266)" is Cambridge IGCSE Psychology, syllabus 0266, with no tier. A question is out of syllabus when a student of this course would need a concept, term, formula, method or depth that this syllabus does not list. Topics many boards share are fine; content that only another board, a higher level (e.g. A Level in an IGCSE course) or another tier teaches is not.
- The specification (syllabus) PDF is optional: the reviewer may give the course's official syllabus or specification PDF (its cover says "Syllabus" or "Specification", with a code and the exam years). Read it first with read_pdf. If its code is not the course's code, stop and ask the reviewer. Its subject content is then the only scope: leave out anything it does not list, even if another PDF teaches it. Check its version: the exam years on its cover must include the session the questions are for (e.g. "for examination in 2026, 2027 and 2028"); if they do not, it is an old syllabus: stop and ask the reviewer. Without it, use your knowledge of the course's current official syllabus, and say in your report that the syllabus was checked without the syllabus PDF.
- A resource PDF (revision notes or exam questions) may be written for another board, level or tier. If its cover, header or footer names another board or level than the course (e.g. Edexcel or A Level material for a Cambridge IGCSE course), stop and ask the reviewer before writing anything. Otherwise use only the parts of it that are inside this course's syllabus.
- A past paper must be for the course's syllabus: its code (0610/22 is syllabus 0610) must match the code in the course name. The server refuses a paper for another syllabus; then stop and ask the reviewer, and never change the paper details to get past it.
- New questions: give every question syllabus_point, the statement of the syllabus it tests, quoted from the syllabus PDF with its section number when you have it (e.g. "1.1 Experiments: laboratory experiments"). The question needs nothing beyond that point and the syllabus content it builds on. Hard questions get their difficulty from reasoning over syllabus content, never from content beyond the syllabus. Drop any question you cannot tie to a syllabus point and write another one.
- Copied questions are copied exactly and never changed for the syllabus. If one tests content the course's current syllabus no longer lists (an older paper), copy it anyway and list it in your report so the reviewer does not publish it.`;
/** What to do after a save that gives a review_code (review_questions, check_review_answers). */
export const REVIEW_RULES = `## Review after saving
A save that saves questions ends with a review_code. Run the review straight away, in this chat. No test is made until it is finished, and a question with a flag left stops its test.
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
- A question copied exactly from a paper: never change a copied question to match your answer, and never an official scheme. Compare it with the paper and its mark scheme; fix it only if it was copied wrongly, otherwise leave it: create_tests asks a person.
- Out of syllabus, a new question you wrote: replace it with a new question on a syllabus point of the same sub-module (get_question, then fix_question with the whole tree), then review it again. If you cannot, tell the reviewer to delete it.
- Out of syllabus, a copied question: never change it; a person decides (create_tests).
In your report, give the review result: how many agree with the key or the mark scheme, how many are in the syllabus, every flagged question with its title and what you did about it, and anything you could not check.`;
/** What to do after the review: the job's tests (create_tests). */
export const TEST_RULES = `## Tests
Every save that saves questions ends with a question set code ("qs-..."). When the job is complete (every planned question, or every question of the paper's inventory, saved) and the review is finished, call create_tests once with the course and all the job's set codes. It creates tests as drafts by default. Only set publish:true when publication was explicitly requested; a test with unresolved review, inventory, or scheme issues stays a draft or is not made, even when publish:true:
- Questions from exam questions and revision notes: the four Focused tests of each sub-module of the questions, picked only from the job's own questions, never from the rest of the course's bank: "Easy - <sub-module> - Sub Module" (10 easy, 5 minutes), "Medium - ..." (10 medium, 10 minutes), "Hard - ..." (10 hard, 20 minutes) and "Mixed - ..." (4 easy, 6 medium, 10 hard, 35 minutes). These need a complete job and a review with nothing flagged. The standard 14 easy, 16 medium and 20 hard questions in one sub-module fill all four, each question used once. A test the job's questions cannot fill exactly is not made; one that already exists is skipped.
- A past paper, adapted or exact: one Comprehensive test of all compulsory questions and the selected choice(s), in paper order, 60 minutes, named "<month> <year> <paper number> <code>" (e.g. "May/June 2025 Paper 4 0610/42"). If the paper has either/or groups, create one draft per permitted selection, up to 32, and append the selected question number(s), e.g. "October/November 2024 Paper 1 9699/11 (Option Q4)".
A paper's test is not made until every question of its inventory is saved. A flag left in a review or an unreviewed question stops it. One with an AI-drafted mark scheme, or paper pages that could not be checked in code, is saved as a draft for a person to check and publish. Never call create_tests twice for the same sets, and never make a job's tests by hand. A saved explanation that fails the format stops every test, drafts too: create_tests names the questions; correct them with fix_question (repair_layout when only the layout is wrong) and review them again. One you cannot correct stays pending review: say so. In your report, list every test create_tests made, which are drafts and why, and any focused test it could not make and why.`;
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
    return value?.trim() ? `Specification (syllabus) PDF: ${value.trim()}. Read it first and use it as the scope (see "Syllabus").\n` : "";
}
function questionCount(value) {
    const count = Number.parseInt(value ?? "", 10);
    return Number.isFinite(count) && count > 0 ? count : 50;
}
/** The team's rules for writing new multiple-choice questions from exam questions and revision notes. */
/** What the working rules say about an exam questions PDF does not hold for a book. */
const TEXTBOOK_WORKING_RULES = WORKING_RULES.split("\n").filter((l) => !l.startsWith("- Exam question PDFs restart")).join("\n");
function mcqTeamRules(n, { book = false } = {}) {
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
- Ignore PDF material for other boards, levels or tiers, and for other sub-modules.

## Content
- Stay within the reference PDFs and the sub-module. At least 60% of the questions closely mirror a reference question (see "Reference material"); the rest test the remaining syllabus points of the PDFs with scenarios grounded in them. Never verbatim, and no invented facts or data.
- Every question tests a distinct concept, skill, calculation or variation, across knowledge, understanding, application, reasoning and problem-solving. No repeats: the server refuses a new question that repeats another of the job, even with only its numbers or wording changed.
- Clear wording, correct grammar and spelling, and every piece of information needed to answer; one reading only.
- Never mention the PDF or a source document in a question or explanation.
- Picture questions follow "Picture questions" below; every other question is self-contained text (and a Markdown table where useful).
- Never use the phrase "Critical Thinking".

## Count and difficulty
${sequence}
- Easy (AO1): recall, definitions, direct single-step calculations. Exactly 1 logical step.
- Medium (AO2): application, interpretation, choosing a method. 2 to 3 steps.
- Hard (AO3): multi-step reasoning, evaluation, combining syllabus concepts, unfamiliar scenarios. At least 3 steps; not solvable by substitution into one formula alone, whatever the numbers. The difficulty comes from reasoning over syllabus content, never from content beyond the syllabus.
- Solve each question and check that its difficulty is real (the number of steps above), not just its label.
- start_job holds this plan; the server counts it across all the job's saves and refuses a save that would break it. Change the plan only when I ask, with plan_reason.

## Table questions
- At least ${tables} of the ${n} questions use a table (the standard is 3 of every 50; if I ask for a different number, use mine). Spread them out.
- The table must be needed to answer. Data complete, consistent and accurate.
- Put the table inside content: the context sentence, a blank line, the Markdown table (header row, | --- | separator, rows all with the same number of columns, no | or line breaks inside a cell), a blank line, then the question.

## Picture questions
- At least ${pictures} of the ${n} questions ${pictures === 1 ? "is a picture question" : "are picture questions"} (the standard is 3 of every 50; if I ask for a different number, use mine). Spread them out.
- Base each one on a picture question of the reference material${book ? "" : ", the exam questions PDF first"}. Redraw a graph, chart or simple diagram with draw_picture, keeping its assessed concept while changing values, labels or layout. For a source photograph, photomicrograph, specimen or realistic apparatus image, use the reference picture workflow. Preserve the relevant subject, scientific stage or phenomenon, assessed feature and useful composition, while creating an original, visibly different image. Never put the original source crop in an adapted question. Never replace a photo or micrograph with a schematic.
${book ? "- A figure of the book is owed only when one of the job's questions mirrors the exercise or example that has it." : `- When the exam questions PDF has more picture questions than that, match the number of picture questions in the exam questions PDF: count them and give start_job exam_images. Every figure recorded for the job needs its own question with a picture of its own kind: an extra graph never stands in for a missing photograph. If one cannot be recreated accurately now, do not fake it or drop it: leave it open and say so in the report.`}
- Use draw_picture for supported graphs and simple diagrams. Use the reference picture workflow for source photos and photomicrographs. Never put the original source crop in an adapted question. Put the reviewed or drawn link in image_url.
- Two forms:
  - One picture with text options (layout "single"), e.g. a graph the student reads or interprets.
  - Four pictures in one (layout "four"), e.g. "Which graph shows ...?". The tool labels them Image 1 to Image 4; the options are exactly "Image 1", "Image 2", "Image 3", "Image 4" in that order, so the correct letter is the correct image's number. Each wrong image shows a realistic student error.
- draw_picture accurately draws line graphs, bar charts and simple line diagrams in SVG (boxes, lines, arrows and labels). It cannot draw realistic cells, organs, organisms or apparatus, and it cannot create photos. Use the reference picture workflow for source photos and photomicrographs. If the workflow is unavailable, do not fake it: leave the figure open for the reviewer.
- The picture must be needed to answer, and the stem must not repeat what the picture shows.
- Check every returned preview. For a drawn visual, verify that exactly one image answers the question and that values, units, scales and labels are readable. For a generated photograph, compare the source and generated previews. Check the relevant specimen or scientific stage and do not save an image with a wrong or unclear assessed feature. A model-generated image is not evidence of scientific accuracy and must be reviewed by a person.
- The explanation refers to the pictures by name, e.g. "Image 3 is correct because ...".

## Solve first
For every question: pick the reference question it mirrors and give it in reference as {pdf, page, question, quote} (for the other questions, an unused syllabus point of the PDFs); put the syllabus statement in syllabus_point; write the title and stem; solve it completely and check every number, unit, sign and rounding; write the explanation; then write 4 options with realistic misconceptions as distractors and put the correct one in its planned position; check that exactly one option is correct and matches the explanation.

## Explanation
Follow "Explanations" in the question rules below: Concept, Key terms, How to approach, Given, To find, then every step on its own line with its reason, and the exact last line "Therefore, The correct answer is A." (with the correct letter). The difficulty sets how many steps the question needs, never how much the explanation teaches. Refer to table values and pictures by name in Given and the steps.

## Options
- Exactly 4 options (A–D), one unambiguously correct. No duplicates, overlapping ranges, "All of the above" or "None of the above".
- Distractors are realistic student errors (inverted formula, unit error, misread table, confused concept) at the question's difficulty. In a hard question no option can be ruled out at a glance.
- The correct option is not noticeably longer, more precise or more qualified than the others: give all four the same length and form.
- No option rests on a disputed or source-dependent figure: use values the reference PDFs or the syllabus state.
- Spread the correct letter evenly across A–D, never the same letter twice in a row, no pattern.

## Tags
- Do not write tags: the server tags every question with its sub-module name, "table" and "tablebasedquestion" for table questions, and "image" and "imagebasedquestion" for picture questions. Give every question its sub_module_id and micro_module_id.

## Final check before saving
The exact count and difficulty order; at least 60% of the questions mirror a reference question and give a reference that is really on that page; every question has a title that does not reveal the answer; zero content outside the syllabus or the PDFs, and every question has its syllabus_point; no two questions alike; table count and format; picture count, every picture checked and its link from the correct picture tool; every question has its sub_module_id and difficulty; no question copied word for word; every explanation has all the headings of "Explanations" in order, blank lines between sections, each step on its own line, teaches from no prior knowledge, has no wrong-options section, and ends exactly "Therefore, The correct answer is A." with the key's letter; balanced answer letters; all maths is in single-dollar KaTeX spans and no typed \\n.

# Question format
Map the team format to save_questions fields: "question" -> content, "options" A–D -> answer_options in that order, "correct_option" -> correct_answers (A = 0, B = 1, C = 2, D = 3), "difficulty" -> lowercase, number -> key ("q1", "q2", ...), the syllabus point -> syllabus_point, the reference question -> reference ({pdf, page, question, quote}). question_type is "multiple_choice". Send job_code on every save.`;
}
/** The reference material and the 60% rule for new questions (Quality Standards 2.1). */
function referenceRules(n) {
    const need = Math.ceil(n * 0.6);
    return `## Reference material
- Use the topic's exam questions PDF and its revision notes PDF: both are needed. If one is missing, ask me for it before start_job. Read them all before writing. Each must be for this course's board, level and tier (see "Syllabus").
- Never use a past paper here (an exam board cover page with a paper code such as 0610/22; a specimen paper counts): no multiple-choice questions are made from past papers.
- At least ${need} of the ${n} questions (60%) closely mirror one reference question each: same concept, structure, difficulty and assessment approach, with changed values, context and wording so that nothing is copied word for word. Give the reference question in reference: {"pdf": "<full path>", "page": 3, "question": "4(b)", "quote": "<at least 6 of its words, exactly as printed>"}.
- Plan the ${need} references before writing: list which reference question each new question will mirror, spread over the difficulty levels, with a few spare. Never leave the shortfall to the last questions, and never attach a reference to a question that does not mirror it.
- The other questions test the remaining syllabus points of the PDFs, grounded in their content; leave their reference out. Nothing beyond the PDFs and the syllabus: no invented facts, data or hallucinated details.
- The server checks each reference in the PDF itself (the page was read and the quote belongs to the uniquely identified question or part) and counts the 60% across the whole job: it refuses a save after which the job could no longer reach it. A scanned page has no text: such a reference is saved but does not count. In the review you judge again whether each question really mirrors its reference.`;
}
/** A past paper kept in its own format: the inventory, an adapted paper (the default) or an exact copy. */
const PAPER_RULES = `## Past papers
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
- Use the official mark scheme for every scheme with rubric_source "uploaded"; for a part it does not cover, write one and set "ai_drafted". Multiple-choice questions get an explanation by "Explanations", leading to the mark scheme's answer; never change the printed question to fit it.`;
export const DIAGNOSTIC_RULES = `## Diagnostic tests
Use this workflow for "Create diagnostic test <paper path> for <full course name>". It needs only a past paper; the specification (official syllabus) PDF is optional. It creates a real Rigorup diagnostic draft for an eligible Coaching or Publisher organisation. It is separate from Focused, Comprehensive and standard 50-question jobs.

1. Call whoami and sign_in if needed. Resolve the exact course with get_course_tree. Ask if the course is ambiguous. Read every page of the past paper, and of the specification if I gave one, with read_pdf. Take the board, qualification, subject, code, tier and examination years from the paper's cover and the course name, and check them against the specification when there is one. The paper supplies style and difficulty only. Without a specification, do not ask for it: take the topics from the course structure (get_course_tree) and your knowledge of the course's current syllabus, write "not stated" for anything you cannot tell, and flag what remains unverified. Never invent a syllabus statement, weighting or objective.
2. Call start_diagnostic_job. Before writing, call record_diagnostic_blueprint with the curriculum identity and 20 ordered syllabus points mapped to course sub-modules. Cite exact specification quotes when I gave one; otherwise leave the evidence out. Spread questions across the widest reasonable range of important topics. Follow official weightings where documented. Record uncertainty when evidence is unavailable. If the host turns nested tool arguments into null, send the full blueprint as a JSON string in blueprint_json and leave identity, identity_evidence and questions null.
3. Write 20 independently constructed, unique text-only MCQs. Q1–Q8 are Medium, Q9–Q20 Hard. Medium needs 2–3 meaningful reasoning steps and Hard at least 3. Use four distinct plausible options, one correct answer, five correct answers in each saved position, and no consecutive identical positions. Avoid copied or superficially modified questions, ambiguous ranges, equivalent options and "all/none of the above". No images, diagrams, graphs, maps, tables or passages.
4. Solve each stem before drafting distractors. Verify the syllabus point, formulas, units, signs, rounding, scientific facts and every option. Derive numerical distractors from real mistakes. Run calculations with an available computation tool and report only checks actually performed. Solve each question again without its key.
5. Use readable Unicode in prose, titles, questions and options. Put every mathematical expression in one single-dollar KaTeX span as required by "Mathematical formatting for every course". Reject HTML, MathML, code fences and corrupted Unicode. Follow the full "Explanations" format below. Medium questions need at least two meaningful steps and Hard questions at least three.
6. Save with save_questions, source ai_generated, the diagnostic job_code, keys q1–q20, syllabus_point and sub_module_id matching the blueprint, and the micro_module_id each question tests. Do not attach a reference question. If the host turns nested arguments into null, send the complete save object as a JSON string in payload_json and leave questions, passages and paper null. Run review_questions and check_review_answers for every saved question without looking at its key, then review the key and explanation with check_explanations. If the host turns review arrays into null, use answers_json or checks_json with a JSON string array, and leave answers or checks null. Flag unclear answers or syllabus disagreements. Fix and re-review changed questions. A second pass by the same AI cannot guarantee correctness.
7. Call get_diagnostic_blueprint. Review curriculum identity, the official source and coverage against the saved questions. Call check_diagnostic_blueprint with honest verdicts and a note. Mark missing evidence or uncertain coverage as uncertain: without a specification both are "uncertain" and official_source is "unverified". This does not stop the draft. Repeat this check after edits.
8. Call create_diagnostic_test with the job_code. It creates one 30-minute draft named exactly "Diagnostic Test" with is_diagnostic set. Review unresolved evidence in Teacher before publishing. Report the draft ID, coverage, uncertainties and checks actually performed. Never claim live rendering or academic accuracy was verified without evidence.

## Explanations
Every diagnostic MCQ explanation teaches a student who knows nothing about the topic, following the full MCQ teaching template. Put each heading alone on its own line, start its content on the next line, and leave a blank line between every section. Use the exact headings Concept:, Key terms:, How to approach:, Given: and To find:, then put every step on its own line (Step 1:, Step 2:, Step 3: and any later steps). Leave a blank line before the final answer. The explanation must have at least 60 words and enough reasoning for a student to solve a similar question. Medium needs at least two meaningful steps and Hard at least three. The final line is exactly "Therefore, The correct answer is A." with the correct letter and a full stop, nothing after it. Keep the capital T in The. Never mention option letters or positions in the explanation body or discuss other options. Follow the mathematical formatting rules for every course. Never type a backslash and n into the text where a real line break is required. Never add a "Why other options are incorrect" section.`;

export function diagnosticPrompt(args) {
    return `Create a Rigorup Diagnostic Test for ${given(args.course, ASK_COURSE)}.
Past paper: ${given(args.paper, ASK_PDF)}.
Specification (optional): ${given(args.syllabus, "none, unless my message names one; do not ask for it")}.

${MATH_RULES}

${DIAGNOSTIC_RULES}`;
}

export function createQuestionsPrompt(args) {
    const n = questionCount(args.count);
    return `Create multiple-choice questions for the Rigorup course ${given(args.course, ASK_COURSE)} from the topic's exam questions and revision notes.
Exam questions PDF: ${given(args.exam_questions, ASK_PDF)}.
Revision notes PDF: ${given(args.pdf, ASK_PDF)}.
Sub-module: ${args.sub_module?.trim() || "infer it from the PDFs and tell me which one you chose"}.
${syllabusLine(args.syllabus)}${args.notes?.trim() ? `Notes from the reviewer: ${args.notes.trim()}\n` : ""}
Both PDFs are study material for the topic (e.g. Save My Exams). If one of them is a past paper instead (an exam board cover page with a paper code such as 0610/22; a specimen paper counts), stop and tell me: no multiple-choice questions are made from past papers. My message may also give the course's specification PDF (see "Syllabus"); it is optional, so do not ask for it.

Steps:
1. Call whoami. If I am not signed in, call sign_in and wait for me to finish in the browser.
2. Call get_course_tree with the course name, link or id (my exact words; only if it still lists several courses, ask me which one). Find the sub-module and, for each question, the micro-module it tests; every question must have both ids. If none matches, stop and ask me.
3. If I gave the specification PDF, read it first (see "Syllabus"). Then read the exam questions PDF and the revision notes PDF with read_pdf, every page (images false is enough for text; use images true for pages with tables or diagrams), and check each is for this course's board, level and tier.
4. Call start_job with the course, exam_questions_pdf, revision_notes_pdf and the count (the standard plan unless I asked otherwise), with the count of picture questions in exam_images if known. Read every exam PDF page with images true, then use record_exam_image_count to record the picture questions page by page. Leave uncertain counts flagged. Keep the job_code. Then record every source figure: scan_source_figures, record_source_figures.
5. Write the questions following "Syllabus", "Reference material", the team rules and the question format below. Use draw_picture for supported graphs and simple diagrams. Use the reference picture workflow for source photos or photomicrographs. If a source photo cannot be made accurately now, leave its figure open and say so in the report.
6. Call save_questions with source "ai_generated" and the job_code, in batches. If some are refused, fix only those and send them again under the same keys. Check the distribution and job lines each save gives against the plan.
7. Run the review for every review_code the saves gave, both stages (see "Review after saving").
8. Compare every picture with its source (review_question_picture), then make the tests: call create_tests with all the set codes the saves gave (see "Tests").
9. Call quality_report and give me its text unchanged. Then tell me the environment, how many were saved, the distribution (difficulty, picture, table, how many mirror a verified reference question and which reference PDFs you used), any reference that did not count, any warnings, the review result, whether the syllabus was checked with or without the specification PDF, the tests made, and anything you could not verify.

${WORKING_RULES}

${SYLLABUS_RULES}

${referenceRules(n)}

${mcqTeamRules(n)}

${QUESTION_RULES}

${REVIEW_RULES}

${TEST_RULES}`;
}
/** One sub-module from a textbook. Everything else is as for any other new question. */
function textbookRules(n) {
    const need = Math.ceil(n * 0.6);
    return `## Reference material (textbook)
- One sub-module only. Its name is the one I wrote in chat; if I wrote none, the one printed on page 1 of the resource PDF. start_job matches it to the course and refuses to guess: then ask me which one.
- Use only the parts of the book that belong to this sub-module: the chapter that teaches it, its worked examples and its exercises, end-of-chapter questions included. Leave out other chapters, even when they share words with it.
- At least ${need} of the ${n} questions (60%) mirror one worked example or exercise question each, in all four respects: concept, structure, difficulty and way of assessing. A written exercise counts too: that the new question has options is not a difference, but its steps, its level and what it asks for must be the same. So choose questions of each difficulty to mirror before writing. Give it in reference: {"pdf": "<the textbook>", "page": 87, "question": "3" (or "3(b)", "2.4", "Example 5"), "quote": "<at least 6 of its words, exactly as printed>"}.
- Every question is original: a new situation, new data and new wording. A textbook question with other numbers, names or a few changed words is refused. Spread the references over the exercises: never several questions from the same one.
- The other questions test points the chapter teaches; leave their reference out.
- When a mirrored question has a figure or a table, the new question has one of the same kind too. The figures of the recorded examples and exercises are recorded (scan_source_figures, record_source_figures).
- Pages without text (a scanned book) cannot be checked in code, so their references do not count. Tell me if the book is a scan.`;
}
export function createTextbookPrompt(args) {
    const n = questionCount(args.count);
    return `Create multiple-choice questions for one sub-module of the Rigorup course ${given(args.course, ASK_COURSE)} from a textbook.
Textbook PDF: ${given(args.textbook, ASK_PDF)}.
Resource PDF (optional): ${given(args.resource, "the one beside the textbook in my message, if there is one; do not ask for it when I named the sub-module")}.
Sub-module: ${args.sub_module?.trim() || "the one I named in my message; if I named none, the one printed on page 1 of the resource PDF"}.
${syllabusLine(args.syllabus)}${args.notes?.trim() ? `Notes from the reviewer: ${args.notes.trim()}\n` : ""}
Steps:
1. Call whoami. If I am not signed in, call sign_in and wait for me to finish in the browser.
2. Call get_course_tree with the course name, link or id (my exact words).
3. Call read_pdf on the textbook's contents pages and, if there is one, on page 1 of the resource PDF. Do not read the whole book.
4. Call start_job kind "textbook" with the course, textbook_pdf, resource_pdf if there is one, sub_module only if I named it, and the count I asked for. Keep the job_code.
5. Call search_textbook. Read the pages it finds with read_pdf: images true for worked examples and exercises, and go on to the end of the chapter for its exercises. Then call record_textbook_sections.
6. Record the figures of those examples and exercises: scan_source_figures, record_source_figures.
7. Write exactly the number of questions I asked for, by the rules below. Give every question the sub_module_id start_job named and the micro-module it tests.
8. Call save_questions with source "ai_generated" and the job_code, in batches of about 5. Fix what is refused and send it again under the same keys.
9. Run the review for every review_code, both stages (see "Review after saving"). In stage 2 send matches for every reference.
10. Compare every picture with its source (review_question_picture), then call create_tests with all the set codes.
11. Call quality_report and give me its text unchanged. Add the sections of the book you used, any whose relevance was not confirmed, and anything you could not verify.

${TEXTBOOK_WORKING_RULES}

${SYLLABUS_RULES}

${textbookRules(n)}

${mcqTeamRules(n, { book: true })}

${QUESTION_RULES}

${REVIEW_RULES}

${TEST_RULES}`;
}
export function importExamPrompt(args) {
    const scheme = given(args.mark_scheme, ASK_PDF);
    const exact = /^(y|yes|true|exact)/i.test(args.exact?.trim() ?? "");
    const header = `${exact ? "Copy the open-ended questions of the past paper" : "Make open-ended questions by adapting the past paper"} ${given(args.paper, ASK_PDF)} in the Rigorup course ${given(args.course, ASK_COURSE)}, as drafts, keeping the paper's own format.`;
    const notes = `${syllabusLine(args.syllabus)}${args.notes?.trim() ? `Notes from the reviewer: ${args.notes.trim()}\n` : ""}`;
    const mode = exact
        ? `Mode: an exact copy, because I asked for one (start_job mode "exact", exact_reason: my request). Mark scheme: ${scheme}. Use it for every mark scheme with rubric_source "uploaded"; for a part it does not cover, write one and set "ai_drafted".`
        : `Mode: adapted (start_job mode "adapted"): an equivalent paper with every question and part kept, new wording, values and context, redrawn pictures and an AI-drafted mark scheme. Its test uses the source paper's month, year, paper number and code. Mark scheme: ${scheme}. Use its marking logic, recalculated for the new values; never present the adapted scheme as official. If my message asks for an exact copy instead, use mode "exact" with my words as exact_reason.`;
    return `${header}
${mode}
${notes}
Steps:
1. Call whoami. If I am not signed in, call sign_in and wait for me to finish in the browser.
2. Call get_course_tree with the course name, link or id (my exact words; only if it still lists several courses, ask me which one). Place each question under the module, sub-module and micro-module it tests and set all three ids on the root: every question must have micro_module_id.
3. If I gave the specification PDF, read it first (see "Syllabus"); it is optional, so do not ask for it. Read every page of the paper with read_pdf, a few pages at a time, with images true so you see the diagrams and layout, and the mark scheme the same way.
4. Check the paper is for this course's syllabus: its code must match the course's (see "Syllabus"). From the cover page, take the paper details: kind "open_ended" (for a multiple-choice paper too: see "Past papers"), month as printed (e.g. "May/June"; "Specimen" for a specimen paper), year (e.g. "2025"), paper number (e.g. "Paper 2") and paper code with its variant (e.g. "0610/22"). Use them as printed and name them in the report; ask only if the cover cannot be read.
5. Call start_job kind "paper" (see "Past papers"), then record_inventory with every question and part of the paper. Fix any gap it reports by reading the pages again; never invent a question or a mark.
6. Pictures: ${exact ? "crop each needed diagram, graph or picture with crop_pdf_picture and check the preview" : "use draw_picture for graphs and simple diagrams, and the reference picture workflow for source photos or photomicrographs; inspect the previews and never replace a photo with a schematic"}.
7. Save every question under its number as key, with the job_code on every call: save_question_trees for questions with parts (up to 10 per call, in paper order), save_questions for single questions. If some are refused, fix only those and send only those again. After a time-out, send the same call again. The server stops if it cannot safely reconcile the save.
8. Run the review for every review_code the saves gave (see "Review after saving"), part by part.
9. When every question of the paper is saved and reviewed, make its test: call create_tests with all the paper's set codes (see "Tests").
10. Tell me the environment, how many of the paper's questions were saved (every number accounted for), which were refused and why, any page or section you could not read, any picture you could not redraw, the tags used, which mark schemes are AI-drafted, the review result, any question outside the course's current syllabus, whether the syllabus was checked with or without the specification PDF, and the test made.

${WORKING_RULES}

${SYLLABUS_RULES}

${PAPER_RULES}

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
4. Show me the change: for each part, before and after. If my message already says what to change and the question is a draft, go ahead. Wait for my yes when the question is published or you had to decide the change yourself.
5. Call fix_question with if_updated_at from get_question. Use parts for text, marks, model answers and mark schemes; use tree only when parts must be added, removed or reordered, or a type or options change.
6. If it is refused as stale, call get_question again and redo the change on the new version. If it is refused as invalid, fix what it names and send again. Recalculate the answer, the explanation and the mark scheme after any change to values or wording.
7. If fix_question says a review must be checked again, run review_questions with that review_code and from number now (see "Review after saving"): the earlier verdicts no longer count.
8. Tell me the environment and what changed.

${QUESTION_RULES}

${REVIEW_RULES}`;
}
/** The skill file for clients that read skills (Antigravity plugin, Claude Code). */
export function skillMarkdown() {
    return `---
name: rigorup-questions
description: Use whenever a message has a course name such as "British Cambridge A Level Biology No Tier (9700)(draft)" with exam question, revision note, past paper, mark scheme or textbook PDFs, even if it does not say what to do or name RigorUp. Makes RigorUp MCQs, open-ended questions and tests with the RigorUp MCP tools. Not for summaries, flashcards, study help or local-only work.
---

# Rigorup questions

${MCP_ROUTING_INSTRUCTIONS.split("\n").slice(0, -1).join("\n")}

${WORKING_RULES}

${MATH_RULES}

Prompts: create_questions (topic MCQs), create_textbook_questions, import_exam_questions (a past paper), fix_question, create_diagnostic_test. The specification (syllabus) PDF is optional: read it first when supplied.

## Textbook
MCQs for one sub-module: the one named in chat, else on page 1 of the resource PDF. Read workflow_guide textbook. 60% mirror its examples and exercises, never copied. Exam question work needs no textbook exercises.

${PAPER_RULES.replace(/- Write each question exactly as printed[^\n]*/, "- Write each question exactly as printed. Leave the marks out of the text (they go in points). Crop every needed picture with crop_pdf_picture.")}

${SYLLABUS_RULES}

Every question must have micro_module_id, with module_id and sub_module_id, from get_course_tree.

${QUESTION_RULES.slice(QUESTION_RULES.indexOf("## Explanations"), QUESTION_RULES.indexOf("## Pictures")).replace(/^- The server refuses a multiple-choice question whose explanation.*$/m, "- The server refuses an explanation that breaks these rules and names what is wrong.")}

## Pictures
- Exact copies: crop_pdf_picture. draw_picture: give reference_kind and reference_crop; check labels and units.
- list_picture_requests, prepare_picture_request, claim_host_picture_request once, generate once in the host, import_prepared_picture. Never switch provider automatically.
- review_picture_candidate, then request_human_approval once: a subject expert signs there. Never invent magnification.
- Then upload_picture_candidate; attach to the correct node; verify_picture_attachment. Ask again after edits. Never invent URLs.

${REVIEW_RULES.replace(/^If a completed MCQ review's.*$/m, "To repeat finished explanation checks: reopen_explanation_review.")}

${TEST_RULES}

Before writing, read workflow_guide (topic, textbook, paper, diagnostic, QA or correction) for the
full question schema, marking schemes, reference rules and diagnostic blueprint.
`;
}
