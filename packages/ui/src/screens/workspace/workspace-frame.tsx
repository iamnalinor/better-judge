import { Component, type JSX, type ReactNode, type RefObject } from "react";

type Props = {
  readonly children: ReactNode;
  readonly isWide: boolean;
  readonly isListOpen: boolean;
  readonly mainRef: RefObject<HTMLElement | null>;
};

type Restore = (() => void) | null;

const readingTop = (pane: Element, isWide: boolean): number =>
  isWide
    ? pane.getBoundingClientRect().top
    : (document.querySelector("[data-site-header]")?.getBoundingClientRect().bottom ?? 0);

const readingPosition = (pane: HTMLElement, wasWide: boolean): Restore => {
  const edge = readingTop(pane, wasWide);
  const bounds = pane.getBoundingClientRect();
  if (wasWide ? pane.scrollTop === 0 : bounds.top >= edge || bounds.bottom <= edge) {
    return null;
  }
  for (const paragraph of pane.querySelectorAll(
    "p, li, pre, h1, h2, h3, tr, code[data-bj-sample-code]",
  )) {
    const { top, bottom } = paragraph.getBoundingClientRect();
    if (bottom <= edge || top >= Math.min(bounds.bottom, innerHeight)) {
      continue;
    }
    const offset = top - edge;
    return () => {
      if (!pane.contains(paragraph) || !pane.isConnected) {
        return;
      }
      const delta = paragraph.getBoundingClientRect().top - readingTop(pane, !wasWide) - offset;
      if (wasWide) {
        globalThis.scrollBy(0, delta);
      } else {
        pane.scrollBy(0, delta);
      }
    };
  }
  return null;
};

const focusedControl = (main: HTMLElement): Restore => {
  const active = document.activeElement;
  const control = active instanceof HTMLElement ? active.dataset["bjControl"] : undefined;
  if (control === undefined || !main.contains(active)) {
    return null;
  }
  return () => {
    if (document.activeElement !== document.body && document.activeElement !== active) {
      return;
    }
    for (const item of main.querySelectorAll<HTMLElement>("[data-bj-control]")) {
      if (
        item !== active &&
        item.dataset["bjControl"] === control &&
        item.closest("[inert]") === null
      ) {
        item.focus();
        return;
      }
    }
  };
};

/** Scrolling to the statement must not take the text being typed out of view. */
const isTyping = (): boolean => {
  const { activeElement } = document;
  return (
    activeElement !== null &&
    activeElement.closest('textarea, [role="textbox"], [contenteditable]') !== null
  );
};

const statementPosition = (main: HTMLElement, wasWide: boolean): Restore => {
  const pane = main.querySelector<HTMLElement>("[data-bj-reading]");
  return pane === null || isTyping() ? null : readingPosition(pane, wasWide);
};

// getSnapshotBeforeUpdate runs before React removes the focused control or collapses the
// statement's scroll range. A layout effect alone sees only the new geometry.
// eslint-disable-next-line @eslint-react/no-class-component -- React only exposes pre-mutation snapshots to class components.
export class WorkspaceFrame extends Component<Props, unknown, Restore> {
  override getSnapshotBeforeUpdate(previous: Props): Restore {
    const main = this.props.mainRef.current;
    if (main === null) {
      return null;
    }
    if (previous.isWide !== this.props.isWide) {
      const focus = focusedControl(main);
      const scroll = statementPosition(main, previous.isWide);
      return () => {
        focus?.();
        scroll?.();
      };
    }
    return previous.isListOpen === this.props.isListOpen ? null : focusedControl(main);
  }

  override componentDidUpdate(_previous: Props, _state: unknown, restore?: Restore): void {
    restore?.();
  }

  override render(): JSX.Element {
    const { children, isWide, mainRef } = this.props;
    return (
      <main
        className={
          isWide
            ? "flex h-[calc(100dvh-var(--bj-workspace-top,61px))] min-h-0 flex-none overflow-hidden bg-ground p-2"
            : "flex flex-col gap-2 bg-ground p-2 pb-24"
        }
        ref={mainRef}
      >
        {children}
      </main>
    );
  }
}
