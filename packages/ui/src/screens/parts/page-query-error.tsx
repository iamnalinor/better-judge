import type { JSX } from "react";

import { ErrorPanel } from "../../kit/feedback/error-panel.tsx";
import { LAYOUT_PAGE } from "../../kit/primitives/brand.tsx";
import { Button } from "../../kit/primitives/button.tsx";
import { describeUiError } from "./error-view.ts";

export const PageQueryError = ({
  error,
  onRetry,
}: {
  readonly error: unknown;
  readonly onRetry: () => void;
}): JSX.Element => {
  const copy = describeUiError(error);
  return (
    <main className={`${LAYOUT_PAGE} pt-8 pb-24`}>
      <ErrorPanel
        actions={
          <Button onClick={onRetry} variant="primary">
            Повторить
          </Button>
        }
        description={copy.description}
        title={copy.title}
        {...(copy.summary !== undefined && { summary: copy.summary })}
      />
    </main>
  );
};
