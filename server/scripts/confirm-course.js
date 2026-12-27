import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { homedir } from "node:os";
import { resolve, join } from "node:path";
import { candidatesForConfirmation, confirmCandidate } from "../dist/questions/course-selection.js";

if (!stdin.isTTY || !stdout.isTTY) throw new Error("Run this command in your own terminal.");
const dir = resolve(process.argv[2] || process.env.RIGORUP_STATE_DIR || join(homedir(), ".rigorup-mcp"));
const records = await candidatesForConfirmation(dir);
const candidates = Object.values(records).flatMap(entry => Object.values(entry.candidates));
if (!candidates.length) throw new Error("No recorded course candidates.");
for (const c of candidates) console.log([c.title, c.board, c.qualification, c.tier, c.status, c.id].filter(Boolean).join(" | "));
const reader = createInterface({ input: stdin, output: stdout });
try {
    const id = (await reader.question("Enter the exact course ID you have verified, or press Enter to cancel: ")).trim().toLowerCase();
    if (id) {
        await confirmCandidate(dir, id);
        console.log("Course confirmation saved locally.");
    }
} finally { reader.close(); }
