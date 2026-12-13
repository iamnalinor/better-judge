import type { JSX } from "react";

import { ErrorPanel } from "../../kit/feedback/error-panel.tsx";
import { LAYOUT_PAGE } from "../../kit/primitives/brand.tsx";
import { Button } from "../../kit/primitives/button.tsx";
import { describeUiError } from "./error-view.ts";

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
  const copy = describeUiError(error);
  const reason = copy.summary ?? copy.diagnostic;
  const summary =
    operation === undefined ? reason : [operation, reason ?? copy.description].join(". ");
  return (
    <Container
      className={`${LAYOUT_PAGE} ${Container === "main" ? "flex flex-1 items-center justify-center py-8" : "pt-8 pb-24"}`}
    >
      <ErrorPanel
        actions={
          <Button onClick={onRetry} variant="primary">
            Повторить
          </Button>
        }
        description={copy.description}
        title={copy.title}
        {...(summary !== undefined && { summary })}
      />
    </Container>
  );
};
