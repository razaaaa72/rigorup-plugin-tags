import { AsyncEntry } from "@napi-rs/keyring";

const SERVICE = "rigorup-mcp-google-image";
const VALID_KEY = /^[A-Za-z0-9._-]{20,512}$/;

/** Stores an optional Google API key in the operating system credential manager. */
export class GeminiKeyStore {
    entry;
    constructor(config, entry = new AsyncEntry(SERVICE, config.account ?? `${config.env}@${config.apiHost}`)) {
        this.entry = entry;
    }
    async load() {
        try {
            const key = await this.entry.getPassword();
            return typeof key === "string" && VALID_KEY.test(key) ? key : null;
        }
        catch {
            return null;
        }
    }
    async save(key) {
        const value = typeof key === "string" ? key.trim() : "";
        if (!VALID_KEY.test(value))
            throw new Error("The Google API key format is invalid.");
        await this.entry.setPassword(value);
    }
    async clear() {
        try {
            await this.entry.deleteCredential();
        }
        catch {
            // No saved key is already the desired state.
        }
    }
}
