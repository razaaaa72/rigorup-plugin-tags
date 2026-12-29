# Changelog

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
