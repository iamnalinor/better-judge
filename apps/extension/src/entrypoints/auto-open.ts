import { browser } from "@wxt-dev/browser";
import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";

import type { ExtensionMessage } from "../domain/messages.ts";

import { appSearch } from "../domain/app-address.ts";
import { isFormStarted, keepReturn, readAutoOpenPage, rememberStay } from "../page/auto-open.ts";

const run = (): void => {
  keepReturn(location, history, sessionStorage);
  const [navigation] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  const address = readAutoOpenPage(
    document,
    { href: location.href, navigation: navigation?.type },
    sessionStorage,
  );
  if (address === undefined || isFormStarted(document, navigator.userActivation.hasBeenActive)) {
    return;
  }
  // «Back» can bring this very page back without running the script again.
  addEventListener("pageshow", ({ persisted }) => {
    if (persisted) {
      rememberStay(sessionStorage);
    }
  });
  void browser.runtime.sendMessage({
    type: "auto-open",
    search: appSearch(address),
  } satisfies ExtensionMessage);
};

/** Registered only for the sites that open by themselves, and only for pages loaded from now on. */
// eslint-disable-next-line import-x/no-default-export -- WXT reads the definition from the default export.
export default defineUnlistedScript(() => {
  // Chrome loads a page in advance while the user is still typing its address.
  if ("prerendering" in document && document.prerendering === true) {
    document.addEventListener("prerenderingchange", run, { once: true });
  } else {
    run();
  }
});
