import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

import { collectLicenses } from "./collect-licenses.ts";

const RELEASE = path.join(import.meta.dirname, "../dist");

/**
Written out separately from `manifest.ts` on purpose: widening the access of the extension has to be
a visible change in two places.
*/
const PERMISSIONS = {
  chrome: [
    "activeTab",
    "declarativeContent",
    "declarativeNetRequestWithHostAccess",
    "scripting",
    "storage",
  ],
  firefox: ["activeTab", "declarativeNetRequestWithHostAccess", "scripting", "storage"],
} as const;
const HOSTS = ["https://contest.solutions/*"];
const OPTIONAL_HOSTS = [
  "http://localhost/*",
  "http://127.0.0.1/*",
  "http://[::1]/*",
  "https://*/*",
];
const COLLECTED_DATA = ["authenticationInfo", "personalCommunications", "websiteContent"];
const DEFAULT_LOCALE = "en";
const LOCALES = ["en", "ru"] as const;
const DESCRIPTION_KEY = "extensionDescription";
const DESCRIPTION = `__MSG_${DESCRIPTION_KEY}__`;
const MIN_CHROME_VERSION = "137";
const MIN_FIREFOX_VERSION = "140.0";
const FIREFOX_ID = "better-judge@iamnalinor.github.io";
const PAGE_POLICY = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'";
const COMMON_KEYS = [
  "action",
  "background",
  "content_security_policy",
  "default_locale",
  "description",
  "host_permissions",
  "icons",
  "manifest_version",
  "name",
  "optional_host_permissions",
  "options_ui",
  "permissions",
  "version",
  "web_accessible_resources",
];
const KEYS = {
  chrome: [...COMMON_KEYS, "key", "minimum_chrome_version", "sandbox"],
  firefox: [...COMMON_KEYS, "browser_specific_settings"],
} as const;

/** Everything that a page of a site may load. The dynamic address hides `app.html` from other sites. */
const WEB_ACCESSIBLE = {
  chrome: ["app.html (dynamic)", "bj/runner/sandbox.html"],
  firefox: ["app.html"],
} as const;

const names = z.array(z.string());
const gecko = z.looseObject({
  id: z.literal(FIREFOX_ID),
  strict_min_version: z.literal(MIN_FIREFOX_VERSION),
  data_collection_permissions: z.strictObject({ required: names }),
});
const webAccessible = z.strictObject({
  resources: names,
  matches: names,
  use_dynamic_url: z.boolean().optional(),
});
const schema = z.looseObject({
  manifest_version: z.literal(3),
  default_locale: z.literal(DEFAULT_LOCALE),
  description: z.literal(DESCRIPTION),
  action: z.object({ default_popup: z.literal("popup.html") }),
  options_ui: z.object({ page: z.literal("options.html"), open_in_tab: z.literal(true) }),
  background: z.object({ service_worker: z.string().optional(), scripts: names.optional() }),
  permissions: names,
  host_permissions: names,
  optional_host_permissions: names,
  content_security_policy: z.object({
    extension_pages: z.string(),
    sandbox: z.string().optional(),
  }),
  key: z.string().min(1).optional(),
  minimum_chrome_version: z.string().optional(),
  sandbox: z.object({ pages: names }).optional(),
  web_accessible_resources: z.array(webAccessible),
  browser_specific_settings: z.object({ gecko }).optional(),
});

const messagesSchema = z.object({
  [DESCRIPTION_KEY]: z.object({
    message: z.string().trim().min(1),
  }),
});

export type Browser = keyof typeof PERMISSIONS;

const listed = (values: readonly string[]): string =>
  values.toSorted((a, b) => a.localeCompare(b)).join(", ");

const difference = (
  field: string,
  actual: readonly string[],
  expected: readonly string[],
): string[] => {
  const found = listed(actual);
  const agreed = listed(expected);
  return found === agreed ? [] : [`${field}: expected [${agreed}], found [${found}]`];
};

const chromeProblems = (manifest: z.infer<typeof schema>): string[] => {
  const policy = manifest.content_security_policy.sandbox ?? "";
  const expected =
    /^sandbox allow-scripts; script-src 'sha256-[A-Za-z0-9+/]{43}=' 'wasm-unsafe-eval'; worker-src blob:; connect-src 'none'; object-src 'none'$/u;
  return [
    ...(manifest.key === undefined ? ["Chrome public key is missing"] : []),
    ...(manifest.minimum_chrome_version === MIN_CHROME_VERSION
      ? []
      : [
          `minimum_chrome_version: expected "${MIN_CHROME_VERSION}", found "${manifest.minimum_chrome_version ?? ""}"`,
        ]),
    ...(manifest.background.service_worker === "background.js"
      ? []
      : ["background.service_worker: expected background.js"]),
    ...difference("sandbox.pages", manifest.sandbox?.pages ?? [], ["bj/runner/sandbox.html"]),
    ...(expected.test(policy) ? [] : ["Unexpected sandbox policy"]),
  ];
};

