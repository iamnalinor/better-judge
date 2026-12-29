import type { ReactNode } from "react";

import { browser } from "@wxt-dev/browser";

import type { InstanceRef } from "@better-judge/contract";

import { Button } from "@better-judge/ui";

import { hostPattern, judgeHost } from "../domain/judge-address.ts";
import { useAppMessages } from "../messages.ts";
import { useBrowserOperation } from "./browser-operations.tsx";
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
  const m = useAppMessages();
  const pattern = hostPattern(instance);
  const run = useBrowserOperation();
  return (
    <Button
      onClick={async () => {
        const decision = requestHostAccess(browser, pattern);
        await run(m.connectFailed(judgeHost(instance)), onDecision(decision));
      }}
      variant="primary"
      {...(className !== undefined && { className })}
    >
      {children}
    </Button>
  );
};
