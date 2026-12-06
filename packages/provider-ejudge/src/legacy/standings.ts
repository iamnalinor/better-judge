import {
  type ContestRef,
  type ContestStatus,
  problemId,
  type ProblemSummary,
  type StandingCell,
  type StandingRow,
  type Standings,
  type StandingsFeature,
} from "@better-judge/contract";

import type { Client, SessionPair } from "../client/ejudge-client.ts";
import type { ContestFlags } from "../decode/contest.ts";

import { entryUrl, malformed, optional } from "../client/validation.ts";
import { cellText, pageFragment } from "./html-document.ts";
import { legacyPage } from "./page.ts";

/** Standings availability is a fact about served content, tied to one participant, so the cache
key carries the user: a cached verdict for one account must never answer for another. */
const AVAILABILITY_TTL_MS = 60_000;
export type AvailabilityCache = Map<string, { visible: boolean; expiresAt: number }>;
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

/** Column classes come from the fancy HTML style defaults of ns_write_standings output
(csp/contests/int_standings.csp at v3.10.3 and v3.14.0, byte-identical on both stands).
Contests overriding the stand attribute templates are out of scope here. */
function columnOf(cell: Element, index: number): Column {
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
  if (cell.matches(".st_avatar, .st_extra, .st_status, .st_warns")) {
    return { kind: "ignored", index };
  }
  throw malformed();
}

function columnsOf(header: Element | null): readonly Column[] {
  const heads = header?.querySelectorAll("th");
  if (heads === undefined || heads.length === 0) {
    throw malformed();
  }
  const columns: Column[] = [];
  heads.forEach((cell, index) => {
    columns.push(columnOf(cell, index));
  });
  return columns;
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
  const header = rows.at(0);
  if (header === undefined) {
    throw malformed();
  }
  const columns = columnsOf(header);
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
        isCurrentUser: selfCount === 1 && isSelfName(name),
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
  readonly contest: (
    signal?: AbortSignal,
  ) => Promise<{ status: ContestStatus; flags: ContestFlags }>;
};

/** The disabled branch of unpriv_standings_page.csp emits only this notice below its heading. */
function isUnavailable(page: DocumentFragment): boolean {
  const notice = page.querySelector(".l14")?.querySelector(":scope > h2 + p:last-child") ?? null;
  const text = cellText(notice);
  return text === "Information is not available." || text === "Информация недоступна.";
}

async function readTable(context: StandingsContext, key: string, signal?: AbortSignal) {
  return await context.api.read(
    { action: "standings" },
    async (res) => {
      const page = pageFragment(await legacyPage(res, "standings", context.credentials()));
      const table = page.querySelector("table.standings");
      try {
        if (table === null) {
          if (!isUnavailable(page)) {
            throw malformed();
          }
        } else {
          const columns = columnsOf(table.querySelector(":scope tr"));
          columnIndex(columns, "place");
          columnIndex(columns, "team");
        }
      } catch (error) {
        context.available.delete(key);
        throw error;
      }
      context.available.set(key, {
        visible: table !== null,
        expiresAt: Date.now() + AVAILABILITY_TTL_MS,
      });
      return table;
    },
    signal,
  );
}

function standingsFeature(context: StandingsContext, key: string): StandingsFeature {
  return {
    load: async (signal) => {
      const { status, flags } = await context.contest(signal);
      const table = await readTable(context, key, signal);
      if (table === null) {
        throw malformed();
      }
      return parseStandings({
        table,
        problems: status.problems,
        selfName: context.selfName,
        selfLogin: context.selfLogin,
        frozen: flags.frozen,
        virtual: flags.virtual,
      });
    },
  };
}

export async function resolveStandings(
  context: StandingsContext,
  signal?: AbortSignal,
): Promise<StandingsFeature | undefined> {
  const key = availabilityKey(context.ref, context.userId);
  const known = context.available.get(key);
  if (known !== undefined && Date.now() < known.expiresAt) {
    return known.visible ? standingsFeature(context, key) : undefined;
  }
  return (await readTable(context, key, signal)) === null
    ? undefined
    : standingsFeature(context, key);
}
