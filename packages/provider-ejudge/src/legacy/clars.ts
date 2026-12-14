import {
  type Clarification,
  type ClarificationSummary,
  type ClarificationTime,
  type ClarsFeature,
  providerError,
} from "@better-judge/contract";

import type { Client, SessionPair } from "../client/ejudge-client.ts";

import { malformed, numericId } from "../client/validation.ts";
import { cellText, numericParam, pageFragment } from "./html-document.ts";
import { legacyPage } from "./page.ts";

export type ClarsContext = {
  readonly api: Client;
  readonly credentials: () => SessionPair;
  /** Entry URL used to resolve link parameters in the served pages. */
  readonly base: URL;
  readonly beginRead: () => () => void;
  readonly startedAt: () => number | undefined;
};

function messagesTable(markup: string, base: URL): Element | null {
  const page = pageFragment(markup);
  const area = page.querySelector("td#probNavTaskArea")?.querySelector(":scope > div") ?? null;
  if (area === null) {
    throw malformed();
  }
  // With disable_clars, unpriv_main_page.csp leaves the task area empty.
  if (area.children.length === 0 && cellText(area) === "") {
    return null;
  }
  const table = area.querySelector(":scope > table.table");
  const hasToggle = [...area.querySelectorAll("a[href]")].some((link) => {
    const mode = numericParam(link, base, "all_clars");
    return mode === "0" || mode === "1";
  });
  if (!hasToggle || table?.querySelector(":scope tr")?.querySelectorAll("th.b1").length !== 8) {
    throw malformed();
  }
  return table;
}

const ELAPSED = /^(-?)(\d+):([0-5]\d):([0-5]\d)$/u;
const WALL_CLOCK = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/u;

export function clarTime(text: string, startedAt?: number): ClarificationTime {
  const elapsed = ELAPSED.exec(text);
  if (elapsed !== null) {
    if (startedAt !== undefined) {
      const sign = elapsed[1] === "-" ? -1 : 1;
      const seconds = Number(elapsed[2]) * 3600 + Number(elapsed[3]) * 60 + Number(elapsed[4]);
      return { sentAt: startedAt + sign * seconds * 1000 };
    }
    return { serverTime: { text } };
  }
  // eJudge uses its local zone for astronomical time and sends no offset with the timestamp.
  if (WALL_CLOCK.test(text)) {
    return { serverTime: { text } };
  }
  throw malformed();
}

export function parseClars(
  markup: string,
  base: URL,
  startedAt?: number,
): readonly ClarificationSummary[] | undefined {
  const table = messagesTable(markup, base);
  if (table === null) {
    return undefined;
  }
  return [...table.querySelectorAll("tr")].slice(1).map((row) => {
    const cells = row.querySelectorAll("td");
    if (cells.length !== 8) {
      throw malformed();
    }
    // A read clarification attached to a submission may link only to its run_id.
    const id = numericId(cellText(cells.item(0)), true);
    return {
      id,
      subject: cellText(cells.item(6)),
      ...clarTime(cellText(cells.item(2)), startedAt),
    };
  });
}

/** unpriv_clar_page.csp prints the stored subject separately from the message text. */
export function parseClar(markup: string, id: string, startedAt?: number): Clarification {
  const doc = pageFragment(markup);
  const message = doc.querySelector("pre.message");
  const fields = [...(doc.querySelector("table.table-14")?.querySelectorAll(":scope tr") ?? [])];
  const value = (index: number) => fields[index]?.querySelectorAll("td").item(1) ?? null;
  const time = value(1);
  const subject = value(5);
  if (message === null || time === null || subject === null || cellText(value(0)) !== id) {
    throw malformed();
  }
  const text = message.textContent;
  const header = /^Subject: [^\n]*\n\n/u.exec(text);
  return {
    id,
    subject: cellText(subject),
    ...clarTime(cellText(time), startedAt),
    body: header === null ? text : text.slice(header[0].length),
  };
}

export async function hasClarsPage(context: ClarsContext, signal?: AbortSignal): Promise<boolean> {
  return await context.api.read(
    { action: "view-clars" },
    async (res) => {
      const markup = await legacyPage(res, "view-clars", context.credentials());
      return messagesTable(markup, context.base) !== null;
    },
    signal,
  );
}

export function clarsFeature(context: ClarsContext): ClarsFeature {
  return {
    list: async (signal) => {
      const onHidden = context.beginRead();
      const entries = await context.api.read(
        { action: "view-clars", params: { all_clars: "1" } },
        async (res) =>
          parseClars(
            await legacyPage(res, "view-clars", context.credentials()),
            context.base,
            context.startedAt(),
          ),
        signal,
      );
      if (entries === undefined) {
        onHidden();
        throw providerError({ kind: "forbidden", retryable: false }, "clarifications unavailable");
      }
      return entries;
    },
    read: async (id, signal) =>
      await context.api.read(
        { action: "view-clar", params: { clar_id: numericId(id, true) } },
        async (res) =>
          parseClar(
            await legacyPage(res, "view-clar", context.credentials()),
            id,
            context.startedAt(),
          ),
        signal,
      ),
  };
}
