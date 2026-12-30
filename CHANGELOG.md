# Changelog

## 0.16.0

A photograph or micrograph in the source can no longer be skipped or answered with a drawing. The server checks it; it does not depend on the AI following instructions. See [source pictures and the quality report](docs/source-picture-enforcement.md).

- The server finds the figures of the exam questions PDF or paper itself. Each one is recorded, with its question and what it is (`scan_source_figures`, `record_source_figures`). Uncertain figures wait for a person (`review_source_figure`).
- Each kind of figure has its allowed ways of being made. A photograph, micrograph or specimen is never drawn, copied from the source or imported as flat artwork, through any tool, including corrections.
- Figures are covered one by one. Extra graphs do not make up for a missing photograph, and a save that would leave no question for one is refused.
- Every picture is compared with its source after saving (`review_question_picture`). The verdict holds for that picture and that version of the question only.
- `create_tests` is refused while a source figure is open or a saved question has maths or tables that will not show.
- `quality_report` at the end of each job, from records, with a quality status separate from the backend status.
- Removed the instruction to choose another picture question when a photograph is hard to make.
- A reference counts on the page its question runs over to, although the question's number is printed on an earlier page.
- Explanations with sections the template does not have are refused. Maths is checked with the dashboards' KaTeX version too.
- Tables are checked for structure, in options, passages and parts too, and tagged there.
- `auto_repair` on saves fixes layout, maths delimiters and table edges without changing meaning. A question refused three times for the same fault waits for the reviewer.
- Questions that may ask the same thing in other words are pointed out for review (`resolve_quality_flag`).
- A paper whose cover shows another year or code than the one given is refused.
- `retry_picture_request` makes a refused picture request ready again, with a wait after a rate limit.
- `import_picture_candidate` accepts authentic licensed images with credit and licence.
- No test is made, not even a draft, from a question whose explanation is outside the fixed format. This replaces the earlier rule that gave a draft.
- Pictures, uncertain figures, paid requests and "this is the official specification" are approved only by a person who signs on a page of this computer (`request_human_approval`). What the AI says about approval counts for nothing.
- When several courses match, the reviewer picks one on the approval page. The terminal command is gone. A full name that only one non-archived course has needs no choice.
- A computer-generated photograph, specimen, apparatus or micrograph is labelled on the approval page, and its question must say that it is computer-generated.
- A number with its unit, such as `$3.6\text{ cm}$`, is no longer taken for money, and a picture's question is checked for broken maths before a person signs for it.
- The approval page shows the decisions of one job only. Before, decisions left over from other jobs on the computer appeared beside them.
- After an interruption between a save and its review, `job_status` and `quality_report` name the review codes that are still open, so a new chat can finish them.
- A maths error quotes the words it is about, and "2D" and "3D" are no maths.
- A logo or other region that waits for a person's decision no longer stops drafts with pictures from being saved. The tests still wait for the decision.
- A footer printed over the last question of a page no longer hides that question's number, and a job with fewer verified references than planned is reported as partially completed, not completed.
- A reference question printed in fewer than six words can be quoted whole, a reference that does not fit can be taken away (fix_question with reference null), and a badly formed reference says what is expected.
- In a textbook, a printed heading can be left out of the figure list without a person's decision, and a written exercise can be mirrored: options in place of a written answer are no difference by themselves.
- In a textbook, a figure is owed only for a question of its own exercise, not for the same number in the next one.
- A picture file that is missing, empty or unreadable is named with what to do next, instead of "Something went wrong".
- Signed decisions are never lost when this computer's signing key is missing: the job stops with an explanation. After a key change they no longer count, but stay on record.
- The approval page does not open again by itself for decisions the reviewer left for later.
- A table or scale that only mentions a microscope is no longer taken for a micrograph. A practice run makes no paid image request.
- Textbook jobs: one sub-module, its own chapter, examples and exercises (`create_textbook_questions`).
- A question copied exactly from a paper that the review doubts enters a test only after a person signed that it stays as printed.
- The second review stage compares each question with the job's similar ones (`same_as`); a repeat holds the tests.
- Tables without outer pipes and KaTeX tables get the table tags. Characters such as ½ and HTML tables are refused; 2025/26 and km/h no longer are.
- A trial plugin with its own name, sign-in and records can run beside the installed one, in practice mode without writing to Rigorup ([supervised trial](docs/supervised-trial.md)).
- A script checks an installation on Windows or macOS ([Windows](docs/windows-validation.md)). Not yet run on Windows.
- Jobs started in 0.14.0 and 0.15.0 continue under their own rules and are reported as not verified.
- A picture can be compared, and a report made, while questions are being saved.

