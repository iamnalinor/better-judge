import type { ContestCatalogFeature, ContestSummary, InstanceRef } from "@better-judge/contract";

import { checkStatus, type Client } from "../client/ejudge-client.ts";
import { entryUrl, malformed } from "../client/validation.ts";
import { cellText, numericParam, pageFragment } from "./html-document.ts";

/** One row of the anonymous contest selection page. */
export type CatalogEntry = { readonly contestId: string; readonly name: string };

/** Parses `csp/contests/unpriv_contests_page.csp` output (observed on v3.10.3 and v3.14.0):
a table.b1 whose data rows pair a numeric cell with a link carrying contest_id. Header and
malformed rows have no such link and are skipped. */
export function parseContestCatalog(markup: string, base: URL): readonly CatalogEntry[] {
  const table = pageFragment(markup).querySelector("table.b1");
  if (table === null) {
    throw malformed();
  }
  const entries: CatalogEntry[] = [];
  for (const row of table.querySelectorAll("tr")) {
    const link = row.querySelector("a[href]");
    const contestId = link === null ? undefined : numericParam(link, base, "contest_id");
    if (contestId === undefined || !/^[1-9]\d*$/u.test(contestId)) {
      continue;
    }
    entries.push({ contestId, name: cellText(link) });
  }
  return entries;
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
