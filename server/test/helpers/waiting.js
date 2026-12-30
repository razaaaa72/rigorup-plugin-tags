// A job with one photograph and a prepared candidate, for the approval tests. Not a test file itself.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { candidate, mcq, open, photo, recordAll, sourceWith, startJob, world } from "./figures.js";
/** A job with one photograph, and a candidate for question 1 prepared for a person. */
export async function waiting() {
    const w = world(), { call } = await open(w.ctx), source = sourceWith(["PHOTO"], 10);
    const { code } = await startJob(call, source, { count: 10, easy: 10, medium: 0, hard: 0, images: 1 });
    const { ids } = await recordAll(call, code, ["PHOTO"]);
    const q = mcq(1, { reference: source.ref(1) });
    q.content = `The picture is computer-generated. ${q.content}`;
    const c = (await candidate(call, source, code, 1, photo(900))).data, who = { candidate_id: c.candidate_id, sha256: c.sha256 };
    const prepare = (question = q, extra = {}) => call("review_picture_candidate", { ...who, question_key: question.key, assessed_features_preserved: true, labels_correct: true, scale_accurate: true, answer_consistent: true, originality_checked: true,
        question_text: question.content, expected_answer: question.answer_options[question.correct_answers[0]].text, notes: "Compared.", reviewed_question: question, ...extra });
    const upload = () => call("upload_picture_candidate", { ...who, confirmed_upload: true });
    const dir = w.ctx.config.stateDir, file = join(dir, "image-candidates", c.candidate_id, "record.json");
    return { ...w, call, code, source, ids, q, who, prepare, upload, dir, file, record: () => JSON.parse(readFileSync(file, "utf8")) };
}
