import {
  type JSX,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { diagnosticErrorText, redactDiagnosticSecrets } from "@better-judge/contract";

import { localizeDiagnostic } from "../app/safe-error.ts";
import { useMessages } from "../i18n/messages.ts";
import { CopyIcon } from "../kit/primitives/copy-icon.tsx";
import { setModelMessages } from "./monaco-completions.ts";
import {
  applyEditorHandoff,
  captureTextareaHandoff,
  fallbackPadding,
  type LatestEditorProps,
  type MountedMonaco,
  mountMonacoInstance,
  type TextareaHandoff,
  viewportOptions,
} from "./monaco-instance.ts";
import { loadMonaco } from "./monaco-loader.ts";

export type CodeEditorProps = {
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** LanguageFamily ("c", "cpp", "python") or language identifier; unknown values use "plaintext". */
  readonly language: string;
  readonly readOnly?: boolean;
  readonly ariaLabel: string;
  readonly className?: string;
  readonly draftKey?: string | undefined;
  readonly embedded?: boolean;
};

const formatLoadError = (error: unknown): string => {
  const reason = redactDiagnosticSecrets(diagnosticErrorText(error) ?? "")
    .replaceAll(/\s+/gu, " ")
    .trim();
  return reason;
};

const LoadFailure = ({ reason }: { readonly reason: string }): JSX.Element => {
  const m = useMessages();
  const line = m.basicEditor(reason === "" ? m.noReason : localizeDiagnostic(reason, m));
  const sourceRef = useRef<HTMLSpanElement>(null);
  return (
    <div
      className="flex items-start gap-1 border-t border-rule bg-wash2 px-3 py-1.5 text-caption text-muted"
      role="status"
    >
      <span className="min-w-0 wrap-break-word" ref={sourceRef}>
        {line}
      </span>
      <CopyIcon compact copySource={sourceRef} text={line} title={m.copyError} />
    </div>
  );
};

const useSyncEditorOptions = (
  mountedRef: RefObject<MountedMonaco | null>,
  params: { readonly isReady: boolean; readonly props: LatestEditorProps },
): void => {
  const m = useMessages();
  const { isReady, props } = params;

  useEffect(() => {
    if (mountedRef.current !== null) {
      setModelMessages(mountedRef.current.model, m);
    }
    mountedRef.current?.editor.updateOptions({
      readOnly: props.readOnly,
      ariaLabel: props.ariaLabel,
    });
  }, [isReady, mountedRef, props.ariaLabel, props.readOnly, props.draftKey, m]);
};

const useEmbeddedTouchScroll = (
  hostRef: RefObject<HTMLDivElement | null>,
  embedded: boolean | undefined,
): void => {
  useEffect(() => {
    const host = hostRef.current;
    if (embedded !== true || host === null) {
      return;
    }
    // Monaco's document listener prevents touchstart by default, which traps native page scroll.
    const stop = (event: TouchEvent): void => {
      event.stopPropagation();
    };
    host.addEventListener("touchstart", stop, { passive: true });
    host.addEventListener("touchmove", stop, { passive: true });
    return () => {
      host.removeEventListener("touchstart", stop);
      host.removeEventListener("touchmove", stop);
    };
  }, [embedded, hostRef]);
};

const observeContentHeight = (
  { editor }: MountedMonaco,
  setHeight: (height: number) => void,
): (() => void) => {
  const syncHeight = (): void => {
    const contentHeight = Math.ceil(editor.getContentHeight());
    setHeight(Math.max(260, contentHeight + 4));
  };
  syncHeight();
  const onSize = editor.onDidContentSizeChange(syncHeight);
  const onModel = editor.onDidChangeModel(syncHeight);
  return () => {
    onSize.dispose();
    onModel.dispose();
  };
};

const useTextareaHandoff = (mountedRef: RefObject<MountedMonaco | null>, isReady: boolean) => {
  const pendingHandoffRef = useRef<null | TextareaHandoff>(null);
  // React runs the ref cleanup just before removing the fallback from the DOM.
  const textareaRef = useCallback(
    (textarea: HTMLTextAreaElement | null) => () => {
      pendingHandoffRef.current = captureTextareaHandoff(textarea);
    },
    [],
  );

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
  }, [isReady, mountedRef]);
  return textareaRef;
};

const useMonacoEditor = (hostRef: RefObject<HTMLDivElement | null>, props: LatestEditorProps) => {
  const mountedRef = useRef<MountedMonaco | null>(null);
  const syncingRef = useRef(false);
  const latestRef = useRef(props);
  const [isReady, setIsReady] = useState(false);
  const [loadError, setLoadError] = useState<null | string>(null);
  const [height, setHeight] = useState(260);
  const { draftKey, embedded, language, value } = props;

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
    const mounted = mountedRef.current;
    if (mounted === null) {
      return;
    }
    syncingRef.current = true;
    try {
      mounted.selectDraft({
        ...latestRef.current,
        value,
        language,
        draftKey,
      });
    } finally {
      syncingRef.current = false;
    }
  }, [draftKey, isReady, language, value]);

  useSyncEditorOptions(mountedRef, { isReady, props });

  useEffect(() => {
    const mounted = mountedRef.current;
    if (!isReady || mounted === null) {
      return;
    }
    mounted.editor.updateOptions(viewportOptions(embedded));
    return embedded === true ? observeContentHeight(mounted, setHeight) : undefined;
  }, [embedded, isReady]);

  const textareaRef = useTextareaHandoff(mountedRef, isReady);

  useEmbeddedTouchScroll(hostRef, embedded);

  return { height, isReady, loadError, textareaRef };
};

/**
Thin wrapper around lazy-loaded Monaco with an immediately editable monospace textarea fallback.
Text typed before Monaco finishes loading and cursor selection transfer cleanly on mount.
*/
export const CodeEditor = ({
  ariaLabel,
  className = "min-h-60",
  draftKey,
  embedded = false,
  language,
  onChange,
  readOnly = false,
  value,
}: CodeEditorProps): JSX.Element => {
  const hostRef = useRef<HTMLDivElement>(null);
  const { height, isReady, loadError, textareaRef } = useMonacoEditor(hostRef, {
    value,
    onChange,
    language,
    readOnly,
    ariaLabel,
    embedded,
    draftKey,
  });

  return (
    <div
      className={`relative flex min-w-0 flex-1 flex-col bg-card ${embedded ? "touch-pan-y" : ""} ${className}`.trim()}
      style={embedded && isReady ? { height } : undefined}
    >
      <div className={isReady ? "absolute inset-0" : "hidden"} ref={hostRef} />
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
          style={{ paddingLeft: fallbackPadding(value) }}
          value={value}
        />
      )}
      {loadError !== null && <LoadFailure reason={loadError} />}
    </div>
  );
};
