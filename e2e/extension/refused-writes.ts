/** Runs in the real extension background. All other storage and eJudge operations stay live. */
export const refuseWrites = (kind: unknown, background: unknown = globalThis): void => {
  const kinds: readonly unknown[] = ["draft", "tests", null];
  if (!kinds.includes(kind)) {
    throw new Error(`Unknown refused write kind: ${JSON.stringify(kind)}`);
  }
  type Local = {
    set: (items: Record<string, unknown>) => Promise<void>;
    restoreForTest?: () => void;
  };

  type Api = { storage: { local: Local } };
  const host = background as { browser?: Api; chrome: Api };
  const { local } = (host.browser ?? host.chrome).storage;
  if (kind === null) {
    if (local.restoreForTest === undefined) {
      throw new Error("Missing storage failure control");
    }
    local.restoreForTest();
    return;
  }
  const original = local.set;
  local.restoreForTest = () => {
    local.set = original;
    Reflect.deleteProperty(local, "restoreForTest");
  };
  local.set = async (items) => {
    for (const key of Object.keys(items)) {
      if (key.startsWith("app:bj:draft:") && key.endsWith(":tests") === (kind === "tests")) {
        throw new Error("Controlled storage refusal");
      }
    }
    await original.call(local, items);
  };
};

/** Wait for the async acknowledgement before attempting a real top-level navigation. */
export const isGuarded = (page: Pick<Window, "dispatchEvent">) =>
  !page.dispatchEvent(new Event("beforeunload", { cancelable: true }));
