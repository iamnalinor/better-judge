import type { ConnectionRule, ExtensionApi } from "./extension-api.ts";

// Ids below this are free for the application's own session rules.
const FIRST_RULE_ID = 1_000_000_000;
const RULE_ID_COUNT = 1_000_000_000;

/**
Extension pages share session rules but not memory. An id derived from the origin lets two pages
install their rules at the same time without replacing a rule for another server.
*/
const ruleId = (origin: string): number => {
  let hash = 0;
  for (const character of origin) {
    hash = (hash * 31 + (character.codePointAt(0) ?? 0)) % RULE_ID_COUNT;
  }
  return FIRST_RULE_ID + hash;
};

const connectionRule = (origin: string, extensionHost: string): ConnectionRule => ({
  id: ruleId(origin),
  priority: 1,
  action: {
    type: "modifyHeaders",
    requestHeaders: [{ header: "connection", operation: "set", value: "close" }],
  },
  condition: {
    // The slash ends the host and port, so `judge.example` does not match `judge.example.org`.
    urlFilter: `|${origin}/`,
    initiatorDomains: [extensionHost],
    resourceTypes: ["xmlhttprequest"],
  },
});

/**
Returns a function that resolves once every request from this extension to the origin asks the
server to close the connection. Browsers silently repeat a POST when a reused connection drops,
so no request, including a read, may leave a connection open for a later submission.

This is enough in Chromium but not in Firefox, which can repeat a POST on a new connection too.
See docs/adr/0001-extension-transport.md.
*/
export const createConnectionRules = (
  api: ExtensionApi,
  extensionHost: string,
): ((origin: string) => Promise<void>) => {
  const installations = new Map<string, Promise<void>>();

  const install = async (origin: string): Promise<void> => {
    const rule = connectionRule(origin, extensionHost);
    try {
      // Removing and adding the same id is one atomic update, so a repeated call changes nothing.
      await api.declarativeNetRequest.updateSessionRules({
        removeRuleIds: [rule.id],
        addRules: [rule],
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
