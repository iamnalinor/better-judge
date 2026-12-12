import type { ContestRef, UserIdentity } from "@better-judge/contract";
import type { EjudgeSessionSnapshot } from "@better-judge/provider-ejudge";
import type { ContestApp } from "@better-judge/ui";

// Each eJudge login decodes a fresh identity object. A rejected or superseded login
// must never replace a saved pair, even if its best-effort logout fails.
export const acceptedSessions = (save: (snapshot: EjudgeSessionSnapshot) => void) => {
  const candidates = new WeakMap<UserIdentity, EjudgeSessionSnapshot>();
  const contests = new Map<string, ContestRef>();
  return {
    stage(snapshot: EjudgeSessionSnapshot) {
      candidates.set(snapshot.user, snapshot);
      contests.set(snapshot.ref.contestId, snapshot.ref);
    },
    observe(app: ContestApp) {
      return app.subscribeSessions(() => {
        for (const ref of contests.values()) {
          const user = app.getSessionUser(ref);
          const snapshot = user === undefined ? undefined : candidates.get(user);
          if (snapshot === undefined) {
            continue;
          }

          candidates.delete(snapshot.user);
          save(snapshot);
        }
      });
    },
  };
};
