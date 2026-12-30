import type { UserManifest } from "wxt";

import { LOOPBACK_HOSTS } from "@better-judge/transport-ext";

export type TargetBrowser = "chrome" | "firefox";

export const EXTENSION_PAGES_POLICY = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'";

/** Both policies must authorize the inline bootstrap. Use the runner's exact hash in Chrome. */
const sandboxPolicy = (html: string): string => {
  const scriptHash = /'sha256-[A-Za-z0-9+/]{43}='/u.exec(html)?.[0];
  if (scriptHash === undefined) {
    throw new Error("Missing runner bootstrap hash");
  }
  return `sandbox allow-scripts; script-src ${scriptHash} 'wasm-unsafe-eval'; worker-src blob:; connect-src 'none'; object-src 'none'`;
};

/** Hosts of the local eJudge stands. `localhost` stays optional to test the permission request. */
export const E2E_HOSTS: readonly string[] = ["http://127.0.0.1/*"];

/** Test server with synthetic course pages, see `e2e/extension/course-site.ts`. */
export const E2E_COURSE_ORIGIN = "http://127.0.0.1:8090";

/** Plain HTTP is reserved for loopback judges. */
const JUDGE_PAGES = ["https://*/*", ...LOOPBACK_HOSTS.map((host) => `http://${host}/*`)];

const chromeOnly = (): UserManifest => ({
  // Public SPKI only. Keep the unpacked extension ID stable across installation paths.
  key: "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAiGFr7kDRHXgPbQbrxkebYeHlI0gzu4CKHae1+1hgvnLNpURfpWe9nUaIEt6M38FhcoWK8e+mKKPcmjeGipR5QHwZLzfaD4iwAX2BdK/9m448ix/G/+EnbC07MHzERZghemvwTaFHC6j1mtVHZVqH+0I9ADKaWAti7GJA0ztrhQMxhVti7zuudo4OzqeV76nObIIakdfBK1EIhbMswFJHU1k8cWJDdR/imjZJ6HOwyxUFb55uXzTMOV2N+NXPY0aNsTx5ST7oZKFn9tO7TqzCzXtDV8TYJfwZc05IQBvicR8Mc8ppF6dDxpK2+6D8BwvwJTLrYlPukk9gQqTPQb4PMQIDAQAB",
  web_accessible_resources: [
    // The address changes with every session, so other sites cannot guess it.
    { resources: ["app.html"], matches: JUDGE_PAGES, use_dynamic_url: true },
    // Chrome counts the frame that runs solutions as a part of the judge page too.
    { resources: ["bj/runner/sandbox.html"], matches: JUDGE_PAGES },
  ],
  minimum_chrome_version: "137",
  sandbox: { pages: ["bj/runner/sandbox.html"] },
});

const firefoxOnly = (): UserManifest => ({
  // Firefox gives the extension a random address in every profile.
  web_accessible_resources: [{ resources: ["app.html"], matches: JUDGE_PAGES }],
  browser_specific_settings: {
    gecko: {
      id: "better-judge@iamnalinor.github.io",
      // The first version that shows the data list below when the extension is installed.
      strict_min_version: "140.0",
      // Sent only to the judge the user signs in to: the login and password, then the solutions.
      // Personal communications are only the questions that the user asks the jury of the contest.
      data_collection_permissions: {
        required: ["authenticationInfo", "personalCommunications", "websiteContent"],
      },
    },
  },
});

export const createManifest = (
  browser: TargetBrowser,
  isE2e: boolean,
  sandboxHtml: string,
): UserManifest => ({
  name: isE2e ? "Better Judge (test)" : "Better Judge",
  default_locale: "ru",
  description: "__MSG_extensionDescription__",
  permissions: [
    "activeTab",
    "scripting",
    "storage",
    "declarativeNetRequestWithHostAccess",
    ...(browser === "chrome" ? ["declarativeContent" as const] : []),
  ],
  host_permissions: ["https://contest.solutions/*", ...(isE2e ? E2E_HOSTS : [])],
  // No access until the user allows one host: the address of an eJudge server is not known in advance.
  optional_host_permissions: JUDGE_PAGES.filter(
    (pattern) => !isE2e || !E2E_HOSTS.includes(pattern),
  ),
  content_security_policy: {
    extension_pages: EXTENSION_PAGES_POLICY,
    ...(browser === "chrome" && { sandbox: sandboxPolicy(sandboxHtml) }),
  },
  icons: { 16: "icon/16.png", 32: "icon/32.png", 48: "icon/48.png", 128: "icon/128.png" },
  action: {
    default_title: "Better Judge",
    default_icon: { 16: "icon/16.png", 32: "icon/32.png" },
  },
  options_ui: { page: "options.html", open_in_tab: true },
  ...(browser === "chrome" ? chromeOnly() : firefoxOnly()),
});
