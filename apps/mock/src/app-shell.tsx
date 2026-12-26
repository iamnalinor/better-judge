import { type ComponentType, useSyncExternalStore } from "react";
import { Navigate, Outlet, useLocation, useMatch, useParams } from "react-router";

import { AppFrame, ContestGate, HeaderBar, RouteError } from "@better-judge/app-shell";
import {
  CONTEST_ROUTE_PATTERNS,
  contestHref,
  type ErrorCopy,
  LAYOUT_PAGE,
  useActiveUser,
} from "@better-judge/ui";

import type { DevTweaksStore } from "./dev-tweaks.ts";

import { DevPanel } from "./dev-panel.tsx";
import { liveTarget } from "./live/target.ts";
import { AccountRestoration, useAccountRestore } from "./restore-account-error.tsx";

export const AppShellError = () => <RouteError header={<HeaderBar contestId={undefined} />} />;

type AppShellViewProps = {
  readonly isRestoring?: boolean;
  readonly retryRestore?: () => Promise<ErrorCopy | null>;
  readonly store: DevTweaksStore;
};

const MockOutlet = ({
  contestId,
  pathname,
}: {
  readonly contestId: string | undefined;
  readonly pathname: string;
}) => {
  const activeUser = useActiveUser();
  if (liveTarget === undefined && activeUser === undefined && pathname === contestHref.list()) {
    return <Navigate replace to={contestHref.login()} />;
  }
  return liveTarget === undefined || contestId === undefined ? (
    <Outlet />
  ) : (
    <ContestGate contestId={contestId}>
      <Outlet />
    </ContestGate>
  );
};

const AppShellView = ({ store, isRestoring = false, retryRestore }: AppShellViewProps) => {
  const { pathname } = useLocation();
  const { contestId } = useParams<{ contestId?: string }>();
  const isStandingsPage = useMatch(`/${CONTEST_ROUTE_PATTERNS.standings}`) !== null;
  const { features } = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const restore = useAccountRestore(retryRestore);
  const isPending = isRestoring || restore.isPending;

  return (
    <AppFrame
      after={liveTarget === undefined && <DevPanel store={store} />}
      contestId={isPending || restore.error !== null ? undefined : contestId}
    >
      {isStandingsPage && features.demoStandings && (
        <p className={`${LAYOUT_PAGE} pt-4 text-subhead text-muted`}>
          Демонстрационные результаты · вымышленные участники и места
        </p>
      )}
      <AccountRestoration
        contestId={contestId}
        isPending={isPending}
        pathname={pathname}
        restore={restore}
      >
        <MockOutlet contestId={contestId} pathname={pathname} />
      </AccountRestoration>
    </AppFrame>
  );
};

/** Builds the router layout component wired to the local dev-workbench store. */
export const createMockAppShell = (
  store: DevTweaksStore,
  isRestoring = false,
  retryRestore?: () => Promise<ErrorCopy | null>,
): ComponentType => {
  const MockAppShell = () => (
    <AppShellView
      isRestoring={isRestoring}
      store={store}
      {...(retryRestore !== undefined && { retryRestore })}
    />
  );
  return MockAppShell;
};
