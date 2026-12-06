import type { Logger } from "@better-judge/contract";
import { vi } from "vitest";

export type CapturingLogger = Logger & {
  /** Everything logged so far as JSON, so a test can search it for secrets. */
  readonly text: () => string;
};

export const createCapturingLogger = (): CapturingLogger => {
  const entries: string[] = [];
  const record =
    (level: string) =>
    (message: string, fields?: Readonly<Record<string, unknown>>): void => {
      entries.push(JSON.stringify({ fields, level, message }));
    };
  return {
    debug: vi.fn(record("debug")),
    error: vi.fn(record("error")),
    text: () => entries.join("\n"),
    warn: vi.fn(record("warn")),
  };
};
