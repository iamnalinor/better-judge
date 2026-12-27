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
  return code === LEGACY_PYTHON_STARTER && record["version"] === undefined
    ? { code: STARTER_TEMPLATES.python, isStarter: true }
    : { code, ...(record["isStarter"] === true && { isStarter: true }) };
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

// Scoped under contestScope so logout removes in-memory unsaved drafts with the rest of private data.
const unsavedDraftsKey = (ref: ContestRef) =>
  [...contestQueryKeys.contestScope(ref), "unsavedDrafts"] as const;

const useDraftStorage = (contestRef: ContestRef) => {
  type UnsavedDraftMap = Readonly<Record<string, ProblemDraft>>;
  const { queryClient } = useContestApp();
  const cacheKey = useMemo(() => unsavedDraftsKey(contestRef), [contestRef]);
  // Keep unsaved drafts in the cache even when no workspace is mounted. Logout clears the scope.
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

const draftWithLanguage = (code: string, id: LanguageId | undefined): ProblemDraft => ({
  code,
  ...(id !== undefined && { languageId: id }),
});

export const useProblemDraft = (
  contestRef: ContestRef,
  draftKey: string,
): {
  readonly draft: null | ProblemDraft;
  readonly setCode: (code: string) => void;
  /** Replaces the draft with an uploaded file, clearing any earlier pending family unless set. */
  readonly replaceWithUpload: (upload: ProblemDraft) => void;
  readonly setLanguageId: (id: LanguageId, template: string) => void;
  /** Ends the wait of an uploaded file for the language list; `id` is the resolved language. */
  readonly settleUpload: (id: LanguageId | undefined) => void;
} => {
  type PendingPersist = { readonly key: string; readonly draft: ProblemDraft };
  type LoadedDraft = {
    readonly key: string;
    readonly draft: null | ProblemDraft;
    readonly pending?: PendingPersist;
  };

  const { persistDraft, readDraft } = useDraftStorage(contestRef);
  const [loaded, setLoaded] = useState<LoadedDraft>({ key: "", draft: null });
  const persistedRef = useRef<null | PendingPersist>(null);

  if (draftKey.length > 0 && loaded.key !== draftKey) {
    setLoaded({
      key: draftKey,
      draft: readDraft(draftKey),
      // A batched edit and navigation still need to save the edit under the previous key.
      ...(loaded.pending !== undefined && { pending: loaded.pending }),
    });
  }

  useLayoutEffect(() => {
    const pending = loaded.pending;
    if (pending === undefined || persistedRef.current === pending) {
      return;
    }
    persistedRef.current = pending;
    persistDraft(pending.key, pending.draft);
  }, [loaded.pending, persistDraft]);

  const update = (change: (prev: null | ProblemDraft) => null | ProblemDraft): void => {
    setLoaded((prev) => {
      // Ignore handlers from a workspace that has already switched problems.
      if (prev.key !== draftKey) {
        return prev;
      }
      const draft = change(prev.draft);
      if (draft === null) {
        return prev;
      }
      return {
        key: draftKey,
        draft,
        ...(draftKey.length > 0 && { pending: { key: draftKey, draft } }),
      };
    });
  };

  return {
    draft: loaded.draft,
    setCode: (code) => {
      update((prev) => {
        const { isStarter: _isStarter, ...rest } = prev ?? { code };
        return { ...rest, code };
      });
    },
    replaceWithUpload: (upload) => {
      update((prev) => ({
        ...draftWithLanguage(upload.code, upload.languageId ?? prev?.languageId),
        ...(upload.uploadedFamily !== undefined && { uploadedFamily: upload.uploadedFamily }),
      }));
    },
    setLanguageId: (id, template) => {
      update((prev) =>
        prev === null || prev.isStarter === true
          ? { code: template, languageId: id, isStarter: true }
          : { code: prev.code, languageId: id },
      );
    },
    settleUpload: (id) => {
      update((prev) =>
        prev === null ? null : draftWithLanguage(prev.code, id ?? prev.languageId),
      );
    },
  };
};
