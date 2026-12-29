// Antigravity runs this before each model call, and before read_file and search_web (hooks.json). For a new RigorUp
// request it adds the routing message, so starting the work does not depend on the model choosing to open a rule or a
// skill, and it turns the host's own file reader and web search back to read_pdf. Flashcards, summaries and other work that
// names a course is marked as not for RigorUp. It reads only the event on stdin, sends
// nothing anywhere, and on any problem answers {} so that the chat goes on as usual.
import { isOtherWork, OTHER_WORK_MESSAGE, recogniseRequest, refusedTool, routingMessage } from "../dist/routing.js";

let input = "";
process.stdin.setEncoding("utf8");
for await (const chunk of process.stdin) input += chunk;
let output = {};
try {
    const event = JSON.parse(input);
    if (event.toolCall) {
        const request = recogniseRequest(event.lastUserInput);
        const reason = request && refusedTool(request, event.toolCall.name, event.toolCall.args, event.lastUserInput);
        if (reason) output = { decision: "deny", reason };
    }
    const subagent = event.rootConversationId && event.conversationId !== event.rootConversationId;
    if (!event.toolCall && event.invocationNum === 0 && !subagent) {
        const request = recogniseRequest(event.lastUserInput);
        const text = request ? routingMessage(request) : isOtherWork(event.lastUserInput) ? OTHER_WORK_MESSAGE : null;
        if (text) output = { injectSteps: [{ systemMessage: { systemMessage: text } }] };
    }
}
catch { /* not an event this hook knows */ }
process.stdout.write(JSON.stringify(output));
