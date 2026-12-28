import {
  type Clarification,
  type ClarificationList,
  type ClarificationSummary,
  type ClarificationTime,
  type ClarsFeature,
  type ProblemSummary,
  providerError,
} from "@better-judge/contract";

import type { Client, SessionPair } from "../client/ejudge-client.ts";
import type { ContestState } from "../session/contest-status.ts";

import { malformed, numericId } from "../client/validation.ts";
import { cellText, numericParam, pageFragment } from "./html-document.ts";
import { legacyPage } from "./page.ts";

export type ClarsContext = {
  readonly api: Client;
  readonly credentials: () => SessionPair;
  /** Entry URL used to resolve link parameters in the served pages. */
  readonly base: URL;
  readonly beginRead: () => () => void;
  readonly contest: () => ContestState;
};

type Known = {
  readonly base: URL;
  readonly startedAt?: number | undefined;
  readonly problems?: readonly ProblemSummary[];
};

function messagesTable(page: ParentNode, base: URL): Element | null {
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

const NO_SUBJECT = "(no subject)";

/** eJudge has no field for the problem: it puts the short name before the subject. */
function subjectOf(
  text: string,
  problems: readonly ProblemSummary[] = [],
): Pick<ClarificationSummary, "problemId" | "subject"> {
  const problem = problems.find(({ shortName }) => text.startsWith(`${shortName}: `));
  const subject = problem === undefined ? text : text.slice(problem.shortName.length + 2);
  return {
    subject: subject === NO_SUBJECT ? "" : subject,
    ...(problem !== undefined && { problemId: problem.id }),
  };
}

/** Names of the jury and of everybody are in bold and follow the locale; a login is plain text. */
function kindOf(from: Element, to: Element): ClarificationSummary["kind"] {
  if (from.querySelector("b") === null) {
    return "question";
  }
  return to.querySelector("b") === null ? "personal" : "announcement";
}

function parseRow(row: Element, { problems, startedAt }: Known): ClarificationSummary {
  const cells = row.querySelectorAll("td");
  if (cells.length !== 8) {
    throw malformed();
  }
  const kind = kindOf(cells.item(4), cells.item(5));
  const flags = cellText(cells.item(1));
  return {
    // A read clarification attached to a submission may link only to its run_id.
    id: numericId(cellText(cells.item(0)), true),
    kind,
    isUnread: kind !== "question" && flags.includes("N"),
    isAnswered: kind === "question" && flags.includes("A"),
    ...subjectOf(cellText(cells.item(6)), problems),
    ...clarTime(cellText(cells.item(2)), startedAt),
  };
}

const VIEW_CLAR_SUBMIT = "141";

/** The participant's menu links to the form while the contest accepts questions. */
const hasAskLink = (page: ParentNode, base: URL): boolean =>
  [...page.querySelectorAll("a[href]")].some(
    (link) => numericParam(link, base, "action") === VIEW_CLAR_SUBMIT,
  );

export function parseClars(markup: string, known: Known): ClarificationList | undefined {
  const page = pageFragment(markup);
  const table = messagesTable(page, known.base);
  if (table === null) {
    return undefined;
  }
  return {
    canAsk: hasAskLink(page, known.base),
    messages: [...table.querySelectorAll("tr")].slice(1).map((row) => parseRow(row, known)),
  };
}

/** The judge's reply form puts the question, every line after "> ", and an empty line before the answer. */
function splitQuote(text: string): Pick<Clarification, "body" | "quote"> {
  const lines = text.split("\n");
  const end = lines.findIndex((line) => line !== ">" && !line.startsWith("> "));
  if (end <= 0 || lines[end] !== "") {
    return { body: text };
  }
  return {
    body: lines.slice(end + 1).join("\n"),
    quote: lines
      .slice(0, end)
      .map((line) => line.slice(2))
      .join("\n"),
  };
}

function messageBody(body: string, sender: Element | null): Pick<Clarification, "body" | "quote"> {
  return (sender?.querySelector("b") ?? null) === null ? { body } : splitQuote(body);
}

/** unpriv_clar_page.csp prints the stored subject separately from the message text. */
export function parseClar(
  markup: string,
  id: string,
  { problems, startedAt }: Omit<Known, "base"> = {},
): Clarification {
  const doc = pageFragment(markup);
  const message = doc.querySelector("pre.message");
  const fields = [...(doc.querySelector("table.table-14")?.querySelectorAll(":scope tr") ?? [])];
  const value = (index: number) => fields[index]?.querySelectorAll("td").item(1) ?? null;
  const time = value(1);
  const subject = value(5);
  if (message === null || time === null || subject === null || cellText(value(0)) !== id) {
    throw malformed();
  }
  const text = message.textContent.replaceAll("\r\n", "\n");
  const header = /^Subject: [^\n]*\n\n/u.exec(text);
  const body = header === null ? text : text.slice(header[0].length);
  const sender = value(3);
  return {
    id,
    ...subjectOf(cellText(subject), problems),
    ...clarTime(cellText(time), startedAt),
    ...messageBody(body, sender),
  };
}

export async function hasClarsPage(context: ClarsContext, signal?: AbortSignal): Promise<boolean> {
  return await context.api.read(
    { action: "view-clars" },
    async (res) => {
      const markup = await legacyPage(res, "view-clars", context.credentials());
      return messagesTable(pageFragment(markup), context.base) !== null;
    },
    signal,
  );
}

type ClarReads = Pick<ClarsFeature, "list" | "read">;

/** `api` lets a search bound its own requests. */
export function clarReads(context: ClarsContext, api: Client = context.api): ClarReads {
  const known = (): Known => ({
    base: context.base,
    problems: context.contest().status.problems,
    startedAt: context.contest().flags.startedAt,
  });
  return {
    list: async (signal) => {
      const onHidden = context.beginRead();
      const entries = await api.read(
        { action: "view-clars", params: { all_clars: "1" } },
        async (res) =>
          parseClars(await legacyPage(res, "view-clars", context.credentials()), known()),
        signal,
      );
      if (entries === undefined) {
        onHidden();
        throw providerError({ kind: "forbidden", retryable: false }, "clarifications unavailable");
      }
      // After the end the menu can still link to the form, but only for appeals.
      return context.contest().status.phase === "finished"
        ? { ...entries, canAsk: false }
        : entries;
    },
    read: async (id, signal) =>
      await api.read(
        { action: "view-clar", params: { clar_id: numericId(id, true) } },
        async (res) =>
          parseClar(await legacyPage(res, "view-clar", context.credentials()), id, known()),
        signal,
      ),
  };
}
