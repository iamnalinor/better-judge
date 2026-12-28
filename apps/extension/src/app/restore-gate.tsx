import { type ReactNode, useEffect, useState } from "react";
import { useLocation } from "react-router";

import {
  AccountRestoreError,
  ContestsSkeleton,
  parseContestPath,
  RunPageSkeleton,
  RunsSkeleton,
  StandingsSkeleton,
  StatementSkeleton,
} from "@better-judge/ui";

export type AccountRestore = {
  readonly shouldRestore: boolean;
  readonly clear: () => void;
  readonly restore: (signal: AbortSignal) => Promise<void>;
};

type RestorePhase =
  | { readonly kind: "failed"; readonly error: unknown }
  | { readonly kind: "pending" }
  | { readonly kind: "ready" };

const RESTORE_TIMEOUT_MS = 15_000;

const restoreSkeleton = (pathname: string, contestId: string | undefined) => {
  if (contestId === undefined) {
    return <ContestsSkeleton />;
  }
  const { kind } = parseContestPath(pathname);
  if (kind === "standings") {
    return <StandingsSkeleton />;
  }
  if (kind === "runs") {
    return <RunsSkeleton />;
  }
  return kind === "run" ? <RunPageSkeleton /> : <StatementSkeleton />;
};

const runRestore = async (
  restore: AccountRestore["restore"],
  controller: AbortController,
): Promise<RestorePhase> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(RESTORE_TIMEOUT_MS)]);
  try {
    await Promise.race([
      restore(signal),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new DOMException("Restore timed out", "TimeoutError"));
        }, RESTORE_TIMEOUT_MS);
      }),
    ]);
    return { kind: "ready" };
  } catch (error) {
    return { kind: "failed", error };
  } finally {
    clearTimeout(timer);
  }
};

export const useAccountRestoration = (accountRestore: AccountRestore) => {
  const [phase, setPhase] = useState<RestorePhase>(() =>
    accountRestore.shouldRestore ? { kind: "pending" } : { kind: "ready" },
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!accountRestore.shouldRestore) {
      return;
    }
    const controller = new AbortController();
    let isCurrent = true;
    const start = async (): Promise<void> => {
      const next = await runRestore(accountRestore.restore, controller);
      if (isCurrent) {
        setPhase(next);
      }
    };
    void start();
    return () => {
      isCurrent = false;
      controller.abort();
    };
  }, [accountRestore, attempt]);

  return {
    phase,
    retry: () => {
      setPhase({ kind: "pending" });
      setAttempt((value) => value + 1);
    },
    signInAgain: () => {
      accountRestore.clear();
      setPhase({ kind: "ready" });
    },
  };
};

export const RestoreGate = ({
  children,
  contestId,
  footnote,
  restoration,
}: {
  readonly children: ReactNode;
  readonly contestId: string | undefined;
  readonly footnote?: ReactNode;
  readonly restoration: ReturnType<typeof useAccountRestoration>;
}) => {
  const { pathname } = useLocation();
  if (restoration.phase.kind === "pending") {
    return restoreSkeleton(pathname, contestId);
  }
  if (restoration.phase.kind === "failed") {
    return (
      <AccountRestoreError
        error={restoration.phase.error}
        footnote={footnote}
        onRetry={restoration.retry}
        onSignInAgain={restoration.signInAgain}
      />
    );
  }
  return <>{children}</>;
};
