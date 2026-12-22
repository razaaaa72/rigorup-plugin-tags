import { mkdirSync, writeFileSync } from "node:fs";
import { skillMarkdown } from "../dist/guidance.js";
import { skillMarkdown as qaSkillMarkdown } from "../dist/qa/guidance.js";

writeFileSync(new URL("../../skills/rigorup-questions/SKILL.md", import.meta.url), skillMarkdown());
mkdirSync(new URL("../../skills/rigorup-qa/", import.meta.url), { recursive: true });
writeFileSync(new URL("../../skills/rigorup-qa/SKILL.md", import.meta.url), qaSkillMarkdown());
