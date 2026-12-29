import type { JSX, ReactNode } from "react";

import { useMessages } from "../i18n/messages.ts";
import { ERROR_PAGE_LAYOUT, ErrorPanel } from "../kit/feedback/error-panel.tsx";
import { Button, RetryButton } from "../kit/primitives/button.tsx";
import { describePageError, errorPanelSummary } from "../screens/parts/error-view.ts";

export type AccountRestoreErrorProps = {
  readonly error: unknown;
  /** A returned promise keeps the retry busy until it settles. */
  readonly onRetry: () => unknown;
  readonly onSignInAgain: () => void;
  readonly footnote?: ReactNode;
};

/** Full-screen recovery panel when restoring a saved account session fails on startup. */
export const AccountRestoreError = ({
  error,
  footnote,
  onRetry,
  onSignInAgain,
}: AccountRestoreErrorProps): JSX.Element => {
  const m = useMessages();
  const copy = describePageError(error, { m });
  const summary = errorPanelSummary(copy);
  return (
    <main className={ERROR_PAGE_LAYOUT}>
      <ErrorPanel
        actions={
          <div className="flex flex-wrap items-center justify-center gap-2">
            <RetryButton
              onClick={onRetry}
              variant="primary"
              {...(copy.retryAt !== undefined && { retryAt: copy.retryAt })}
            />
            <Button onClick={onSignInAgain} variant="ghost">
              {m.signInAgain}
            </Button>
          </div>
        }
        description={copy.description}
        summary={summary}
        title={copy.title}
        {...(copy.diagnostic !== undefined && { copyText: copy.diagnostic })}
      />
      {footnote}
    </main>
  );
};
