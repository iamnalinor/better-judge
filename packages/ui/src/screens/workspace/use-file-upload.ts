import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";

import {
  type Language,
  type LanguageFamily,
  type LanguageId,
  redactDiagnosticSecrets,
} from "@better-judge/contract";

import type { Messages } from "../../i18n/messages.ts";
import type { ProblemDraft } from "./drafts.ts";

import { useContestApp } from "../../app/contest-app-provider.tsx";
import { localizeDiagnostic } from "../../app/safe-error.ts";
import { formatLangDisplay } from "./compiler-settings.ts";
import {
  detectLanguageFamily,
  resolveUploadLanguage,
  type UploadLanguageMatch,
} from "./language-detect.ts";

const FAMILY_LABELS: Readonly<Record<LanguageFamily, string>> = {
  c: "C",
  cpp: "C++",
  python: "Python",
};

type UploadNotes = {
  readonly noteSwitch: (language: Language, wasStopped: boolean) => void;
  readonly noteUnavailable: (family: LanguageFamily, selected: Language | undefined) => void;
};

const useUploadNotes = (): UploadNotes => {
  const { toasts } = useContestApp();
  return {
    noteSwitch: (language, wasStopped) => {
      toasts.push({
        shouldWrapTitle: true,
        title: (m) =>
          m.switchedLanguage(
            formatLangDisplay(language).label,
            wasStopped ? m.runStoppedSuffix : "",
          ),
      });
    },
    noteUnavailable: (family, selected) => {
      toasts.push({
        shouldWrapTitle: true,
        tone: "warning",
        title: (m) =>
          m.unavailableLanguage(
            FAMILY_LABELS[family],
            selected === undefined ? "" : m.selectedSuffix(formatLangDisplay(selected).label),
          ),
      });
    },
  };
};

/**
A file uploaded before the language list waits with its family in the draft. Once the list is here,
the screen already uses the matching language; this stores the choice and shows the usual note.
*/
export const useSettledUpload = ({
  draftKey,
  match,
  onSettle,
  selectedLanguage,
  uploadedFamily,
}: {
  readonly draftKey: string;
  readonly match: undefined | UploadLanguageMatch;
  readonly onSettle: (id: LanguageId | undefined) => void;
  readonly selectedLanguage: Language | undefined;
  readonly uploadedFamily: LanguageFamily | undefined;
}): void => {
  const { noteSwitch, noteUnavailable } = useUploadNotes();
  const settle = useEffectEvent(() => {
    if (match === undefined) {
      return;
    }
    const id =
      match.kind === "matched" || match.kind === "switched" ? match.language.id : undefined;
    onSettle(id);
    if (match.kind === "switched") {
      noteSwitch(match.language, false);
    } else if (uploadedFamily !== undefined && match.kind === "unavailable") {
      noteUnavailable(uploadedFamily, selectedLanguage);
    }
  });
  const isReady = match !== undefined;
  useEffect(() => {
    if (isReady) {
      settle();
    }
  }, [draftKey, isReady]);
};

const fileReadReason = (error: unknown): string => {
  if (error instanceof DOMException || error instanceof Error) {
    return [error.name, error.message].filter(Boolean).join(": ");
  }
  return typeof error === "string" ? error : "";
};

const readFailureTitle = (m: Messages, fileName: string, error: unknown): string => {
  const name = redactDiagnosticSecrets(fileName);
  const reason = redactDiagnosticSecrets(fileReadReason(error));
  const detail = reason.trim() === "" ? m.noReason : reason;
  return localizeDiagnostic(m.unreadableFile(name, detail), m);
};

type ActiveRead = {
  readonly id: number;
  readonly manualLanguageChosen: boolean;
};

type UploadContext = UploadNotes & {
  readonly availableLanguages: readonly Language[];
  readonly stopRun: () => boolean;
  readonly onApplyUpload: (upload: ProblemDraft) => void;
  readonly selectedLanguage: Language | undefined;
};

