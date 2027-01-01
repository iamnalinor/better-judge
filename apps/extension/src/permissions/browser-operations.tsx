import { createContext, type ReactNode, use, useCallback, useState } from "react";

import { safeDiagnostic } from "@better-judge/transport-ext";
import { ErrorPanel, localizeDiagnostic, useMessages } from "@better-judge/ui";

import { type AppMessages, useAppMessages } from "../messages.ts";

type OperationLabel = (m: AppMessages) => string;
type Operation = string | { readonly key: string; readonly label: OperationLabel };
type Run = (
  operation: Operation,
  work: Promise<unknown>,
  isCurrent?: () => boolean,
) => Promise<void>;
const OperationsContext = createContext<Run | undefined>(undefined);

/** Keep the diagnostic on the trusted page, even if a permission change removes the clicked button. */
export const BrowserOperations = ({ children }: { readonly children: ReactNode }) => {
  type Failure = {
    readonly diagnostic: string;
    readonly label?: OperationLabel;
  };
  const m = useAppMessages();
  const ui = useMessages();
  const [failures, setFailures] = useState<Readonly<Record<string, Failure>>>({});
  const run = useCallback<Run>(async (operation, work, isCurrent = () => true) => {
    const key = typeof operation === "string" ? operation : operation.key;
    const label = typeof operation === "string" ? undefined : operation.label;
    try {
      await work;
      if (isCurrent()) {
        setFailures((previous) => {
          if (!Object.hasOwn(previous, key)) {
            return previous;
          }
          const { [key]: _cleared, ...rest } = previous;
          return rest;
        });
      }
    } catch (error) {
      if (isCurrent()) {
        setFailures((previous) => ({
          ...previous,
          [key]: {
            diagnostic: safeDiagnostic(error),
            ...(label !== undefined && { label }),
          },
        }));
      }
    }
  }, []);
  const summary = Object.entries(failures)
    .map(
      ([operation, failure]) =>
        `${failure.label?.(m) ?? operation}: ${localizeDiagnostic(failure.diagnostic, ui)}`,
    )
    .join("\n");
  return (
    <OperationsContext value={run}>
      {summary !== "" && <ErrorPanel compact summary={summary} title="Better Judge" />}
      {children}
    </OperationsContext>
  );
};

export const useBrowserOperation = (): Run => {
  const run = use(OperationsContext);
  if (run === undefined) {
    throw new Error("Missing BrowserOperations");
  }
  return run;
};
