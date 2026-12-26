/* global location -- Browser global of the page. */
// Runs in the isolated world of the judge tab and serves the application page.
// Firefox defines `browser`, and Chromium defines `chrome`.
const api = /** @type {TabSpikeApi} */ (
  /** @type {unknown} */ (globalThis.browser ?? globalThis.chrome)
);

if (globalThis.hasSpikeRelay !== true) {
  // eslint-disable-next-line unicorn/no-global-object-property-assignment -- A second click injects this file again.
  globalThis.hasSpikeRelay = true;
  api.runtime.onConnect.addListener((port) => {
    const abort = new AbortController();
    port.onDisconnect.addListener(() => {
      abort.abort();
    });
    port.onMessage.addListener((message) => {
      const answer = async () => {
        const request = /** @type {SpikeRequest} */ (message);
        // The tab belongs to one judge. The application must not reach another one through it.
        port.postMessage(
          new URL(request.url).origin === location.origin
            ? await globalThis.exchangeWithJudge(request, abort.signal)
            : { type: "error", message: "Another origin" },
        );
      };
      void answer();
    });
    // A frozen tab cannot say this, so the application keeps the request to itself.
    port.postMessage({ type: "ready" });
  });
}
