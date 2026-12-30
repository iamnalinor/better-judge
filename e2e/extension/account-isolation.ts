/** Serialized into a trusted extension document in either browser. Only a verdict leaves the isolated world. */
export const isAccountIsolated = async (origin: string) => {
  type Extension = {
    readonly tabs: { query: (options: object) => Promise<{ id: number; url?: string }[]> };
    readonly scripting: { executeScript: (options: object) => Promise<{ result?: boolean }[]> };
    readonly storage: { local: { get: (key: null) => Promise<Record<string, unknown>> } };
    readonly runtime: { sendMessage: (message: unknown) => Promise<unknown> };
  };
  const globals = globalThis as unknown as { browser?: Extension; chrome: Extension };
  const api = globals.browser ?? globals.chrome;
  const tabs = await api.tabs.query({});
  const tab = tabs.find((item) => item.url?.startsWith(`${origin}/cgi-bin/new-client`) === true);
  const stored = await api.storage.local.get(null);
  if (tab === undefined || Object.keys(stored).every((key) => !key.startsWith("app:bj:account:"))) {
    return false;
  }
  const [probe] = await api.scripting.executeScript({
    target: { tabId: tab.id, frameIds: [0] },
    func: async () => {
      const world = globalThis as unknown as { browser?: Extension; chrome: Extension };
      const extension = world.browser ?? world.chrome;
      let answer: unknown;
      try {
        answer = await extension.runtime.sendMessage({ type: "account-read" });
      } catch {
        // Chrome may close a message port with no recipient.
      }
      if (!([undefined, null, false] as unknown[]).includes(answer)) {
        return false;
      }
      try {
        const all = await extension.storage.local.get(null);
        return Object.entries(all).every(
          ([key, value]) =>
            !key.startsWith("app:bj:account:") ||
            (typeof value === "object" &&
              value !== null &&
              "iv" in value &&
              "data" in value &&
              !JSON.stringify(value).includes("SID")),
        );
      } catch {
        // Chrome with TRUSTED_CONTEXTS blocks the whole area.
        return true;
      }
    },
  });
  return probe?.result === true;
};
