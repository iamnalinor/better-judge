import type { UserManifest } from "wxt";

export type TargetBrowser = "chrome" | "firefox";

export const EXTENSION_PAGES_POLICY = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'";

/**
Policy of the page that runs participants' code. Chrome gives it an opaque origin without extension
APIs. Its own `<meta>` policy narrows this one: it allows the bootstrap by hash and no network.
*/
export const SANDBOX_POLICY =
  "sandbox allow-scripts; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; worker-src blob:; connect-src 'none'; object-src 'none'";

/** Hosts of the local eJudge stands. `localhost` stays optional to test the permission request. */
export const E2E_HOSTS: readonly string[] = ["http://127.0.0.1/*"];

/** Test server with synthetic course pages, see `e2e/extension/course-site.ts`. */
export const E2E_COURSE_ORIGIN = "http://127.0.0.1:8090";

const chromeOnly = (): UserManifest => ({
  minimum_chrome_version: "120",
  sandbox: { pages: ["bj/runner/sandbox.html"] },
});

const firefoxOnly = (): UserManifest => ({
  browser_specific_settings: {
    gecko: { id: "better-judge@iamnalinor.github.io", strict_min_version: "128.0" },
  },
});

export const createManifest = (browser: TargetBrowser, isE2e: boolean): UserManifest => ({
  name: isE2e ? "Better Judge (test)" : "Better Judge",
  description: "Решай контесты eJudge в удобном интерфейсе",
  permissions: [
    "activeTab",
    "scripting",
    "storage",
    "declarativeNetRequestWithHostAccess",
    ...(browser === "chrome" ? ["declarativeContent" as const] : []),
  ],
  host_permissions: ["https://contest.solutions/*", ...(isE2e ? E2E_HOSTS : [])],
  // eslint-disable-next-line sonarjs/no-clear-text-protocols -- Some judges have no HTTPS; the user allows each host.
  optional_host_permissions: ["https://*/*", "http://*/*"],
  content_security_policy: {
    extension_pages: EXTENSION_PAGES_POLICY,
    ...(browser === "chrome" && { sandbox: SANDBOX_POLICY }),
  },
  icons: { 16: "icon/16.png", 32: "icon/32.png", 48: "icon/48.png", 128: "icon/128.png" },
  action: {
    default_title: "Better Judge",
    default_icon: { 16: "icon/16.png", 32: "icon/32.png" },
  },
  options_ui: { page: "options.html", open_in_tab: true },
  ...(browser === "chrome" ? chromeOnly() : firefoxOnly()),
});
