import type { TabTarget } from "./domain/page-report.ts";

import { appSearch } from "./domain/app-address.ts";

type Sender = {
  readonly tabs: {
    readonly sendMessage: (
      id: number,
      message: unknown,
      options: { documentId: string } | { frameId: number },
    ) => Promise<unknown>;
  };
};

export const sendTabCommand = async (
  api: Sender,
  { address, documentId, token, tabId, writer }: TabTarget,
  action: { type: "replace"; requestId?: string; expiresAt?: number } | { type: "return-to-site" },
): Promise<void> => {
  const options = documentId === undefined ? { frameId: 0 } : { documentId };
  const command = {
    ...action,
    token,
    search: appSearch(address),
    ...(action.type === "return-to-site" && writer !== undefined && { writer }),
  };
  if ((await api.tabs.sendMessage(tabId, command, options)) !== true) {
    throw new Error(`tabs.sendMessage(${action.type}): target unavailable`);
  }
};
