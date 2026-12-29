import type { ContestApp } from "@better-judge/ui";

/** Calls once when any authenticated user session becomes active on this page. */
export const onFirstAuthenticatedUser = (
  app: Pick<ContestApp, "getActiveUser" | "subscribeSessions">,
  onAuthenticated: () => void,
): void => {
  const unsubscribe = app.subscribeSessions(() => {
    if (app.getActiveUser() === undefined) {
      return;
    }
    unsubscribe();
    onAuthenticated();
  });
};
