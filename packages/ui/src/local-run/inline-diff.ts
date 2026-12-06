export type DiffSegment = {
  readonly text: string;
  readonly highlight: boolean;
};

const MAX_INLINE_LENGTH = 2000;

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

export const computeInlinePair = (
  deletedText: string,
  insertedText: string,
): null | { readonly del: readonly DiffSegment[]; readonly add: readonly DiffSegment[] } => {
  if (deletedText.length > MAX_INLINE_LENGTH || insertedText.length > MAX_INLINE_LENGTH) {
    return null;
  }
  const prefix = commonPrefixLength(deletedText, insertedText);
  const suffix = commonSuffixLength(deletedText, insertedText, prefix);
  return {
    del: splitInline(deletedText, prefix, suffix),
    add: splitInline(insertedText, prefix, suffix),
  };
};
