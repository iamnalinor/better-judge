import type { JSX } from "react";

import { useConnection, useContestApp } from "../app/contest-app-provider.tsx";
import { useMessages } from "../i18n/messages.ts";
import { LAYOUT_EDGE } from "../kit/primitives/brand.tsx";
import { Button } from "../kit/primitives/button.tsx";
import { RotateCw, Spinner, WifiOff } from "../kit/primitives/icons.tsx";

export type ConnectionBannerProps = {
  readonly className?: string;
};

/** Collapsible header banner driven by ContestApp.connection without layout jump when online. */
export const ConnectionBanner = ({ className = "" }: ConnectionBannerProps): JSX.Element => {
  const m = useMessages();
  const app = useContestApp();
  const connection = useConnection();
  const isDisconnected = connection !== "online";
  const isOffline = connection === "offline";

  return (
    <div
      aria-hidden={!isDisconnected}
      className={`bj-note bg-warn-bg ${className}`.trim()}
      data-open={isDisconnected}
      role="status"
    >
      <div className="min-h-0 overflow-hidden">
        <div className="border-b border-rule">
          <div className={`${LAYOUT_EDGE} flex items-center justify-center gap-2.5 py-1.5`}>
            <span aria-hidden="true" className="flex flex-none text-warn">
              {isOffline ? <WifiOff size={16} /> : <Spinner size={16} />}
            </span>
            <span className="min-w-0 text-center text-footnote font-semibold text-ink">
              {isOffline ? m.disconnected : m.reconnecting}
            </span>
            <Button
              aria-label={m.checkConnection}
              onClick={() => {
                app.connection.checkNow();
              }}
              size="sm"
            >
              <RotateCw size={14} />
              {m.checkNow}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
