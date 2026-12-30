import {
  type ChangeEvent,
  type JSX,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  type Language,
  type LanguageFamily,
  type LanguageId,
  redactDiagnosticSecrets,
} from "@better-judge/contract";

import type { UploadDraftUpdate } from "./drafts.ts";

import { useContestApp } from "../../app/contest-app-provider.tsx";
import { Clip } from "../../kit/primitives/icons.tsx";
import { formatLangDisplay } from "./compiler-settings.ts";
import {
  detectLanguageFamily,
  resolveUploadLanguage,
  UPLOAD_FILE_ACCEPT,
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
      const suffix = wasStopped ? ". Запуск остановлен" : "";
      toasts.push({
        shouldWrapTitle: true,
        title: `Язык переключён на ${formatLangDisplay(language).label}${suffix}`,
      });
    },
    noteUnavailable: (family, selected) => {
      const current = selected === undefined ? "" : `. Выбран ${formatLangDisplay(selected).label}`;
      toasts.push({
        shouldWrapTitle: true,
        tone: "warning",
        title: `${FAMILY_LABELS[family]} недоступен в этой задаче${current}`,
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

const readFailureTitle = (fileName: string, error: unknown): string => {
  const name = redactDiagnosticSecrets(fileName);
  const reason = redactDiagnosticSecrets(fileReadReason(error));
  const detail = reason.trim() === "" ? "Браузер не сообщил причину" : reason;
  return `Не удалось прочитать файл ${name}. ${detail}`;
};

type PendingRead = {
  readonly id: number;
  readonly draftKey: string;
  readonly manualLanguageChosen: boolean;
};

type UploadContext = UploadNotes & {
  readonly availableLanguages: readonly Language[];
  readonly stopRun: () => boolean;
  readonly onApplyUpload: (targetKey: string, upload: UploadDraftUpdate) => void;
  readonly selectedLanguage: Language | undefined;
};

const applyMatchedUpload = (
  context: UploadContext,
  {
    content,
    draftKey,
    family,
  }: {
    readonly content: string;
    readonly draftKey: string;
    readonly family: LanguageFamily | null;
  },
): void => {
  const { availableLanguages, noteSwitch, noteUnavailable, onApplyUpload, selectedLanguage } =
    context;
  const match = resolveUploadLanguage(availableLanguages, selectedLanguage, family);
  if (match.kind === "switched") {
    const wasStopped = context.stopRun();
    onApplyUpload(draftKey, { code: content, languageId: match.language.id });
    noteSwitch(match.language, wasStopped);
    return;
  }
  onApplyUpload(draftKey, {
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
  read: PendingRead,
): void => {
  const { availableLanguages, onApplyUpload } = context;
  if (read.manualLanguageChosen) {
    onApplyUpload(read.draftKey, { code: file.content });
    return;
  }
  const family = detectLanguageFamily(file.name, file.content);
  if (availableLanguages.length === 0) {
    onApplyUpload(read.draftKey, {
      code: file.content,
      ...(family !== null && { uploadedFamily: family }),
    });
    return;
  }
  applyMatchedUpload(context, { content: file.content, draftKey: read.draftKey, family });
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
  const [pendingRead, setPendingRead] = useState<null | PendingRead>(null);
  const activeReadRef = useRef<null | PendingRead>(null);
  const nextIdRef = useRef(0);
  const context = { ...options, ...notes };
  const latestRef = useRef<UploadContext>(context);

  if (pendingRead !== null && pendingRead.draftKey !== draftKey) {
    setPendingRead(null);
  }
  useLayoutEffect(() => {
    latestRef.current = context;
  });
  useLayoutEffect(
    () => () => {
      if (activeReadRef.current?.draftKey === draftKey) {
        activeReadRef.current = null;
      }
    },
    [draftKey],
  );

  const claimActiveRead = (id: number): null | PendingRead => {
    const active = activeReadRef.current;
    if (active?.id !== id) {
      return null;
    }
    activeReadRef.current = null;
    setPendingRead(null);
    return active;
  };

  const startRead = async (file: File, read: PendingRead): Promise<void> => {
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
        title: readFailureTitle(file.name, result.error),
      });
      return;
    }
    applyUploadedContent(latestRef.current, { content: result.content, name: file.name }, active);
  };

  return {
    isReading: pendingRead !== null && pendingRead.draftKey === draftKey,
    cancelRead: () => {
      if (activeReadRef.current?.draftKey !== draftKey) {
        return;
      }
      activeReadRef.current = null;
      setPendingRead(null);
      toasts.push({ shouldWrapTitle: true, title: "Файл не вставлен: вы начали менять код" });
    },
    markManualLanguage: () => {
      const active = activeReadRef.current;
      if (active !== null && active.draftKey === draftKey) {
        activeReadRef.current = { ...active, manualLanguageChosen: true };
      }
    },
    selectFile: (file) => {
      const read: PendingRead = {
        id: ++nextIdRef.current,
        draftKey,
        manualLanguageChosen: false,
      };
      activeReadRef.current = read;
      setPendingRead(read);
      void startRead(file, read);
    },
  };
};

export const EditorFileUpload = ({
  onSelectFile,
  tall = false,
}: {
  readonly onSelectFile: (file: File) => void;
  readonly tall?: boolean;
}): JSX.Element => {
  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (file !== undefined) {
      onSelectFile(file);
    }
  };

  return (
    <label
      className={`hov relative flex flex-none cursor-pointer items-center gap-1.5 rounded-md not-disabled:hover:bg-wash ${tall ? "h-11 min-w-11 justify-center border border-rule bg-card px-2.5 text-subhead text-ink sm:px-3.5" : "h-8 px-2 text-footnote text-muted @min-[440px]:px-2.5"}`}
      title="Загрузить файл"
    >
      <Clip size={tall ? 16 : 15} />
      <span className={tall ? "hidden sm:inline" : "hidden @min-[440px]:inline"}>Загрузить</span>
      <input
        accept={UPLOAD_FILE_ACCEPT}
        aria-label="Загрузить файл"
        className="absolute size-px opacity-0"
        data-bj-control="upload"
        onChange={handleFileChange}
        type="file"
      />
    </label>
  );
};
