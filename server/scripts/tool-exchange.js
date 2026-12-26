// Inspect already captured OpenAI-compatible exchanges. Never emit messages, arguments or IDs.
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const list = (value) => Array.isArray(value) ? value : [];
const nameOf = (tool) => tool?.type === "function" && typeof tool.function?.name === "string" ? tool.function.name : null;

function inspectCall(call, names, issues) {
  if (call?.type !== "function" || !call.function || typeof call.function.name !== "string") {
    issues.add("invalid_tool_call");
    return;
  }
  if (!names.has(call.function.name)) issues.add("call_not_in_request_tools");
  if (typeof call.id !== "string" || !call.id) issues.add("missing_call_id");
  try {
    if (typeof call.function.arguments !== "string" || !isObject(JSON.parse(call.function.arguments)))
      issues.add("arguments_not_json_object");
  } catch { issues.add("arguments_not_json_object"); }
}

/** Accept non-streaming {request, response} pairs from a capture the operator already owns. */
export function inspectToolExchanges(input) {
  const exchanges = Array.isArray(input) ? input : [input];
  if (!exchanges.length || exchanges.some((entry) => !isObject(entry?.request) || !isObject(entry?.response)))
    throw new Error("Expected a request/response pair or an array of pairs.");
  let previousCalls = new Set();
  return exchanges.map(({ request, response }, index) => {
    const issues = new Set();
    const tools = list(request.tools);
    const names = new Set(tools.map(nameOf).filter(Boolean));
    if (request.tools !== undefined && !Array.isArray(request.tools)) issues.add("tools_not_array");
    if (names.size !== tools.length) issues.add("invalid_or_duplicate_tool_definition");
    if (request.tool_choice === "required" && !names.size) issues.add("required_without_tools");
    if (isObject(request.tool_choice) && !names.has(request.tool_choice.function?.name))
      issues.add("choice_not_in_request_tools");
    const choice = list(response.choices)[0];
    if (!isObject(choice?.message)) issues.add("missing_chat_completion_message");
    if (choice?.message?.tool_calls !== undefined && choice.message.tool_calls !== null && !Array.isArray(choice.message.tool_calls))
      issues.add("tool_calls_not_array");
    const calls = list(choice?.message?.tool_calls);
    for (const call of calls) inspectCall(call, names, issues);
    if (request.tool_choice === "required" && !calls.length) issues.add("required_call_missing");
    if (request.tool_choice === "none" && calls.length) issues.add("call_with_tools_disabled");
    if (isObject(request.tool_choice) && calls.some((c) => c?.function?.name !== request.tool_choice.function?.name))
      issues.add("call_does_not_match_choice");
    if (new Set(calls.map((c) => c?.id).filter(Boolean)).size !== calls.length && calls.length > 1)
      issues.add("duplicate_call_id");
    const priorCalls = new Set();
    const resultIds = new Set();
    let results = 0;
    for (const message of list(request.messages)) {
      if (message?.role === "assistant")
        for (const call of list(message.tool_calls)) if (typeof call?.id === "string") priorCalls.add(call.id);
      if (message?.role === "tool") {
        results++;
        resultIds.add(message.tool_call_id);
        if (typeof message.tool_call_id !== "string" || !priorCalls.has(message.tool_call_id))
          issues.add("unmatched_tool_result");
      }
    }
    if ([...previousCalls].some((id) => !resultIds.has(id))) issues.add("previous_call_result_missing");
    previousCalls = new Set(calls.map((c) => c?.id).filter((id) => typeof id === "string" && id));
    return { exchange: index + 1, tools: tools.length, tool_choice_present: request.tool_choice !== undefined,
      response_tool_calls: calls.length, request_tool_results: results, issues: [...issues] };
  });
}
