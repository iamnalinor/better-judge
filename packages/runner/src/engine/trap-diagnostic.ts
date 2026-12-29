import { type Execution, MAX_OUTPUT } from "../protocol.ts";

// JavaScriptCore appends the minified JS call site to Wasm traps, and SpiderMonkey has words of its
// own. Keep the diagnostic independent of the embedding script and consistent with V8.
const reasons = new Map([
  ["Unreachable code should not be executed", "unreachable"],
  ["unreachable executed", "unreachable"],
  ["Out of bounds memory access", "memory access out of bounds"],
  ["index out of bounds", "memory access out of bounds"],
  ["Division by zero", "divide by zero"],
  ["integer divide by zero", "divide by zero"],
  ["integer overflow", "divide result unrepresentable"],
  ["indirect call to null", "null function or function signature mismatch"],
  ["indirect call signature mismatch", "null function or function signature mismatch"],
]);
function trapMessage(message: string): string {
  const [reason = message] = message.split(" (evaluating ", 1);
  return reasons.get(reason) ?? reason;
}

export function trapDiagnostic(
  error: unknown,
  result: Execution,
): Pick<Execution, "stackOverflow" | "trap"> {
  if (result.status !== "RT" || result.overflow !== undefined || result.stderr !== "") {
    return {};
  }
  // V8 and JavaScriptCore throw a `RangeError` here, SpiderMonkey an `InternalError`.
  if (error instanceof Error && /call stack|too much recursion/iu.test(error.message)) {
    return { stackOverflow: true };
  }
  if (!(error instanceof Error)) {
    return {};
  }
  const message =
    error instanceof WebAssembly.RuntimeError
      ? `WebAssembly: ${trapMessage(error.message)}`
      : error.message;
  return { trap: message.slice(0, MAX_OUTPUT) };
}
