import type { ContestCatalogFeature, ContestSummary, InstanceRef } from "@better-judge/contract";

import { checkStatus, type Client } from "../client/ejudge-client.ts";
import { entryUrl, malformed } from "../client/validation.ts";
import { cellText, numericParam, pageFragment } from "./html-document.ts";

/** One row of the anonymous contest selection page. */
export type CatalogEntry = { readonly contestId: string; readonly name: string };

// Both versions of unpriv_contests_page.csp emit an untranslated N even when
// the registration filters exclude every contest.
export function catalogTable(page: DocumentFragment): Element | undefined {
  return [...page.querySelectorAll("table.b1")].find((table) => {
    const header = table.querySelector("tr");
    const cells = header?.querySelectorAll(":scope > td.b1");
    return cells?.length === 2 && cellText(cells.item(0)) === "N" && cellText(cells.item(1)) !== "";
  });
}

export function parseContestCatalog(markup: string, base: URL): readonly CatalogEntry[] {
  const table = catalogTable(pageFragment(markup));
  if (table === undefined) {
    throw malformed();
  }
  return [...table.querySelectorAll("tr")].slice(1).map((row) => {
    const link = row.querySelector("a[href]");
    const contestId = link === null ? undefined : numericParam(link, base, "contest_id");
    if (contestId === undefined || !/^[1-9]\d*$/u.test(contestId) || cellText(link) === "") {
      throw malformed();
    }
    return { contestId, name: cellText(link) };
  });
}

export function contestCatalog(api: Client, instance: InstanceRef): ContestCatalogFeature {
  const base = entryUrl(instance);
  return {
    load: async (signal) =>
      await api.read(
        { action: "contests-page" },
        async (res) => {
          checkStatus(res.status);
          return parseContestCatalog(await res.text(), base).map(
            ({ contestId, name }): ContestSummary => ({
              ref: { instance, contestId },
              title: name,
            }),
          );
        },
        signal,
      ),
  };
}
