import { webPatterns } from "../domain/sites.ts";
import { BANNER_FILE } from "./open-tabs.ts";

export const BANNER_SCRIPT_ID = "better-judge-banner";

type BannerScript = {
  excludeMatches: string[];
  id: string;
  js: string[];
  matches: string[];
  runAt: "document_idle";
};
type RegisteredScript = {
  readonly js?: string[] | undefined;
  readonly runAt?: string | undefined;
  readonly excludeMatches?: string[] | undefined;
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
    readonly registerContentScripts: (scripts: BannerScript[]) => Promise<void>;
    readonly unregisterContentScripts: (filter: { ids: string[] }) => Promise<void>;
    readonly updateContentScripts: (scripts: BannerScript[]) => Promise<void>;
  };
};

const scriptKey = ({
  excludeMatches = [],
  matches = [],
  js = [],
  runAt,
}: RegisteredScript): string =>
  JSON.stringify([webPatterns(matches), webPatterns(excludeMatches), js, runAt]);

/**
Makes the registered banner script match the hosts granted now, except those in `hidden`. A repeat
changes nothing.
*/
export const syncBannerScript = async (
  { permissions, scripting }: RegistrationApi,
  hidden: readonly string[],
): Promise<void> => {
  const { origins = [] } = await permissions.getAll();
  const matches = webPatterns(origins);
  const [registered] = await scripting.getRegisteredContentScripts({ ids: [BANNER_SCRIPT_ID] });
  if (matches.length === 0) {
    if (registered !== undefined) {
      await scripting.unregisterContentScripts({ ids: [BANNER_SCRIPT_ID] });
    }
    return;
  }
  const script: BannerScript = {
    id: BANNER_SCRIPT_ID,
    js: [BANNER_FILE],
    matches,
    excludeMatches: webPatterns(hidden),
    runAt: "document_idle",
  };
  if (registered === undefined) {
    await scripting.registerContentScripts([script]);
  } else if (scriptKey(registered) !== scriptKey(script)) {
    await scripting.updateContentScripts([script]);
  }
};
