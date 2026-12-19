import { useState } from "react";

/**
A repeated read with nothing cached turns the query pending again and clears its error. This keeps
the last error until that read settles, so the screen keeps its error panel instead of a skeleton.
*/
export const useRetainedFailure = (
  query: {
    readonly isError: boolean;
    readonly isPending: boolean;
    readonly error: unknown;
    readonly fetchStatus: "fetching" | "idle" | "paused";
  },
  scope?: unknown,
): undefined | { readonly error: unknown } => {
  const [retained, setRetained] = useState<{ readonly error: unknown; readonly scope: unknown }>();
  if (query.isError) {
    if (
      retained === undefined ||
      retained.error !== query.error ||
      !Object.is(retained.scope, scope)
    ) {
      setRetained({ error: query.error, scope });
    }
    return { error: query.error };
  }
  // Another scope (query key) or an idle, disabled query drops the kept error.
  const isRetrying =
    retained !== undefined &&
    query.isPending &&
    query.fetchStatus !== "idle" &&
    Object.is(retained.scope, scope);
  if (!isRetrying) {
    if (retained !== undefined) {
      setRetained(undefined);
    }
    return undefined;
  }
  return { error: retained.error };
};
