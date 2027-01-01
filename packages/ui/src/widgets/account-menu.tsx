import { type JSX, useState } from "react";

import type { UserIdentity } from "@better-judge/contract";

import { isAccountUser } from "../app/account-store.ts";
import {
  useAccountUser,
  useActiveUser,
  useContestApp,
  useRouterAdapter,
  useSessionUser,
} from "../app/contest-app-provider.tsx";
import { useMessages } from "../i18n/messages.ts";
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

const resolveLogoutTarget = (basePath: string, contestId: string | undefined): string => {
  return contestId === undefined
    ? contestHref.list(basePath)
    : buildQueryHref(contestHref.login(basePath), new URLSearchParams({ contestId }));
};

const hasNamedContest = (
  account: undefined | UserIdentity,
  contestant: undefined | UserIdentity,
): boolean =>
  account !== undefined &&
  contestant !== undefined &&
  isAccountUser(account, contestant) &&
  contestant.displayName !== contestant.login &&
  contestant.displayName.trim() !== "";

const useAccountLogout = (contestIdProp: string | undefined, onLoggedOut?: () => void) => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const { contestId, contestRef } = useContestRoute(contestIdProp);
  const contestUser = useSessionUser(contestRef ?? { instance: EMPTY_INSTANCE, contestId: "" });
  const fallbackUser = useActiveUser();
  const accountUser = useAccountUser();
  const scopedUser = contestRef === undefined ? fallbackUser : contestUser;
  const accountDisplay = hasNamedContest(accountUser, contestUser)
    ? contestUser
    : (fallbackUser ?? accountUser);
  const user = accountUser === undefined ? scopedUser : accountDisplay;
  const [isBusy, setIsBusy] = useState(false);

  const targetHref =
    accountUser === undefined
      ? resolveLogoutTarget(router.basePath, contestId)
      : contestHref.login(router.basePath);

  const handleLogout = async (): Promise<void> => {
    if (isBusy) {
      return;
    }
    setIsBusy(true);
    try {
      await (accountUser !== undefined || contestRef === undefined
        ? app.logoutAll()
        : app.logout(contestRef));
      // A new account can already be signed in while the old network logout is finishing.
      if (accountUser !== undefined && app.account?.getUser() !== undefined) {
        return;
      }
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
  const m = useMessages();
  const { handleLogout, isBusy, user } = useAccountLogout(contestIdProp, onLoggedOut);

  if (user === undefined) {
    return null;
  }

  const label = user.displayName.length > 0 ? user.displayName : user.login;

  return (
    <button
      aria-label={m.signOutAccount(label)}
      className={`hov bj-press hit-44 relative flex h-10 flex-none items-center justify-center gap-2 rounded-lg border border-rule bg-card text-footnote font-semibold text-ink hover:bg-wash disabled:opacity-50 ${contestIdProp === undefined ? "w-10 md:w-auto md:px-3" : "w-10 xl:w-auto xl:px-3"} ${className}`.trim()}
      disabled={isBusy}
      onClick={() => {
        void handleLogout();
      }}
      title={m.signOut}
      type="button"
    >
      <span
        className={`hidden whitespace-nowrap ${contestIdProp === undefined ? "md:inline" : "xl:inline"}`}
      >
        {label}
      </span>
      <LogOut className="flex-none" size={16} />
    </button>
  );
};
