import { type JSX, useEffect, useState } from "react";

import type { ContestSummary } from "@better-judge/contract";

import {
  useAccountUser,
  useContestApp,
  useDocumentTitle,
  useRouterAdapter,
  useSession,
} from "../../app/contest-app-provider.tsx";
import { useCatalogQuery } from "../../app/use-catalog-query.ts";
import { useMessages } from "../../i18n/messages.ts";
import { ERROR_PAGE_LAYOUT, ErrorPanel } from "../../kit/feedback/error-panel.tsx";
import { ContestsSkeleton } from "../../kit/feedback/skeletons.tsx";
import { LAYOUT_PAGE } from "../../kit/primitives/brand.tsx";
import { contestHref } from "../../router/paths.ts";
import { PageQueryError } from "../parts/page-query-error.tsx";
import { buildQueryHref, readSearchParams } from "../parts/route-params.ts";
import { useNow } from "../parts/use-now.ts";
import { useRetainedFailure } from "../parts/use-retained-failure.ts";
import { displayDeadline, isCountingDown } from "./contest-timing.tsx";
import { ContestsTable } from "./contests-table.tsx";
import { type ContestPreview, useAccountPreviews } from "./use-account-previews.ts";

export type ContestsViewProps = {
  readonly defaultContestId?: string;
};

const useCatalogRedirect = ({
  contestId,
  isLinked,
  isCatalogUnavailable,
  requiresAccountLogin,
}: {
  readonly contestId: string | undefined;
  readonly isLinked: boolean;
  readonly isCatalogUnavailable: boolean;
  readonly requiresAccountLogin: boolean;
}) => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const hasSession =
    useSession(contestId === undefined ? undefined : { instance: app.instance, contestId }) !==
    undefined;
  const login = contestHref.login(router.basePath);
  let redirect = requiresAccountLogin ? login : undefined;
  if (contestId !== undefined && (isLinked || (!requiresAccountLogin && isCatalogUnavailable))) {
    const next = contestHref.runs(router.basePath, contestId);
    redirect = hasSession ? next : buildQueryHref(login, new URLSearchParams({ contestId, next }));
  }
  useEffect(() => {
    if (redirect !== undefined) {
      void navigate(redirect, { replace: true });
    }
  }, [navigate, redirect]);
  return redirect;
};

const useCatalogScreen = (defaultContestId?: string) => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const search = readSearchParams(router.useLocation().search);
  const linkedContestId = search.get("contestId") ?? search.get("contest_id");
  const accountUser = useAccountUser();
  const requiresAccountLogin = app.account !== undefined && accountUser === undefined;
  const catalogQuery = useCatalogQuery(!requiresAccountLogin && linkedContestId === null);
  const isCatalogUnavailable =
    app.account === undefined &&
    (app.provider.catalog === undefined || catalogQuery.data?.available === false);
  const contestId = [defaultContestId, linkedContestId, app.defaultContestId]
    .map((value) => value?.trim())
    .find((value) => value !== undefined && value.length > 0);
  const redirect = useCatalogRedirect({
    contestId,
    isLinked: linkedContestId !== null,
    isCatalogUnavailable,
    requiresAccountLogin,
  });
  const contests = catalogQuery.data?.available === true ? catalogQuery.data.contests : [];
  return { accountUser, catalogQuery, contests, isCatalogUnavailable, redirect };
};

const ContestsCatalogBody = ({
  contests,
  now,
  previews,
}: {
  readonly contests: readonly ContestSummary[];
  readonly now: number;
  readonly previews: ReadonlyMap<string, ContestPreview>;
}): JSX.Element => {
  const m = useMessages();
  const isEmpty = contests.length === 0;
  return (
    <main className={`${LAYOUT_PAGE} pt-10 pb-24 sm:pt-14`}>
      <h1
        className={`m-0 ${isEmpty ? "mb-2" : "mb-8"} text-headline font-bold tracking-[-0.01em] text-ink`}
      >
        {m.contests}
      </h1>
      {isEmpty ? (
        <p className="m-0 text-footnote text-muted">{m.noneYet}</p>
      ) : (
        <ContestsTable contests={contests} now={now} previews={previews} />
      )}
    </main>
  );
};

const hasActiveCountdown = (
  contests: readonly ContestSummary[],
  previews: ReadonlyMap<string, ContestPreview>,
  now: number,
): boolean =>
  contests.some((contest) => {
    const preview = previews.get(contest.ref.contestId)?.data;
    const deadline = preview === undefined ? undefined : displayDeadline(preview.deadlines, now);
    const endsAt = deadline?.at ?? preview?.status.endsAt ?? contest.endsAt;
    return isCountingDown(endsAt, now);
  });

const useCatalogNow = (
  contests: readonly ContestSummary[],
  previews: ReadonlyMap<string, ContestPreview>,
): number => {
  const [isTickingFast, setIsTickingFast] = useState(false);
  const now = useNow(contests.length > 0, isTickingFast ? 1000 : 60_000);
  const shouldTickFast = hasActiveCountdown(contests, previews, now);
  if (shouldTickFast !== isTickingFast) {
    setIsTickingFast(shouldTickFast);
  }
  return now;
};

/** Contest catalog screen with contextual entry when the provider has no catalog. */
export const ContestsView = ({ defaultContestId }: ContestsViewProps): JSX.Element | null => {
  const m = useMessages();
  const { accountUser, catalogQuery, contests, isCatalogUnavailable, redirect } =
    useCatalogScreen(defaultContestId);
  const previews = useAccountPreviews(redirect === undefined ? contests : [], accountUser);
  const now = useCatalogNow(contests, previews);
  const failure = useRetainedFailure(catalogQuery, accountUser?.id);

  useDocumentTitle(isCatalogUnavailable ? m.catalogUnavailable : m.contests);

  if (redirect !== undefined) {
    return null;
  }
  if (isCatalogUnavailable) {
    return (
      <main className={ERROR_PAGE_LAYOUT}>
        <ErrorPanel description={m.openByUrl} title={m.catalogUnavailable} />
      </main>
    );
  }
  if (failure !== undefined) {
    return (
      <PageQueryError
        error={failure.error}
        isRetrying={catalogQuery.isFetching}
        onRetry={async () => await catalogQuery.refetch()}
      />
    );
  }
  if (catalogQuery.isPending) {
    return <ContestsSkeleton />;
  }
  return <ContestsCatalogBody contests={contests} now={now} previews={previews} />;
};
