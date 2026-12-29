import { type JSX, useEffect, useRef, useState } from "react";

import {
  useContestApp,
  useOptionalRouterAdapter,
  useToasts,
} from "../../app/contest-app-context.ts";
import { resolveToast, type ToastAction, type ToastItem } from "../../app/toast-store.ts";
import { useMessages } from "../../i18n/messages.ts";
import { FadingText } from "../display/fading-text.tsx";
import { ChevronRight, X } from "../primitives/icons.tsx";
import { useToastOffset } from "./toast-offset.ts";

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

const ToastBody = ({
  item,
  onClose,
}: {
  readonly item: ToastItem;
  readonly onClose: () => void;
}): JSX.Element => {
  const m = useMessages();
  const { title, detail } = resolveToast(item, m);
  const hasDetail = detail !== undefined && detail.length > 0;

  const titleClass = hasDetail ? "text-subhead font-semibold text-ink" : "text-subhead text-ink";
  const { onOpen } = item;
  const text = (
    <>
      {item.shouldWrapTitle === true ? (
        <span className={`${titleClass} wrap-anywhere`}>{title}</span>
      ) : (
        <FadingText className={titleClass} title={title}>
          {title}
        </FadingText>
      )}
      {hasDetail && item.shouldWrapDetail === true && (
        <span className="block max-h-40 overflow-y-auto text-footnote wrap-anywhere text-muted">
          {detail}
        </span>
      )}
      {hasDetail && item.shouldWrapDetail !== true && (
        <FadingText className="text-footnote text-muted" title={detail}>
          {detail}
        </FadingText>
      )}
    </>
  );

  if (onOpen === undefined) {
    return <div className="min-w-0 flex-1">{text}</div>;
  }
  return (
    // The button covers the whole notice; only the closing cross lies above it.
    <button
      className="group flex min-w-0 flex-1 items-center gap-2 border-0 bg-transparent p-0 text-left after:absolute after:inset-0 after:rounded-xl"
      onClick={() => {
        onOpen();
        onClose();
      }}
      type="button"
    >
      <span className="flex min-w-0 flex-1 flex-col">{text}</span>
      <ChevronRight
        className="flex-none text-faint transition-[color,translate] group-hover:translate-x-0.5 group-hover:text-ink"
        size={16}
      />
    </button>
  );
};

export type ToastProps = {
  readonly item: ToastItem;
  readonly onDismiss: (id: string) => void;
};

export const Toast = ({ item, onDismiss }: ToastProps): JSX.Element => {
  const m = useMessages();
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

  return (
    <div
      className={`bj-toast pointer-events-auto relative flex w-full flex-none items-center gap-2 rounded-xl border border-rule bg-card py-2.5 pr-2 pl-3.5 text-ink shadow-[0_8px_28px_rgb(0_0_0/0.12)] sm:w-[360px] ${item.onOpen === undefined ? "" : "transition-colors hover:border-rule2"}`}
      data-leaving={leaving ? "" : undefined}
      role="status"
    >
      <ToastBody item={item} onClose={close} />
      {item.action !== undefined && <ToastActionControl action={item.action} onClose={close} />}
      <button
        aria-label={m.close}
        className="bj-press hit-44 relative z-1 flex size-8 flex-none items-center justify-center rounded-md border-0 bg-wash2 text-ink hover:bg-wash"
        onClick={close}
        type="button"
      >
        <X size={16} />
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

const ToasterList = ({ items, onDismiss }: StandaloneToasterProps): JSX.Element => {
  const ref = useRef<HTMLDivElement>(null);
  useToastOffset(ref, items.length > 0);
  return (
    <div
      aria-live="polite"
      // The padding leaves room for shadows, which a scrollable box would cut.
      className="pointer-events-none fixed inset-x-0 top-2.5 z-50 -mt-5 flex max-h-[calc(100dvh+10px)] flex-col items-end gap-2 overflow-y-auto px-4 pt-5 pb-9 sm:left-auto"
      ref={ref}
    >
      {items.map((item) => (
        <Toast item={item} key={item.id} onDismiss={onDismiss} />
      ))}
    </div>
  );
};

/** Renders the application toast queue; accepts explicit props for standalone usage. */
export const Toaster = ({ items, onDismiss }: ToasterProps): JSX.Element => {
  return items === undefined ? (
    <ConnectedToaster />
  ) : (
    <ToasterList items={items} onDismiss={onDismiss} />
  );
};
