import type { ContestStatus } from "@better-judge/contract";

import { malformed } from "../client/validation.ts";
import { cellText, pageFragment } from "./html-document.ts";

/** The disabled branch of unpriv_standings_page.csp emits only this notice below its heading. */
function isUnavailable(layout: Element | null): boolean {
  const text = cellText(layout?.querySelector(":scope > h2 + p:last-child") ?? null);
  return text === "Information is not available." || text === "Информация недоступна.";
}

function isBeforeStart(layout: Element | null, heading: string): boolean {
  return (
    (heading === "Standings [not started]" || heading === "Положение [не начат]") &&
    layout?.children.length === 1 &&
    cellText(layout) === heading
  );
}

const FROZEN_HEADING =
  /^(?:Standings \[[^\]\n]+, frozen|Положение участников \[[^\]\n]+, заморожено)\]$/u;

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
  if (table !== undefined) {
    const title = cellText(page.querySelector(".main_phrase"));
    return { kind: "available", table, heading, title, frozen: FROZEN_HEADING.test(heading) };
  }
  if (phase === "notStarted" && isBeforeStart(layout, heading)) {
    return { kind: "notStarted" };
  }
  if (isUnavailable(layout)) {
    return { kind: "disabled" };
  }
  throw malformed();
}
