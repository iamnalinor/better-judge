import type { Clarification, ClarificationSummary, ClarsFeature } from "@better-judge/contract";

import type { Client, SessionPair } from "../client/ejudge-client.ts";

import { malformed, numericId } from "../client/validation.ts";
import { cellText, numericParam, pageFragment } from "./html-document.ts";
import { legacyPage } from "./page.ts";

export type ClarsContext = {
  readonly api: Client;
  readonly credentials: () => SessionPair;
  /** Entry URL used to resolve link parameters in the served pages. */
  readonly base: URL;
  readonly startedAt?: number;
};

/** The locale-free availability anchor: `unpriv_main_clars.csp` always renders an all_clars
toggle link, while a contest with clars disabled renders no messages block at all. */
export function hasMessagesBlock(markup: string, base: URL): boolean {
  return [...pageFragment(markup).querySelectorAll("a[href]")].some(
    (link) => numericParam(link, base, "all_clars") !== undefined,
  );
}

const ELAPSED = /^(\d+):([0-5]\d):([0-5]\d)$/u;
const WALL_CLOCK = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/u;

/** Message times print as hours:minutes:seconds since the contest start (anchored to the real
start_time from contest-status-json) or, on contests configured with astronomical times, as the
server wall clock, read here as UTC. */
export function clarTimestamp(text: string, startedAt?: number): number {
  const elapsed = ELAPSED.exec(text);
  if (elapsed !== null) {
    if (startedAt === undefined) {
      throw malformed();
    }
    return (
      startedAt + (Number(elapsed[1]) * 3600 + Number(elapsed[2]) * 60 + Number(elapsed[3])) * 1000
    );
  }
  const clock = WALL_CLOCK.exec(text);
  if (clock === null) {
    throw malformed();
  }
  return Date.UTC(
    Number(clock[1]),
    Number(clock[2]) - 1,
    Number(clock[3]),
    Number(clock[4]),
    Number(clock[5]),
    Number(clock[6]),
  );
}

/** List rows have a fixed upstream layout: id, flags, time, size, from, to, subject, view link.
Only rows carrying a numeric clar_id link are messages. Rows are read from the messages table
itself because the page nests the whole content area inside a layout wrapper row. */
export function parseClars(
  markup: string,
  base: URL,
  startedAt?: number,
): readonly ClarificationSummary[] {
  const table = pageFragment(markup).querySelector("table.table");
  if (table === null) {
    throw malformed();
  }
  return [...table.querySelectorAll("tr")].flatMap((row) => {
    const summary = rowSummary(row, base, startedAt);
    return summary === undefined ? [] : [summary];
  });
}

function rowSummary(row: Element, base: URL, startedAt?: number): ClarificationSummary | undefined {
  const link = row.querySelector("a[href]");
  const id = link === null ? undefined : numericParam(link, base, "clar_id");
  if (id === undefined) {
    return undefined;
  }
  const cells = row.querySelectorAll("td");
  if (cells.length !== 8) {
    throw malformed();
  }
  const time = cellText(cells.item(2));
  const subject = cellText(cells.item(6));
  return { id, subject, sentAt: clarTimestamp(time, startedAt) };
}

/** Message texts are stored upstream as `Subject: %s\n\n%s\n`
(lib/new_server_html.c unpriv_submit_clar at v3.10.3 and v3.14.0); older or foreign records
may lack the header, in which case the whole text is the body. */
export function parseClar(markup: string, id: string, startedAt?: number): Clarification {
  const doc = pageFragment(markup);
  const message = doc.querySelector("pre.message");
  const table = doc.querySelector("table.table-14");
  // HTML parsing nests bare rows into an implied tbody, so query rows as descendants.
  const timeRow = table?.querySelectorAll("tr").item(1) ?? null;
  if (message === null || timeRow === null) {
    throw malformed();
  }
  const text = message.textContent;
  const header = /^Subject: ([^\n]*)\n\n/u.exec(text);
  return {
    id,
    subject: header?.[1] ?? "",
    sentAt: clarTimestamp(cellText(timeRow.querySelectorAll("td").item(1)), startedAt),
    body: header === null ? text : text.slice(header[0].length),
  };
}

export async function resolveClars(
  context: ClarsContext,
  signal?: AbortSignal,
): Promise<ClarsFeature | undefined> {
  const isAvailable = await context.api.read(
    { action: "view-clars" },
    async (res) => {
      const markup = await legacyPage(res, "view-clars", context.credentials());
      return hasMessagesBlock(markup, context.base);
    },
    signal,
  );
  return isAvailable ? clarsFeature(context) : undefined;
}

function clarsFeature(context: ClarsContext): ClarsFeature {
  return {
    list: async (signal) =>
      await context.api.read(
        { action: "view-clars" },
        async (res) =>
          parseClars(
            await legacyPage(res, "view-clars", context.credentials()),
            context.base,
            context.startedAt,
          ),
        signal,
      ),
    read: async (id, signal) =>
      await context.api.read(
        { action: "view-clar", params: { clar_id: numericId(id, true) } },
        async (res) =>
          parseClar(
            await legacyPage(res, "view-clar", context.credentials()),
            id,
            context.startedAt,
          ),
        signal,
      ),
  };
}
