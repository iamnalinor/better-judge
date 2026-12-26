import { BANNER_FILE } from "./open-tabs.ts";

export const BANNER_SCRIPT_ID = "better-judge-banner";
export const AUTO_OPEN_SCRIPT_ID = "better-judge-auto-open";

type PageScript = {
  excludeMatches: string[];
  id: string;
  js: string[];
  matches: string[];
  runAt: "document_end" | "document_idle";
};
type RegisteredScript = {
  readonly excludeMatches?: string[] | undefined;
  readonly matches?: string[] | undefined;
};

export type RegistrationApi = {
  readonly permissions: {
    readonly contains: (permissions: { origins: string[] }) => Promise<boolean>;
    readonly getAll: () => Promise<{ origins?: string[] | undefined }>;
  };
  readonly scripting: {
    readonly getRegisteredContentScripts: (filter: {
      ids: string[];
    }) => Promise<readonly RegisteredScript[]>;
    readonly registerContentScripts: (scripts: PageScript[]) => Promise<void>;
    readonly unregisterContentScripts: (filter: { ids: string[] }) => Promise<void>;
    readonly updateContentScripts: (scripts: PageScript[]) => Promise<void>;
  };
};

export const webPatterns = (origins: readonly string[]): string[] =>
  [...new Set(origins.filter((origin) => /^(?:https?|\*):\/\//u.test(origin)))].toSorted((a, b) =>
    a.localeCompare(b),
  );

const hostsKey = ({ excludeMatches = [], matches = [] }: RegisteredScript): string =>
  [webPatterns(matches), webPatterns(excludeMatches)].join(" except ");

/** Makes the registered script match `script`. A repeat changes nothing. */
const syncScript = async (
  { scripting }: Pick<RegistrationApi, "scripting">,
  script: PageScript,
): Promise<void> => {
  const ids = [script.id];
  const [registered] = await scripting.getRegisteredContentScripts({ ids });
  if (script.matches.length === 0) {
    if (registered !== undefined) {
      await scripting.unregisterContentScripts({ ids });
    }
  } else if (registered === undefined) {
    await scripting.registerContentScripts([script]);
  } else if (hostsKey(registered) !== hostsKey(script)) {
    await scripting.updateContentScripts([script]);
  }
};

/** Shows the banner on the hosts granted now, except those in `hidden`. */
export const syncBannerScript = async (
  api: RegistrationApi,
  hidden: readonly string[],
): Promise<void> => {
  const { origins = [] } = await api.permissions.getAll();
  await syncScript(api, {
    id: BANNER_SCRIPT_ID,
    js: [BANNER_FILE],
    matches: webPatterns(origins),
    excludeMatches: webPatterns(hidden),
    runAt: "document_idle",
  });
};

/** Watches the pages of the sites in `patterns` that the extension may access. */
export const syncAutoOpenScript = async (
  api: RegistrationApi,
  patterns: readonly string[],
): Promise<void> => {
  const access = await Promise.all(
    patterns.map(async (pattern) => await api.permissions.contains({ origins: [pattern] })),
  );
  await syncScript(api, {
    id: AUTO_OPEN_SCRIPT_ID,
    js: ["/auto-open.js"],
    matches: webPatterns(patterns.filter((_pattern, i) => access[i] === true)),
    excludeMatches: [],
    // Earlier than the banner: the original page should not have time to settle.
    runAt: "document_end",
  });
};
