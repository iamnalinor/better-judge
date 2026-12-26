import { External } from "@better-judge/ui";

import type { JudgeAddress } from "../domain/judge-address.ts";

import { originalPageUrl } from "../domain/original-page.ts";
import { isEmbedded, returnToSite } from "./embedding.ts";

/** Leads back to the original page of the contest, in the same tab. */
export const SiteLink = ({
  address,
  isCompact = false,
}: {
  readonly address: JudgeAddress;
  /** For the header: a short text, and only an icon on a narrow screen. */
  readonly isCompact?: boolean;
}) => (
  <a
    aria-label="Вернуться на сайт"
    className={
      isCompact
        ? "hov press flex h-10 min-w-10 flex-none items-center justify-center gap-2 rounded-lg border border-rule bg-card text-subhead text-ink no-underline min-[1400px]:px-3"
        : "flex min-h-11 items-center gap-2 text-subhead text-ink underline underline-offset-3"
    }
    href={originalPageUrl(address)}
    onClick={(event) => {
      if (!isEmbedded || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
      }
      event.preventDefault();
      returnToSite(address);
    }}
    title="Показать исходную страницу eJudge"
  >
    <External size={16} />
    {isCompact ? (
      <span className="hidden whitespace-nowrap min-[1400px]:inline">На сайт</span>
    ) : (
      "Вернуться на сайт"
    )}
  </a>
);
