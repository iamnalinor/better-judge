import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, test } from "vitest";

import { createManifest, type TargetBrowser } from "../manifest.ts";
import {
  entrypointProblems,
  ENTRYPOINTS,
  localeProblems,
  manifestProblems,
} from "../scripts/check-manifest.ts";
import {
  PYODIDE_CDN_SNIPPET,
  remoteReferences,
  sandboxPolicyProblems,
} from "../scripts/check-no-remote.ts";
import { checkPackageZip } from "../scripts/check-zips.ts";
import {
  collectLicenses,
  libraryText,
  readLicense,
  reviewedPackage,
} from "../scripts/collect-licenses.ts";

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

test("unpacked Chrome builds keep the chosen extension ID", () => {
  const key = built("chrome").key ?? "";
  const digest = createHash("sha256").update(Buffer.from(key, "base64")).digest("hex");
  const id = digest
    .slice(0, 32)
    .replaceAll(/[0-9a-f]/gu, (digit) => String.fromCodePoint(97 + Number.parseInt(digit, 16)));
  expect(id).toBe("bjdgegoihpnfhbhbgjoanlgnkmjkmkch");
  expect(built("firefox").key).toBeUndefined();
});

describe.each(["chrome", "firefox"] as const)("%s manifest", (browser) => {
  test("matches the agreed one", () => {
    expect(manifestProblems(built(browser), browser)).toEqual([]);
  });

  test("checks the matches of each individual resource", () => {
    const manifest = built(browser);
    const resources = manifest.web_accessible_resources?.map((entry, index) =>
      index === 0 && typeof entry !== "string" ? { ...entry, matches: ["https://*/*"] } : entry,
    );
    expect(
      manifestProblems({ ...manifest, web_accessible_resources: resources }, browser).join(" "),
    ).toContain("web_accessible_resources.matches");
  });

  test("the test hosts do not pass as a release", () => {
    expect(manifestProblems(built(browser, true), browser).join("\n")).toContain(
      "http://127.0.0.1/*",
    );
  });

  test.each([
    ["action", { action: {} }],
    ["options_ui", { options_ui: { page: "missing.html", open_in_tab: true } }],
    ["options_ui", { options_ui: { page: "options.html", open_in_tab: false } }],
    ["background", { background: {} }],
    ["background", { background: { service_worker: "missing.js", scripts: ["missing.js"] } }],
    // eslint-disable-next-line sonarjs/no-clear-text-protocols -- The wide access that the check must reject.
    ["optional_host_permissions", { optional_host_permissions: ["https://*/*", "http://*/*"] }],
    ["permissions", { permissions: ["activeTab", "cookies"] }],
    ["extension_pages", { content_security_policy: { extension_pages: "script-src 'self'" } }],
    ["keys", { externally_connectable: { matches: ["https://*/*"] } }],
    ["host_permissions", { host_permissions: ["https://*/*"] }],
    ["default_locale", { default_locale: "en" }],
    ["description", { description: "Hardcoded description" }],
    [
      "web_accessible_resources",
      { web_accessible_resources: [{ resources: ["options.html"], matches: ["https://*/*"] }] },
    ],
  ])("a change of %s is reported", (field, change) => {
    const problems = manifestProblems({ ...built(browser), ...change }, browser);
    expect(problems.join("\n")).toContain(field);
  });
});

