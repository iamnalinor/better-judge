import {
  type ContestRef,
  type ContestStatus,
  isProviderError,
  problemId,
  type ProblemSummary,
  providerError,
  type StandingCell,
  type StandingRow,
  type Standings,
  type StandingsFeature,
} from "@better-judge/contract";

import type { Client, SessionPair } from "../client/ejudge-client.ts";
import type { ContestFlags } from "../decode/contest.ts";

import { entryUrl, malformed, optional } from "../client/validation.ts";
import { cellText } from "./html-document.ts";
import { legacyPage } from "./page.ts";
import { standingsPage } from "./standings-page.ts";

/** Standings availability is a fact about served content, tied to one participant, so the cache
key carries the user: a cached verdict for one account must never answer for another. */
const AVAILABILITY_TTL_MS = 60_000;
export type AvailabilityCache = Map<
  string,
  { phase: ContestStatus["phase"]; visible: boolean; expiresAt: number }
>;
export const availabilityKey = (ref: ContestRef, userId: string): string =>
  `${entryUrl(ref.instance).href}|${ref.contestId}|${userId}`;

type ColumnKind = "penalty" | "place" | "score" | "solved" | "team";
type Column =
  | { readonly kind: "ignored" | ColumnKind; readonly index: number }
  | { readonly kind: "problem"; readonly index: number; readonly shortName: string };

type ParsedRow = {
  readonly name: string;
  readonly cells: readonly StandingCell[];
  readonly penalty: number | undefined;
  readonly place: string;
  readonly score: number | undefined;
  readonly solved: number | undefined;
};

/** Column classes come from the fancy HTML style defaults in int_standings.csp. */
function columnOf(cell: Element, index: number): Column | undefined {
  if (cell.classList.contains("st_prob")) {
    return { kind: "problem", index, shortName: cellText(cell) };
  }
  if (cell.classList.contains("st_place")) {
    return { kind: "place", index };
  }
  if (cell.classList.contains("st_team")) {
    return { kind: "team", index };
  }
  if (cell.classList.contains("st_total")) {
    return { kind: "solved", index };
  }
  if (cell.classList.contains("st_score")) {
    return { kind: "score", index };
  }
  if (cell.classList.contains("st_pen")) {
    return { kind: "penalty", index };
  }
  return cell.matches(".st_avatar, .st_extra, .st_status, .st_warns")
    ? { kind: "ignored", index }
    : undefined;
}

function columnsOf(header: Element | null): readonly Column[] {
  const heads = [...(header?.querySelectorAll("th") ?? [])];
  const columns = heads.map((cell, index) => columnOf(cell, index));
  const unknown = columns.indexOf(undefined);
  // stand_team_attr can replace the class while the stock heading stays the same.
  const heading = cellText(heads[unknown] ?? null);
  if (
    unknown !== -1 &&
    (unknown !== columns.lastIndexOf(undefined) ||
      columns.some((column) => column?.kind === "team") ||
      (heading !== "User" && heading !== "Участник"))
  ) {
    throw malformed();
  }
  return columns.map((column, index) => column ?? { kind: "team", index });
}

function columnProblem(shortName: string, problems: readonly ProblemSummary[]): ProblemSummary {
  return (
    problems.find((problem) => problem.shortName === shortName) ?? {
      // A standings column without a contest-status counterpart keeps its printed label as the
      // id; such ids drive display only and never reach a network request.
      id: problemId(shortName),
      shortName,
    }
  );
}

function columnIndex(columns: readonly Column[], kind: ColumnKind): number {
  const column = columns.find((candidate) => candidate.kind === kind);
  if (column === undefined) {
    throw malformed();
  }
  return column.index;
}

function directCellText(cell: Element): string {
  return [...cell.childNodes]
    .filter((node) => node.nodeType === node.TEXT_NODE)
    .map((node) => node.textContent)
    .join("")
    .trim();
}

/** A cell carries only what the markup states. "+" and a bold score mean solved; "-" counts
failed attempts and "?" hides a frozen result — neither yields a verdict. */
function standingCell(cell: Element, problem: ProblemSummary): StandingCell | undefined {
  const bold = cell.querySelector(":scope > b");
  // Upstream renders the attempt/time details in a sibling div.
  const text = bold === null ? directCellText(cell) : cellText(bold);
  if (text === "" || text.startsWith("-") || text.startsWith("?")) {
    return undefined;
  }
  const score = /^\d+/u.exec(text)?.[0];
  if (bold !== null || text.startsWith("+")) {
    return {
      problemId: problem.id,
      verdict: { kind: "OK" },
      ...(score !== undefined && { score: Number(score) }),
    };
  }
  return score === undefined ? undefined : { problemId: problem.id, score: Number(score) };
}

function totalOf(row: Element, columns: readonly Column[], kind: ColumnKind): number | undefined {
  const column = columns.find((candidate) => candidate.kind === kind);
  if (column === undefined) {
    return undefined;
  }
  const text = cellText(row.querySelectorAll("td").item(column.index));
  if (!/^\d+$/u.test(text)) {
    throw malformed();
  }
  return Number(text);
}

