import type { ContestStatus } from "@better-judge/contract";

import { malformed } from "../client/validation.ts";
import { cellText, pageFragment } from "./html-document.ts";

/** The disabled branch of unpriv_standings_page.csp emits only this notice below its heading. */
function isUnavailable(layout: Element | null): boolean {
  const text = cellText(layout?.querySelector(":scope > h2 + p:last-child") ?? null);
  return /^(?:information (?:is )?(?:not available|unavailable)|информация (?:не ?доступна|отсутствует))\.?$/iu.test(
    text.replaceAll(/\s+/gu, " "),
  );
}

function isBeforeStart(layout: Element | null, heading: string): boolean {
  return (
    /^(?:standings|положение(?: участников)?|результаты) \[(?:not started|не начат[аоы]?)\]$/iu.test(
      heading,
    ) &&
    layout?.children.length === 1 &&
    cellText(layout).replaceAll(/\s+/gu, " ") === heading
  );
}

const isFrozen = (heading: string): boolean => {
  const status = /^(?:standings|положение(?: участников)?|результаты) \[([^\]\n]+)\]$/iu.exec(
    heading,
  )?.[1];
  return (
    status !== undefined &&
    /^(?:frozen|заморожен[аоы]?)$/iu.test(status.split(",").at(-1)?.trim() ?? "")
  );
};

type Page =
  | { kind: "available"; table: Element; heading: string; title: string; frozen: boolean }
  | { kind: "disabled" | "notStarted" };

export function standingsPage(markup: string, phase: ContestStatus["phase"]): Page {
  const page = pageFragment(markup);
  const layout = page.querySelector(".l14");
  // stand_table_attr replaces the entire attribute list, including the stock class.
  const table =
    page.querySelector("table.standings") ??
    [...(layout?.querySelectorAll("table") ?? [])].find((candidate) => {
      const row = candidate.querySelector("tr");
      const place = row?.querySelector("th.st_place") ?? null;
      const participant = row?.querySelector("th.st_team, th.st_prob, th.st_total") ?? null;
      return place !== null && participant !== null;
    });
  const heading = cellText(layout?.querySelector(":scope > h2") ?? null);
  const normalizedHeading = heading.replaceAll(/\s+/gu, " ");
  if (table !== undefined) {
    const title = cellText(page.querySelector(".main_phrase"));
    return { kind: "available", table, heading, title, frozen: isFrozen(normalizedHeading) };
  }
  if (phase === "notStarted" && isBeforeStart(layout, normalizedHeading)) {
    return { kind: "notStarted" };
  }
  if (isUnavailable(layout)) {
    return { kind: "disabled" };
  }
  throw malformed();
}
