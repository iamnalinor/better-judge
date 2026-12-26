// Firefox defines `browser`, and Chromium defines `chrome`.
const api = /** @type {TabSpikeApi} */ (
  /** @type {unknown} */ (globalThis.browser ?? globalThis.chrome)
);
// A new value shows that the browser has restarted this script.
const boot = Math.random();

/** Hands the tab to an open application page for the same judge, which keeps its session. */
/** @type {(tabId: number, origin: string) => Promise<boolean>} */
const attach = async (tabId, origin) => {
  try {
    return (await api.runtime.sendMessage({ type: "attach", tabId, origin })) === true;
  } catch {
    // Nobody listens: no application page is open.
    return false;
  }
};

/** @type {(tab: Awaited<ReturnType<typeof api.tabs.getCurrent>>) => Promise<void>} */
const open = async ({ id, url = "" }) => {
  await api.scripting.executeScript({ target: { tabId: id }, files: ["exchange.js", "relay.js"] });
  const { origin } = new URL(url);
  if (await attach(id, origin)) {
    return;
  }
  const query = new URLSearchParams({ tab: String(id), origin });
  await api.tabs.create({ url: api.runtime.getURL(`app.html?${query}`) });
};

api.action.onClicked.addListener((tab) => {
  void open(tab);
});

api.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message.type === "boot") {
    reply(boot);
  }
});
