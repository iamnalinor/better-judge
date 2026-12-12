import { type JSX, useEffect, useState } from "react";

import { useContestApp, useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { ContestsSkeleton } from "../../kit/feedback/skeletons.tsx";
import { LAYOUT_PAGE } from "../../kit/primitives/brand.tsx";
import { contestHref } from "../../router/paths.ts";
import { formatInlineError } from "../parts/error-view.ts";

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
  const [failure, setFailure] = useState<null | string>(null);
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
          setFailure(formatInlineError(error));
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
  return (
    <main className={`${LAYOUT_PAGE} space-y-4 pt-10`}>
      <h1 className="text-headline font-bold">Не удалось открыть контест</h1>
      <p className="text-muted" role="alert">
        {failure}
      </p>
      <div className="flex flex-wrap gap-4">
        <button
          className="text-ink underline"
          onClick={() => {
            setFailure(null);
            setAttempt((value) => value + 1);
          }}
          type="button"
        >
          Повторить
        </button>
        <Link className="text-ink underline" to={list}>
          Все контесты
        </Link>
      </div>
    </main>
  );
};
