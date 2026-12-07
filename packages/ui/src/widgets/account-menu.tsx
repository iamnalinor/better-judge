import { type JSX, useState } from "react";

import {
  useActiveUser,
  useContestApp,
  useRouterAdapter,
  useSessionUser,
} from "../app/contest-app-provider.tsx";
import { useCatalogQuery } from "../app/use-catalog-query.ts";
import { LogOut } from "../kit/primitives/icons.tsx";
import { contestHref } from "../router/paths.ts";
import { buildQueryHref } from "../screens/parts/route-params.ts";
import { useContestRoute } from "../screens/parts/use-contest-route.ts";

export type AccountMenuProps = {
  readonly contestId?: string;
  readonly className?: string;
  readonly onLoggedOut?: () => void;
};

const EMPTY_INSTANCE = { origin: "", entryPath: "" } as const;

const resolveLogoutTarget = (
  basePath: string,
  hasCatalog: boolean,
  contestId: string | undefined,
): string => {
  const loginBase = contestHref.login(basePath);
  return hasCatalog || contestId === undefined
    ? loginBase
    : buildQueryHref(loginBase, new URLSearchParams({ contestId }));
};

const useAccountLogout = (contestIdProp: string | undefined, onLoggedOut?: () => void) => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const { contestId, contestRef } = useContestRoute(contestIdProp);
  const contestUser = useSessionUser(contestRef ?? { instance: EMPTY_INSTANCE, contestId: "" });
  const fallbackUser = useActiveUser();
  const user = contestRef === undefined ? fallbackUser : contestUser;
  const catalogQuery = useCatalogQuery();
  const [isBusy, setIsBusy] = useState(false);

  const hasCatalog = app.provider.catalog !== undefined && catalogQuery.data?.available === true;
  const targetHref = resolveLogoutTarget(router.basePath, hasCatalog, contestId);

  const handleLogout = async (): Promise<void> => {
    if (isBusy) {
      return;
    }
    setIsBusy(true);
    try {
      await (contestRef === undefined ? app.logoutAll() : app.logout(contestRef));
      if (onLoggedOut === undefined) {
        void navigate(targetHref);
      } else {
        onLoggedOut();
      }
    } finally {
      setIsBusy(false);
    }
  };

  return { handleLogout, isBusy, user };
};

/** Header account control showing the active user and performing logout + silent-access prevention. */
export const AccountMenu = ({
  className = "",
  contestId: contestIdProp,
  onLoggedOut,
}: AccountMenuProps): JSX.Element | null => {
  const { handleLogout, isBusy, user } = useAccountLogout(contestIdProp, onLoggedOut);

  if (user === undefined) {
    return null;
  }

  const label = user.displayName.length > 0 ? user.displayName : user.login;

  return (
    <button
      aria-label={`Выйти (${label})`}
      className={`bj-press hit-44 relative flex h-10 min-w-10 flex-none items-center justify-center gap-2 rounded-lg border border-rule bg-card px-2.5 text-footnote font-semibold whitespace-nowrap text-ink hover:bg-wash disabled:opacity-50 xl:px-3 ${className}`.trim()}
      disabled={isBusy}
      onClick={() => {
        void handleLogout();
      }}
      title="Выйти"
      type="button"
    >
      <span className="hidden whitespace-nowrap xl:inline">{label}</span>
      <LogOut className="flex-none" size={16} />
    </button>
  );
};
