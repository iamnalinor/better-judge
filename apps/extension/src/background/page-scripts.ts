import { webPatterns } from "../domain/sites.ts";
import { PAGE_FILE } from "./open-tabs.ts";

export const PAGE_SCRIPT_ID = "better-judge-page";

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

/**
Keeps one script on the hosts granted now. It offers Better Judge or shows it at once. The script
reads the settings itself, so only the hosts matter here, and a repeat changes nothing.
*/
export const syncPageScript = async ({
  permissions,
  scripting,
}: RegistrationApi): Promise<void> => {
  const { origins = [] } = await permissions.getAll();
  const ids = [PAGE_SCRIPT_ID];
  const script: PageScript = {
    id: PAGE_SCRIPT_ID,
    js: [PAGE_FILE],
    matches: webPatterns(origins),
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
  } else if (
    registered.runAt !== script.runAt ||
    registered.js?.join(" ") !== PAGE_FILE ||
    webPatterns(registered.matches ?? []).join(" ") !== script.matches.join(" ")
  ) {
    await scripting.updateContentScripts([script]);
  }
};
