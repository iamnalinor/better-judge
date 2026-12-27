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
  let hasStorage = false;
  try {
    hasStorage = window.localStorage.length >= 0;
  } catch (error) {
    if (
      typeof error !== "object" ||
      error === null ||
      !("name" in error) ||
      error.name !== "SecurityError"
    ) {
      throw error;
    }
  }
  // An otherwise valid data URL exercises connect-src without contacting a server.
  let canFetch = false;
  try {
    await window.fetch("data:text/plain,better-judge-csp-probe");
    canFetch = true;
  } catch (error) {
    if (
      typeof error !== "object" ||
      error === null ||
      !("name" in error) ||
      error.name !== "TypeError"
    ) {
      throw error;
    }
  }
  return { origin: window.origin, hasExtensionAccess, hasStorage, canFetch };
};

export const ISOLATED = {
  origin: "null",
  hasExtensionAccess: false,
  hasStorage: false,
  canFetch: false,
} as const;
