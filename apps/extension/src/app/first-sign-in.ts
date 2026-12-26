import type { ContestApp } from "@better-judge/ui";

/** Calls once, when somebody has signed in on this page. The app restores no sessions of its own. */
export const onFirstSignIn = (
  app: Pick<ContestApp, "getActiveUser" | "subscribeSessions">,
  onSignIn: () => void,
): void => {
  const unsubscribe = app.subscribeSessions(() => {
    if (app.getActiveUser() === undefined) {
      return;
    }
    unsubscribe();
    onSignIn();
  });
};
