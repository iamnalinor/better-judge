import type { JudgeAddress } from "./judge-address.ts";

import { parseContestId } from "./app-route.ts";

/** Tells the script on the judge page that the user came back on purpose. */
export const RECOVER_HASH = "#better-judge-recover";
export const RETURN_HASH = "#better-judge-return";

/** The same contest on the site of the judge, or its front page when the contest is unknown. */
export const sitePageUrl = ({ contestId = "", instance }: JudgeAddress): string => {
  const id = parseContestId(contestId);
  if (id === undefined) {
    return `${instance.origin}/`;
  }
  const query = new URLSearchParams({ contest_id: id });
  return `${instance.origin}${instance.entryPath}?${query.toString()}`;
};

export const originalPageUrl = (address: JudgeAddress): string =>
  `${sitePageUrl(address)}${RETURN_HASH}`;
