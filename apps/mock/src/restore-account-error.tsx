import { type ReactNode, useState } from "react";
import { useLoaderData } from "react-router";

import {
  contestHref,
  ContestsSkeleton,
  type ErrorCopy,
  ErrorPanel,
  LAYOUT_PAGE,
  RunPageSkeleton,
  RunsSkeleton,
  StandingsSkeleton,
  StatementSkeleton,
  useRouterAdapter,
} from "@better-judge/ui";

export const useAccountRestore = (restore?: () => Promise<ErrorCopy | null>) => {
  const initial = useLoaderData<ErrorCopy | null>();
  const [error, setError] = useState(initial ?? null);
  const [isPending, setIsPending] = useState(false);
  return {
    error,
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

const RESTORE_OPERATION = "Не удалось восстановить вход в eJudge";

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
  const router = useRouterAdapter();
  const { pathname } = router.useLocation();
  const Link = router.Link;
  const params = new URLSearchParams({ next: pathname });
  const diagnostic = error.summary ?? error.diagnostic ?? error.description;
  if (contestId !== undefined) {
    params.set("contestId", contestId);
  }
  return (
    <main className={`${LAYOUT_PAGE} flex flex-1 items-center justify-center py-8`}>
      <ErrorPanel
        actions={
          <>
            <button
              className="prim press h-10 rounded-md border-0 bg-ink px-4 text-subhead font-semibold text-paper"
              onClick={() => {
                void onRetry();
              }}
              type="button"
            >
              Повторить
            </button>
            <Link
              className="text-ink underline"
              onClick={onSignIn}
              to={`${contestHref.login(router.basePath)}?${params}`}
            >
              Войти заново
            </Link>
          </>
        }
        copyText={`${RESTORE_OPERATION}. ${diagnostic}`}
        description={error.userMessage ?? error.title}
        summary={diagnostic}
        title={RESTORE_OPERATION}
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
