#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ApiClient } from "./api/client.js";
import { practiceApi } from "./api/practice.js";
import { fileLock } from "./auth/lock.js";
import { startLoginServer } from "./auth/loginServer.js";
import { startGeminiKeySetupServer } from "./auth/geminiKeyServer.js";
import { ApprovalKeyStore } from "./auth/approvalKeyStore.js";
import { startApprovalPage } from "./approval/page.js";
import { GeminiKeyStore } from "./auth/geminiKeyStore.js";
import { SessionManager } from "./auth/session.js";
import { KeyringStore } from "./auth/store.js";
import { openBrowser } from "./browser.js";
import { envLine, loadConfig } from "./config.js";
import { UserFacingError } from "./errors.js";
import { createServer, VERSION } from "./server.js";
import { UpdateChecker } from "./update.js";
function buildContext() {
    const config = loadConfig();
    const session = new SessionManager({ config, store: new KeyringStore(config), lock: fileLock(config.stateDir) });
    const geminiKeyStore = new GeminiKeyStore(config);
    return {
        config,
        session,
        geminiKeyStore,
        api: config.practice ? practiceApi(new ApiClient({ config, session }), config) : new ApiClient({ config, session }),
        approvalKeys: new ApprovalKeyStore(config),
        startApproval: (deps) => startApprovalPage({ config, session, ...deps }),
        startLogin: () => startLoginServer({ config, session }),
        startGeminiKeySetup: () => startGeminiKeySetupServer({ env: envLine(config), keyStore: geminiKeyStore }),
        openBrowser,
    };
}
let cached = null;
/** Built on first use, so a missing setting is reported by the tools instead of crashing the server. */
const getContext = () => (cached ??= buildContext());
const HELP = `rigorup-mcp ${VERSION}
Usage:
  rigorup-mcp           Run the MCP server (your AI tool starts this)
  rigorup-mcp login     Sign in through a page in your browser
  rigorup-mcp whoami    Show who is signed in
  rigorup-mcp logout    Sign out and remove the saved sign-in`;
async function main() {
    const command = process.argv[2];
    if (!command) {
        // Set only in the built plugin, so a development copy never checks.
        const updates = new UpdateChecker({ repo: process.env.RIGORUP_UPDATE_REPO, current: VERSION });
        const server = createServer(getContext, updates);
        await server.connect(new StdioServerTransport());
        void updates.start();
        return -1; // keep running
    }
    if (command === "--help" || command === "-h") {
        console.log(HELP);
        return 0;
    }
    if (command === "--version") {
        console.log(VERSION);
        return 0;
    }
    const ctx = getContext();
    console.log(envLine(ctx.config));
    if (command === "whoami") {
        const status = await ctx.session.status();
        console.log(status.signedIn ? `Signed in as ${status.profile.email ?? status.profile.phone ?? status.profile.userId} (${status.profile.role}).` : "Not signed in.");
        return 0;
    }
    if (command === "logout") {
        await ctx.session.signOut();
        console.log("Signed out.");
        return 0;
    }
    if (command === "login") {
        const login = await ctx.startLogin();
        console.log(`Opening the sign-in page. If it does not open, visit:\n${login.url}`);
        ctx.openBrowser(login.url);
        const outcome = await login.done;
        if (outcome.status === "signed_in") {
            console.log(`Signed in as ${outcome.profile.email ?? outcome.profile.phone ?? outcome.profile.userId} (${outcome.profile.role}).`);
            return 0;
        }
        console.error(outcome.status === "timeout" ? "The sign-in page timed out after 5 minutes." : "Sign-in was cancelled.");
        return 1;
    }
    console.error(HELP);
    return 2;
}
main().then((code) => {
    if (code >= 0)
        process.exit(code);
}, (error) => {
    console.error(error instanceof UserFacingError ? error.message : "rigorup-mcp failed to start.");
    process.exit(1);
});
//# sourceMappingURL=cli.js.map
