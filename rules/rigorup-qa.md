---
trigger: model_decision
description: Audit or check questions in an existing RigorUp course
---

# RigorUp QA

When the user asks to audit or check an existing RigorUp course, use the `qa_course` prompt and `rigorup-qa` skill.
Complete the blind-answer pass for every question before revealing saved answers or explanations. Read an optional official mark-scheme PDF only after that pass, and use it as an answer source only for matching questions. Check the explanation saved in RigorUp during the full review.
The QA workflow is read-only in RigorUp. Use only its audit tools and write one local Excel sheet containing questions with supported errors. Never use question-creation, question-editing, test-editing or publishing tools during a QA audit.
Never ask for the RigorUp password in chat. `sign_in` opens a local sign-in page.
