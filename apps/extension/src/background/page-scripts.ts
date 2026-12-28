import type { SettingsStorage } from "../domain/settings-storage.ts";

import { readAllSitesOrigins } from "../domain/access-mode.ts";
import { webPatterns } from "../domain/sites.ts";
import { PAGE_FILE } from "./open-tabs.ts";

export const PAGE_SCRIPT_ID = "better-judge-page";

const PARTICIPANT_PATHS = ["new-client", "*/new-client", "new-register", "*/new-register"].flatMap(
  (path) => [path, `${path}?*`, `${path}.cgi`, `${path}.cgi?*`],
);

type PageScript = {
  id: string;
  js: string[];
  matches: string[];
  runAt: "document_start";
};
type RegisteredScript = {
  readonly js?: string[] | undefined;
  readonly runAt?: string | undefined;
  readonly matches?: string[] | undefined;
};

export type RegistrationApi = {
  readonly permissions: {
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
  readonly storage?: SettingsStorage["storage"];
};

const isWildcardHost = (pattern: string): boolean => pattern.slice(0, -2).includes("*");

const expandParticipantMatches = (pattern: string): string[] => {
  const prefix = pattern.endsWith("/*") ? pattern.slice(0, -1) : pattern;
  return PARTICIPANT_PATHS.map((suffix) => `${prefix}${suffix}`);
};

/**
For broad all-sites access, register only eJudge participant URLs so unrelated pages never load
any extension script. Individually granted hosts keep their host pattern.
*/
export const scriptMatchesFor = (
  origins: readonly string[],
  allSitesOrigins: readonly string[] = [],
): string[] => {
  const broad = new Set(allSitesOrigins);
  const expanded = webPatterns(origins).flatMap((pattern) =>
    isWildcardHost(pattern) || broad.has(pattern) ? expandParticipantMatches(pattern) : pattern,
  );
  return webPatterns(expanded);
};

const shouldUpdateScript = (registered: RegisteredScript, script: PageScript): boolean =>
  registered.runAt !== script.runAt ||
  registered.js?.join(" ") !== PAGE_FILE ||
  webPatterns(registered.matches ?? []).join(" ") !== script.matches.join(" ");

/**
Keeps one script on the hosts granted now. It offers Better Judge or shows it at once. The script
reads the settings itself, so only the hosts matter here, and a repeat changes nothing.
*/
export const syncPageScript = async ({
  permissions,
  scripting,
  storage,
}: RegistrationApi): Promise<void> => {
  const [{ origins = [] }, allSitesOrigins] = await Promise.all([
    permissions.getAll(),
    storage === undefined ? Promise.resolve([]) : readAllSitesOrigins({ storage }),
  ]);
  const ids = [PAGE_SCRIPT_ID];
  const script: PageScript = {
    id: PAGE_SCRIPT_ID,
    js: [PAGE_FILE],
    matches: scriptMatchesFor(origins, allSitesOrigins),
    // The original page must not appear before the script decides what to show.
    runAt: "document_start",
  };
  const [registered] = await scripting.getRegisteredContentScripts({ ids });
  if (script.matches.length === 0) {
    if (registered !== undefined) {
      await scripting.unregisterContentScripts({ ids });
    }
  } else if (registered === undefined) {
    await scripting.registerContentScripts([script]);
  } else if (shouldUpdateScript(registered, script)) {
    await scripting.updateContentScripts([script]);
  }
};
