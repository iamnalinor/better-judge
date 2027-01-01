import {
  type LocalTestResult,
  redactStderrSecrets,
  type RunDiagnostic,
} from "@better-judge/contract";

import type { Messages } from "../i18n/messages.ts";

const runBytes = (m: Messages, value: number): string => {
  for (const [scale, unit] of [
    [1024 ** 3, m.gib],
    [1024 ** 2, m.mib],
    [1024, m.kib],
  ] as const) {
    if (value >= scale) {
      return `${m.number(value / scale, 2)} ${unit}`;
    }
  }
  return m.bytes(value);
};
const runnerMessage = (m: Messages, diagnostic: RunDiagnostic): string => {
  switch (diagnostic.kind) {
    case "stackOverflow": {
      return m.stackOverflow;
    }
    case "exit": {
      return m.exitCode(diagnostic.code);
    }
    case "runtime": {
      return m.runtimeError;
    }
    case "trap": {
      return diagnostic.message;
    }
    case "output": {
      return m.outputLimit(
        diagnostic.stream === "both" ? m.bothStreams : diagnostic.stream,
        runBytes(m, diagnostic.limit),
      );
    }
    case "memory": {
      const limit = runBytes(m, diagnostic.limit);
      if (diagnostic.requested === undefined) {
        return m.memoryLimit(limit);
      }
      const size = runBytes(m, diagnostic.requested);
      return diagnostic.requested > diagnostic.limit
        ? m.requestedMemory(size, limit)
        : m.allocationFailed(size, limit);
    }
  }
};

export const localDiagnostic = (test: LocalTestResult, m: Messages): string => {
  if (test.verdict === "TL") {
    return "";
  }
  const reason = test.diagnostic === undefined ? "" : runnerMessage(m, test.diagnostic);
  return [reason, test.stderr]
    .filter(Boolean)
    .map((part) => redactStderrSecrets(part, m.redacted))
    .join("\n\n");
};
