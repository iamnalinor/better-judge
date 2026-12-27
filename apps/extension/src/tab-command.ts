import type { TabTarget } from "./domain/page-report.ts";

import { appSearch } from "./domain/app-address.ts";

type Sender = {
  readonly tabs: {
    readonly sendMessage: (
      id: number, message: unknown, options: {documentId: string} | {frameId: number}
    ) => Promise<unknown>;
  };
};

export const sendTabCommand = async (
  api: Sender,
  {address, documentId, token, tabId}: TabTarget,
  type: "replace" | "return-to-site",
  connection?: {requestId: string; expiresAt: number},
): Promise<void> => {
  const options = documentId === undefined ? {frameId:0} : {documentId};
  const command = {type, token, search:appSearch(address), ...connection};
  if (await api.tabs.sendMessage(tabId,command,options) !== true) {
    throw new Error(`tabs.sendMessage(${type}): target unavailable`);
  }
};
