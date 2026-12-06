import {
  type ContestRef,
  languageId,
  type LanguageId,
  type ProblemId,
} from "@better-judge/contract";

export type ProblemDraft = {
  readonly code: string;
  readonly languageId?: LanguageId;
};

export type SplitSizes = {
  readonly listW: number;
  readonly stmtW: number;
  readonly bottomH: number;
};

export const DEFAULT_SPLIT: SplitSizes = { listW: 340, stmtW: 420, bottomH: 300 };
const SPLIT_STORAGE_KEY = "bj:workspace-split";

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** Builds a secret-free localStorage key scoped to (origin, contestId, problemId, userId). */
export const buildDraftKey = (ref: ContestRef, problemId: ProblemId, userId: string): string =>
  `bj:draft:${encodeURIComponent(ref.instance.origin)}:${encodeURIComponent(ref.contestId)}:${encodeURIComponent(problemId)}:${encodeURIComponent(userId)}`;

export const loadProblemDraft = (storageKey: string): null | ProblemDraft => {
  if (typeof localStorage === "undefined") {
    return null;
  }
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw === null) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || typeof parsed["code"] !== "string") {
      return null;
    }
    const rawLang = parsed["languageId"];
    return {
      code: parsed["code"],
      ...(typeof rawLang === "string" && rawLang.length > 0 && { languageId: languageId(rawLang) }),
    };
  } catch {
    return null;
  }
};

export const saveProblemDraft = (storageKey: string, draft: ProblemDraft): void => {
  if (typeof localStorage === "undefined") {
    return;
  }
  try {
    localStorage.setItem(storageKey, JSON.stringify(draft));
  } catch {
    // Ignore storage quota or privacy-mode errors so editing stays uninterrupted.
  }
};

export const loadSplitSizes = (): SplitSizes => {
  if (typeof localStorage === "undefined") {
    return DEFAULT_SPLIT;
  }
  try {
    const raw = localStorage.getItem(SPLIT_STORAGE_KEY);
    if (raw === null) {
      return DEFAULT_SPLIT;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return DEFAULT_SPLIT;
    }
    return {
      listW:
        typeof parsed["listW"] === "number"
          ? clamp(parsed["listW"], 220, 480)
          : DEFAULT_SPLIT.listW,
      stmtW:
        typeof parsed["stmtW"] === "number"
          ? clamp(parsed["stmtW"], 280, 1800)
          : DEFAULT_SPLIT.stmtW,
      bottomH:
        typeof parsed["bottomH"] === "number"
          ? clamp(parsed["bottomH"], 140, 560)
          : DEFAULT_SPLIT.bottomH,
    };
  } catch {
    return DEFAULT_SPLIT;
  }
};

export const saveSplitSizes = (sizes: SplitSizes): void => {
  if (typeof localStorage === "undefined") {
    return;
  }
  try {
    localStorage.setItem(SPLIT_STORAGE_KEY, JSON.stringify(sizes));
  } catch {
    // Ignore storage quota errors.
  }
};
