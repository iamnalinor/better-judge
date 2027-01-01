/** Trusted reasons only. Dynamic values are data, never translated sentences. */
const notices = [
  "accountApi",
  "accountInvalid",
  "accountService",
  "alreadyEnded",
  "attemptLimit",
  "changePassword",
  "chooseSource",
  "contestUnavailable",
  "disqualified",
  "domUnavailable",
  "duplicate",
  "duplicateCheck",
  "duplicateKnown",
  "emptyQuestion",
  "emptySolution",
  "expiredProblem",
  "forbidden",
  "incomplete",
  "invalidContestId",
  "invalidLanguage",
  "invalidLogin",
  "invalidProblem",
  "invalidRun",
  "invalidSession",
  "invalidSubmitId",
  "judgeDatabase",
  "judgeFailure",
  "judgePlugin",
  "languageDisabled",
  "languageUnavailable",
  "loginDenied",
  "loginRequired",
  "messageNotFound",
  "notStartedYet",
  "noUser",
  "noVariant",
  "problemLanguageDisabled",
  "problemUnavailable",
  "questionDisconnected",
  "questionLimit",
  "questionsClosed",
  "questionsDisabled",
  "questionServerError",
  "quota",
  "rateExceeded",
  "rejectedParameter",
  "rejectedVariant",
  "reportDisabled",
  "reportNotFound",
  "reportUnavailable",
  "runnerDisabled",
  "runnerFailed",
  "sourceDisabled",
  "sourceNotFound",
  "sourceUnavailable",
  "statusLimit",
  "suspended",
  "testNotFound",
  "testUnavailable",
  "unavailable",
] as const;
export type NoticeKey = (typeof notices)[number];
export type AssetIssue =
  | { readonly key: "assetHttp" | "assetRead" | "assetSize"; readonly status: number }
  | { readonly key: "assetMissing"; readonly files: string }
  | {
      readonly key:
        | "assetChecksum"
        | "assetFetch"
        | "assetFormat"
        | "assetGzip"
        | "assetJson"
        | "assetUnpackSize";
    };
const hostNotices = [
  "allowHost",
  "checkHost",
  "prepareHost",
  "redirectHost",
  "secureHost",
] as const;
export type ProviderNotice =
  | NoticeKey
  | { readonly key: "asset"; readonly file: string; readonly issue: AssetIssue }
  | {
      readonly key: (typeof hostNotices)[number];
      readonly host: string;
    };
export const redactNotice = (
  notice: ProviderNotice,
  redact: (text: string) => string,
): ProviderNotice => {
  return typeof notice === "string" ? notice : redactParameters(notice, redact);
};

const redactParameters = (
  notice: Exclude<ProviderNotice, string>,
  redact: (text: string) => string,
): ProviderNotice =>
  notice.key === "asset"
    ? redactAsset(notice, redact)
    : { key: notice.key, host: redact(notice.host) };

const redactAssetIssue = (issue: AssetIssue, redact: (text: string) => string): AssetIssue => {
  if (issue.key === "assetHttp" || issue.key === "assetRead" || issue.key === "assetSize") {
    return { key: issue.key, status: issue.status };
  }
  if (issue.key === "assetMissing") {
    return { key: issue.key, files: redact(issue.files) };
  }
  return { key: issue.key };
};

const redactAsset = (
  notice: Extract<ProviderNotice, { key: "asset" }>,
  redact: (text: string) => string,
): ProviderNotice => ({
  key: "asset",
  file: redact(notice.file),
  issue: redactAssetIssue(notice.issue, redact),
});

const isAssetIssue = (value: unknown): value is AssetIssue => {
  if (typeof value !== "object" || value === null || !("key" in value)) {
    return false;
  }
  switch (value.key) {
    case "assetHttp":
    case "assetRead":
    case "assetSize": {
      return "status" in value && typeof value.status === "number";
    }

    case "assetMissing": {
      return "files" in value && typeof value.files === "string";
    }

    default: {
      return [
        "assetChecksum",
        "assetFetch",
        "assetFormat",
        "assetGzip",
        "assetJson",
        "assetUnpackSize",
      ].some((key) => key === value.key);
    }
  }
};

const isAsset = (value: object): boolean =>
  "file" in value &&
  typeof value.file === "string" &&
  "issue" in value &&
  isAssetIssue(value.issue);
export const isProviderNotice = (value: unknown): value is ProviderNotice => {
  if (typeof value === "string") {
    return notices.some((key) => key === value);
  }
  if (typeof value !== "object" || value === null || !("key" in value)) {
    return false;
  }
  if (value.key === "asset") {
    return isAsset(value);
  }
  return (
    hostNotices.some((key) => key === value.key) &&
    "host" in value &&
    typeof value.host === "string"
  );
};
