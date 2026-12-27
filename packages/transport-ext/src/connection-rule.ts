import type { ConnectionRule, ExtensionApi, TransportApi } from "./extension-api.ts";

import { untilAborted } from "./until-aborted.ts";

// Ids below this are free for the application's own session rules.
const FIRST_RULE_ID = 1_000_000_000;
const ORIGIN_COUNT = 500_000_000;
// The rules of one origin have consecutive ids.
const RULES_PER_ORIGIN = 2;

const FNV_OFFSET = 0x81_1c_9d_c5;
const FNV_PRIME = 0x01_00_01_93;

/**
Extension pages share session rules but not memory. Deriving an id from the origin with 32-bit
FNV-1a plus a Murmur3 avalanche finalizer avoids systematic collisions of `hash * 31 + c` (such as
`an.example` and `c0.example`), so separate pages can install rules without colliding on ordinary
hostnames.

Remaining risk: mapping a 32-bit hash into 500,000,000 slots only makes a collision unlikely
(~2e-9 for a pair of distinct origins), not impossible. Two colliding origins would still replace
each other's session rules silently.
*/
const ruleId = (origin: string): number => {
  let hash = FNV_OFFSET;
  for (const character of origin) {
    hash = Math.imul(hash ^ (character.codePointAt(0) ?? 0), FNV_PRIME);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85_eb_ca_6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2_b2_ae_35);
  hash ^= hash >>> 16;
  return FIRST_RULE_ID + ((hash >>> 0) % ORIGIN_COUNT) * RULES_PER_ORIGIN;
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
      // `fetch` maps to `xmlhttprequest`. Extension pages must not open other anonymous connections
      // (e.g. `<img crossorigin="anonymous">` or preload) to the judge origin.
      resourceTypes: ["xmlhttprequest"],
      ...extra,
    },
  });
  return [
    rule(0, ["connection", "close"]),
    // DNR cannot inspect body presence, so this matches every POST. Client POSTs carry a body;
    // RFC 9110 §10.1.1 forbids `Expect: 100-continue` on a request without message content.
    ...(extensionUrl.protocol === "moz-extension:"
      ? [rule(1, ["expect", "100-continue"], { requestMethods: ["post"] })]
      : []),
  ];
};

/** One atomic update. Callers outside the background need only name the origin. */
export const installConnectionRules = async (
  api: ExtensionApi,
  extensionUrl: URL,
  origin: string,
): Promise<void> => {
  const rules = connectionRules(origin, extensionUrl);
  await api.declarativeNetRequest.updateSessionRules({
    removeRuleIds: rules.map(({ id }) => id),
    addRules: rules,
  });
};

const ignoreRejection = async (promise: Promise<void>): Promise<void> => {
  try {
    await promise;
  } catch {
    // Waiters receive the rejection directly; this prevents an unhandled rejection if all waiters leave.
  }
};

/**
Returns a function that installs session rules reducing the risk of silent browser POST repeats
over HTTP/1.1 when the server drops the connection without a response.

`Connection: close` is enough in Chromium over HTTP/1.1, which repeats a POST only on a reused
connection. No request, including a read, may leave a connection open for a later submission.

Firefox can treat a new connection as reused, so there a POST also asks for `100 Continue`. Firefox
never repeats a request once the server has sent anything back. If the server ignores the header or
drops the connection before that reply, current Firefox can still send a POST up to 10 times.

HTTP/2 and HTTP/3 are not verified: RFC 9113 §8.2.2 forbids the `Connection` header in HTTP/2, so
these rules cannot be assumed to prevent repeats over HTTP/2.
*/
export type ConnectionRules = {
  readonly isInstalled: (origin: string) => boolean;
  readonly ensure: (origin: string, signal: AbortSignal) => Promise<void>;
};

export const createConnectionRules = (api: TransportApi, extensionUrl: URL): ConnectionRules => {
  type Installation = {
    waiters: number;
    readonly promise: Promise<void>;
  };
  const installed = new Set<string>();
  const pending = new Map<string, Installation>();

  const start = (origin: string): Installation => {
    const run = async (): Promise<void> => {
      // Yield a microtask so `entry` is stored before any synchronous API throw can reject.
      await Promise.resolve();
      try {
        if ("installConnectionRules" in api) {
          await api.installConnectionRules(origin);
        } else {
          await installConnectionRules(api, extensionUrl, origin);
        }
        installed.add(origin);
      } finally {
        if (pending.get(origin) === entry) {
          pending.delete(origin);
        }
      }
    };
    const promise = run();
    const entry: Installation = { waiters: 0, promise };
    pending.set(origin, entry);
    void ignoreRejection(promise);
    return entry;
  };

  return {
    isInstalled: (origin) => installed.has(origin),
    ensure: async (origin, signal) => {
      if (installed.has(origin)) {
        return;
      }
      const entry = pending.get(origin) ?? start(origin);
      entry.waiters += 1;
      try {
        await untilAborted(entry.promise, signal);
      } finally {
        entry.waiters -= 1;
        if (entry.waiters === 0 && pending.get(origin) === entry) {
          pending.delete(origin);
        }
      }
    },
  };
};
