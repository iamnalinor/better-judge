/* global atob, clearTimeout, location, setTimeout -- Browser globals of the extension page. */
// The application page. The harness calls the functions of `globalThis.spike`.
// Firefox defines `browser`, and Chromium defines `chrome`.
const api = /** @type {TabSpikeApi} */ (
  /** @type {unknown} */ (globalThis.browser ?? globalThis.chrome)
);
const query = new URLSearchParams(location.search);
const judge = query.get("origin") ?? "";
const RULE_IDS = [1, 2];
const state = {
  tabId: Number(query.get("tab")),
  attachments: 1,
  /** @type {readonly SpikeField[]} */
  session: [],
  /** @type {unknown[]} */
  events: [],
};

/**
Sends one request through the tab, or past it with `isPastTab`. `isEager` skips the wait for the
relay's `ready` message.
@type {(request: SpikeRequest, options?: SpikeSendOptions)
  => Promise<SpikeOutcome>}
*/
const send = async (request, { timeoutMs = 5000, isEager = false, isPastTab = false } = {}) => {
  if (isPastTab) {
    return await globalThis.exchangeWithJudge(request, AbortSignal.timeout(timeoutMs));
  }
  /** @type {PromiseWithResolvers<SpikeOutcome>} */
  const { promise, resolve } = Promise.withResolvers();
  const port = api.tabs.connect(state.tabId, { name: "request" });
  let isSent = false;
  const pass = () => {
    isSent = true;
    port.postMessage(request);
  };
  const timer = setTimeout(() => {
    resolve({ type: "timeout", sent: isSent, message: "" });
  }, timeoutMs);
  port.onDisconnect.addListener(() => {
    resolve({ type: "disconnected", sent: isSent, message: api.runtime.lastError?.message ?? "" });
  });
  port.onMessage.addListener((message) => {
    const reply = /** @type {SpikeReply | { type: "ready" }} */ (message);
    if (reply.type !== "ready") {
      resolve(reply);
    } else if (!isEager) {
      pass();
    }
  });
  if (isEager) {
    pass();
  }
  const outcome = await promise;
  clearTimeout(timer);
  port.disconnect();
  return outcome;
};

/** @type {(base64: string) => string} */
const text = (base64) =>
  new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.codePointAt(0) ?? 0));

/** @type {(base64: string) => { ok: boolean, result?: { SID: string, EJSID: string } }} */
const readLogin = (base64) => {
  /** @type {unknown} */
  const body = JSON.parse(text(base64));
  return /** @type {ReturnType<typeof readLogin>} */ (body);
};

/** Calls an eJudge action with the session of this page. */
/** @type {(action: string, ...rest: [fields?: readonly SpikeField[], options?: SpikeSendOptions & Partial<SpikeRequest>]) => Promise<SpikeOutcome>} */
const call = async (action, ...[fields = [], options = {}]) =>
  await send(
    {
      url: `${judge}/cgi-bin/new-client`,
      fields: [["action", action], ["json", "1"], ...state.session, ...fields],
      ...options,
    },
    options,
  );

/** Keeps the session in memory, as Better Judge does, and returns only the success flag. */
/** @type {(login: string, password: string, contest: string) => Promise<unknown>} */
const signIn = async (login, password, contest) => {
  state.session = [];
  const outcome = await call("login-json", [
    ["login", login],
    ["password", password],
    ["contest_id", contest],
  ]);
  if (outcome.type !== "reply") {
    return outcome;
  }
  const { ok, result } = readLogin(outcome.base64);
  state.session = [
    ["SID", result?.SID ?? ""],
    ["EJSID", result?.EJSID ?? ""],
  ];
  return ok;
};

