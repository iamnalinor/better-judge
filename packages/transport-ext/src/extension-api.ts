/** A session rule this package installs, in the shape both browsers accept. */
export type ConnectionRule = {
  id: number;
  priority: number;
  action: {
    type: "modifyHeaders";
    requestHeaders: { header: string; operation: "set"; value: string }[];
  };
  condition: {
    urlFilter: string;
    initiatorDomains: string[];
    resourceTypes: "xmlhttprequest"[];
    requestMethods?: "post"[];
  };
};

/**
The part of the WebExtension API the transport needs. Both `chrome` and `browser` satisfy it, so
the package does not depend on WXT. Arrays are mutable because the browser typings require it.
*/
export type ExtensionApi = {
  readonly permissions: {
    readonly contains: (permissions: { origins: string[] }) => Promise<boolean>;
  };
  readonly declarativeNetRequest: {
    readonly updateSessionRules: (options: {
      addRules: ConnectionRule[];
      removeRuleIds: number[];
    }) => Promise<void>;
  };
};

/** Firefox frames ask the background to install rules for one origin. */
export type TransportApi =
  | ExtensionApi
  | (Pick<ExtensionApi, "permissions"> & {
      readonly installConnectionRules: (origin: string) => Promise<void>;
    });
