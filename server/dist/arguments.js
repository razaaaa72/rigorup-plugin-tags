import { z } from "zod";
/**
 * Hosts that list a tool by name only (Antigravity) leave the model to guess its argument names. The SDK's error says
 * what was missing but not what the right name is, so a wrong guess was followed by another: name them all.
 */
export function withArgumentHints(server) {
    const validate = server.validateToolInput.bind(server);
    server.validateToolInput = async (tool, args, name) => {
        try {
            return await validate(tool, args, name);
        }
        catch (error) {
            let hint = "";
            try { hint = argumentHint(tool.inputSchema, args, name); }
            catch { /* the SDK's own message is still right */ }
            if (hint) error.message = `${error.message}\n${hint}`;
            throw error;
        }
    };
    return server;
}
function argumentHint(schema, args, name) {
    const { properties = {}, required = [] } = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" });
    const names = Object.keys(properties);
    if (!names.length) return "";
    const say = (key) => {
        const values = properties[key].enum?.map((v) => JSON.stringify(v)).join(", ");
        const need = required.includes(key) ? "required" : "optional";
        return `${key} (${need}${values ? `: ${values}` : ""})`;
    };
    const unknown = Object.keys(args ?? {}).filter((key) => !names.includes(key));
    const order = [...names].sort((a, b) => required.includes(b) - required.includes(a));
    return `${name} takes: ${order.map(say).join(", ")}.${unknown.length ? ` Use these names, not ${unknown.join(", ")}.` : ""}`;
}
