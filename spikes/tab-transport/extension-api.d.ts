type Listenable<T extends (...args: never[]) => unknown> = {
  readonly addListener: (listener: T) => void;
};

type SpikePort = {
  readonly name: string;
  readonly postMessage: (message: unknown) => void;
  readonly disconnect: () => void;
  readonly onMessage: Listenable<(message: unknown) => void>;
  readonly onDisconnect: Listenable<() => void>;
};

type SpikeTab = {
  readonly id: number;
  readonly url?: string;
  readonly status?: string;
  readonly discarded?: boolean;
  readonly frozen?: boolean;
  readonly autoDiscardable?: boolean;
};

declare global {
  /** The part of the WebExtension API that the spike calls. */
  type TabSpikeApi = {
    readonly action: { readonly onClicked: Listenable<(tab: SpikeTab) => void> };
    readonly declarativeNetRequest: {
      readonly updateSessionRules: (update: {
        readonly addRules: readonly unknown[];
        readonly removeRuleIds: readonly number[];
      }) => Promise<void>;
      readonly getSessionRules: () => Promise<readonly unknown[]>;
    };
    readonly runtime: {
      readonly getURL: (path: string) => string;
      readonly lastError?: { readonly message?: string };
      readonly onConnect: Listenable<(port: SpikePort) => void>;
      readonly onMessage: Listenable<
        (message: SpikeMessage, sender: unknown, reply: (value: unknown) => void) => void
      >;
      readonly sendMessage: (message: SpikeMessage) => Promise<unknown>;
    };
    readonly scripting: {
      readonly executeScript: (injection: {
        readonly target: { readonly tabId: number };
        readonly files: readonly string[];
      }) => Promise<unknown>;
      readonly registerContentScripts: (scripts: readonly object[]) => Promise<void>;
    };
    readonly tabs: {
      readonly connect: (id: number, options: { readonly name: string }) => SpikePort;
      readonly create: (tab: { readonly url: string }) => Promise<SpikeTab>;
      readonly discard: (id: number) => Promise<SpikeTab | undefined>;
      readonly getCurrent: () => Promise<SpikeTab>;
      readonly query: (query: object) => Promise<readonly SpikeTab[]>;
      readonly update: (id: number, change: object) => Promise<SpikeTab>;
      readonly onRemoved: Listenable<(id: number) => void>;
      readonly onReplaced?: Listenable<(added: number, removed: number) => void>;
      readonly onUpdated: Listenable<(id: number, change: object) => void>;
    };
  };

  type SpikeMessage =
    | { readonly type: "attach"; readonly tabId: number; readonly origin: string }
    | { readonly type: "boot" };

  /** A file field carries its content in Base64: Chromium sends messages as JSON. */
  type SpikeField = readonly [
    name: string,
    value: string | { readonly filename: string; readonly base64: string },
  ];

  type SpikeRequest = {
    readonly url: string;
    readonly fields: readonly SpikeField[];
    readonly credentials?: "include" | "omit";
    readonly isXhr?: boolean;
  };

  type SpikeSendOptions = {
    readonly timeoutMs?: number;
    /** Does not wait until the relay in the tab says that it is ready. */
    readonly isEager?: boolean;
    /** Sends the request from the application page itself. */
    readonly isPastTab?: boolean;
  };

  type SpikeReply =
    | { readonly type: "error"; readonly message: string }
    | {
        readonly type: "reply";
        readonly status: number;
        readonly contentType: string;
        readonly base64: string;
        /** Whether the judge tab was in the background. */
        readonly visibility: string;
        /** Whether a service worker of the judge controls the page. */
        readonly hasWorker: boolean;
      };

  /** What the application learns about one request. `sent` means that the judge may have it. */
  type SpikeOutcome =
    | SpikeReply
    | {
        readonly type: "disconnected" | "timeout";
        readonly sent: boolean;
        readonly message: string;
      };

  var exchangeWithJudge: (request: SpikeRequest, signal: AbortSignal) => Promise<SpikeReply>;
  var hasSpikeRelay: boolean | undefined;
  var spike: Record<string, (...args: never[]) => unknown>;
}

export {};
