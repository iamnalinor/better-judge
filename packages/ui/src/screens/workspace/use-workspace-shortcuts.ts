import { useEffect, useEffectEvent } from "react";

import { IS_MAC } from "../../kit/primitives/kbd.tsx";

type WorkspaceShortcutActions = {
  /** A custom editor slot binds its own shortcuts; leave this off to avoid double firing. */
  readonly isEnabled: boolean;
  readonly onAddTest?: (() => void) | undefined;
  readonly onRun?: (() => void) | undefined;
  readonly onSubmit: () => void;
};

const hasMod = (event: KeyboardEvent): boolean =>
  IS_MAC ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;

const pickAction = (
  event: KeyboardEvent,
  { onAddTest, onRun, onSubmit }: WorkspaceShortcutActions,
): (() => void) | undefined => {
  if (
    event.code === "KeyN" &&
    event.ctrlKey &&
    !event.shiftKey &&
    !event.metaKey &&
    event.altKey === !IS_MAC
  ) {
    return onAddTest;
  }
  if (hasMod(event) && !event.altKey && event.key === "Enter") {
    return event.shiftKey ? onSubmit : onRun;
  }
  return undefined;
};

/** Run / submit / new-test hotkeys that work anywhere on the page, not only inside the editor. */
export const useWorkspaceShortcuts = (actions: WorkspaceShortcutActions): void => {
  const handle = useEffectEvent((event: KeyboardEvent): void => {
    if (!actions.isEnabled || event.defaultPrevented || event.isComposing) {
      return;
    }
    // Modal dialogs own their keyboard: Mod+Enter there must not run or submit the code behind.
    if (event.target instanceof Element && event.target.closest("dialog") !== null) {
      return;
    }
    const action = pickAction(event, actions);
    if (action === undefined) {
      return;
    }
    event.preventDefault();
    // Monaco ignores `preventDefault` and would also insert an empty line on Mod+Enter.
    event.stopPropagation();
    action();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent): void => {
      handle(event);
    };
    // Capture phase: the listener must run before Monaco's own.
    globalThis.addEventListener("keydown", listener, { capture: true });
    return () => {
      globalThis.removeEventListener("keydown", listener, true);
    };
  }, []);
};
