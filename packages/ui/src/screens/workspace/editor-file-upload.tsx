import {
  type ChangeEvent,
  type JSX,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
} from "react";

import {
  type Language,
  type LanguageFamily,
  type LanguageId,
  redactDiagnosticSecrets,
} from "@better-judge/contract";

import { useContestApp } from "../../app/contest-app-provider.tsx";
import { Clip } from "../../kit/primitives/icons.tsx";
import { formatLangDisplay } from "./compiler-settings.ts";
import { detectLanguageFamily, languageForFile } from "./language-detect.ts";

const useLanguageSwitchNote = (): ((language: Language) => void) => {
  const { toasts } = useContestApp();
  return (language) => {
    toasts.push({ title: `Язык переключён на ${formatLangDisplay(language).label}` });
  };
};

/**
A file uploaded before the language list waits with its family in the draft. Once the list is here,
the screen already uses the matching language; this stores the choice and shows the usual note.
*/
export const useSettledUpload = ({
  isWaiting,
  onSettle,
  switchedTo,
}: {
  readonly isWaiting: boolean;
  readonly onSettle: (id: LanguageId | undefined) => void;
  readonly switchedTo: Language | undefined;
}): void => {
  const noteSwitch = useLanguageSwitchNote();
  const settle = useEffectEvent(() => {
    onSettle(switchedTo?.id);
    if (switchedTo !== undefined) {
      noteSwitch(switchedTo);
    }
  });
  useEffect(() => {
    if (isWaiting) {
      settle();
    }
  }, [isWaiting]);
};

/** A loaded file replaces the code and, when its language differs, switches the picker with a note. */
export const useLoadedFile = ({
  activeLanguage,
  languages,
  onCodeChange,
  onHoldUpload,
  onSelectLang,
}: {
  readonly activeLanguage: Language | undefined;
  readonly languages: readonly Language[];
  readonly onCodeChange: (value: string) => void;
  readonly onHoldUpload: (code: string, family: LanguageFamily) => void;
  readonly onSelectLang: (id: LanguageId, code?: string) => void;
}): ((content: string, fileName: string) => void) => {
  const noteSwitch = useLanguageSwitchNote();
  return (content, fileName) => {
    const family = detectLanguageFamily(fileName, content);
    if (family !== null && languages.length === 0) {
      onHoldUpload(content, family);
      return;
    }
    const next = languageForFile(languages, activeLanguage, family);
    if (next === undefined) {
      onCodeChange(content);
      return;
    }

    onSelectLang(next.id, content);
    noteSwitch(next);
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
    let content: string;
    try {
      content = await file.text();
    } catch (error) {
      if (generation === generationRef.current) {
        globalThis.alert(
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
    <label
      className={`hov relative flex flex-none cursor-pointer items-center gap-1.5 rounded-md not-disabled:hover:bg-wash ${tall ? "h-11 min-w-11 justify-center border border-rule bg-card px-2.5 text-subhead text-ink sm:px-3.5" : "h-8 px-2 text-footnote text-muted @min-[440px]:px-2.5"}`}
      title="Загрузить файл"
    >
      <Clip size={tall ? 16 : 15} />
      <span className={tall ? "hidden sm:inline" : "hidden @min-[440px]:inline"}>Загрузить</span>
      <input
        accept=".c,.cpp,.cc,.cxx,.h,.hpp,.py,.rs,.go,.java,.pas,.cs,.kt,.js,.ts,.txt"
        aria-label="Загрузить файл"
        className="absolute size-px opacity-0"
        onChange={handleFileChange}
        type="file"
      />
    </label>
  );
};
