import type { JSX } from "react";

import type { ProviderError } from "@better-judge/contract";

import { useMessages } from "../../../i18n/messages.ts";
import { ErrorPanel } from "../../../kit/feedback/error-panel.tsx";
import { RetryButton } from "../../../kit/primitives/button.tsx";
import { describeUiError, errorPanelSummary, withCopyableMessage } from "../error-view.ts";

export const RunSourceError = ({
  error,
  isRetrying = false,
  onRetry,
}: {
  readonly error: ProviderError;
  readonly isRetrying?: boolean;
  readonly onRetry: () => unknown;
}): JSX.Element => {
  const m = useMessages();
  const copy = withCopyableMessage(describeUiError(error, m));
  return (
    <ErrorPanel
      actions={
        <RetryButton
          isPending={isRetrying}
          onClick={onRetry}
          size="sm"
          {...(copy.retryAt !== undefined && { retryAt: copy.retryAt })}
        />
      }
      compact
      description={copy.description}
      summary={errorPanelSummary(copy)}
      title={m.sourceFailed}
    />
  );
};
