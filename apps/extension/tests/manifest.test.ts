import { describe, expect, test } from "vitest";

import { createManifest, type TargetBrowser } from "../manifest.ts";
import { entrypointProblems, manifestProblems } from "../scripts/check-manifest.ts";
import { remoteReferences } from "../scripts/check-no-remote.ts";

const bootstrap = `<meta content="script-src 'sha256-${"A".repeat(43)}='">`;

/** WXT adds these keys to the declared ones. */
const built = (browser: TargetBrowser, isE2e = false) => ({
  manifest_version: 3,
  version: "0.0.0",
  ...createManifest(browser, isE2e, bootstrap),
  background:
    browser === "chrome" ? { service_worker: "background.js" } : { scripts: ["background.js"] },
  action: { default_popup: "popup.html" },
});

describe.each(["chrome", "firefox"] as const)("%s manifest", (browser) => {
  test("matches the agreed one", () => {
    expect(manifestProblems(built(browser), browser)).toEqual([]);
  });

  test("the test hosts do not pass as a release", () => {
    expect(manifestProblems(built(browser, true), browser).join("\n")).toContain(
      "http://127.0.0.1/*",
    );
  });

  test.each([
    ["action", { action: {} }],
    ["background", { background: {} }],
    ["background", { background: { service_worker: "missing.js", scripts: ["missing.js"] } }],
    // eslint-disable-next-line sonarjs/no-clear-text-protocols -- The wide access that the check must reject.
    ["optional_host_permissions", { optional_host_permissions: ["https://*/*", "http://*/*"] }],
    ["permissions", { permissions: ["activeTab", "cookies"] }],
    ["extension_pages", { content_security_policy: { extension_pages: "script-src 'self'" } }],
    ["keys", { externally_connectable: { matches: ["https://*/*"] } }],
    ["host_permissions", { host_permissions: ["https://*/*"] }],
  ])("a change of %s is reported", (field, change) => {
    const problems = manifestProblems({ ...built(browser), ...change }, browser);
    expect(problems.join("\n")).toContain(field);
  });
});

test("reports missing entrypoint files in an unpacked build", () => {
  expect(entrypointProblems(import.meta.dirname)).toEqual(
    expect.arrayContaining(["popup.html is missing", "background.js is missing"]),
  );
});

test.each(["unsafe-eval", "unsafe-inline", "allow-same-origin"])(
  "rejects a broader sandbox policy with %s",
  (extra) => {
    const manifest = built("chrome");
    const policy = manifest.content_security_policy;
    if (typeof policy !== "object" || typeof policy.sandbox !== "string") {
      throw new TypeError("Missing sandbox policy");
    }
    expect(policy.sandbox).not.toContain("unsafe-inline");
    const changed = {
      ...manifest,
      content_security_policy: { ...policy, sandbox: `${policy.sandbox}; ${extra}` },
    };
    expect(manifestProblems(changed, "chrome")).toContain("Unexpected sandbox policy");
  },
);

test("rejects a runner without a bootstrap hash", () => {
  expect(() => createManifest("chrome", false, "<script></script>")).toThrow(
    "Missing runner bootstrap hash",
  );
});

test("only Chrome asks for declarativeContent", () => {
  expect(createManifest("chrome", false, bootstrap).permissions).toContain("declarativeContent");
  expect(createManifest("firefox", false, bootstrap).permissions).not.toContain(
    "declarativeContent",
  );
});

test("a change of the data that Firefox lists at install is reported", () => {
  const manifest = built("firefox");
  const gecko = {
    ...manifest.browser_specific_settings?.gecko,
    data_collection_permissions: { required: ["none"] },
  };
  const changed = { ...manifest, browser_specific_settings: { gecko } };
  expect(manifestProblems(changed, "firefox").join("\n")).toContain("data_collection_permissions");
});

describe("remote code", () => {
  test.each([
    '<script src="https://example.com/a.js">',
    '<script src = "https://example.com/a.js">',
    '<link href = "HTTPS://example.com/style.css">',
    "<iframe src = //example.com/page>",
    "<script src=//example.com/a.js>",
    'import("https://example.com/a.js")',
    'import x from"https://example.com/a.js"',
    'importScripts("https://example.com/a.js")',
    "new Worker(`https://example.com/a.js`)",
    "@import url(https://example.com/a.css)",
    "a{background:url(//example.com/a.png)}",
    'const base="https://cdn.jsdelivr.net/pyodide/"',
  ])("finds %s", (text) => {
    expect(remoteReferences(text)).not.toEqual([]);
  });

  test("allows local code and links", () => {
    expect(
      remoteReferences(
        '<script src="/early.js"></script>import("./a.js");const ns="http://www.w3.org/2000/svg"',
      ),
    ).toEqual([]);
  });
});
