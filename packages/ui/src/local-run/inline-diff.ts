import { lcsEdits } from "./lcs.ts";

export type DiffSegment = {
  readonly text: string;
  readonly highlight: boolean;
};

const MAX_INLINE_LENGTH = 2000;
const MAX_PAIR_DP_CELLS = 65_536;
const MIN_SIMILARITY = 50;
const MIN_SIMILARITY_LEAD = 10;

export type ChangedLine = {
  readonly rowIndex: number;
  readonly text: string;
};

const splitInline = (
  text: string,
  prefixLen: number,
  suffixLen: number,
): readonly DiffSegment[] => [
  { text: text.slice(0, prefixLen), highlight: false },
  { text: text.slice(prefixLen, text.length - suffixLen), highlight: true },
  { text: text.slice(text.length - suffixLen), highlight: false },
];

// A code point above the BMP at offset - 1 occupies both sides of this boundary.
const isInsideSurrogatePair = (text: string, offset: number): boolean =>
  (text.codePointAt(offset - 1) ?? 0) > 0xff_ff;

const commonPrefixLength = (deletedText: string, insertedText: string): number => {
  let prefix = 0;
  while (
    prefix < deletedText.length &&
    prefix < insertedText.length &&
    deletedText[prefix] === insertedText[prefix]
  ) {
    prefix += 1;
  }
  if (isInsideSurrogatePair(deletedText, prefix) || isInsideSurrogatePair(insertedText, prefix)) {
    prefix -= 1;
  }
  return prefix;
};

const commonSuffixLength = (deletedText: string, insertedText: string, prefix: number): number => {
  let suffix = 0;
  while (
    suffix < deletedText.length - prefix &&
    suffix < insertedText.length - prefix &&
    deletedText[deletedText.length - 1 - suffix] === insertedText[insertedText.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  if (
    isInsideSurrogatePair(deletedText, deletedText.length - suffix) ||
    isInsideSurrogatePair(insertedText, insertedText.length - suffix)
  ) {
    suffix -= 1;
  }
  return suffix;
};

const commonEdges = (before: string, after: string) => {
  const prefix = commonPrefixLength(before, after);
  const suffix = commonSuffixLength(before, after, prefix);
  return { prefix, suffix };
};

type SegmentBuffer = { text: string; readonly highlight: boolean };

const appendSegment = (segments: SegmentBuffer[], text: string, isHighlighted: boolean): void => {
  const last = segments.at(-1);
  if (last?.highlight === isHighlighted) {
    last.text += text;
  } else {
    segments.push({ text, highlight: isHighlighted });
  }
};

const diffInterior = (before: readonly string[], after: readonly string[]) => {
  const deleted: SegmentBuffer[] = [];
  const added: SegmentBuffer[] = [];
  const edits = lcsEdits(before, after, {
    start: 0,
    endA: before.length,
    endB: after.length,
  });
  for (const { kind, text } of edits) {
    if (kind !== "add") {
      appendSegment(deleted, text, kind === "del");
    }
    if (kind !== "del") {
      appendSegment(added, text, kind === "add");
    }
  }
  return { deleted, added };
};

const codePoints = (text: string): readonly string[] => {
  // eslint-disable-next-line @typescript-eslint/no-misused-spread -- Match the code-point boundaries used by commonEdges.
  return [...text];
};

const diffMatchedPair = (
  before: string,
  after: string,
  canSpendCells: (cells: number) => boolean,
): { readonly deleted: readonly DiffSegment[]; readonly added: readonly DiffSegment[] } => {
  const { prefix, suffix } = commonEdges(before, after);
  const deleted = codePoints(before.slice(prefix, before.length - suffix));
  const added = codePoints(after.slice(prefix, after.length - suffix));
  const cells = (deleted.length + 1) * (added.length + 1);
  if (
    deleted.length === 0 ||
    added.length === 0 ||
    cells > MAX_PAIR_DP_CELLS ||
    !canSpendCells(cells)
  ) {
    return {
      deleted: splitInline(before, prefix, suffix),
      added: splitInline(after, prefix, suffix),
    };
  }

  const middle = diffInterior(deleted, added);
  return {
    deleted: [
      { text: before.slice(0, prefix), highlight: false },
      ...middle.deleted,
      { text: before.slice(before.length - suffix), highlight: false },
    ],
    added: [
      { text: after.slice(0, prefix), highlight: false },
      ...middle.added,
      { text: after.slice(after.length - suffix), highlight: false },
    ],
  };
};

const similarity = (before: string, after: string): number => {
  if (before.length === 0 || after.length === 0) {
    return 0;
  }
  const { prefix, suffix } = commonEdges(before, after);
  return Math.floor((100 * (prefix + suffix)) / Math.max(before.length, after.length));
};

type Candidate = {
  readonly index: number;
  readonly score: number;
  readonly runnerUp: number;
};

const consider = (best: Candidate | undefined, index: number, score: number): Candidate =>
  best === undefined || score > best.score
    ? { index, score, runnerUp: best?.score ?? 0 }
    : { ...best, runnerUp: Math.max(best.runnerUp, score) };

const comparableText = ({ text }: ChangedLine): string =>
  text.length <= MAX_INLINE_LENGTH ? text.trim() : "";

const findCandidates = (deleted: readonly ChangedLine[], added: readonly ChangedLine[]) => {
  const before = deleted.map((line) => comparableText(line));
  const after = added.map((line) => comparableText(line));
  const fromDeleted: Candidate[] = [];
  const fromAdded: Candidate[] = [];

  for (const [delIndex, delText] of before.entries()) {
    for (const [insertedIndex, insertedText] of after.entries()) {
      const score = similarity(delText, insertedText);
      fromDeleted[delIndex] = consider(fromDeleted[delIndex], insertedIndex, score);
      fromAdded[insertedIndex] = consider(fromAdded[insertedIndex], delIndex, score);
    }
  }
  return { fromDeleted, fromAdded };
};

const isConfident = (match: Candidate | undefined): match is Candidate =>
  match !== undefined &&
  match.score >= MIN_SIMILARITY &&
  match.score - match.runnerUp >= MIN_SIMILARITY_LEAD;

/** Highlights character changes for mutual best matches within a budgeted changed block. */
export const highlightInlineBlock = (
  deleted: readonly ChangedLine[],
  added: readonly ChangedLine[],
  canSpendCells: (cells: number) => boolean,
): readonly { readonly rowIndex: number; readonly segments: readonly DiffSegment[] }[] => {
  const { fromDeleted, fromAdded } = findCandidates(deleted, added);
  return deleted.flatMap((line, delIndex) => {
    const match = fromDeleted[delIndex];
    if (!isConfident(match)) {
      return [];
    }
    const reverse = fromAdded[match.index];
    const inserted = added[match.index];
    if (inserted === undefined || !isConfident(reverse) || reverse.index !== delIndex) {
      return [];
    }
    const segments = diffMatchedPair(line.text, inserted.text, canSpendCells);
    return [
      { rowIndex: line.rowIndex, segments: segments.deleted },
      { rowIndex: inserted.rowIndex, segments: segments.added },
    ];
  });
};
