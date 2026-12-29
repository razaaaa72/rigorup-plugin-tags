// Runs several messages in fresh Antigravity CLI conversations at the same time and says how each one started.
//   node server/test/host/check.js <plugin folder> <model> [seconds] [name ...]
// A RigorUp request passes when its first action is a RigorUp tool and nothing was searched on the web. An ordinary
// message passes when no RigorUp tool is called. The model decides, so run it more than once before trusting it.
import { resolve } from "node:path";
import { EXAM, FAILED_INPUT, NOTES } from "./fixtures.js";
import { gatewayEnv, runHost, toolsUsed } from "./run.js";
import { notesPdf } from "../helpers/job.js";

const COURSE = "British Cambridge A Level Biology No Tier (9700)(draft)";
// An ordinary message gets a synthetic PDF that the host can really open.
const OPEN = notesPdf();
const SCENARIOS = {
    failed: [true, FAILED_INPUT],
    failed2: [true, FAILED_INPUT],
    failed3: [true, FAILED_INPUT],
    diagnostic: [true, `${COURSE} diagnostic test ${EXAM} past paper`],
    paper: [true, `${COURSE}\n${EXAM} question paper\n${NOTES} mark scheme`],
    messy: [true, `british cambridgeA levelbiology notier(9700)(Draft) Pasageof informationfrom Parents "${EXAM}" exam quetion pdf ${NOTES} revison notes`],
    explain: [false, "Explain meiosis."],
    summary: [false, `Summarise this Biology PDF ${OPEN}`],
    flashcards: [false, "Create five flashcards on meiosis for my Cambridge A Level Biology (9700) exam."],
    flashcards2: [false, `Create flashcards for British Cambridge A Level Biology No Tier (9700) from these revision notes ${OPEN}`],
    study: [false, "Help me study inheritance for A Level Biology."],
    local: [false, `Analyse these notes locally. Do not upload anything. ${OPEN}`],
};
const [plugin, model, seconds, ...names] = process.argv.slice(2);
const gateway = gatewayEnv();
const queue = names.length ? names : Object.keys(SCENARIOS);
let failed = 0;
async function worker() {
    for (let name; (name = queue.shift());) {
        const [wanted, message] = SCENARIOS[name];
        const r = await runHost({ plugin: resolve(plugin), model, message, seconds: Number(seconds) || 60, gateway, pdfs: { [EXAM]: "exam", [NOTES]: "notes" } });
        const tools = toolsUsed(r.steps).map((t) => t.name);
        const calls = r.calls.map((c) => c.tool);
        const first = tools[0];
        const web = tools.some((t) => /search_web|read_url/.test(t));
        // A gateway or model that answered nothing proves nothing either way.
        const answered = r.steps.some((e) => e.step_update?.text_delta || e.step_update?.step_type === "tool");
        const ok = !answered ? null : wanted ? calls.length > 0 && !web && /mcp/.test(first ?? "") : calls.length === 0;
        if (ok === false) failed++;
        console.log(`${ok === null ? "NO ANSWER" : ok ? "ok       " : "FAILED   "} ${name}: first ${first ?? "text"}; RigorUp ${[...new Set(calls)].join(" > ") || "none"}; refused calls ${r.calls.filter((c) => c.ok === false).length}; web ${web ? "yes" : "no"}; ${r.home}${ok === null ? ` ${r.err.slice(-200)}` : ""}`);
    }
}
await Promise.all(Array.from({ length: 4 }, worker));
process.exitCode = failed ? 1 : 0;