## 0.15.1

A course, a topic and its PDFs now start the RigorUp work in Antigravity, without a verb and without the word RigorUp. In 0.15.0 the same message could be answered with a web summary.

- The routing rule is always loaded (`trigger: always_on`). Before, Antigravity showed the model only its one-line description, and Claude Opus 4.5 never opened it.
- A plugin hook (`hooks.json`, `server/hooks/route.js`) recognises such a message before the model first answers and adds the first steps with their exact arguments. It copes with missing spaces, spelling mistakes, quotes, spaces in paths, Windows and macOS paths and several PDFs on a line. It works for every model, reads only the message, and sends nothing anywhere.
- In a RigorUp request, the host's own file reader and automatic web search are turned back to `read_pdf`.
- Flashcards, summaries, explanations, study help, local-only work and "do not upload" stay ordinary requests. When such a message names a course or a PDF, the hook tells the model that it is not a RigorUp request.
- `get_course_tree` takes the `topic` as the reviewer wrote it and names the sub-module it is. A misspelt topic is offered, an unknown one is never guessed.
- A course name is found whatever its spacing or capitals. Equal matches and archived courses still need the reviewer.
- A wrong argument name is answered with the right ones, and a "corrected" file name with the real file.
- A second topic job from the same exam questions PDF is refused and the existing job named, as paper jobs already did. `again_reason` starts another on request.
- Jobs started in 0.14.0 and 0.15.0 continue.

## 0.15.0

The problems met in real 0.14.0 jobs, fixed in the plugin so that nobody has to explain them in chat.

- Jobs started in 0.14.0 continue after the update. Jobs from older or unknown versions are still refused.
- Count picture questions by question, not by printed number: exam question PDFs restart at 1 in each section. The answer lists the questions counted, and an error names the missing pages.
- Verify references on pages with numbered lists. A list item 1, 2, 3 no longer hides the question with that number.
- Keep a question's reference when it is fixed: it is checked in the PDF again and still counts, and the similarity review is repeated. References that 0.14.0 wrongly rejected in an open job are checked again when the job continues. `fix_question` takes a new `reference` when the question now mirrors another one.
- Understand a status after a course name, e.g. "Biology (9700)(draft)". Archived courses and equal matches still need the reviewer.
- Add the reference picture workflow for photographs and micrographs: prepare, generate in the host, import, expert review, upload the reviewed bytes, verify. Google is optional and always needs approval. `generate_similar_picture` no longer uploads by itself.
- Bind a picture's review to the question text, options and correct answer, accept the option letter as the expected answer, and say what differs when it does not match.
- Allow a shaded line diagram to be redrawn once `crop_shows` says what the crop shows. Photographs are still refused.
- Working rules in every prompt and in the skill: carry the whole job through with sensible defaults, and stop only for what needs a person.
- Stricter options: the correct one no longer or more qualified than the others, plausible distractors, no disputed figures.

## 0.14.0

- Upgrade note: finish open jobs before updating. A job started in another version cannot be resumed, and its questions cannot be corrected, in 0.14.0.
- Classify paper sets using the validated job and recover verified legacy sets.
- Preserve paper identity across batches and accept JSON-string tree payloads.
- Add readiness, workflow guidance, job verification and local paper recovery tools.
- Verify test membership and report partial or uncertain creation and publication.
- Lock local state updates and reject stale job writes or corrupt records.
- Improve RigorUp activation guidance and shorten MCP handshake instructions.
- Verify installed plugin versions after updates and support local checkout installs.
- Add offline build, discovery, recovery and compatibility regression checks.
