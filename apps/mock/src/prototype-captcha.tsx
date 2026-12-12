import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Check, Spinner, X } from "@better-judge/ui";

/** The Cloudflare mark the real widget carries in its corner. */
const Cloud = () => (
  <svg aria-hidden="true" fill="#f6821f" height="10" viewBox="0 0 24 16" width="15">
    <path d="M6.5 15A4 4 0 1 1 7.19 7.06A5.5 5.5 0 0 1 17.98 8.04A3.5 3.5 0 0 1 17.5 15Z" />
  </svg>
);

const TEXT = { idle: "Подтверди, что ты человек", checking: "Проверка…", done: "Успех!" } as const;
/** A stand-in for the Cloudflare Turnstile widget: the same box with one checkbox, only the check itself is local. */
const Turnstile = ({ open, onPass }: { open: boolean; onPass: () => void }) => {
  const [wasOpen, setWasOpen] = useState(open);
  const [st, setSt] = useState<keyof typeof TEXT>("idle");
  const pass = useEffectEvent(onPass);
  if (wasOpen !== open) {
    setWasOpen(open);
    setSt("idle");
  }
  useEffect(() => {
    if (!open || st === "idle") {
      return;
    }
    const timer = setTimeout(
      () => {
        if (st === "checking") {
          setSt("done");
        } else {
          pass();
        }
      },
      st === "checking" ? 1100 : 700,
    );
    return () => {
      clearTimeout(timer);
    };
  }, [open, st]);
  const glyphs = {
    idle: null,
    checking: <Spinner size={16} />,
    done: <Check size={16} />,
  };
  return (
    <button
      aria-disabled={st !== "idle"}
      aria-label={TEXT[st]}
      className="ts"
      data-st={st}
      onClick={() => {
        if (st === "idle") {
          setSt("checking");
        }
      }}
      type="button"
    >
      <span className="ts-box">{glyphs[st]}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span>{TEXT[st]}</span>
        <span className="ts-foot">
          <Cloud />
          Cloudflare · Конфиденциальность · Условия
        </span>
      </span>
    </button>
  );
};

/**
Manages native `<dialog>` top-layer lifecycle with real open & close transitions (150ms).
Opening calls `showModal()` first and promotes to `"open"` on the next frame so the enter transition never skips;
closing plays `"closing"` for 150ms before calling `dialog.close()`.
*/
const enterDialog = (dialog: HTMLDialogElement, settle: () => void): (() => void) => {
  if (!dialog.open) {
    dialog.showModal();
  }
  let secondFrame = 0;
  const firstFrame = requestAnimationFrame(() => {
    secondFrame = requestAnimationFrame(settle);
  });
  return () => {
    cancelAnimationFrame(firstFrame);
    cancelAnimationFrame(secondFrame);
  };
};

const useDialogMotion = (isOpen: boolean, closeMs = 150) => {
  type DialogMotionState = "closed" | "closing" | "entering" | "open";
  const ref = useRef<HTMLDialogElement>(null);
  const [wasOpen, setWasOpen] = useState(isOpen);
  const [motionState, setMotionState] = useState<DialogMotionState>(isOpen ? "entering" : "closed");
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    setMotionState(isOpen ? "entering" : "closing");
  }

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog === null) {
      return;
    }
    if (isOpen) {
      return enterDialog(dialog, () => {
        setMotionState("open");
      });
    }
    if (!dialog.open) {
      return;
    }
    const timer = globalThis.setTimeout(() => {
      if (dialog.open) {
        dialog.close();
      }
      setMotionState("closed");
    }, closeMs);
    return () => {
      clearTimeout(timer);
    };
  }, [isOpen, closeMs]);

  return { ref, motionState, rendered: motionState !== "closed" };
};

const CaptchaContent = ({
  open,
  titleId = "ej-captcha",
  onClose,
  onPass,
  busy = false,
}: {
  open: boolean;
  titleId?: string;
  onClose: () => void;
  onPass: () => void;
  busy?: boolean;
}) => (
  <>
    <button
      aria-label="Закрыть"
      className="captcha-x hov press quiet flex size-8 items-center justify-center rounded-md border-0 bg-transparent text-muted"
      disabled={busy}
      onClick={onClose}
      type="button"
    >
      <X size={18} />
    </button>
    <h2 className="captcha-title" id={titleId}>
      Подтверди, что ты не бот
    </h2>
    {busy ? (
      <div className="flex h-[65px] items-center justify-center gap-2.5 rounded-lg border border-rule bg-wash text-subhead font-semibold text-muted">
        <Spinner />
        Входим
      </div>
    ) : (
      <Turnstile onPass={onPass} open={open} />
    )}
  </>
);

/**
The browser check, as on the site (hse-lecture-notes, web/src/shared/chat/panel/turnstile-modal.tsx):
a dialog with a title, a cross and the widget. The cross, Esc and a click on the dimmed page all cancel.
*/
export const CaptchaModal = ({
  open,
  onClose,
  onPass,
}: {
  open: boolean;
  onClose: () => void;
  onPass: () => void;
}) => {
  const { ref, motionState, rendered } = useDialogMotion(open);
  return createPortal(
    <dialog
      aria-hidden={!open}
      aria-labelledby="ej-captcha"
      className="modal-dialog bj-modal-dialog"
      data-state={motionState}
      inert={!open}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      ref={ref}
    >
      <div aria-hidden="true" className="modal-backdrop bj-modal-backdrop" onClick={onClose} />
      <div className="modal-slot bj-modal-slot" data-size="sm">
        <div className="captcha-card">
          {rendered && <CaptchaContent onClose={onClose} onPass={onPass} open={open} />}
        </div>
      </div>
    </dialog>,
    document.body,
  );
};
