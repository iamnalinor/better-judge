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
const Turnstile = ({ onPass }: { readonly onPass: () => void }) => {
  const [st, setSt] = useState<keyof typeof TEXT>("idle");
  const pass = useEffectEvent(onPass);
  useEffect(() => {
    if (st === "idle") {
      return;
    }
    const t = setTimeout(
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
      clearTimeout(t);
    };
  }, [st]);
  return (
    <button
      aria-disabled={st !== "idle"}
      aria-label={TEXT[st]}
      data-bj-dev-captcha="widget"
      data-st={st}
      onClick={() => {
        if (st === "idle") {
          setSt("checking");
        }
      }}
      type="button"
    >
      <span data-bj-dev-captcha="box">
        {st === "checking" && <Spinner size={16} />}
        {st === "done" && <Check size={16} />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span>{TEXT[st]}</span>
        <span data-bj-dev-captcha="foot">
          <Cloud />
          Cloudflare · Конфиденциальность · Условия
        </span>
      </span>
    </button>
  );
};

const enterDialog = (dialog: HTMLDialogElement): (() => void) => {
  if (!dialog.open) {
    dialog.showModal();
  }
  const { dataset } = dialog;
  dataset["state"] = "entering";
  let nextFrame = 0;
  const firstFrame = requestAnimationFrame(() => {
    nextFrame = requestAnimationFrame(() => {
      dataset["state"] = "open";
    });
  });
  return () => {
    cancelAnimationFrame(firstFrame);
    cancelAnimationFrame(nextFrame);
  };
};

/** Preserve the prototype's native top-layer dialog and 150 ms exit animation. */
const useDialogMotion = (isOpen: boolean) => {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog === null) {
      return;
    }
    if (isOpen) {
      return enterDialog(dialog);
    }
    if (!dialog.open) {
      return;
    }
    dialog.dataset["state"] = "closing";
    const timer = globalThis.setTimeout(() => {
      dialog.close();
      dialog.dataset["state"] = "closed";
    }, 150);
    return () => {
      clearTimeout(timer);
    };
  }, [isOpen]);
  return ref;
};

const CaptchaContent = ({
  isOpen,
  titleId = "ej-captcha",
  onClose,
  onPass,
}: {
  readonly isOpen: boolean;
  readonly titleId?: string;
  readonly onClose: () => void;
  readonly onPass: () => void;
}) => (
  <>
    <button
      aria-label="Закрыть"
      className="bj-press flex size-8 items-center justify-center rounded-md border-0 bg-transparent text-muted"
      data-bj-prototype-dialog="captcha-x"
      onClick={onClose}
      type="button"
    >
      <X size={18} />
    </button>
    <h2 data-bj-prototype-dialog="captcha-title" id={titleId}>
      Подтверди, что ты не бот
    </h2>
    <Turnstile key={String(isOpen)} onPass={onPass} />
  </>
);

/**
The browser check, as on the site (hse-lecture-notes, web/src/shared/chat/panel/turnstile-modal.tsx):
a dialog with a title, a cross and the widget. The cross, Esc and a click on the dimmed page all cancel.
*/
export const CaptchaModal = ({
  isOpen,
  onClose,
  onPass,
}: {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onPass: () => void;
}) => {
  const ref = useDialogMotion(isOpen);
  return createPortal(
    <dialog
      aria-hidden={!isOpen}
      aria-labelledby="ej-captcha"
      className="bj-modal-dialog"
      data-bj-prototype-dialog="modal-dialog"
      inert={!isOpen}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      ref={ref}
    >
      <div aria-hidden="true" data-bj-prototype-dialog="modal-backdrop" onClick={onClose} />
      <div data-bj-prototype-dialog="modal-slot">
        <div data-bj-prototype-dialog="captcha-card">
          <CaptchaContent isOpen={isOpen} onClose={onClose} onPass={onPass} />
        </div>
      </div>
    </dialog>,
    document.body,
  );
};
