import type { AdapterContext } from "@better-judge/contract";

import type { ConfirmedGroup } from "./confirmed-homework.ts";

export type DeadlineStorage = Pick<Storage, "getItem" | "removeItem" | "setItem">;

type Entry = ConfirmedGroup["homeworks"][number];

const isTime = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  value <= 253_402_300_799_999;

const isContestId = (value: unknown): value is string =>
  typeof value === "string" && /^[1-9]\d*$/u.test(value);

function restoreEntry(value: unknown): Entry | undefined {
  if (typeof value !== "object" || value === null) {
    return;
  }
  const { contestId, deadlineAt, noDeadline, deadlineConfirmedAt } = value as Record<
    string,
    unknown
  >;
  const isMissing = deadlineAt === null;
  if (
    noDeadline !== isMissing ||
    !isContestId(contestId) ||
    !isTime(deadlineConfirmedAt) ||
    deadlineConfirmedAt > Date.now() ||
    (deadlineAt !== null && !isTime(deadlineAt))
  ) {
    return;
  }
  return {
    contestId,
    deadlineAt,
    deadlineConfirmedAt,
    ...(noDeadline && { noDeadline: true as const }),
    deadlineStale: true,
    title: "",
    problemNumbers: null,
    publishedRows: [],
    variantStale: true,
    variantConfirmedAt: undefined,
  };
}

function restoreGroup(raw: string, urls: readonly string[]): ConfirmedGroup | undefined {
  const { url, homeworks: items } = JSON.parse(raw) as Record<string, unknown>;
  if (typeof url !== "string" || !urls.includes(url) || !Array.isArray(items)) {
    return;
  }
  const homeworks: Entry[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const entry = restoreEntry(item);
    if (entry === undefined || seen.has(entry.contestId)) {
      return;
    }
    homeworks.push(entry);
    seen.add(entry.contestId);
  }
  return { url, homeworks, partial: true, hasBrokenTabs: false };
}

/** Only public deadline fields leave memory. The participant ID scopes them without a login or name. */
export function deadlineCache(
  storage: DeadlineStorage | undefined,
  { instance: { origin }, user }: AdapterContext,
  candidates: readonly string[],
): {
  readonly read: () => ConfirmedGroup | undefined;
  readonly write: (group: ConfirmedGroup | null) => void;
} {
  const key = `bj:hse:deadlines:v1:${JSON.stringify([origin, user.id])}`;
  return {
    read: (): ConfirmedGroup | undefined => {
      try {
        const raw = storage?.getItem(key);
        if (typeof raw === "string") {
          return restoreGroup(
            raw,
            candidates.map((group) => new URL(`/hse/${group}/`, origin).href),
          );
        }
      } catch {
        // Storage can be blocked or contain data from an interrupted write.
      }
      return undefined;
    },
    write: (group: ConfirmedGroup | null): void => {
      if (storage === undefined) {
        return;
      }
      const homeworks = group?.homeworks.flatMap(
        ({ contestId, deadlineAt, noDeadline, deadlineConfirmedAt }) =>
          deadlineConfirmedAt === undefined
            ? []
            : { contestId, deadlineAt, noDeadline: noDeadline === true, deadlineConfirmedAt },
      );
      try {
        if (homeworks !== undefined && homeworks.length > 0) {
          storage.setItem(key, JSON.stringify({ url: group?.url, homeworks }));
        } else if (storage.getItem(key) !== null) {
          storage.removeItem(key);
        }
      } catch {
        // An unavailable cache must not invalidate a successful publication.
      }
    },
  };
}
