import type { JSX } from "react";

import type { RunId } from "@better-judge/contract";

import { useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { useMessages } from "../../i18n/messages.ts";
import { ChevronLeft } from "../../kit/primitives/icons.tsx";
import { contestHref } from "../../router/paths.ts";

export const RunBreadcrumbs = ({
  contestId,
  runId,
}: {
  readonly contestId: string;
  readonly runId: RunId;
}): JSX.Element => {
  const m = useMessages();
  const router = useRouterAdapter();
  const Link = router.Link;
  return (
    <nav
      aria-label={m.navigation}
      className="flex min-h-10 items-center gap-1.5 text-footnote text-muted"
    >
      <Link
        className="quiet flex items-center gap-1 text-inherit not-disabled:hover:text-ink"
        to={contestHref.runs(router.basePath, contestId)}
      >
        <ChevronLeft size={14} />
        {m.mySubmissions}
      </Link>
      <span aria-hidden="true" className="text-faint">
        /
      </span>
      <span className="text-ink">{runId}</span>
    </nav>
  );
};
