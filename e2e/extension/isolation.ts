/* eslint-disable unicorn/prefer-global-this -- In Marionette `globalThis` is the sandbox of the driver, not the window. */
/** Self-contained: both Playwright and Marionette run this in the sandbox's own window. */
export const sandboxAccess = async () => {
  type Extension = {
    readonly runtime?: { readonly id?: string; readonly sendMessage?: unknown };
    readonly storage?: unknown;
    readonly tabs?: unknown;
  };
  const page = window as Window & { readonly browser?: Extension; readonly chrome?: Extension };
  // Chromium can expose a chrome object even on ordinary web pages.
  const hasExtensionAccess = [page.browser, page.chrome].some(
    (api) =>
      api?.runtime?.id !== undefined ||
      api?.runtime?.sendMessage !== undefined ||
      api?.storage !== undefined ||
      api?.tabs !== undefined,
  );
  /** Compares names: the driver runs this in another realm, where `instanceof` does not work. */
  // eslint-disable-next-line unicorn/consistent-function-scoping -- Only the source of this function reaches the browser.
  const expectError = (error: unknown, name: string): void => {
    if (typeof error !== "object" || error === null || !("name" in error) || error.name !== name) {
      throw error;
    }
  };
  let hasStorage = false;
  try {
    hasStorage = "length" in window.localStorage;
  } catch (error) {
    expectError(error, "SecurityError");
  }
  // An otherwise valid data URL exercises connect-src without contacting a server.
  let canFetch = false;
  try {
    await window.fetch("data:text/plain,better-judge-csp-probe");
    canFetch = true;
  } catch (error) {
    expectError(error, "TypeError");
  }
  return { origin: window.origin, hasExtensionAccess, hasStorage, canFetch };
};
/* eslint-enable unicorn/prefer-global-this -- The rest runs in Node. */

export const ISOLATED = {
  origin: "null",
  hasExtensionAccess: false,
  hasStorage: false,
  canFetch: false,
} as const;
