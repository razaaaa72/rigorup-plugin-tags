# Source pictures and the quality report (0.16.0)

For the academic team, interns and whoever maintains the plugin.

## What went wrong before

A job of 50 questions (14 with pictures) was reported COMPLETED although photographs and micrographs had been skipped or
replaced with simple drawings. Causes found in the 0.15.0 code:

1. The plugin's own instructions told the AI to "choose another picture question that suits a line diagram".
2. Coverage was one number. Fifteen drawings satisfied "14 picture questions".
3. `draw_picture` believed what the AI said a figure was, and nothing recorded which source figure a picture was for.
4. The review never compared a picture with its source, and `create_tests` never looked at pictures.

## What the server does now

Only for jobs started with 0.16.0 or later.

| Step | Tool | What the server checks itself |
| --- | --- | --- |
| Find the figures | `start_job`, `scan_source_figures` | Scans every page of the exam questions PDF or paper and shows numbered crops |
| Record each one | `record_source_figures` | Crops and measures it. A photograph recorded as a drawing waits for a person. No figure can be left out without a reason |
| Settle a doubt | `review_source_figure` | Needs a person's signature on the approval page |
| Make the picture | `draw_picture`, or `prepare_picture_request` / `import_picture_candidate` | A photograph, micrograph or specimen cannot be drawn, copied from the source, or imported as flat artwork |
| Save | `save_questions`, `save_question_trees`, `fix_question` | The picture belongs to the right figure, question and part, was approved, and is the approved file |
| Compare | `review_question_picture` | 17 checks after both pictures were shown. Holds only for that exact picture and question |
| Make the tests | `create_tests` | Refused while a figure is open |
| Report | `quality_report` | Every figure by category, from the records |

A refusal carries a code, for example:

```json
{"code":"IMAGE_TYPE_MISMATCH","sourceType":"ELECTRON_MICROGRAPH","requestedMethod":"DRAW_PICTURE","allowedMethods":["APPROVED_AUTHENTIC_IMAGE","REFERENCE_GUIDED_GENERATION"],"recoverable":true}
```

## For interns

- Paste the course, the topic and the PDFs as before. There is nothing new to type.
- A page opens when a picture or an uncertain figure needs a person. Compare, decide and sign with your RigorUp password.
  A photograph of a specimen or a micrograph needs someone who knows the subject. Writing yes in chat approves nothing.
- The AI also counts the picture questions of the PDF page by page. Without that count the job is not complete.
- At the end you get a quality report. **The job is finished only when it says "Quality status: COMPLETED".** Anything
  else lists what is open.
- If a photograph cannot be made, tell your reviewer. They can supply a real licensed picture (with its credit and
  licence), or decide to go on without it. The report then says PARTIALLY_COMPLETED.

| Quality status | Meaning |
| --- | --- |
| IN_PROGRESS, VALIDATING, REPAIRING | The AI still has work to do |
| PENDING_IMAGE_GENERATION | A source picture has no picture yet |
| PENDING_IMAGE_REVIEW | A figure's kind, a candidate or a comparison waits for review |
| PENDING_PROVIDER | A picture provider refused or did not confirm |
| PENDING_APPROVAL | An approved picture waits for upload |
| PENDING_ACADEMIC_REVIEW | Question reviews, or questions that may repeat one another, are open |
| BLOCKED | A person has to decide; the report says what |
| PARTIALLY_COMPLETED | Done, but a person left a figure out, or the job was started in an earlier release |
| COMPLETED | Everything the plugin can check holds |

## Picture generation by host and model

The plugin never picks a chat model and cannot start the host's image generator. The rules are in the server, so they are
the same for Claude, Codex, Gemini, Kimi, Qwen, Nemotron and FreeLLMAPI routes. What differs is what the host can do:

- **Host with an image generator:** prepare, claim, generate, import.
- **Host without one:** someone saves a picture on the computer and the AI imports it. Otherwise the figure stays open.
- **Model that cannot see pictures:** it cannot judge figures or comparisons. Record UNKNOWN and have a person decide.
- **Google:** optional, paid, approved each time. Never used by itself when another way fails.

After a rate limit, `retry_picture_request` says how long to wait and allows three tries for each provider.

## Limits

- The scan finds where figures are, not what they are. The AI names them; pixels only contradict it. A shaded drawing can
  look like a photograph (it then waits for a person), and an unusual photograph can still look like a drawing.
- A figure called not needed, a graph called a table, and a picture on a question's page called decoration wait for a
  person. Regions left out are listed in the report.
- Pages without a text layer (scans), pages that could not be read and pages after the 400th are not split into figures.
  They are settled by looking at them, and the report lists them as checked by eye only.
- If the PDF is replaced by another file of the same name, its figures and picture count are recorded again.
- An explanation outside the template is refused at save, and no test is made from a question that has one, older questions
  and drafts included. `fix_question` with `repair_layout` puts right a fault that is only layout.
- On Windows, give a PDF's path the same way each time: `C:\a.pdf` and `c:\a.pdf` are taken for two files. Not tested on Windows.
- Approvals count only when a person signs them on the approval page with a RigorUp password. The server cannot check that
  the person is the expert they say, and a program with full access to the computer could still attack the local key.
- The comparison is the reviewing model's judgement. No code can certify scientific correctness.

## Upgrade and rollback

- Jobs started in 0.14.0 and 0.15.0 continue under their own rules and are reported as not verified against their sources.
- Sign-in, jobs, reviews and candidates stay where they are (`~/.rigorup-mcp`, or `RIGORUP_STATE_DIR`).
- Copy that folder before updating. A job that 0.16.0 has saved cannot be opened by 0.15.0, which says so. To go back,
  finish such jobs in 0.16.0 first, or restore the copy together with the old version.

## Settings

`RIGORUP_MAX_REPAIR_ATTEMPTS` (1 to 10, normally 3): how often a question may be refused for the same fault before it waits
for the reviewer.
