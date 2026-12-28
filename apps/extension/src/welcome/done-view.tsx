import "./done.css";

import { useEffect, useRef, useState } from "react";

import { Button } from "@better-judge/ui";

import type { AccessMode } from "../domain/access-mode.ts";

import { Brand } from "../brand.tsx";
import { DemoWindow } from "./demo-window.tsx";
import { type DemoState, DONE_TEXT } from "./done-text.ts";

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
        {isOpen ? "Как было раньше" : "Вернуться"}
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
      Показать ещё раз
    </Button>
  ) : null;
};

const Heading = ({ mode }: { readonly mode: AccessMode }) => {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <Brand />
        <span className="rounded-full bg-wash px-3 py-1 text-caption text-muted">
          Режим: <b className="font-semibold text-ink">{DONE_TEXT[mode].modeName}</b>
        </span>
      </div>
      <h1
        className="m-0 mt-6 text-title2 font-bold tracking-[-0.01em] text-balance text-ink outline-none sm:text-headline"
        ref={headingRef}
        tabIndex={-1}
      >
        {DONE_TEXT[mode].heading}
      </h1>
    </>
  );
};

/** The second welcome screen: shows on a picture of a judge what happens in the chosen mode. */
export const DoneView = ({
  mode,
  onBack,
}: {
  readonly mode: AccessMode;
  readonly onBack: () => void;
}) => {
  const { act, rootRef, state } = useDemoState(mode);
  const text = DONE_TEXT[mode];
  return (
    <div className="min-h-dvh bg-paper text-ink">
      <main className="mx-auto w-full max-w-[960px] px-4 py-6 sm:px-8 sm:py-9" ref={rootRef}>
        <Heading mode={mode} />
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
        <div className="mt-3 flex min-h-11 items-center justify-between gap-3">
          <button
            className="min-h-11 cursor-pointer border-0 bg-transparent p-0 text-footnote text-muted underline underline-offset-2 hover:text-ink"
            onClick={onBack}
            type="button"
          >
            Изменить режим
          </button>
          <Actions mode={mode} onState={act} state={state} />
        </div>
      </main>
    </div>
  );
};
