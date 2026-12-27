import { createContext, type ReactNode, use, useCallback, useState } from "react";

import { safeDiagnostic } from "@better-judge/transport-ext";
import { ErrorPanel } from "@better-judge/ui";

type Run = (operation: string, work: Promise<unknown>, isCurrent?: () => boolean) => Promise<void>;
const OperationsContext = createContext<Run | undefined>(undefined);

/** Keep the diagnostic on the trusted page, even if a permission change removes the clicked button. */
export const BrowserOperations = ({ children }: { readonly children: ReactNode }) => {
  const [failure, setFailure] = useState<{ operation: string; text: string }>();
  const run = useCallback<Run>(async (operation, work, isCurrent = () => true) => {
    try {
      await work;
      if (isCurrent()) {
        setFailure((previous) => (previous?.operation === operation ? undefined : previous));
      }
    } catch (error) {
      if (isCurrent()) {
        setFailure({ operation, text: `${operation}: ${safeDiagnostic(error)}` });
      }
    }
  }, []);
  return (
    <OperationsContext value={run}>
      {failure !== undefined && <ErrorPanel compact summary={failure.text} title="Better Judge" />}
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
