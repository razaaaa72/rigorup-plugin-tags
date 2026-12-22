/** Build the Copilot process environment from the existing Antigravity MCP config. */
export function copilotEnvironment(sharedConfig, pluginRoot, inheritedEnv = process.env) {
  const server = sharedConfig?.mcpServers?.questions;
  if (!server || !server.env || typeof server.env !== "object" || Array.isArray(server.env)) {
    throw new Error("questions MCP server configuration is missing its environment block");
  }

  const env = { ...inheritedEnv };
  for (const [name, value] of Object.entries(server.env)) {
    if (typeof value !== "string") {
      throw new Error(`questions MCP server environment value ${name} must be a string`);
    }
    const placeholder = /^\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(value);
    if (placeholder) {
      const inherited = inheritedEnv[placeholder[1]];
      env[name] = typeof inherited === "string" && inherited !== value ? inherited : "";
    } else if (value !== "") {
      env[name] = value.replaceAll("${PLUGIN_ROOT}", pluginRoot);
    }
  }

  // The existing update checker gives Antigravity-only install instructions.
  // Copilot manages plugin updates through its marketplace.
  delete env.RIGORUP_UPDATE_REPO;
  return env;
}
