import {
  type JSX,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  applyEditorHandoff,
  captureTextareaHandoff,
  type LatestEditorProps,
  type MountedMonaco,
  mountMonacoInstance,
  type TextareaHandoff,
} from "./monaco-instance.ts";
import { loadMonaco, resolveMonacoLanguage } from "./monaco-loader.ts";

export type CodeEditorProps = {
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** LanguageFamily ("c", "cpp", "python") or language identifier; unknown values use "plaintext". */
  readonly language: string;
  readonly readOnly?: boolean;
  readonly ariaLabel: string;
  readonly className?: string;
};

const formatLoadError = (error: unknown): string =>
  error instanceof Error && error.message.length > 0 ? error.message : String(error);

const useSyncEditorOptions = (
  mountedRef: RefObject<MountedMonaco | null>,
  params: { readonly isReady: boolean; readonly props: LatestEditorProps },
): void => {
  const { isReady, props } = params;

  useEffect(() => {
    const mounted = mountedRef.current;
    if (mounted === null) {
      return;
    }
    const languageId = resolveMonacoLanguage(props.language);
    if (mounted.model.getLanguageId() === languageId) {
      return;
    }
    mounted.monaco.editor.setModelLanguage(mounted.model, languageId);
    mounted.model.updateOptions({ insertSpaces: languageId === "python" });
  }, [isReady, mountedRef, props.language]);

  useEffect(() => {
    mountedRef.current?.editor.updateOptions({
      readOnly: props.readOnly,
      ariaLabel: props.ariaLabel,
    });
  }, [isReady, mountedRef, props.ariaLabel, props.readOnly]);
};

const useMonacoEditor = (hostRef: RefObject<HTMLDivElement | null>, props: LatestEditorProps) => {
  const pendingHandoffRef = useRef<null | TextareaHandoff>(null);
  // React runs the ref cleanup just before removing the fallback from the DOM.
  const textareaRef = useCallback(
    (textarea: HTMLTextAreaElement | null) => () => {
      pendingHandoffRef.current = captureTextareaHandoff(textarea);
    },
    [],
  );

  const mountedRef = useRef<MountedMonaco | null>(null);
  const syncingRef = useRef(false);
  const latestRef = useRef(props);
  const [isReady, setIsReady] = useState(false);
  const [loadError, setLoadError] = useState<null | string>(null);

  useEffect(() => {
    latestRef.current = props;
  });

  useEffect(() => {
    let isAlive = true;

    const init = async (): Promise<void> => {
      try {
        const monaco = await loadMonaco();
        if (!isAlive || hostRef.current === null) {
          return;
        }
        mountedRef.current = mountMonacoInstance({
          monaco,
          host: hostRef.current,
          latestRef,
          syncingRef,
        });
        setLoadError(null);
        setIsReady(true);
      } catch (error) {
        if (isAlive) {
          setLoadError(formatLoadError(error));
        }
      }
    };

    void init();

    return () => {
      isAlive = false;
      mountedRef.current?.dispose();
      mountedRef.current = null;
    };
  }, [hostRef]);

  useLayoutEffect(() => {
    const model = mountedRef.current?.model;
    if (model === undefined || model.getValue() === props.value) {
      return;
    }
    syncingRef.current = true;
    try {
      model.setValue(props.value);
    } finally {
      syncingRef.current = false;
    }
  }, [isReady, props.value]);

  useSyncEditorOptions(mountedRef, { isReady, props });

  useLayoutEffect(() => {
    if (!isReady) {
      return;
    }
    const mounted = mountedRef.current;
    const handoff = pendingHandoffRef.current;
    if (mounted === null || handoff === null) {
      return;
    }
    pendingHandoffRef.current = null;
    applyEditorHandoff(mounted, handoff);
  }, [isReady]);

  return { isReady, loadError, textareaRef };
};

/**
Thin wrapper around lazy-loaded Monaco with an immediately editable monospace textarea fallback.
Text typed before Monaco finishes loading and cursor selection transfer cleanly on mount.
*/
export const CodeEditor = ({
  ariaLabel,
  className = "",
  language,
  onChange,
  readOnly = false,
  value,
}: CodeEditorProps): JSX.Element => {
  const hostRef = useRef<HTMLDivElement>(null);
  const { isReady, loadError, textareaRef } = useMonacoEditor(hostRef, {
    value,
    onChange,
    language,
    readOnly,
    ariaLabel,
  });

  return (
    <div className={`relative flex min-h-60 min-w-0 flex-1 flex-col bg-card ${className}`.trim()}>
      <div className={isReady ? "min-h-0 flex-1" : "hidden"} ref={hostRef} />
      {!isReady && (
        <textarea
          aria-label={ariaLabel}
          className="min-h-0 w-full flex-1 resize-none border-0 bg-card px-4 py-3 font-mono text-footnote leading-[21px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-def focus-visible:ring-inset"
          onChange={(event) => {
            onChange(event.target.value);
          }}
          readOnly={readOnly}
          ref={textareaRef}
          spellCheck={false}
          value={value}
        />
      )}
      {loadError !== null && (
        <div
          className="border-t border-rule bg-wash2 px-3 py-1.5 text-caption text-muted"
          role="status"
        >
          Редактор работает в базовом режиме: {loadError}
        </div>
      )}
    </div>
  );
};
