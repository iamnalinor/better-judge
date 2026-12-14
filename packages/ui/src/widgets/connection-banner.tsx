import type { JSX } from "react";

import { useConnection, useContestApp } from "../app/contest-app-provider.tsx";
import { Button } from "../kit/primitives/button.tsx";
import { Spinner } from "../kit/primitives/icons.tsx";

export type ConnectionBannerProps = {
  readonly className?: string;
};

/** Collapsible header banner driven by ContestApp.connection without layout jump when online. */
export const ConnectionBanner = ({ className = "" }: ConnectionBannerProps): JSX.Element => {
  const app = useContestApp();
  const connection = useConnection();
  const isDisconnected = connection !== "online";
  const isOffline = connection === "offline";

  return (
    <div
      aria-hidden={!isDisconnected}
      className={`bj-note bg-wash ${className}`.trim()}
      data-open={isDisconnected}
      role="status"
    >
      <div className="min-h-0 overflow-hidden">
        <div className="flex items-center justify-center gap-3 border-b border-rule px-4 py-2.5 text-subhead text-ink">
          {!isOffline && (
            <span aria-hidden="true" className="flex-none text-muted">
              <Spinner size={16} />
            </span>
          )}
          <span>{isOffline ? "Нет соединения с сетью" : "Пропала связь. Переподключаемся"}</span>
          {isOffline && (
            <Button
              onClick={() => {
                app.connection.checkNow();
              }}
              size="sm"
              variant="ghost"
            >
              Проверить
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};
