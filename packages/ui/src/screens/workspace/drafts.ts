import { useState } from "react";

import {
  type ContestRef,
  type Language,
  type LanguageFamily,
  languageId,
  type LanguageId,
  type ProblemId,
} from "@better-judge/contract";

import { readWorkspaceItem, workspaceKey } from "./workspace-storage.ts";

export type ProblemDraft = {
  readonly code: string;
  readonly languageId?: LanguageId;
  /** The language of a file uploaded before the language list. It outranks `languageId` until the list arrives. */
  readonly uploadedFamily?: LanguageFamily;
};

export type SplitSizes = {
  readonly listW: number;
  readonly stmtW: number;
  readonly bottomH: number;
};

export const DEFAULT_SPLIT: SplitSizes = { listW: 340, stmtW: 420, bottomH: 330 };
export const SPLIT_LIMITS = {
  listW: { min: 220, max: 480 },
  stmtW: { min: 280, max: 1800 },
  bottomH: { min: 140, max: 580 },
};
const SPLIT_STORAGE_KEY = "bj:workspace-split";

export const clampSplitSize = (key: keyof SplitSizes, value: number): number => {
  const { max, min } = SPLIT_LIMITS[key];
  return Math.max(min, Math.min(max, value));
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

export const buildDraftKey = (ref: ContestRef, problemId: ProblemId, userId: string): string =>
  workspaceKey("draft", ref, problemId, userId);

export const loadProblemDraft = (storageKey: string): null | ProblemDraft => {
  try {
    const raw = readWorkspaceItem(storageKey);
    if (raw === null) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || typeof parsed["code"] !== "string") {
      return null;
    }
    const rawLang = parsed["languageId"];
    const rawFamily = parsed["uploadedFamily"];
    return {
      code: parsed["code"] === LEGACY_PYTHON_STARTER ? STARTER_TEMPLATES.python : parsed["code"],
      ...(typeof rawLang === "string" && rawLang.length > 0 && { languageId: languageId(rawLang) }),
      ...(isLanguageFamily(rawFamily) && { uploadedFamily: rawFamily }),
    };
  } catch {
    return null;
  }
};

export const saveProblemDraft = (storageKey: string, draft: ProblemDraft): void => {
  try {
    localStorage.setItem(storageKey, JSON.stringify(draft));
  } catch {
    // Ignore storage quota or privacy-mode errors so editing stays uninterrupted.
  }
};

export const loadSplitSizes = (): SplitSizes => {
  try {
    const raw = localStorage.getItem(SPLIT_STORAGE_KEY);
    if (raw === null) {
      return DEFAULT_SPLIT;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return DEFAULT_SPLIT;
    }
    const getSize = (key: keyof SplitSizes): number => {
      const value = parsed[key];
      return typeof value === "number" && Number.isFinite(value)
        ? clampSplitSize(key, value)
        : DEFAULT_SPLIT[key];
    };
    return { listW: getSize("listW"), stmtW: getSize("stmtW"), bottomH: getSize("bottomH") };
  } catch {
    return DEFAULT_SPLIT;
  }
};

export const saveSplitSizes = (sizes: SplitSizes): void => {
  try {
    localStorage.setItem(SPLIT_STORAGE_KEY, JSON.stringify(sizes));
  } catch {
    // Ignore storage quota errors.
  }
};

const LEGACY_PYTHON_STARTER = "def main():\n    \n\n\nmain()\n";

const STARTER_TEMPLATES: Readonly<Record<LanguageFamily, string>> = {
  c: "#include <stdio.h>\n\nint main(void)\n{\n    \n    return 0;\n}\n",
  cpp: "#include <iostream>\n\nint main()\n{\n    \n    return 0;\n}\n",
  python: "def main():\n    pass\n\n\nmain()\n",
};

const isLanguageFamily = (value: unknown): value is LanguageFamily =>
  typeof value === "string" && Object.hasOwn(STARTER_TEMPLATES, value);

export const starterTemplate = (language: Language | undefined): string => {
  const family = language?.toolchain?.family;
  return family === undefined ? "" : STARTER_TEMPLATES[family];
};

export const isStarterTemplate = (code: string): boolean =>
  Object.values(STARTER_TEMPLATES).includes(code);

export type WorkspaceDraftState = ProblemDraft & { readonly key: string };

type StoredDraftState = Omit<WorkspaceDraftState, "code"> & { readonly code: string | undefined };

export const useProblemDraft = (
  draftKey: string,
): {
  readonly draft: StoredDraftState;
  readonly setCode: (code: string) => void;
  /** Keeps the family of a file uploaded before the language list until `settleUpload`. */
  readonly holdUpload: (code: string, uploadedFamily: LanguageFamily) => void;
  readonly setLanguageId: (id: LanguageId, code: string) => void;
  /** Ends the wait of an uploaded file for the language list; `id` is the language it switched to. */
  readonly settleUpload: (id: LanguageId | undefined) => void;
} => {
  const [draft, setDraft] = useState<StoredDraftState>({ key: "", code: undefined });
  if (draftKey.length > 0 && draft.key !== draftKey) {
    setDraft({ code: undefined, ...loadProblemDraft(draftKey), key: draftKey });
  }
  const update = (change: (prev: Omit<StoredDraftState, "key">) => ProblemDraft): void => {
    setDraft(({ key, ...prev }) => {
      const next = change(prev);
      if (draftKey.length > 0) {
        saveProblemDraft(draftKey, next);
      }
      return { ...next, key };
    });
  };
  return {
    draft,
    setCode: (code) => {
      update((prev) => ({ ...prev, code }));
    },
    holdUpload: (code, uploadedFamily) => {
      update((prev) => ({ ...prev, code, uploadedFamily }));
    },
    setLanguageId: (id, code) => {
      update(() => ({ code, languageId: id }));
    },
    settleUpload: (id) => {
      update(({ code = "", languageId: previousId }) => {
        const settledId = id ?? previousId;
        return { code, ...(settledId !== undefined && { languageId: settledId }) };
      });
    },
  };
};
