import { type ChangeEvent, type JSX, useLayoutEffect, useRef, useState } from "react";

import { type Language, type LanguageId, redactDiagnosticSecrets } from "@better-judge/contract";

import { useContestApp } from "../../app/contest-app-provider.tsx";
import { Clip } from "../../kit/primitives/icons.tsx";
import { CopyIcon } from "../parts/copy-icon.tsx";
import { detectLanguageFamily, languageForFile } from "./language-detect.ts";

/** A loaded file replaces the code and, when its language differs, switches the picker with a note. */
export const useLoadedFile = ({
  activeLanguage,
  languages,
  onCodeChange,
  onSelectLang,
}: {
  readonly activeLanguage: Language | undefined;
  readonly languages: readonly Language[];
  readonly onCodeChange: (value: string) => void;
  readonly onSelectLang: (id: LanguageId, code?: string) => void;
}): ((content: string, fileName: string) => void) => {
  const app = useContestApp();
  return (content, fileName) => {
    const next = languageForFile(
      languages,
      activeLanguage,
      detectLanguageFamily(fileName, content),
    );
    if (next === undefined) {
      onCodeChange(content);
      return;
    }

    onSelectLang(next.id, content);
    app.toasts.push({ title: `Язык переключён на ${next.name}`, detail: `По файлу ${fileName}` });
  };
};

const fileReadReason = (error: unknown): string => {
  if (error instanceof DOMException || error instanceof Error) {
    return [error.name, error.message].filter(Boolean).join(": ");
  }
  return typeof error === "string" && error !== "" ? error : "Браузер не сообщил причину";
};

export const EditorFileUpload = ({
  onLoaded,
  tall = false,
}: {
  readonly onLoaded: (content: string, fileName: string) => void;
  readonly tall?: boolean;
}): JSX.Element => {
  const generationRef = useRef(0);
  const readErrorRef = useRef<HTMLSpanElement>(null);
  const [readError, setReadError] = useState<null | string>(null);

  useLayoutEffect(
    () => () => {
      generationRef.current += 1;
    },
    [],
  );

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (file === undefined) {
      return;
    }
    const generation = ++generationRef.current;
    setReadError(null);
    let content: string;
    try {
      content = await file.text();
    } catch (error) {
      if (generation === generationRef.current) {
        setReadError(
          redactDiagnosticSecrets(
            `Не удалось прочитать файл ${JSON.stringify(file.name)}. ${fileReadReason(error)}`,
          ),
        );
      }
      return;
    }
    if (generation === generationRef.current) {
      onLoaded(content.replaceAll("\r\n", "\n"), file.name);
    }
  };

  return (
    <div className={`flex items-center gap-2 ${readError === null ? "flex-none" : "min-w-0"}`}>
      <label
        className={`hov relative flex flex-none cursor-pointer items-center gap-1.5 rounded-md not-disabled:hover:bg-wash ${tall ? "h-11 min-w-11 justify-center border border-rule bg-card px-2.5 text-subhead text-ink sm:px-3.5" : "h-8 px-2 text-footnote text-muted @min-[440px]:px-2.5"}`}
        title="Загрузить файл"
      >
        <Clip size={tall ? 16 : 15} />
        <span className={tall ? "hidden sm:inline" : "hidden @min-[440px]:inline"}>Загрузить</span>
        <input
          accept=".c,.cpp,.cc,.cxx,.h,.hpp,.py,.txt"
          aria-label="Загрузить файл"
          className="absolute size-px opacity-0"
          onChange={handleFileChange}
          type="file"
        />
      </label>
      {readError !== null && (
        <div className="flex min-w-0 items-center gap-1 text-caption text-bad" role="alert">
          <span
            className={`min-w-0 overflow-y-auto wrap-break-word whitespace-pre-wrap ${tall ? "max-h-11" : "max-h-8"}`}
            ref={readErrorRef}
            tabIndex={0}
          >
            {readError}
          </span>
          <CopyIcon compact copySource={readErrorRef} text={readError} title="Скопировать ошибку" />
        </div>
      )}
    </div>
  );
};
