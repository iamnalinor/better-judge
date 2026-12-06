type LogEntry = (message: string, fields?: Readonly<Record<string, unknown>>) => void;
export type Logger = {
  readonly debug: LogEntry;
  readonly warn: LogEntry;
  readonly error: LogEntry;
};

const discard: LogEntry = () => undefined;
export const noopLogger: Logger = { debug: discard, warn: discard, error: discard };