const firefoxProblems = (manifest: z.infer<typeof schema>): string[] => {
  const settings = manifest.browser_specific_settings?.gecko;
  return [
    ...difference("background.scripts", manifest.background.scripts ?? [], ["background.js"]),
    ...(settings === undefined
      ? ["browser_specific_settings.gecko is missing"]
      : difference(
          "data_collection_permissions",
          settings.data_collection_permissions.required,
          COLLECTED_DATA,
        )),
  ];
};

/** Lists every way in which a release manifest differs from the agreed one. */
export const manifestProblems = (value: unknown, browser: Browser): string[] => {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    return [z.prettifyError(parsed.error)];
  }
  const manifest = parsed.data;
  const { extension_pages: pages } = manifest.content_security_policy;
  return [
    ...difference("keys", Object.keys(manifest), KEYS[browser]),
    ...difference("permissions", manifest.permissions, PERMISSIONS[browser]),
    ...difference("host_permissions", manifest.host_permissions, HOSTS),
    ...difference("optional_host_permissions", manifest.optional_host_permissions, OPTIONAL_HOSTS),
    ...difference(
      "web_accessible_resources",
      manifest.web_accessible_resources.flatMap(({ resources, use_dynamic_url: isDynamic }) =>
        resources.map((file) => (isDynamic === true ? `${file} (dynamic)` : file)),
      ),
      WEB_ACCESSIBLE[browser],
    ),
    ...manifest.web_accessible_resources.flatMap(({ matches, resources }) =>
      difference(
        `web_accessible_resources.matches (${listed(resources)})`,
        matches,
        OPTIONAL_HOSTS,
      ),
    ),
    ...(pages === PAGE_POLICY ? [] : [`extension_pages policy: found "${pages}"`]),
    ...(browser === "chrome" ? chromeProblems(manifest) : firefoxProblems(manifest)),
  ];
};

/** The files that the manifest and the pages load. */
export const ENTRYPOINTS = [
  "app.html",
  "popup.html",
  "options.html",
  "welcome.html",
  "background.js",
  "detect.js",
  "page.js",
  "early.js",
] as const;

export const entrypointProblems = (directory: string): string[] =>
  ENTRYPOINTS.filter((name) => !existsSync(path.join(directory, name))).map(
    (name) => `${name} is missing`,
  );

/** Checks that every advertised store locale has a valid `messages.json` with a description. */
export const localeProblems = (directory: string): string[] =>
  LOCALES.map((locale): null | string => {
    const file = path.join(directory, "_locales", locale, "messages.json");
    if (!existsSync(file)) {
      return `_locales/${locale}/messages.json is missing`;
    }
    try {
      const parsed = messagesSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
      return parsed.success
        ? null
        : `_locales/${locale}/messages.json: ${z.prettifyError(parsed.error)}`;
    } catch (error) {
      return `_locales/${locale}/messages.json: ${error instanceof Error ? error.message : String(error)}`;
    }
  }).filter((problem): problem is string => problem !== null);

/** Checks `manifest.json` and `_locales` in one unpacked build directory. */
export const checkManifestDir = (directory: string, browser: Browser): void => {
  const file = path.join(directory, "manifest.json");
  if (!existsSync(file)) {
    throw new Error(`Build the extension first: ${file} is missing`);
  }
  const problems = [
    ...manifestProblems(JSON.parse(readFileSync(file, "utf8")), browser),
    ...entrypointProblems(directory),
    ...localeProblems(directory),
  ];
  if (problems.length > 0) {
    throw new Error(`Unexpected ${browser} manifest\n${problems.join("\n")}`);
  }
  const licenses = path.join(directory, "licenses.txt");
  if (!existsSync(licenses) || readFileSync(licenses, "utf8") !== collectLicenses()) {
    throw new Error(`${browser}: licenses.txt is missing or out of date`);
  }
  console.log(`${browser}: the manifest and locales match the agreed permissions and policies`);
};

if (import.meta.main) {
  for (const browser of ["chrome", "firefox"] as const) {
    checkManifestDir(path.join(RELEASE, `${browser}-mv3`), browser);
  }
}
