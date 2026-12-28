import { ALL_SITES_PATTERN } from "../domain/access-mode.ts";

/** A participant page of eJudge on any server. */
const PARTICIPANT_PAGES = "https://*/*/new-client*";

export type OfferApi = {
  readonly permissions: {
    /** Chrome only. */
    readonly addHostAccessRequest?: (request: { pattern: string; tabId: number }) => Promise<void>;
    readonly contains?: (permissions: { origins: string[] }) => Promise<boolean>;
  };
  readonly tabs: {
    readonly onUpdated: {
      readonly addListener: (
        listener: (tabId: number, change: { status?: string | undefined }) => void,
      ) => void;
    };
  };
};

/**
Lets Chrome offer access to an unknown eJudge server next to the address bar in manual mode. The
extension learns no addresses: it asks for every loaded tab, and the browser shows the request only
on matching pages.
*/
export const offerAccess = ({ permissions, tabs }: OfferApi): void => {
  if (permissions.addHostAccessRequest === undefined) {
    return;
  }
  tabs.onUpdated.addListener((tabId, { status }) => {
    if (status !== "complete") {
      return;
    }
    const offer = async (): Promise<void> => {
      try {
        if ((await permissions.contains?.({ origins: [ALL_SITES_PATTERN] })) === true) {
          return;
        }
        await permissions.addHostAccessRequest?.({ pattern: PARTICIPANT_PAGES, tabId });
      } catch {
        // Usual for a site that already has access, for a tab that has closed and for quick reloads.
      }
    };
    void offer();
  });
};
