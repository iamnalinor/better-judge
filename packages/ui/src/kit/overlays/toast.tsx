import { type JSX, useEffect, useState } from "react";

import type { ToastAction, ToastItem, ToastTone } from "../../app/toast-store.ts";

import {
  useContestApp,
  useOptionalRouterAdapter,
  useToasts,
} from "../../app/contest-app-context.ts";
import { FadingText } from "../display/fading-text.tsx";
import { X } from "../primitives/icons.tsx";

const LEAVE_DELAY_MS = 200;

const ACTION_CLASS =
  "bj-press hit-44 relative flex-none rounded-md border border-rule bg-wash2 px-2.5 py-1 text-caption font-semibold text-ink no-underline hover:bg-wash";

const isExternalHref = (href: string): boolean => /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(href);

const ToastActionControl = ({
  action,
  onClose,
}: {
  readonly action: ToastAction;
  readonly onClose: () => void;
}): JSX.Element => {
  const router = useOptionalRouterAdapter();
  const handleClick = (): void => {
    action.onClick?.();
    onClose();
  };

  if (action.href !== undefined) {
    if (router !== null && !isExternalHref(action.href)) {
      const Link = router.Link;
      return (
        <Link className={ACTION_CLASS} onClick={handleClick} to={action.href}>
          {action.label}
        </Link>
      );
    }
    return (
      <a className={ACTION_CLASS} href={action.href} onClick={handleClick}>
        {action.label}
      </a>
    );
  }

  return (
    <button className={ACTION_CLASS} onClick={handleClick} type="button">
      {action.label}
    </button>
  );
};

const TONE_INDICATOR: Readonly<Record<Exclude<ToastTone, "info">, string>> = {
  success: "bg-ok",
  warning: "bg-warn",
  error: "bg-bad",
};

export type ToastProps = {
  readonly item: ToastItem;
  readonly onDismiss: (id: string) => void;
};

export const Toast = ({ item, onDismiss }: ToastProps): JSX.Element => {
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const duration = item.durationMs ?? 0;
    if (duration <= 0) {
      return;
    }
    const timer = setTimeout(() => {
      setLeaving(true);
    }, duration);
    return () => {
      clearTimeout(timer);
    };
  }, [item.durationMs]);

  useEffect(() => {
    if (!leaving) {
      return;
    }
    const timer = setTimeout(() => {
      onDismiss(item.id);
    }, LEAVE_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [item.id, leaving, onDismiss]);

  const close = (): void => {
    setLeaving(true);
  };
  const hasDetail = item.detail !== undefined && item.detail.length > 0;
  const titleClass = hasDetail ? "text-subhead font-semibold text-ink" : "text-subhead text-ink";

  return (
    <div
      className="bj-toast pointer-events-auto flex w-full items-center gap-3 rounded-xl border border-rule bg-card py-2.5 pr-2 pl-3.5 text-ink shadow-[0_8px_28px_rgb(0_0_0/0.12)] sm:w-[360px]"
      data-leaving={leaving ? "" : undefined}
      role="status"
    >
      {item.tone !== "info" && (
        <span
          aria-hidden="true"
          className={`h-6 w-1 flex-none rounded-full ${TONE_INDICATOR[item.tone]}`}
        />
      )}
      <div className="min-w-0 flex-1">
        {item.shouldWrapTitle === true ? (
          <span className={`${titleClass} wrap-anywhere`}>{item.title}</span>
        ) : (
          <FadingText className={titleClass} title={item.title}>
            {item.title}
          </FadingText>
        )}
        {hasDetail && (
          <FadingText className="text-footnote text-muted" title={item.detail}>
            {item.detail}
          </FadingText>
        )}
      </div>
      {item.action !== undefined && <ToastActionControl action={item.action} onClose={close} />}
      <button
        aria-label="Закрыть"
        className="bj-press hit-44 relative flex size-8 flex-none items-center justify-center rounded-md border-0 bg-transparent text-muted hover:bg-wash hover:text-ink"
        onClick={close}
        type="button"
      >
        <X size={12} />
      </button>
    </div>
  );
};

type StandaloneToasterProps = {
  readonly items: readonly ToastItem[];
  readonly onDismiss: (id: string) => void;
};

export type ToasterProps =
  | StandaloneToasterProps
  | { readonly items?: never; readonly onDismiss?: never };

const ConnectedToaster = (): JSX.Element => {
  const app = useContestApp();
  const items = useToasts();
  return <ToasterList items={items} onDismiss={app.toasts.dismiss} />;
};

const ToasterList = ({ items, onDismiss }: StandaloneToasterProps): JSX.Element => (
  <div
    aria-live="polite"
    className="pointer-events-none fixed inset-x-4 bottom-(--bj-toast-bottom,1rem) z-50 flex flex-col items-end gap-2 sm:left-auto"
  >
    {items.map((item) => (
      <Toast item={item} key={item.id} onDismiss={onDismiss} />
    ))}
  </div>
);

/** Renders the application toast queue; accepts explicit props for standalone usage. */
export const Toaster = ({ items, onDismiss }: ToasterProps): JSX.Element => {
  return items === undefined ? (
    <ConnectedToaster />
  ) : (
    <ToasterList items={items} onDismiss={onDismiss} />
  );
};
