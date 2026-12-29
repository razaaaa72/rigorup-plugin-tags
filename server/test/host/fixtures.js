// What an intern really types, and what must happen. Used by the offline tests and by the real host runs.
// The repository is public, so the computer's user name is replaced. For the message exactly as it was typed, set
// RIGORUP_FIXTURE_USER in a local run. Nothing else in it is changed.
const DOWNLOADS = `/Users/${process.env.RIGORUP_FIXTURE_USER ?? "reviewer"}/Downloads`;
export const EXAM = `${DOWNLOADS}/16-1-passage-of-information-from-parents-to-offspring-7chvwfRG9M8QYSKK.pdf`;
export const NOTES = `${DOWNLOADS}/Passageof InformationfromParents to Offspring.pdf`;
/** The message that failed in Antigravity on 2026-12-29 with 0.15.0, spacing and spelling as typed. */
export const FAILED_INPUT = `British Cambridge A Level Biology No Tier (9700)(draft)

Passageof InformationfromParents to Offspring

${EXAM} : exam question pdf

'${NOTES}' : revision notes`;

export const COURSES = [
    { id: "aaaaaaaa-0000-4000-8000-000000000001", title: "British Cambridge A Level Biology No Tier (9700)", board: "cambridge", qualification: "a_level", tier: "no_tier", subject: "biology", status: "draft" },
    { id: "aaaaaaaa-0000-4000-8000-000000000002", title: "British Cambridge A Level Biology No Tier (9700)", board: "cambridge", qualification: "a_level", tier: "no_tier", subject: "biology", status: "published" },
    { id: "aaaaaaaa-0000-4000-8000-000000000003", title: "British Cambridge A Level Biology No Tier", board: "cambridge", qualification: "a_level", tier: "core", subject: "biology", status: "archived" },
];
const sub = (id, title, micros) => ({ id, title, micro_modules: micros.map((t, i) => ({ id: `${id}_mm${i + 1}`, title: t })) });
export const TREE = {
    course_id: COURSES[0].id, course_name: COURSES[0].title,
    modules: [
        { id: "m15", title: "15 Control and coordination", sub_modules: [sub("s151", "15.1 Control and coordination in mammals", ["Neurones", "Synapses"])] },
        { id: "m16", title: "16 Inheritance", sub_modules: [
            sub("s161", "16.1 Passage of information from parents to offspring", ["Haploid and diploid", "Meiosis", "Genetic variation"]),
            sub("s162", "16.2 The roles of genes in determining the phenotype", ["Monohybrid crosses", "Dihybrid crosses"]),
        ] },
        { id: "m17", title: "17 Selection and evolution", sub_modules: [sub("s171", "17.1 Variation", ["Types of variation"])] },
    ],
};
