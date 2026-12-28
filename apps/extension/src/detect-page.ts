import { type ActivePage, parsePageReport } from "./domain/page-report.ts";
import { checkInjection, type Injections } from "./injection-result.ts";

export type DetectionApi = {
  readonly scripting: {
    readonly executeScript: (injection: {
      files: string[];
      target: { tabId: number };
    }) => Promise<Injections>;
  };
};
export const detectPage = async (api: DetectionApi, tabId: number): Promise<ActivePage> => {
  const injection = checkInjection(
    await api.scripting.executeScript({
      files: ["/detect.js"],
      target: { tabId },
    }),
  );
  if (injection === null || injection === undefined) {
    return { kind: "system" };
  }
  if (
    injection.documentId !== undefined &&
    (typeof injection.documentId !== "string" || injection.documentId === "")
  ) {
    return { kind: "unknown" };
  }
  const page = parsePageReport(injection.result, tabId);
  return page.kind === "contest" && injection.documentId !== undefined
    ? { ...page, documentId: injection.documentId }
    : page;
};
