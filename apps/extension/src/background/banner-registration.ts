export const BANNER_SCRIPT_ID = "better-judge-banner";
const BANNER_FILE = "banner.js";

type BannerScript = { id: string; js: string[]; matches: string[]; runAt: "document_idle" };

export type RegistrationApi = {
  readonly permissions: {
    readonly getAll: () => Promise<{ origins?: string[] | undefined }>;
  };
  readonly scripting: {
    readonly getRegisteredContentScripts: (filter: {
      ids: string[];
    }) => Promise<readonly { readonly matches?: string[] | undefined }[]>;
    readonly registerContentScripts: (scripts: BannerScript[]) => Promise<void>;
    readonly unregisterContentScripts: (filter: { ids: string[] }) => Promise<void>;
    readonly updateContentScripts: (scripts: BannerScript[]) => Promise<void>;
  };
};

const webPatterns = (origins: readonly string[]): string[] =>
  [...new Set(origins.filter((origin) => /^(?:https?|\*):\/\//u.test(origin)))].toSorted((a, b) =>
    a.localeCompare(b),
  );

/** Makes the registered banner script match the hosts granted now. A repeat changes nothing. */
export const syncBannerScript = async ({
  permissions,
  scripting,
}: RegistrationApi): Promise<void> => {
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
    runAt: "document_idle",
  };
  if (registered === undefined) {
    await scripting.registerContentScripts([script]);
  } else if (webPatterns(registered.matches ?? []).join(" ") !== matches.join(" ")) {
    await scripting.updateContentScripts([script]);
  }
};
