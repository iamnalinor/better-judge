/** The part of the WebExtension API that the spike calls. */
type SpikeExtensionApi = {
  readonly declarativeNetRequest: {
    readonly updateSessionRules: (update: {
      readonly addRules: readonly unknown[];
      readonly removeRuleIds: readonly number[];
    }) => Promise<void>;
  };
  readonly permissions: {
    readonly contains: (query: { readonly origins: readonly string[] }) => Promise<boolean>;
  };
  readonly runtime: {
    readonly getURL: (path: string) => string;
    readonly onInstalled: { readonly addListener: (listener: () => void) => void };
  };
  readonly tabs: {
    readonly create: (tab: {
      readonly active?: boolean;
      readonly url: string;
    }) => Promise<{ readonly id: number }>;
    readonly remove: (id: number) => Promise<void>;
  };
};

// Firefox defines `browser`; Chromium defines `chrome`.
declare global {
  var browser: SpikeExtensionApi | undefined;
  var chrome: SpikeExtensionApi;
}

export {};
