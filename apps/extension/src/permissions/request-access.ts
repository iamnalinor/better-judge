export type PermissionRequestApi = {
  readonly permissions: {
    readonly request: (permissions: { origins: string[] }) => Promise<boolean>;
  };
};

export type AccessDecision = "denied" | "granted";

/**
The only place that asks for host access. Browsers accept the request only inside a user gesture,
and any `await` before it loses the gesture. Call it as the first action of a click handler.
*/
export const requestHostAccess = async (
  api: PermissionRequestApi,
  pattern: readonly string[] | string,
): Promise<AccessDecision> => {
  const origins = typeof pattern === "string" ? [pattern] : [...pattern];
  return (await api.permissions.request({ origins })) ? "granted" : "denied";
};
