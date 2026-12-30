import { UserFacingError } from "../errors.js";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
/**
 * A person's decision, signed on this computer after they signed in on the approval page. What the AI says about an
 * approval never becomes one: a record counts only while its signature and everything it was given for still match.
 */
const keys = new Map();
/** The key store of a state folder. Set for every tool call; without one, no approval is valid and none can be given. */
export function bindApprovalKeys(stateDir, store) { if (stateDir && store) keys.set(stateDir, store); }
/** Stops when signed decisions cannot be checked for want of the key: reading on would drop them at the next save. */
export async function requireKey(stateDir) {
    if (await Promise.resolve(keys.get(stateDir)?.load()).catch(() => null)) return;
    throw new UserFacingError("This job has decisions a person signed, but this computer's signing key is not available, so they cannot be checked. Nothing was changed. Unlock the password store (macOS Keychain, Windows Credential Manager) and try again. If the key is gone for good, request_human_approval makes a new one: the old decisions stay on record but must be made again.");
}
export const canonical = (v) => Array.isArray(v) ? v.map(canonical)
    : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => [k, canonical(v[k])])) : v;
const bytes = (value) => JSON.stringify(canonical(value));
export const digestOf = (value) => createHash("sha256").update(bytes(value)).digest("hex");
const macOf = (key, payload) => createHmac("sha256", Buffer.from(key, "hex")).update(bytes(payload)).digest("hex");
export async function sign(stateDir, payload) {
    const key = await keys.get(stateDir)?.loadOrCreate();
    if (!key) throw new Error("no approval key");
    return { payload, mac: macOf(key, payload) };
}
/** The signed payload when it is genuine and of this kind, otherwise null. Throws when the store cannot be read: a passing fault must not void a signature. */
export async function verified(stateDir, signed, kind = null) {
    if (!signed?.payload || typeof signed.mac !== "string") return null;
    const key = await Promise.resolve(keys.get(stateDir)?.load()).catch(() => { throw new UserFacingError("This computer's password store could not be opened, so signed approvals cannot be checked. Unlock it (macOS Keychain, Windows Credential Manager) and try again. Nothing was changed."); });
    if (!key) return null;
    const a = Buffer.from(macOf(key, signed.payload)), b = Buffer.from(signed.mac);
    return a.length === b.length && timingSafeEqual(a, b) && (!kind || signed.payload.kind === kind) ? signed.payload : null;
}
