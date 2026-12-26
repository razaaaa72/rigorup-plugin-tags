import { readFileSync } from "node:fs";
import { inspectToolExchanges } from "./tool-exchange.js";

if (process.argv.includes("--help")) {
  console.log("Read a non-streaming OpenAI-compatible {request,response} pair or array of pairs from stdin. Prints structural diagnostics only.");
} else {
  try {
    const input = readFileSync(0, "utf8");
    if (Buffer.byteLength(input) > 8 * 1024 * 1024) throw new Error("size");
    console.log(JSON.stringify(inspectToolExchanges(JSON.parse(input)), null, 2));
  } catch {
    console.error("Invalid input. Supply a JSON request/response pair or array of pairs (maximum 8 MiB).");
    process.exitCode = 1;
  }
}
