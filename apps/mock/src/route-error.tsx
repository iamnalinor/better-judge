import { type JSX, type ReactNode, useState } from "react";
import { isRouteErrorResponse, Link, useRouteError } from "react-router";

import { isProviderError } from "@better-judge/contract";
import { Check, ChevronDown, Copy, LAYOUT_PAGE } from "@better-judge/ui";

const formatRouteError = (
  error: unknown,
): { readonly summary: string; readonly detail?: string } => {
  if (isRouteErrorResponse(error)) {
    return { summary: `${error.status} ${error.statusText}`.trim() };
  }
  if (isProviderError(error)) {
    return { summary: error.kind };
  }
  if (error instanceof Error) {
    const summary = error.message.length === 0 ? error.name : `${error.name}: ${error.message}`;
    const detail = error.stack;
    return { summary, ...(detail !== undefined && detail !== summary && { detail }) };
  }
  return { summary: "Неизвестная ошибка" };
};

const ErrorActions = (): JSX.Element => (
  <div className="mt-6 flex items-center gap-2.5">
    <button
      className="prim press h-10 rounded-md border-0 bg-ink px-4 text-subhead font-semibold text-paper"
      onClick={() => {
        globalThis.location.reload();
      }}
      type="button"
    >
      Обновить
    </button>
    <Link
      className="hov press flex h-10 items-center rounded-md border border-rule bg-card px-4 text-subhead font-semibold text-ink"
      to="/"
    >
      К контестам
    </Link>
  </div>
);

export const RouteError = ({ header }: { readonly header: ReactNode }): JSX.Element => {
  const err = useRouteError();
  const { summary, detail } = formatRouteError(err);
  const [copied, setCopied] = useState(false);
  const [stackOpen, setStackOpen] = useState(false);
  const copy = async (): Promise<void> => {
    const message = detail === undefined ? summary : `${summary}\n\n${detail}`;
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      globalThis.setTimeout(() => {
        setCopied(false);
      }, 1600);
    } catch {
      /* clipboard unavailable */
    }
  };
  return (
    <div className="flex min-h-dvh flex-col">
      {header}
      <main
        className={`${LAYOUT_PAGE} flex flex-1 flex-col items-center justify-center py-16 text-center`}
      >
        <h1 className="m-0 text-title3 font-semibold text-ink">Ошибка на странице</h1>
        <p className="m-0 mt-2 max-w-[520px] text-subhead text-muted">
          Попробуй обновить вкладку или вернуться к списку контестов.
        </p>
        <div className="mt-5 w-full max-w-[560px] overflow-hidden rounded-lg border border-rule bg-card text-left">
          <div className="flex items-start justify-between gap-2 px-3.5 py-2.5">
            <code className="min-w-0 flex-1 font-mono text-footnote/5 wrap-break-word text-bad">
              {summary}
            </code>
            <button
              aria-label="Скопировать ошибку"
              className="hov press flex size-7 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-muted hover:text-ink"
              onClick={() => {
                void copy();
              }}
              title={copied ? "Скопировано" : "Скопировать ошибку"}
              type="button"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
            </button>
          </div>
          {detail !== undefined && (
            <div className="border-t border-rule">
              <button
                aria-expanded={stackOpen}
                className="hov flex w-full items-center justify-between gap-2 border-0 bg-transparent px-3.5 py-2 text-caption font-semibold text-muted hover:text-ink"
                onClick={() => {
                  setStackOpen((v) => !v);
                }}
                type="button"
              >
                <span>Стек вызова</span>
                <span
                  className={`flex transition-transform duration-200 ${stackOpen ? "rotate-180" : ""}`}
                >
                  <ChevronDown size={14} />
                </span>
              </button>
              <div aria-hidden={!stackOpen} className="note" data-open={stackOpen}>
                <div className="min-h-0 overflow-hidden">
                  <pre className="m-0 max-h-56 overflow-auto border-t border-rule bg-wash2 px-3.5 py-2.5 font-mono text-[12px] leading-[18px] text-muted">
                    {detail}
                  </pre>
                </div>
              </div>
            </div>
          )}
        </div>
        <ErrorActions />
      </main>
    </div>
  );
};
