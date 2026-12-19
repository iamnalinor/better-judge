import type { JSX } from "react";

import { ERROR_PAGE_LAYOUT, ErrorPanel } from "../../kit/feedback/error-panel.tsx";
import { LAYOUT_PAGE } from "../../kit/primitives/brand.tsx";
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
  const copy = describePageError(error);
  return (
    <Container className={Container === "main" ? ERROR_PAGE_LAYOUT : `${LAYOUT_PAGE} pt-8 pb-24`}>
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
