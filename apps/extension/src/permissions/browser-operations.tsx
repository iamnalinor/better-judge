import { createContext, type ReactNode, use, useCallback, useState } from "react";

import { safeDiagnostic } from "@better-judge/transport-ext";
import { ErrorPanel } from "@better-judge/ui";

type Run = (operation: string, work: Promise<unknown>, isCurrent?: () => boolean) => Promise<void>;
const OperationsContext = createContext<Run | undefined>(undefined);

/** Keep the diagnostic on the trusted page, even if a permission change removes the clicked button. */
export const BrowserOperations = ({ children }: { readonly children: ReactNode }) => {
  const [failures, setFailures] = useState<Readonly<Record<string, string>>>({});
  const run = useCallback<Run>(async (operation, work, isCurrent = () => true) => {
    try {
      await work;
      if (isCurrent()) {
        setFailures((previous) => {
          if (!Object.hasOwn(previous, operation)) {
            return previous;
          }
          const { [operation]: _cleared, ...rest } = previous;
          return rest;
        });
      }
    } catch (error) {
      if (isCurrent()) {
        setFailures((previous) => ({
          ...previous,
          [operation]: `${operation}: ${safeDiagnostic(error)}`,
        }));
      }
    }
  }, []);
  const summary = Object.values(failures).join("\n");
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