test("reports missing entrypoint files in an unpacked build", () => {
  expect(entrypointProblems(import.meta.dirname)).toEqual(
    expect.arrayContaining([
      "options.html is missing",
      "popup.html is missing",
      "background.js is missing",
      "page.js is missing",
    ]),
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

test.each([
  ["older Chrome 120", { minimum_chrome_version: "120" }],
  ["Chrome 130, the former floor", { minimum_chrome_version: "130" }],
  ["missing minimum_chrome_version", { minimum_chrome_version: undefined }],
])("Chrome rejects %s", (_label, change) => {
  const manifest = { ...built("chrome"), ...change };
  expect(manifestProblems(manifest, "chrome").join("\n")).toContain("minimum_chrome_version");
});

test.each([
  ["a different valid Firefox ID", { id: "other@example.com" }, "id"],
  ["a Firefox version below 140", { strict_min_version: "139.0" }, "strict_min_version"],
  [
    "data_collection_permissions set to none",
    { data_collection_permissions: { required: ["none"] } },
    "data_collection_permissions",
  ],
  [
    "an extra data collection category",
    {
      data_collection_permissions: { required: ["authenticationInfo", "websiteContent", "other"] },
    },
    "data_collection_permissions",
  ],
  [
    "a missing data_collection_permissions field",
    { data_collection_permissions: undefined },
    "data_collection_permissions",
  ],
  [
    "an unexpected key inside data_collection_permissions",
    {
      data_collection_permissions: {
        required: ["authenticationInfo", "websiteContent"],
        optional: ["none"],
      },
    },
    "data_collection_permissions",
  ],
])("Firefox rejects %s", (_label, geckoChange, expected) => {
  const manifest = built("firefox");
  const gecko = { ...manifest.browser_specific_settings?.gecko, ...geckoChange };
  const changed = { ...manifest, browser_specific_settings: { gecko } };
  expect(manifestProblems(changed, "firefox").join("\n")).toContain(expected);
});

test("extension public directory ships both store locales", () => {
  expect(localeProblems(path.join(import.meta.dirname, "../public"))).toEqual([]);
});

describe("remote code", () => {
  test.each([
    "http://127.0.0.1:8090/hse/",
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
    'fetch("http://127.0.0.1:8090/")',
    PYODIDE_CDN_SNIPPET,
  ])("finds %s", (text) => {
    expect(remoteReferences(text)).not.toEqual([]);
  });

  test("allows the single unmodified Pyodide CDN literal only when explicitly opted in", () => {
    expect(remoteReferences(PYODIDE_CDN_SNIPPET, { allowPyodideCdn: true })).toEqual([]);
    expect(
      remoteReferences(`${PYODIDE_CDN_SNIPPET};${PYODIDE_CDN_SNIPPET}`, { allowPyodideCdn: true }),
    ).not.toEqual([]);
    expect(
      remoteReferences(`${PYODIDE_CDN_SNIPPET};fetch("https://cdn.jsdelivr.net/other")`, {
        allowPyodideCdn: true,
      }),
    ).not.toEqual([]);
  });

  test("allows local code and links", () => {
    expect(
      remoteReferences(
        '<script src="/early.js"></script>import("./a.js");const ns="http://www.w3.org/2000/svg"',
      ),
    ).toEqual([]);
  });

  test("validates sandbox.html CSP network isolation", () => {
    const valid =
      "<!doctype html><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; connect-src 'none'\">";
    expect(sandboxPolicyProblems(valid)).toEqual([]);
    expect(sandboxPolicyProblems("<!doctype html><script></script>")).not.toEqual([]);
    expect(
      sandboxPolicyProblems(
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'">',
      ),
    ).not.toEqual([]);
  });
});

describe("store ZIP verification", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  const licenses = collectLicenses();
  const makeZip = (browser: TargetBrowser, overrides: Record<string, Buffer | null | string>) => {
    const root = mkdtempSync(path.join(tmpdir(), "bj-zip-test-"));
    dirs.push(root);
    const stage = path.join(root, "pkg");
    const zipPath = path.join(root, `better-judge-${browser}.zip`);
    const files: Record<string, Buffer | null | string> = {
      ...Object.fromEntries(ENTRYPOINTS.map((file) => [file, ""])),
      "manifest.json": JSON.stringify(built(browser)),
      "licenses.txt": licenses,
      "_locales/ru/messages.json": JSON.stringify({
        extensionDescription: { message: "Решай контесты eJudge в удобном интерфейсе" },
      }),
      "_locales/en/messages.json": JSON.stringify({
        extensionDescription: {
          message: "Solve problems in modern interface with in-browser compiler",
        },
      }),
      "bj/runner/sandbox.html":
        "<!doctype html><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'sha256-abc' 'wasm-unsafe-eval'; worker-src blob:; connect-src 'none'\">",
      "bj/runner/python.engine.js.0123456789abcdef.gz": gzipSync(
        Buffer.from(`function boot(){${PYODIDE_CDN_SNIPPET}}`),
      ),
      "app.js": 'console.log("ok");',
      ...overrides,
    };
    for (const [relative, content] of Object.entries(files)) {
      if (content === null) {
        continue;
      }
      const target = path.join(stage, relative);
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Synthetic test directory under tmpdir.
      mkdirSync(path.dirname(target), { recursive: true });
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Synthetic test directory under tmpdir.
      writeFileSync(target, content);
    }
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- System zip creates a synthetic test archive.
    execFileSync("zip", ["-q", "-r", zipPath, "."], { cwd: stage });
    return zipPath;
  };

  test.each(["chrome", "firefox"] as const)("accepts a valid %s store ZIP", (browser) => {
    const zipPath = makeZip(browser, {});
    expect(() => {
      checkPackageZip(zipPath, browser, { runWebExtLint: false });
    }).not.toThrow();
  });

  test.each([null, "", "Required Notice: only"])("rejects incomplete licenses (%s)", (content) => {
    const zipPath = makeZip("chrome", { "licenses.txt": content });
    expect(() => {
      checkPackageZip(zipPath, "chrome", { runWebExtLint: false });
    }).toThrow("licenses.txt");
  });

  test("includes the notice and font licenses", () => {
    expect(licenses).toContain("Required Notice: Copyright iamnalinor");
    expect(licenses).toContain("Reserved Font Names KaTeX_AMS");
    expect(licenses).toContain("SIL OPEN FONT LICENSE");
    expect(licenses).toContain("Codicons, Copyright (c) Microsoft Corporation");
    expect(licenses).toContain("Attribution 4.0 International");
  });

  test("ships the notices from the exact Python runtime sources", () => {
    expect(licenses).toContain("bzip2/libbzip2 version 1.0.6 of 6 September 2010");
    expect(licenses).toContain("Copyright (c) 2022-2023 HACL* Contributors");
    expect(licenses).toContain("https://github.com/pyodide/pyodide/tree/0.27.7");
    expect(licenses).toContain("Licenses and Acknowledgements for Incorporated Software");
    expect(licenses).not.toContain("|release|");
  });

  test.each(["LICENSE", "NOTICE", "ThirdPartyNotices.txt"])(
    "rejects incomplete terms in %s",
    (file) => {
      const dir = mkdtempSync(path.join(tmpdir(), "bj-licenses-"));
      dirs.push(dir);
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Synthetic test directory under tmpdir.
      writeFileSync(path.join(dir, file), file === "LICENSE" ? "  \n" : "fixture notices");
      expect(() => libraryText("fixture", dir)).toThrow(/license/iu);
    },
  );

  test("rejects an empty separately supplied license", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "bj-licenses-"));
    dirs.push(dir);
    const file = path.join(dir, "manual.txt");
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Synthetic test directory under tmpdir.
    writeFileSync(file, "  ");
    expect(() => readLicense(file)).toThrow("Empty license");
  });

  test.each(["browsercc", "pyodide", "wxt", "katex", "monaco-editor"])(
    "requires license review for a new %s release",
    (name) => {
      expect(() => reviewedPackage(name, "99.0.0")).toThrow("Review bundled licenses");
    },
  );

  test("fails on a missing dependency license and recognizes lowercase names", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "bj-licenses-"));
    dirs.push(dir);
    expect(() => libraryText("fixture", dir)).toThrow("fixture has no license");
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Synthetic test directory under tmpdir.
    writeFileSync(path.join(dir, "license.md"), "fixture terms");
    expect(libraryText("fixture", dir)).toBe("fixture terms");
  });

  test("rejects a ZIP missing a locale", () => {
    const zipPath = makeZip("chrome", { "_locales/en/messages.json": null });
    expect(() => {
      checkPackageZip(zipPath, "chrome", { runWebExtLint: false });
    }).toThrow("_locales/en/messages.json is missing");
  });

  test("rejects a ZIP missing an entrypoint", () => {
    const zipPath = makeZip("chrome", { "background.js": null });
    expect(() => {
      checkPackageZip(zipPath, "chrome", { runWebExtLint: false });
    }).toThrow("background.js is missing");
  });

  test("rejects a ZIP with the Pyodide CDN snippet in a non-runner file", () => {
    const zipPath = makeZip("firefox", { "app.js": PYODIDE_CDN_SNIPPET });
    expect(() => {
      checkPackageZip(zipPath, "firefox", { runWebExtLint: false });
    }).toThrow("Remote code");
  });

  test("rejects a ZIP whose sandbox.html omits connect-src 'none'", () => {
    const zipPath = makeZip("chrome", {
      "bj/runner/sandbox.html":
        '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'">',
    });
    expect(() => {
      checkPackageZip(zipPath, "chrome", { runWebExtLint: false });
    }).toThrow("connect-src 'none'");
  });

  test("rejects a ZIP containing a test host in manifest.json", () => {
    const zipPath = makeZip("firefox", { "manifest.json": JSON.stringify(built("firefox", true)) });
    expect(() => {
      checkPackageZip(zipPath, "firefox", { runWebExtLint: false });
    }).toThrow("http://127.0.0.1/*");
  });
});