const applyMatchedUpload = (
  context: UploadContext,
  content: string,
  family: LanguageFamily | null,
): void => {
  const { availableLanguages, noteSwitch, noteUnavailable, onApplyUpload, selectedLanguage } =
    context;
  const match = resolveUploadLanguage(availableLanguages, selectedLanguage, family);
  if (match.kind === "switched") {
    const wasStopped = context.stopRun();
    onApplyUpload({ code: content, languageId: match.language.id });
    noteSwitch(match.language, wasStopped);
    return;
  }
  onApplyUpload({
    code: content,
    ...(match.kind === "matched" && { languageId: match.language.id }),
  });
  if (family !== null && match.kind === "unavailable") {
    noteUnavailable(family, selectedLanguage);
  }
};

const applyUploadedContent = (
  context: UploadContext,
  file: { readonly content: string; readonly name: string },
  read: ActiveRead,
): void => {
  const { availableLanguages, onApplyUpload } = context;
  if (read.manualLanguageChosen) {
    onApplyUpload({ code: file.content });
    return;
  }
  const family = detectLanguageFamily(file.name, file.content);
  if (availableLanguages.length === 0) {
    onApplyUpload({
      code: file.content,
      ...(family !== null && { uploadedFamily: family }),
    });
    return;
  }
  applyMatchedUpload(context, file.content, family);
};

type FileReadResult =
  | { readonly content: string; readonly ok: true }
  | { readonly error: unknown; readonly ok: false };

const readSelectedFile = async (file: File): Promise<FileReadResult> => {
  try {
    const text = await file.text();
    return { ok: true, content: text.replaceAll("\r\n", "\n") };
  } catch (error) {
    return { ok: false, error };
  }
};

export type FileUploadController = {
  readonly cancelRead: () => void;
  readonly isReading: boolean;
  readonly markManualLanguage: () => void;
  readonly selectFile: (file: File) => void;
};

/**
Owns the async file-read lifecycle for one problem draft: blocks stale completions across problem
switches, preserves manual language picks made mid-read, and drops the read if the user starts typing.
*/
export const useFileUpload = ({
  draftKey,
  ...options
}: Omit<UploadContext, keyof UploadNotes> & {
  readonly draftKey: string;
}): FileUploadController => {
  const { toasts } = useContestApp();
  const notes = useUploadNotes();
  const [isReading, setIsReading] = useState(false);
  const activeReadRef = useRef<ActiveRead | null>(null);
  const nextIdRef = useRef(0);
  const context = { ...options, ...notes };
  const latestRef = useRef<UploadContext>(context);

  useLayoutEffect(() => {
    latestRef.current = context;
  });
  // A read belongs to the draft it started for. Discard its result on navigation or unmount.
  useLayoutEffect(
    () => () => {
      activeReadRef.current = null;
      setIsReading(false);
    },
    [draftKey],
  );

  const claimActiveRead = (id: number): ActiveRead | null => {
    const active = activeReadRef.current;
    if (active?.id !== id) {
      return null;
    }
    activeReadRef.current = null;
    setIsReading(false);
    return active;
  };

  const startRead = async (file: File, read: ActiveRead): Promise<void> => {
    const result = await readSelectedFile(file);
    const active = claimActiveRead(read.id);
    if (active === null) {
      return;
    }
    if (!result.ok) {
      // The reason is shown nowhere else, so it stays until the user closes it.
      toasts.push({
        shouldWrapTitle: true,
        durationMs: 0,
        title: (m) => readFailureTitle(m, file.name, result.error),
      });
      return;
    }
    applyUploadedContent(latestRef.current, { content: result.content, name: file.name }, active);
  };

  return {
    isReading,
    cancelRead: () => {
      if (activeReadRef.current === null) {
        return;
      }
      activeReadRef.current = null;
      setIsReading(false);
      toasts.push({ shouldWrapTitle: true, title: (m) => m.uploadCanceled });
    },
    markManualLanguage: () => {
      const active = activeReadRef.current;
      if (active !== null) {
        activeReadRef.current = { ...active, manualLanguageChosen: true };
      }
    },
    selectFile: (file) => {
      const read: ActiveRead = {
        id: ++nextIdRef.current,
        manualLanguageChosen: false,
      };
      activeReadRef.current = read;
      setIsReading(true);
      void startRead(file, read);
    },
  };
};
