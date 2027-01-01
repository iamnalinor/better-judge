import type { JSX } from "react";

import { useAccountUser, useRouterAdapter } from "../app/contest-app-provider.tsx";
import { useCatalogQuery } from "../app/use-catalog-query.ts";
import { useMessages } from "../i18n/messages.ts";
import { ChevronLeft } from "../kit/primitives/icons.tsx";
import { contestHref } from "../router/paths.ts";

export type BackToContestsLinkProps = {
  readonly label?: string;
  readonly className?: string;
};

/** Header link back to the contest catalog; renders nothing when the provider exposes no catalog. */
export const BackToContestsLink = ({
  className = "",
  label,
}: BackToContestsLinkProps): JSX.Element | null => {
  const m = useMessages();
  const user = useAccountUser();
  const router = useRouterAdapter();
  const catalogQuery = useCatalogQuery();

  if (user === undefined && catalogQuery.data?.available !== true) {
    return null;
  }

  const Link = router.Link;
  return (
    <Link
      className={`bj-press hit-44 relative inline-flex min-h-10 shrink-0 items-center gap-1 rounded-md px-2 text-subhead whitespace-nowrap text-muted no-underline hover:bg-wash hover:text-ink ${className}`.trim()}
      to={contestHref.list(router.basePath)}
    >
      <ChevronLeft size={15} />
      <span>{label ?? m.contests}</span>
    </Link>
  );
};
