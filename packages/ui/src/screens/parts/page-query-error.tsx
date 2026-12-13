import type { JSX } from "react";

import { ERROR_PAGE_LAYOUT, ErrorPanel } from "../../kit/feedback/error-panel.tsx";
import { LAYOUT_PAGE } from "../../kit/primitives/brand.tsx";
import { Button } from "../../kit/primitives/button.tsx";
import { describePageError, errorPanelSummary } from "./error-view.ts";

export const PageQueryError = ({
  as: Container = "main",
  error,
  operation,
  onRetry,
}: {
  readonly as?: "div" | "main";
  readonly error: unknown;
  readonly operation?: string;
  readonly onRetry: () => void;
}): JSX.Element => {
  const copy = describePageError(error);
  return (
    <Container className={Container === "main" ? ERROR_PAGE_LAYOUT : `${LAYOUT_PAGE} pt-8 pb-24`}>
      <ErrorPanel
        actions={
          <Button onClick={onRetry} variant="primary">
            Повторить
          </Button>
        }
        compact={Container === "div"}
        description={copy.description}
        summary={errorPanelSummary(copy, operation)}
        title={copy.title}
      />
    </Container>
  );
};
