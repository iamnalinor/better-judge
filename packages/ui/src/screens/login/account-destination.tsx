import { type JSX, useEffect, useState } from "react";

import { useContestApp, useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { ERROR_PAGE_LAYOUT, ErrorPanel } from "../../kit/feedback/error-panel.tsx";
import { ContestsSkeleton } from "../../kit/feedback/skeletons.tsx";
import { Button } from "../../kit/primitives/button.tsx";
import { contestHref } from "../../router/paths.ts";
import { describeUiError, type ErrorCopy, errorPanelSummary } from "../parts/error-view.ts";

export const AccountDestination = ({
  contestId,
  nextTarget,
  onSuccess,
}: {
  readonly contestId: string | undefined;
  readonly nextTarget: null | string;
  readonly onSuccess: ((contestId: string) => void) | undefined;
}): JSX.Element => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const Link = router.Link;
  const list = contestHref.list(router.basePath);
  const [failure, setFailure] = useState<ErrorCopy | null>(null);
  const [attempt, setAttempt] = useState(0);

  const hasContestTarget = nextTarget !== null && contestId !== undefined;
  useEffect(() => {
    let isCurrent = true;
    const finish = async () => {
      try {
        if (hasContestTarget) {
          await app.account?.enter({ instance: app.instance, contestId });
        }
        if (!isCurrent) {
          return;
        }
        if (onSuccess === undefined || !hasContestTarget) {
          void navigate(nextTarget ?? list, { replace: true });
        } else {
          onSuccess(contestId);
        }
      } catch (error) {
        if (isCurrent) {
          setFailure(describeUiError(error));
        }
      }
    };
    void finish();
    return () => {
      isCurrent = false;
    };
  }, [app, attempt, contestId, hasContestTarget, list, navigate, nextTarget, onSuccess]);

  if (failure === null) {
    return <ContestsSkeleton />;
  }
  const operation =
    contestId !== undefined && /^\d{1,15}$/u.test(contestId)
      ? `Не удалось открыть контест №${contestId}`
      : "Не удалось открыть контест";
  return (
    <main className={ERROR_PAGE_LAYOUT}>
      <ErrorPanel
        actions={
          <>
            <Button
              onClick={() => {
                setFailure(null);
                setAttempt((value) => value + 1);
              }}
              variant="primary"
            >
              Повторить
            </Button>
            <Link className="text-ink underline" to={list}>
              Все контесты
            </Link>
          </>
        }
        description={failure.description}
        summary={errorPanelSummary(failure, operation)}
        title={failure.kind === "timeout" ? failure.title : operation}
      />
    </main>
  );
};
