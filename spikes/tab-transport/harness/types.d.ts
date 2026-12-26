declare global {
  /** One request as the server saw it, without values that could be secret. */
  type SpikeArrival = {
    readonly method: string;
    readonly path: string;
    readonly action: string;
    readonly socket: number;
    readonly requestOnSocket: number;
    readonly headers: Readonly<Record<string, null | string | string[]>>;
    readonly referer: null | string;
    readonly cookies: readonly string[];
  };

  type SpikePlan = {
    readonly lose?: {
      readonly action: string;
      readonly times: number;
      readonly how: "fin" | "rst";
      /** Whether the judge receives the lost request. */
      readonly isForwarded: boolean;
    };
    readonly delay?: { readonly action: string; readonly ms: number };
    readonly hasInterimReply?: boolean;
    readonly csp?: string;
    readonly isHostile?: boolean;
  };

  type SpikeFront = {
    readonly port: number;
    readonly setPlan: (plan: SpikePlan) => void;
    readonly take: () => SpikeArrival[];
    readonly close: () => void;
  };

  type SpikeBrowser = {
    /** Navigates the judge tab, which is the first tab of the window. */
    readonly open: (url: string) => Promise<void>;
    readonly reload: () => Promise<void>;
    readonly back: () => Promise<void>;
    readonly closeJudge: () => Promise<void>;
    readonly showJudge: () => Promise<void>;
    /** Runs a function body in the judge tab. */
    readonly page: (body: string) => Promise<unknown>;
    /** Clicks the toolbar icon over the judge tab and waits until the application has the tab. */
    readonly click: () => Promise<void>;
    /** Calls a function of `globalThis.spike` in the application page. */
    readonly app: (method: string, ...args: readonly unknown[]) => Promise<unknown>;
    readonly stopBackground: () => Promise<void>;
    /** Only Chromium freezes tabs. */
    readonly setFrozen?: (isFrozen: boolean) => Promise<void>;
    readonly close: () => Promise<void>;
  };

  type SpikeTabState = {
    readonly status?: string;
    readonly discarded?: boolean;
    readonly frozen?: boolean;
  };

  type SpikeContext = {
    readonly browser: SpikeBrowser;
    readonly front: SpikeFront;
    /** The stand itself, past the front server. */
    readonly judge: string;
    /** The page of the contest behind the front server. */
    readonly url: string;
    readonly otherUrl: string;
  };

  type SpikeScenario = (context: SpikeContext) => Promise<unknown>;

  type SpikeStart = (options: {
    readonly binary: string;
    readonly extension: string;
    readonly profile: string;
  }) => Promise<SpikeBrowser>;

  type SpikeTarget = { readonly targetId: string; readonly type: string; readonly url: string };

  type SpikeCommand = (targetId: string, method: string, params?: object) => Promise<unknown>;

  type SpikeTargets = {
    readonly find: (isWanted: (target: SpikeTarget) => boolean) => Promise<SpikeTarget | undefined>;
    readonly command: SpikeCommand;
    readonly evaluate: (targetId: string, body: string) => Promise<unknown>;
  };
}

export {};
