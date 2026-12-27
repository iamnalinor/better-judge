import { parseAppAddress } from "./app-address.ts";
import { type JudgeAddress, parseParticipantPage, type ParticipantPage } from "./judge-address.ts";
import { isRecord } from "./messages.ts";

/** What `detect.js` says about the active tab. `null` means the page is not eJudge. */
export type TabTarget = {
  readonly tabId: number;
  readonly address: JudgeAddress;
  readonly token: string;
  readonly documentId?: string;
};

export type PageReport =
  | null
  | {
      readonly kind: "contest";
      readonly isReplaced: boolean;
      readonly name: string;
      readonly search: string;
      readonly token: string;
    }
  | { readonly kind: "jury"; readonly url: string };

export type ActivePage =
  /** `url` leads to the participant page of the same contest. */
  | (ParticipantPage & { readonly kind: "jury" })
  | (TabTarget & {
      readonly kind: "contest";
      /** The tab shows Better Judge now. */
      readonly isReplaced: boolean;
      readonly name: string;
    })
  /** Pages closed to extensions: for good or until they load. */
  | { readonly kind: "loading" }
  | { readonly kind: "system" }
  | { readonly kind: "unknown" };

const hasToken = (token: unknown): token is string => typeof token === "string" && token !== "";

/** The report comes from a page, so its addresses are checked like any other input. */
export const parsePageReport = (report: unknown, tabId: number): ActivePage => {
  if (!isRecord(report)) {
    return { kind: "unknown" };
  }
  const { isReplaced, kind, token, name, search, url } = report;
  if (
    kind === "contest" &&
    typeof search === "string" &&
    typeof name === "string" &&
    hasToken(token)
  ) {
    const parsed = parseAppAddress(search);
    return parsed.kind === "ok"
      ? {
          kind: "contest",
          address: parsed.address,
          isReplaced: isReplaced === true,
          name,
          tabId,
          token,
        }
      : { kind: "unknown" };
  }
  if (kind === "jury" && typeof url === "string") {
    const page = parseParticipantPage(url);
    if (!("problem" in page)) {
      return { kind: "jury", ...page };
    }
  }
  return { kind: "unknown" };
};
