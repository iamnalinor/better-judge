import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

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
const COLLECTED_DATA = ["authenticationInfo", "websiteContent"];
const PAGE_POLICY = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'";
const COMMON_KEYS = [
  "action",
  "background",
  "content_security_policy",
  "description",
  "host_permissions",
  "icons",
  "manifest_version",
  "name",
  "optional_host_permissions",
  "permissions",
  "version",
];
const KEYS = {
  chrome: [...COMMON_KEYS, "minimum_chrome_version", "sandbox"],
  firefox: [...COMMON_KEYS, "browser_specific_settings"],
} as const;

const names = z.array(z.string());
const gecko = z.looseObject({
  id: z.string(),
  strict_min_version: z.string(),
  data_collection_permissions: z.strictObject({ required: names }),
});
const schema = z.looseObject({
  manifest_version: z.literal(3),
  action: z.object({ default_popup: z.literal("popup.html") }),
  background: z.object({ service_worker: z.string().optional(), scripts: names.optional() }),
  permissions: names,
  host_permissions: names,
  optional_host_permissions: names,
  content_security_policy: z.object({
    extension_pages: z.string(),
    sandbox: z.string().optional(),
  }),
  sandbox: z.object({ pages: names }).optional(),
  browser_specific_settings: z.object({ gecko }).optional(),
});

type Browser = keyof typeof PERMISSIONS;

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
    ...(settings?.strict_min_version === "140.0" && settings.id !== ""
      ? []
      : ["Firefox needs a permanent id and strict_min_version 140.0"]),
    ...difference(
      "data_collection_permissions",
      settings?.data_collection_permissions.required ?? [],
      COLLECTED_DATA,
    ),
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
    ...(pages === PAGE_POLICY ? [] : [`extension_pages policy: found "${pages}"`]),
    ...(browser === "chrome" ? chromeProblems(manifest) : firefoxProblems(manifest)),
  ];
};

export const entrypointProblems = (directory: string): string[] =>
  ["app.html", "popup.html", "background.js", "detect.js", "banner.js", "early.js"]
    .filter((name) => !existsSync(path.join(directory, name)))
    .map((name) => `${name} is missing`);

if (import.meta.main) {
  for (const browser of ["chrome", "firefox"] as const) {
    const file = path.join(RELEASE, `${browser}-mv3`, "manifest.json");
    if (!existsSync(file)) {
      throw new Error(`Build the extension first: ${file} is missing`);
    }
    const problems = [
      ...manifestProblems(JSON.parse(readFileSync(file, "utf8")), browser),
      ...entrypointProblems(path.dirname(file)),
    ];
    if (problems.length > 0) {
      throw new Error(`Unexpected ${browser} manifest\n${problems.join("\n")}`);
    }
    console.log(`${browser}: the manifest matches the agreed permissions and policies`);
  }
}
