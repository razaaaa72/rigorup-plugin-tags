---
trigger: always_on
description: A course name together with exam question, revision note, past paper or mark scheme PDFs is a RigorUp request. Start it with the RigorUp MCP tools at once. Not for flashcards, summaries, explanations or study help.
---

# RigorUp requests

First look at what the user asks for. If it is flashcards, a summary, an explanation, notes, help with studying, an answer to a question, local-only work, "do not upload" or another platform, this is not a RigorUp request, even with a course name, a syllabus code or a PDF in it. Do it as usual and call no RigorUp tool, not even whoami.

Otherwise, a message is a RigorUp request when it gives both of these:
- a course as RigorUp lists it: board, qualification, subject, a code such as (9700), a status such as (draft);
- the PDFs for the work: exam questions, revision notes, a past paper, a mark scheme or a textbook.

It is also one when it names a RigorUp job (jb-...) or asks for work in RigorUp. The user does not have to say RigorUp, or what to do: the course, the topic and the PDFs are the whole request. Missing spaces and spelling mistakes do not change that. The PDFs decide the work:

- Exam questions and revision notes: 50 new MCQs and four Focused tests, unless another number is given.
- A textbook (with or without a resource PDF): new MCQs for one sub-module, the one named in the message, else the one on page 1 of the resource PDF. Exam questions and revision notes never need a textbook.
- Past paper and mark scheme: open-ended questions and a Comprehensive test.
- An audit of existing questions: the rigorup-qa skill.

Start a RigorUp request at once, in this order:
1. whoami on the RigorUp MCP server that also has save_questions and create_tests (usually rigorup_questions; in Antigravity through call_mcp_tool). The rigorup-qa server is read-only and only for audits.
2. find_course {"name": the course exactly as written}, then get_course_tree {"course": its id, "topic": the topic as written}.
3. read_pdf {"path": the path character for character} for each PDF. The host's own file reader cannot open them.
4. workflow_guide {"workflow": "topic", "textbook", "paper", "diagnostic" or "qa"}, then start_job, or job_status {"job_code": ...} for an existing job. Read a tool's schema before its first call. Work to the end: save, review, create the draft tests. The rigorup-questions skill has the details.

Never replace the PDFs with a web search or your own knowledge. Do not answer a RigorUp request with a topic summary, flashcards, study help or a question about what is wanted. If a PDF cannot be read, name it and stop. If the RigorUp tools are missing, say that the RigorUp plugin is not connected and stop.

Ask only when a name matches several courses or an archived one, a needed PDF is missing or belongs to another course, a person must decide on the approval page (request_human_approval), or something is paid, published or deleted. Never ask for a password in chat: sign_in opens a local page.
