import type { JSX, ReactNode } from "react";

import { isRouteErrorResponse, Link, useRouteError } from "react-router";

import { redactDiagnosticSecrets } from "@better-judge/contract";
import {
  describeUiError,
  ERROR_PAGE_LAYOUT,
  ErrorPanel,
  errorPanelSummary,
  localizeDiagnostic,
  useMessages,
} from "@better-judge/ui";

const ErrorActions = (): JSX.Element => {
  const m = useMessages();
  return (
    <>
      <button
        className="prim press h-10 rounded-md border-0 bg-ink px-4 text-subhead font-semibold text-paper"
        onClick={() => {
          globalThis.location.reload();
        }}
        type="button"
      >
        {m.refresh}
      </button>
      <Link
        className="hov press flex h-10 items-center rounded-md border border-rule bg-card px-4 text-subhead font-semibold text-ink"
        to="/"
      >
        {m.toContests}
      </Link>
    </>
  );
};

const routeErrorStack = (error: unknown): string | undefined => {
  if (!(error instanceof Error) || error.stack === undefined) {
    return undefined;
  }
  const heading = error.message === "" ? error.name : `${error.name}: ${error.message}`;
  return error.stack.startsWith(heading)
    ? error.stack.slice(heading.length).replace(/^\r?\n/u, "")
    : error.stack;
};

export const RouteError = ({ header }: { readonly header: ReactNode }): JSX.Element => {
  const m = useMessages();
  const error = useRouteError();
  const copy = describeUiError(error, m);
  const summary = isRouteErrorResponse(error)
    ? localizeDiagnostic(
        redactDiagnosticSecrets(`HTTP ${error.status} ${error.statusText}`.trimEnd(), m.redacted),
        m,
      )
    : errorPanelSummary(copy);
  const detail = routeErrorStack(error);
  return (
    <div className="flex min-h-dvh flex-col">
      {header}
      <main className={ERROR_PAGE_LAYOUT}>
        <ErrorPanel
          actions={<ErrorActions />}
          summary={summary}
          title={copy.kind === "timeout" ? copy.title : m.pageError}
          {...(detail !== undefined &&
            detail !== "" && {
              detail: localizeDiagnostic(redactDiagnosticSecrets(detail, m.redacted), m),
            })}
        />
      </main>
    </div>
  );
};
