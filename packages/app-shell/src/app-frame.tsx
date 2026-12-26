import { type ReactNode, useRef } from "react";
import { useLocation } from "react-router";

import { contestHref } from "@better-judge/ui";

import { HeaderBar, LoginHeader } from "./app-header.tsx";
import { useRouteScrollAndFocus } from "./route-focus.ts";

export type AppFrameProps = {
  /** Contest shown in the header, or `undefined` outside a contest. */
  readonly contestId: string | undefined;
  /** Course name of the contest. By default the header shows the title from the judge. */
  readonly contestTitle?: string | undefined;
  /** Link to the original site next to the account. */
  readonly siteLink?: ReactNode;
  readonly children: ReactNode;
  /** Host content after the page, such as a development panel. */
  readonly after?: ReactNode;
};

/** Page frame of a standalone host: skip link, header and focus handling around the routes. */
export const AppFrame = ({ after, children, contestId, contestTitle, siteLink }: AppFrameProps) => {
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLDivElement | null>(null);
  useRouteScrollAndFocus(pathname, mainRef);

  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:border focus:border-rule focus:bg-card focus:px-3 focus:py-2 focus:text-subhead focus:font-semibold focus:text-ink focus:shadow-md"
        href="#main-content"
        onClick={(event) => {
          const main = mainRef.current;
          if (main === null) {
            return;
          }
          event.preventDefault();
          main.focus();
        }}
      >
        Перейти к содержимому
      </a>
      {pathname === contestHref.login() ? (
        <LoginHeader />
      ) : (
        <HeaderBar contestId={contestId} contestTitle={contestTitle} siteLink={siteLink} />
      )}
      <div
        className="flex min-w-0 flex-1 flex-col outline-none"
        id="main-content"
        ref={mainRef}
        tabIndex={-1}
      >
        {children}
      </div>
      {after}
    </div>
  );
};
