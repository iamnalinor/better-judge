import { type ReactNode, useState } from "react";
import { useLoaderData } from "react-router";

import {
  buildQueryHref,
  buttonClassName,
  contestHref,
  ContestsSkeleton,
  describeUiError,
  ERROR_PAGE_LAYOUT,
  type ErrorCopy,
  ErrorPanel,
  errorPanelSummary,
  RetryButton,
  RunPageSkeleton,
  RunsSkeleton,
  sanitizeNextPath,
  StandingsSkeleton,
  StatementSkeleton,
  useMessages,
  useRouterAdapter,
} from "@better-judge/ui";

import { useAppMessages } from "./messages.ts";

export const useAccountRestore = (restore?: () => Promise<Error | null>) => {
  const messages = useMessages();
  const initial = useLoaderData<Error | null | undefined>();
  const [error, setError] = useState(initial ?? null);
  const [isPending, setIsPending] = useState(false);
  return {
    error: error === null ? null : describeUiError(error, messages),
    isPending,
    dismiss: () => {
      setError(null);
    },
    retry: async () => {
      if (restore === undefined) {
        return;
      }

      setIsPending(true);
      try {
        setError(await restore());
      } finally {
        setIsPending(false);
      }
    },
  };
};

const RestoreAccountError = ({
  contestId,
  error,
  onRetry,
  onSignIn,
}: {
  readonly contestId: string | undefined;
  readonly error: ErrorCopy;
  readonly onRetry: () => Promise<void>;
  readonly onSignIn: () => void;
}) => {
  const m = useAppMessages();
  const router = useRouterAdapter();
  const { pathname, search, hash } = router.useLocation();
  const Link = router.Link;
  const params = new URLSearchParams();
  const next = sanitizeNextPath(`${pathname}${search}${hash}`, router.basePath);
  if (next !== null) {
    params.set("next", next);
  }
  if (contestId !== undefined) {
    params.set("contestId", contestId);
  }
  return (
    <main className={ERROR_PAGE_LAYOUT}>
      <ErrorPanel
        actions={
          <>
            <RetryButton
              onClick={() => {
                void onRetry();
              }}
              variant="secondary"
              {...(error.retryAt !== undefined && { retryAt: error.retryAt })}
            />
            <Link
              className={buttonClassName("primary")}
              onClick={onSignIn}
              to={buildQueryHref(contestHref.login(router.basePath), params)}
            >
              {m.signInAgain}
            </Link>
          </>
        }
        description={error.description}
        summary={errorPanelSummary(error)}
        title={error.kind === "timeout" ? error.title : m.restoreError}
      />
    </main>
  );
};

const restoreSkeleton = (pathname: string, contestId: string | undefined) => {
  if (contestId === undefined) {
    return <ContestsSkeleton />;
  }
  const segments = pathname.split("/", 5);
  const screen = segments[3];
  if (screen === "standings") {
    return <StandingsSkeleton />;
  }
  if (screen === "runs") {
    const runId = segments[4];
    return runId === undefined || runId === "" ? <RunsSkeleton /> : <RunPageSkeleton />;
  }
  return <StatementSkeleton />;
};

export const AccountRestoration = ({
  children,
  contestId,
  isPending,
  pathname,
  restore,
}: {
  readonly children: ReactNode;
  readonly contestId: string | undefined;
  readonly isPending: boolean;
  readonly pathname: string;
  readonly restore: ReturnType<typeof useAccountRestore>;
}) => {
  if (isPending) {
    return restoreSkeleton(pathname, contestId);
  }
  if (restore.error === null) {
    return <>{children}</>;
  }
  return (
    <RestoreAccountError
      contestId={contestId}
      error={restore.error}
      onRetry={restore.retry}
      onSignIn={restore.dismiss}
    />
  );
};
