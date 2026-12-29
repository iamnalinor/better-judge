import { useEffect, useRef, useState } from "react";

import { LanguageSwitcher } from "@better-judge/app-shell";
import { Button } from "@better-judge/ui";

import "./done.css";

import type { AccessMode } from "../domain/access-mode.ts";

import { Brand } from "../brand.tsx";
import { useAppMessages } from "../messages.ts";
import { PageFooter } from "../page-footer.tsx";
import { DemoWindow } from "./demo-window.tsx";
import { type DemoState, doneText } from "./done-text.ts";

/** A control that disappears after a click must not take the keyboard focus with it. */
const useDemoState = (mode: AccessMode) => {
  const [state, setState] = useState<DemoState>(mode === "auto" ? "open" : "rest");
  const rootRef = useRef<HTMLElement>(null);
  const hasActedRef = useRef(false);
  useEffect(() => {
    if (!hasActedRef.current) {
      return;
    }
    const controls = [...(rootRef.current?.querySelectorAll<HTMLElement>("[data-focus]") ?? [])];
    controls.find((control) => control.dataset["focus"] === state)?.focus();
  }, [state]);
  const act = (next: DemoState): void => {
    hasActedRef.current = true;
    setState(next);
  };
  return { act, rootRef, state };
};

const Actions = ({
  mode,
  onState,
  state,
}: {
  readonly mode: AccessMode;
  readonly onState: (state: DemoState) => void;
  readonly state: DemoState;
}) => {
  const m = useAppMessages();
  if (mode === "auto") {
    const isOpen = state === "open";
    return (
      <Button
        data-focus={state}
        onClick={() => {
          onState(isOpen ? "rest" : "open");
        }}
        size="sm"
        variant={isOpen ? "secondary" : "primary"}
      >
        {isOpen ? m.before : m.return}
      </Button>
    );
  }
  return state === "open" ? (
    <Button
      data-focus="open"
      onClick={() => {
        onState("rest");
      }}
      size="sm"
    >
      {m.replay}
    </Button>
  ) : null;
};

type DoneProps = { readonly mode: AccessMode; readonly onBack: () => void };

const Heading = ({ mode, onBack }: DoneProps) => {
  const m = useAppMessages();
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Brand />
        <div className="ml-auto flex items-center gap-2">
          <button
            aria-describedby="current-mode"
            aria-label={m.changeMode}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-wash px-3 text-caption whitespace-nowrap text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-def"
            onClick={onBack}
            title={m.changeMode}
            type="button"
          >
            <span id="current-mode">
              <span className="max-[359px]:sr-only">{m.mode} </span>
              <b className="font-semibold text-ink">{doneText(m)[mode].modeName}</b>
            </span>
            <svg
              aria-hidden="true"
              fill="none"
              height="14"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.8"
              viewBox="0 0 24 24"
              width="14"
            >
              <path d="m15 5 4 4M4 16 17 3a2.83 2.83 0 0 1 4 4L8 20l-5 1Z" />
            </svg>
          </button>
          <LanguageSwitcher />
        </div>
      </div>
      <h1
        className="m-0 mt-6 text-title2 font-bold tracking-[-0.01em] text-balance text-ink outline-none sm:text-headline"
        ref={headingRef}
        tabIndex={-1}
      >
        {doneText(m)[mode].heading}
      </h1>
    </>
  );
};

/** The second welcome screen: shows on a picture of a judge what happens in the chosen mode. */
export const DoneView = ({ mode, onBack }: DoneProps) => {
  const m = useAppMessages();
  const { act, rootRef, state } = useDemoState(mode);
  const text = doneText(m)[mode];
  return (
    <div className="min-h-dvh bg-paper text-ink">
      <main className="mx-auto w-full max-w-[960px] px-4 py-6 sm:px-8 sm:py-9" ref={rootRef}>
        <Heading mode={mode} onBack={onBack} />
        <p aria-live="polite" className="m-0 mt-2 mb-5 min-h-[52px] max-w-[700px] text-muted">
          {text.lead[state]}
        </p>
        <div
          className="wd"
          data-mode={mode}
          data-state={state}
          onKeyDown={(event) => {
            if (state === "popup" && event.key === "Escape") {
              act("rest");
            }
          }}
          role="presentation"
        >
          <DemoWindow mode={mode} onState={act} state={state} />
        </div>
        <div className="mt-3 flex items-center justify-end empty:hidden">
          <Actions mode={mode} onState={act} state={state} />
        </div>
        <PageFooter />
      </main>
    </div>
  );
};
