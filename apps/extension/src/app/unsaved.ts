/** Whatever would stop this page from closing has text that is not saved. */
export const isAllSaved = (): boolean =>
  globalThis.dispatchEvent(new Event("beforeunload", { cancelable: true }));
