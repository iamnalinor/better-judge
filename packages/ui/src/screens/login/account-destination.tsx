import { type JSX, useEffect, useState } from "react";

import { useContestApp, useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { useMessages } from "../../i18n/messages.ts";
import { ERROR_PAGE_LAYOUT, ErrorPanel } from "../../kit/feedback/error-panel.tsx";
import { ContestsSkeleton } from "../../kit/feedback/skeletons.tsx";
import { buttonClassName, RetryButton } from "../../kit/primitives/button.tsx";
import { contestHref } from "../../router/paths.ts";
import { describeUiError, errorPanelSummary, withCopyableMessage } from "../parts/error-view.ts";

export const AccountDestination = ({
  contestId,
  nextTarget,
  onSuccess,
}: {
  readonly contestId: string | undefined;
  readonly nextTarget: null | string;
  readonly onSuccess: ((contestId: string) => void) | undefined;
}): JSX.Element => {
  const m = useMessages();
  const app = useContestApp();
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const Link = router.Link;
  const list = contestHref.list(router.basePath);
  const [failure, setFailure] = useState<null | { error: unknown }>(null);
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
          setFailure({ error });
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
  const copy = withCopyableMessage(describeUiError(failure.error, m));
  const operation =
    contestId !== undefined && /^\d{1,15}$/u.test(contestId)
      ? m.contestFailedId(contestId)
      : m.contestFailed;
  return (
    <main className={ERROR_PAGE_LAYOUT}>
      <ErrorPanel
        actions={
          <>
            {/* The way out comes first, the way forward is the main action on the right, as on the host site. */}
            <Link className={buttonClassName()} to={list}>
              {m.allContests}
            </Link>
            <RetryButton
              onClick={() => {
                setFailure(null);
                setAttempt((value) => value + 1);
              }}
              {...(copy.retryAt !== undefined && { retryAt: copy.retryAt })}
            />
          </>
        }
        description={copy.description}
        summary={errorPanelSummary(copy)}
        title={copy.kind === "timeout" ? copy.title : operation}
      />
    </main>
  );
};