/** Footers (totals, success count, percentages) print no place marker, so they are not rows. */
function participantRow(
  row: Element,
  columns: readonly Column[],
  problems: readonly ProblemSummary[],
): ParsedRow | undefined {
  const marks = row.querySelectorAll("td");
  const place = cellText(marks.item(columnIndex(columns, "place")));
  if (place === "") {
    return undefined;
  }
  const name = cellText(marks.item(columnIndex(columns, "team")));
  if (name === "" || marks.length !== columns.length) {
    throw malformed();
  }
  const cells = columns.flatMap((column) => {
    if (column.kind !== "problem") {
      return [];
    }
    const cell = standingCell(marks.item(column.index), columnProblem(column.shortName, problems));
    return cell === undefined ? [] : [cell];
  });
  return {
    name,
    place,
    solved: totalOf(row, columns, "solved"),
    score: totalOf(row, columns, "score"),
    penalty: totalOf(row, columns, "penalty"),
    cells,
  };
}

export type StandingsInput = {
  readonly table: Element;
  readonly problems: readonly ProblemSummary[];
  readonly selfName: string;
  readonly selfLogin?: string;
  readonly frozen: boolean;
  readonly virtual: boolean;
};

export function parseStandings(input: StandingsInput): Standings {
  const rows = [...input.table.querySelectorAll("tr")];
  const columns = columnsOf(rows[0] ?? null);
  columnIndex(columns, "place");
  columnIndex(columns, "team");
  const people = rows.slice(1).flatMap((row) => {
    const person = participantRow(row, columns, input.problems);
    return person === undefined ? [] : [person];
  });
  const isSelfName = (name: string) => name === input.selfName || name === input.selfLogin;
  const selfCount = people.filter((person) => isSelfName(person.name)).length;
  const problemColumns = columns.flatMap((column) =>
    column.kind === "problem" ? [columnProblem(column.shortName, input.problems)] : [],
  );
  return {
    problems: problemColumns,
    frozen: input.frozen,
    virtual: input.virtual,
    rows: people.map(
      ({ name, cells, place, solved, score, penalty }): StandingRow => ({
        displayName: name,
        // stand_use_login is not exposed. A login alone may be another participant's name.
        isCurrentUser: selfCount === 1 && name === input.selfName,
        cells,
        ...optional("place", place),
        ...optional("solved", solved),
        ...optional("score", score),
        ...optional("penalty", penalty),
      }),
    ),
  };
}

export type StandingsContext = {
  readonly api: Client;
  readonly credentials: () => SessionPair;
  readonly ref: ContestRef;
  readonly userId: string;
  readonly selfName: string;
  readonly selfLogin: string;
  readonly available: AvailabilityCache;
  readonly onHidden: () => void;
  readonly contest: (
    signal?: AbortSignal,
  ) => Promise<{ status: ContestStatus; flags: ContestFlags }>;
};

async function readTable(
  context: StandingsContext,
  { key, phase }: { key: string; phase: ContestStatus["phase"] },
  signal?: AbortSignal,
) {
  return await context.api.read(
    { action: "standings" },
    async (res) => {
      try {
        const markup = await legacyPage(res, "standings", context.credentials());
        const page = standingsPage(markup, phase);
        if (page.kind === "notStarted") {
          // A virtual start can make the table available immediately.
          context.available.delete(key);
        } else {
          context.available.set(key, {
            phase,
            visible: page.kind === "available",
            expiresAt: Date.now() + AVAILABILITY_TTL_MS,
          });
        }
        return page.kind === "available" ? page : null;
      } catch (error) {
        if (
          res.status >= 200 &&
          res.status < 300 &&
          isProviderError(error) &&
          error.kind === "protocol"
        ) {
          context.available.delete(key);
        }
        throw error;
      }
    },
    signal,
  );
}

export function standingsFeature(context: StandingsContext): StandingsFeature {
  const key = availabilityKey(context.ref, context.userId);
  return {
    load: async (signal) => {
      const { status, flags } = await context.contest(signal);
      const page = await readTable(context, { key, phase: status.phase }, signal);
      if (page === null) {
        context.onHidden();
        throw providerError({ kind: "forbidden", retryable: false }, "standings unavailable");
      }
      // login-json may omit the display name. unpriv_header.csp supplies it on
      // the same page, including when a different participant is named after our login.
      const suffix = ` [${status.title}]: ${page.heading}`;
      const selfName = page.title.endsWith(suffix)
        ? page.title.slice(0, -suffix.length)
        : context.selfName;
      return parseStandings({
        table: page.table,
        problems: status.problems,
        selfName,
        selfLogin: context.selfLogin,
        frozen: flags.frozen ?? page.frozen,
        virtual: flags.virtual,
      });
    },
  };
}

export async function hasStandingsPage(
  context: StandingsContext,
  phase: ContestStatus["phase"],
  signal?: AbortSignal,
): Promise<boolean> {
  const key = availabilityKey(context.ref, context.userId);
  const known = context.available.get(key);
  return phase !== "notStarted" &&
    known !== undefined &&
    known.phase === phase &&
    Date.now() < known.expiresAt
    ? known.visible
    : (await readTable(context, { key, phase }, signal)) !== null;
}
