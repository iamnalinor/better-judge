import { browser } from "@wxt-dev/browser";
import { type ReactNode, useState } from "react";

import type { InstanceRef } from "@better-judge/contract";

import { safeDiagnostic } from "@better-judge/transport-ext";
import { Button, ErrorPanel } from "@better-judge/ui";

import { hostPattern, judgeHost } from "../domain/judge-address.ts";
import { type AccessDecision, requestHostAccess } from "./request-access.ts";

/** Asks the browser for access to the judge. `onDecision` receives the pending answer at once. */
export const AccessButton = ({
  children,
  className,
  instance,
  onDecision,
}: {
  readonly children: ReactNode;
  readonly className?: string;
  readonly instance: InstanceRef;
  readonly onDecision: (decision: Promise<AccessDecision>) => Promise<void>;
}) => {
  const pattern = hostPattern(instance);
  const [failure, setFailure] = useState<string>();
  return (
    <>
      <Button
        onClick={async () => {
          const decision = requestHostAccess(browser, pattern);
          try {
            setFailure(undefined);
            await onDecision(decision);
          } catch (error) {
            setFailure(safeDiagnostic(error));
          }
        }}
        variant="primary"
        {...(className !== undefined && { className })}
      >
        {children}
      </Button>
      {failure !== undefined && (
        <ErrorPanel
          compact
          summary={failure}
          title={`Не удалось подключиться к ${judgeHost(instance)}`}
        />
      )}
    </>
  );
};
