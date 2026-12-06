const tokens = (value: string) => value.trim().replaceAll(/\s+/gu, " ");
export function compareOutput(stdout: string, expected: string): "OK" | "WA";
export function compareOutput(stdout: string, expected?: string): "OK" | "unchecked" | "WA";
export function compareOutput(stdout: string, expected?: string): "OK" | "unchecked" | "WA" {
  if (expected === undefined) {
    return "unchecked";
  }
  return tokens(stdout) === tokens(expected) ? "OK" : "WA";
}
