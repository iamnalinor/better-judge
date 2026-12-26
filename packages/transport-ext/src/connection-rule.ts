import type { ConnectionRule, ExtensionApi } from "./extension-api.ts";

// Ids below this are free for the application's own session rules.
const FIRST_RULE_ID = 1_000_000_000;
const ORIGIN_COUNT = 500_000_000;
// The rules of one origin have consecutive ids.
const RULES_PER_ORIGIN = 2;

/**
Extension pages share session rules but not memory. An id derived from the origin lets two pages
install their rules at the same time without replacing a rule for another server.
*/
const ruleId = (origin: string): number => {
  let hash = 0;
  for (const character of origin) {
    hash = (hash * 31 + (character.codePointAt(0) ?? 0)) % ORIGIN_COUNT;
  }
  return FIRST_RULE_ID + hash * RULES_PER_ORIGIN;
};

const connectionRules = (origin: string, extensionUrl: URL): ConnectionRule[] => {
  const id = ruleId(origin);
  const rule = (
    offset: number,
    [header, value]: readonly [string, string],
    extra: Partial<ConnectionRule["condition"]> = {},
  ): ConnectionRule => ({
    id: id + offset,
    priority: 1,
    action: {
      type: "modifyHeaders",
      requestHeaders: [{ header, operation: "set", value }],
    },
    condition: {
      // The slash ends the host and port, so `judge.example` does not match `judge.example.org`.
      urlFilter: `|${origin}/`,
      // `host` rather than `origin`: runtimes disagree on the origin of a `moz-extension:` URL.
      initiatorDomains: [extensionUrl.host],
      resourceTypes: ["xmlhttprequest"],
      ...extra,
    },
  });
  return [
    rule(0, ["connection", "close"]),
    // Only for requests with a body: HTTP forbids this expectation without one.
    ...(extensionUrl.protocol === "moz-extension:"
      ? [rule(1, ["expect", "100-continue"], { requestMethods: ["post"] })]
      : []),
  ];
};

/**
Returns a function that resolves once the browser can no longer silently repeat a POST from this
extension to the origin when the server drops the connection without a response.

`Connection: close` is enough in Chromium, which repeats a POST only on a reused connection. No
request, including a read, may leave a connection open for a later submission.

Firefox can treat a new connection as reused, so there a POST also asks for `100 Continue`. Firefox
never repeats a request once the server has sent anything back. If the server ignores the header or
drops the connection before that reply, current Firefox can still send a POST up to 10 times.
*/
export const createConnectionRules = (
  api: ExtensionApi,
  extensionUrl: URL,
): ((origin: string) => Promise<void>) => {
  const installations = new Map<string, Promise<void>>();

  const install = async (origin: string): Promise<void> => {
    const rules = connectionRules(origin, extensionUrl);
    try {
      // Removing and adding the same ids is one atomic update, so a repeated call changes nothing.
      await api.declarativeNetRequest.updateSessionRules({
        removeRuleIds: rules.map(({ id }) => id),
        addRules: rules,
      });
    } catch (error) {
      installations.delete(origin);
      throw error;
    }
  };

  return async (origin) => {
    const installation = installations.get(origin) ?? install(origin);
    installations.set(origin, installation);
    await installation;
  };
};
