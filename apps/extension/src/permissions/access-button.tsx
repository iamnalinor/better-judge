import { browser } from "@wxt-dev/browser";
import { type ReactNode, useState } from "react";

import type { InstanceRef } from "@better-judge/contract";

import { Button } from "@better-judge/ui";

import { hostPattern } from "../domain/judge-address.ts";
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
  readonly onDecision?: (decision: Promise<AccessDecision>) => Promise<void>;
}) => {
  const pattern = hostPattern(instance);
  const [hasFailed, setHasFailed] = useState(false);
  return (
    <>
      <Button
        onClick={async () => {
          const decision = requestHostAccess(browser, pattern);
          try {
            setHasFailed(false);
            await onDecision?.(decision);
            await decision;
          } catch {
            setHasFailed(true);
          }
        }}
        variant="primary"
        {...(className !== undefined && { className })}
      >
        {children}
      </Button>
      {hasFailed && (
        <p className="m-0 text-footnote text-bad" role="alert">
          Браузер не показал запрос. Разреши доступ в настройках расширения.
        </p>
      )}
    </>
  );
};
