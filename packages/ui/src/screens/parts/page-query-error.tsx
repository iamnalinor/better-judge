import type { JSX } from "react";

import { useMessages } from "../../i18n/messages.ts";
import { ERROR_PAGE_LAYOUT, ErrorPanel } from "../../kit/feedback/error-panel.tsx";
import { RetryButton } from "../../kit/primitives/button.tsx";
import { describePageError, errorPanelSummary } from "./error-view.ts";

export const PageQueryError = ({
  as: Container = "main",
  error,
  isRetrying = false,
  onRetry,
}: {
  readonly as?: "div" | "main";
  readonly error: unknown;
  readonly isRetrying?: boolean;
  /** A returned promise keeps the retry busy until it settles. */
  readonly onRetry: () => unknown;
}): JSX.Element => {
  const m = useMessages();
  const copy = describePageError(error, { m });
  return (
    <Container className={Container === "main" ? ERROR_PAGE_LAYOUT : "mb-6"}>
      <ErrorPanel
        actions={
          <RetryButton
            isPending={isRetrying}
            onClick={onRetry}
            {...(copy.retryAt !== undefined && { retryAt: copy.retryAt })}
          />
        }
        compact={Container === "div"}
        description={copy.description}
        summary={errorPanelSummary(copy)}
        title={copy.title}
      />
    </Container>
  );
};
