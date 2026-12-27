import { skipToken, useQuery } from "@tanstack/react-query";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  type ContestRef,
  type Language,
  type LanguageFamily,
  languageId,
  type LanguageId,
  type ProblemId,
} from "@better-judge/contract";

import { useContestApp } from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { readWorkspaceItem, workspaceKey } from "./workspace-storage.ts";

export type ProblemDraft = {
  readonly isStarter?: true;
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

const storedCode = (code: string, record: Record<string, unknown>): ProblemDraft => {
  if (record["version"] === undefined && code === LEGACY_PYTHON_STARTER) {
    return { code: STARTER_TEMPLATES.python, isStarter: true };
  }
  return { code, ...(record["isStarter"] === true && { isStarter: true }) };
};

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
      ...storedCode(parsed["code"], parsed),
      ...(typeof rawLang === "string" && rawLang.length > 0 && { languageId: languageId(rawLang) }),
      ...(isLanguageFamily(rawFamily) && { uploadedFamily: rawFamily }),
    };
  } catch {
    return null;
  }
};

export const saveProblemDraft = (storageKey: string, draft: ProblemDraft): "failed" | "saved" => {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ ...draft, version: 2 }));
    return "saved";
  } catch {
    return "failed";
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

export type WorkspaceDraftState = ProblemDraft & { readonly key: string };

export type UploadDraftUpdate = {
  readonly code: string;
  readonly languageId?: LanguageId;
  readonly uploadedFamily?: LanguageFamily;
};

type StoredDraftState = Omit<WorkspaceDraftState, "code"> & { readonly code: string | undefined };

// Scoped under contestScope so logout removes in-memory unsaved drafts with the rest of private data.
const unsavedDraftsKey = (ref: ContestRef) =>
  [...contestQueryKeys.contestScope(ref), "unsavedDrafts"] as const;

const useDraftStorage = (contestRef: ContestRef) => {
  type UnsavedDraftMap = Readonly<Record<string, ProblemDraft>>;
  const { queryClient } = useContestApp();
  const cacheKey = useMemo(() => unsavedDraftsKey(contestRef), [contestRef]);
  useQuery<UnsavedDraftMap>({ queryKey: cacheKey, queryFn: skipToken, gcTime: Infinity });

  const readDraft = (key: string): null | ProblemDraft => {
    const cached = queryClient.getQueryData<UnsavedDraftMap>(cacheKey);
    return cached !== undefined && Object.hasOwn(cached, key)
      ? (cached[key] ?? null)
      : loadProblemDraft(key);
  };

  const persistDraft = useCallback(
    (key: string, next: ProblemDraft): void => {
      const current = queryClient.getQueryData<UnsavedDraftMap>(cacheKey);
      if (saveProblemDraft(key, next) === "saved") {
        if (current !== undefined && Object.hasOwn(current, key)) {
          const { [key]: _removed, ...rest } = current;
          queryClient.setQueryData<UnsavedDraftMap>(cacheKey, rest);
        }
        return;
      }
      queryClient.setQueryData<UnsavedDraftMap>(cacheKey, { ...current, [key]: next });
    },
    [cacheKey, queryClient],
  );

  return { persistDraft, readDraft };
};

export const useProblemDraft = (
  contestRef: ContestRef,
  draftKey: string,
): {
  readonly draft: StoredDraftState;
  readonly setCode: (code: string) => void;
  /** Replaces the draft with an uploaded file, clearing any earlier pending family unless set. */
  readonly replaceWithUpload: (targetKey: string, upload: UploadDraftUpdate) => void;
  readonly setLanguageId: (id: LanguageId, template: string) => void;
  /** Ends the wait of an uploaded file for the language list; `id` is the resolved language. */
  readonly settleUpload: (id: LanguageId | undefined) => void;
} => {
  type PendingPersist = { readonly key: string; readonly draft: ProblemDraft };
  type DraftState = StoredDraftState & { readonly pending?: PendingPersist };
  const { persistDraft, readDraft } = useDraftStorage(contestRef);
  const [draft, setDraft] = useState<DraftState>({ key: "", code: undefined });
  const persistedRef = useRef<null | PendingPersist>(null);

  if (draftKey.length > 0 && draft.key !== draftKey) {
    setDraft({
      code: undefined,
      ...readDraft(draftKey),
      key: draftKey,
      ...(draft.pending !== undefined && { pending: draft.pending }),
    });
  }

  useLayoutEffect(() => {
    const pending = draft.pending;
    if (pending === undefined || persistedRef.current === pending) {
      return;
    }
    persistedRef.current = pending;
    persistDraft(pending.key, pending.draft);
  }, [draft.pending, persistDraft]);

  const update = (
    targetKey: string,
    change: (prev: Omit<StoredDraftState, "key">) => ProblemDraft,
  ): void => {
    setDraft((prev) => {
      if (prev.key !== targetKey) {
        return prev;
      }
      const { key, pending: _pending, ...rest } = prev;
      const next = change(rest);
      return {
        ...next,
        key,
        ...(key.length > 0 && { pending: { key, draft: next } }),
      };
    });
  };

  const { pending: _pending, ...publicDraft } = draft;
  return {
    draft: publicDraft,
    setCode: (code) => {
      update(draftKey, ({ isStarter: _isStarter, ...prev }) => ({ ...prev, code }));
    },
    replaceWithUpload: (targetKey, upload) => {
      update(targetKey, ({ languageId: previousId }) => {
        const resolvedId = upload.languageId ?? previousId;
        return {
          code: upload.code,
          ...(resolvedId !== undefined && { languageId: resolvedId }),
          ...(upload.uploadedFamily !== undefined && { uploadedFamily: upload.uploadedFamily }),
        };
      });
    },
    setLanguageId: (id, template) => {
      update(draftKey, ({ code, isStarter }) =>
        code === undefined || isStarter === true
          ? { code: template, languageId: id, isStarter: true }
          : { code, languageId: id },
      );
    },
    settleUpload: (id) => {
      update(draftKey, ({ code = "", languageId: previousId }) => {
        const settledId = id ?? previousId;
        return { code, ...(settledId !== undefined && { languageId: settledId }) };
      });
    },
  };
};
