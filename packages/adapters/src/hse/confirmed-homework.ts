import type { GroupPage, Homework } from "./parse-group-page.ts";

type Confirmed = Homework & {
  readonly deadlineConfirmedAt: number | undefined;
  readonly variantConfirmedAt: number | undefined;
};

export type ConfirmedGroup = {
  readonly url: string;
  readonly homeworks: readonly Confirmed[];
  readonly partial: boolean;
};

const hasPublishedDeadline = (entry: Homework) =>
  entry.deadlineAt !== null || entry.noDeadline === true;
function reconcile(entry: Homework, old: Confirmed | undefined, now: number): Confirmed {
  const hasDeadline = hasPublishedDeadline(entry);
  const hasVariant = entry.problemNumbers !== null;
  const deadlineConfirmedAt = hasDeadline ? now : old?.deadlineConfirmedAt;
  const variantConfirmedAt = hasVariant ? now : old?.variantConfirmedAt;
  return {
    ...entry,
    deadlineAt: hasDeadline ? entry.deadlineAt : (old?.deadlineAt ?? null),
    problemNumbers: entry.problemNumbers ?? old?.problemNumbers ?? null,
    deadlineConfirmedAt,
    variantConfirmedAt,
  };
}

/** A broken tab can hide its contest ID. Carry over only work from the same confirmed group. */
export function confirmGroup(
  url: string,
  page: GroupPage,
  previous: ConfirmedGroup | null | undefined,
): ConfirmedGroup {
  const old = new Map(
    (previous?.url === url ? previous.homeworks : []).map((entry) => [entry.contestId, entry]),
  );
  const now = Date.now();
  const homeworks = page.homeworks.map((entry) => {
    const confirmed = reconcile(entry, old.get(entry.contestId), now);
    old.delete(entry.contestId);
    return confirmed;
  });
  const isPartial =
    page.partial === true ||
    page.homeworks.some((entry) => !hasPublishedDeadline(entry) || entry.problemNumbers === null);
  if (page.partial === true) {
    for (const entry of old.values()) {
      homeworks.push({ ...entry, publishedRows: [] });
    }
  }
  return { url, homeworks, partial: isPartial };
}
