import type { JSX } from "react";

import { useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { useMessages } from "../../i18n/messages.ts";
import { NotFound } from "../../kit/feedback/not-found.tsx";
import { contestHref } from "../../router/paths.ts";

export type NotFoundViewProps = {
  readonly title?: string;
  readonly note?: string;
  readonly actionLabel?: string;
  readonly actionTo?: string;
};

/** 404 screen routed through RouterAdapter without touching window.location. */
export const NotFoundView = ({
  actionLabel,
  actionTo,
  note,
  title,
}: NotFoundViewProps): JSX.Element => {
  const m = useMessages();
  const router = useRouterAdapter();
  const Link = router.Link;
  const target = actionTo ?? contestHref.list(router.basePath);

  return (
    <NotFound
      action={
        <Link
          className="bj-press inline-flex h-10 items-center justify-center rounded-md bg-ink px-4 text-subhead font-semibold text-paper not-disabled:hover:bg-ink-hover"
          to={target}
        >
          {actionLabel ?? m.toContests}
        </Link>
      }
      note={note ?? m.unavailablePage}
      title={title ?? m.notFound}
    />
  );
};
