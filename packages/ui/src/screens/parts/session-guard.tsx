import { type JSX, type ReactNode, useEffect, useState } from "react";

import type { ContestRef } from "@better-judge/contract";

import {
  useAccountUser,
  useContestApp,
  useRouterAdapter,
  useSession,
} from "../../app/contest-app-provider.tsx";
import { contestHref } from "../../router/paths.ts";
import { JuryNotices } from "../questions/jury-notices.tsx";
import { PageQueryError } from "./page-query-error.tsx";
import { buildQueryHref, sanitizeNextPath } from "./route-params.ts";

const RedirectToLogin = ({ contestId }: { readonly contestId: string }): null => {
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const { pathname, search, hash } = router.useLocation();
  const { basePath } = router;
  useEffect(() => {
    const params = new URLSearchParams({ contestId });
    const next = sanitizeNextPath(`${pathname}${search}${hash}`, basePath);
    if (next !== null) {
      params.set("next", next);
    }
    void navigate(buildQueryHref(contestHref.login(basePath), params), { replace: true });
  }, [basePath, contestId, hash, navigate, pathname, search]);
  return null;
};

const OpenContest = ({
  contestRef,
  fallback,
}: {
  readonly contestRef: ContestRef;
  readonly fallback: ReactNode;
}): JSX.Element => {
  const { account } = useContestApp();
  const [failure, setFailure] = useState<null | { readonly error: unknown }>(null);
  const [isRetrying, setIsRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let isCurrent = true;
    const open = async (): Promise<void> => {
      try {
        await account?.enter(contestRef);
      } catch (error) {
        // AccountStore clears expired accounts. The guard then uses the usual login URL.
        if (isCurrent) {
          setFailure({ error });
        }
      } finally {
        if (isCurrent) {
          setIsRetrying(false);
        }
      }
    };
    void open();
    return () => {
      isCurrent = false;
    };
  }, [account, attempt, contestRef]);

  return failure === null ? (
    <>{fallback}</>
  ) : (
    <PageQueryError
      error={failure.error}
      isRetrying={isRetrying}
      onRetry={() => {
        setIsRetrying(true);
        setAttempt((value) => value + 1);
      }}
    />
  );
};

/** A valid account can open its contest without leaving the requested screen. */
export const ContestSessionGate = ({
  children,
  contestRef,
  fallback,
}: {
  readonly children: ReactNode;
  readonly contestRef: ContestRef;
  readonly fallback: ReactNode;
}): JSX.Element => {
  const session = useSession(contestRef);
  const user = useAccountUser();
  if (session !== undefined) {
    return (
      <>
        {children}
        <JuryNotices contestRef={contestRef} />
      </>
    );
  }
  if (user === undefined) {
    return (
      <>
        <RedirectToLogin contestId={contestRef.contestId} />
        {fallback}
      </>
    );
  }
  return (
    <OpenContest
      contestRef={contestRef}
      fallback={fallback}
      key={JSON.stringify([contestRef.instance, contestRef.contestId, user.id])}
    />
  );
};
