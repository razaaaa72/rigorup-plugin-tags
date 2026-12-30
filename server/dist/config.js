import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { UserFacingError } from "./errors.js";
export class ConfigError extends UserFacingError {
}
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
function parseUrl(name, value, problems) {
    let url;
    try {
        url = new URL(value);
    }
    catch {
        problems.push(`${name} is not a valid URL`);
        return null;
    }
    const local = LOCAL_HOSTS.has(url.hostname);
    if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
        problems.push(`${name} must use https (http is allowed only for localhost)`);
        return null;
    }
    return url;
}
/** Reads and checks the config. Throws one ConfigError that lists every problem. */
export function loadConfig(env = process.env) {
    const problems = [];
    const read = (name) => {
        const value = env[name]?.trim();
        if (!value)
            problems.push(`${name} is not set`);
        return value ?? "";
    };
    const apiRaw = read("RIGORUP_API_URL");
    const supabaseRaw = read("RIGORUP_SUPABASE_URL");
    const supabaseAnonKey = read("RIGORUP_SUPABASE_ANON_KEY");
    const envRaw = read("RIGORUP_ENV");
    const api = apiRaw ? parseUrl("RIGORUP_API_URL", apiRaw, problems) : null;
    const supabase = supabaseRaw ? parseUrl("RIGORUP_SUPABASE_URL", supabaseRaw, problems) : null;
    if (envRaw && envRaw !== "test" && envRaw !== "production") {
        problems.push('RIGORUP_ENV must be "test" or "production"');
    }
    // A second installation beside the usual one: its own sign-in, records and approval key, so neither touches the other's.
    const profile = env.RIGORUP_PROFILE?.trim().toLowerCase() || "";
    if (profile && !/^[a-z][a-z0-9-]{0,19}$/.test(profile))
        problems.push("RIGORUP_PROFILE must be a short word such as trial");
    const practiceRaw = env.RIGORUP_PRACTICE?.trim() || "0";
    if (!["0", "1"].includes(practiceRaw))
        problems.push('RIGORUP_PRACTICE must be "1" or "0"');
    if (practiceRaw === "1" && !profile)
        problems.push("RIGORUP_PRACTICE needs RIGORUP_PROFILE, so that practice records never mix with real ones");
    if (problems.length || !api || !supabase) {
        throw new ConfigError(`Rigorup MCP is not set up: ${problems.join("; ")}. Add these to the env block of the MCP config (see README).`);
    }
    const home = homedir(), usual = join(home, ".rigorup-mcp");
    const stateDir = resolve(env.RIGORUP_STATE_DIR?.trim() || (profile ? `${usual}-${profile}` : usual));
    if (profile && stateDir === usual)
        throw new ConfigError("Rigorup MCP is not set up: a profile must not use the usual installation's state folder.");
    return {
        apiUrl: api.origin + api.pathname.replace(/\/+$/, ""),
        apiHost: api.host,
        supabaseUrl: supabase.origin,
        supabaseAnonKey,
        env: envRaw,
        profile,
        practice: practiceRaw === "1",
        /** The name of this installation in the computer's password store. */
        account: `${envRaw}@${api.host}${profile ? `#${profile}` : ""}`,
        stateDir,
        geminiApiKey: env.GEMINI_API_KEY?.trim() || "",
        geminiImageModel: env.RIGORUP_GEMINI_IMAGE_MODEL?.trim() || "gemini-nano-banana-3",
    };
}
/** First line of every tool result, so the reviewer always sees which backend they work against. */
export function envLine(config) {
    return `Rigorup ${config.env} (${config.apiHost})${config.practice ? " PRACTICE RUN: questions, pictures and tests stay on this computer" : ""}`;
}
//# sourceMappingURL=config.js.map
