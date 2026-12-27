import type { JudgeAddress } from "./judge-address.ts";

/** Tells the script on the judge page that the user came back on purpose. */
export const RETURN_HASH = "#better-judge-return";

/** The same contest on the site of the judge, or its front page when the contest is unknown. */
export const originalPageUrl = ({ contestId, instance }: JudgeAddress): string =>
  contestId === undefined
    ? `${instance.origin}/${RETURN_HASH}`
    : `${instance.origin}${instance.entryPath}?contest_id=${contestId}${RETURN_HASH}`;
