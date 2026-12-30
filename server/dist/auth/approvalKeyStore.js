import { randomBytes } from "node:crypto";
import { AsyncEntry } from "@napi-rs/keyring";
/** The secret that signs people's decisions on this computer. It is in the operating system's credential store, never in a file. */
export class ApprovalKeyStore {
    entry;
    constructor(config, entry = new AsyncEntry("rigorup-mcp-approvals", config.account ?? `${config.env}@${config.apiHost}`)) { this.entry = entry; }
    /** null when there is none yet; throws when the store cannot be read, so a passing fault never replaces the key. */
    async load() {
        const key = await this.entry.getPassword();
        return typeof key === "string" && /^[0-9a-f]{64}$/.test(key) ? key : null;
    }
    async loadOrCreate() {
        const kept = await this.load();
        if (kept) return kept;
        await this.entry.setPassword(randomBytes(32).toString("hex"));
        return this.load(); // what is stored, also when another process was first
    }
}
