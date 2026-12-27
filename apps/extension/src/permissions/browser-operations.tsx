import { createContext, type ReactNode, use, useCallback, useState } from "react";

import { ErrorPanel } from "@better-judge/ui";

import { safeDiagnostic } from "@better-judge/transport-ext";

type Run = (operation: string, work: Promise<unknown>) => Promise<void>;
const Operations = createContext<undefined | Run>(undefined);

/** Keep the diagnostic on the trusted page, even if a permission change removes the clicked button. */
export const BrowserOperations = ({ children }: { readonly children: ReactNode }) => {
  const [failure, setFailure] = useState<{ operation: string; text: string }>();
  const run = useCallback<Run>(async (operation, work) => {
    try {
      await work;
      setFailure((previous) => (previous?.operation === operation ? undefined : previous));
    } catch (error) {
      setFailure({ operation, text: `${operation}: ${safeDiagnostic(error)}` });
    }
  }, []);
  return (
    <Operations value={run}>
      {failure !== undefined && <ErrorPanel compact title="Better Judge" summary={failure.text} />}
      {children}
    </Operations>
  );
};

export const useBrowserOperation = (): Run => {
  const run = use(Operations);
  if (run === undefined) {
    throw new Error("Missing BrowserOperations");
  }
  return run;
};