/** @type {(protocol: string, scope: object) => object[]} */
const createRules = (protocol, scope) => [
  {
    id: 1,
    action: {
      type: "modifyHeaders",
      requestHeaders: [{ header: "connection", operation: "set", value: "close" }],
    },
    condition: { urlFilter: `|${judge}/`, resourceTypes: ["xmlhttprequest"], ...scope },
  },
  ...(protocol === "moz-extension:"
    ? [
        {
          id: 2,
          action: {
            type: "modifyHeaders",
            requestHeaders: [{ header: "expect", operation: "set", value: "100-continue" }],
          },
          condition: {
            urlFilter: `|${judge}/`,
            resourceTypes: ["xmlhttprequest"],
            requestMethods: ["post"],
            ...scope,
          },
        },
      ]
    : []),
];

/** Returns the error text of a rejected browser call, or `ok`. */
/** @type {(work: () => Promise<unknown>) => Promise<string>} */
const attempt = async (work) => {
  try {
    await work();
    return "ok";
  } catch (error) {
    return String(error);
  }
};

/** @type {{ outcome?: Promise<SpikeOutcome> }} */
const running = {};

/** @type {(name: string) => (...details: unknown[]) => void} */
const record =
  (name) =>
  (...details) => {
    state.events.push([name, ...details]);
  };
api.tabs.onRemoved.addListener(record("removed"));
api.tabs.onUpdated.addListener(record("updated"));
api.tabs.onReplaced?.addListener(record("replaced"));

const countRules = async () => {
  const rules = await api.declarativeNetRequest.getSessionRules();
  return rules.length;
};

/** The user clicked in the judge tab but continues here. */
const show = async () => {
  const { id } = await api.tabs.getCurrent();
  await api.tabs.update(id, { active: true });
};

api.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message.type !== "attach" || message.origin !== judge) {
    return;
  }
  state.tabId = message.tabId;
  state.attachments += 1;
  void show();
  reply(true);
});

// eslint-disable-next-line unicorn/no-global-object-property-assignment -- The harness reaches the page only through a global.
globalThis.spike = {
  send,
  call,
  signIn,
  /** Starts a call and lets the harness do something else before `finish`. */
  start: (/** @type {Parameters<typeof call>} */ ...args) => {
    running.outcome = call(...args);
  },
  finish: async () => await running.outcome,
  attachments: () => state.attachments,
  secrets: () => state.session.map(([, value]) => value),
  takeEvents: () => state.events.splice(0),
  tab: async () => {
    const tabs = await api.tabs.query({});
    const tab = tabs.find(({ id }) => id === state.tabId);
    return tab === undefined ? "missing" : { ...tab, title: undefined, favIconUrl: undefined };
  },
  inject: async (/** @type {number | undefined} */ tabId) =>
    await attempt(
      async () =>
        await api.scripting.executeScript({
          target: { tabId: tabId ?? state.tabId },
          files: ["exchange.js", "relay.js"],
        }),
    ),
  openTab: async (/** @type {string} */ url) => {
    const { id } = await api.tabs.create({ url });
    return id;
  },
  discard: async () => {
    const tab = await api.tabs.discard(state.tabId);
    return tab === undefined ? "no tab" : tab.id === state.tabId;
  },
  /** `tab` covers the requests of the judge tab, and `page` those of this page. */
  setRules: async (/** @type {"none" | "page" | "tab"} */ target) => {
    const scope =
      target === "tab" ? { tabIds: [state.tabId] } : { initiatorDomains: [location.host] };
    await api.declarativeNetRequest.updateSessionRules({
      removeRuleIds: RULE_IDS,
      addRules: target === "none" ? [] : createRules(location.protocol, scope),
    });
    return await countRules();
  },
  registerBanner: async () =>
    await attempt(async () => {
      await api.scripting.registerContentScripts([
        { id: "banner", matches: ["http://judge.test/*"], js: ["banner.js"] },
      ]);
    }),
  boot: async () => await api.runtime.sendMessage({ type: "boot" }),
  rules: countRules,
  /** Whether this page may read the reply of another server than the one of the clicked tab. */
  fetchFrom: async (/** @type {string} */ origin) =>
    await globalThis.exchangeWithJudge(
      {
        url: `${origin}/cgi-bin/new-client`,
        fields: [
          ["action", "contest-info-json"],
          ["json", "1"],
          ["contest_id", "1"],
        ],
      },
      AbortSignal.timeout(5000),
    ),
};
