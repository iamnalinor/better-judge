import type { JSX } from "react";

import { useConnection } from "../app/contest-app-provider.tsx";
import { Spinner } from "../kit/primitives/icons.tsx";

export type ConnectionBannerProps = {
  readonly className?: string;
};

/** Collapsible header banner driven by ContestApp.connection without layout jump when online. */
export const ConnectionBanner = ({ className = "" }: ConnectionBannerProps): JSX.Element => {
  const connection = useConnection();
  const isDisconnected = connection !== "online";

  return (
    <div
      aria-hidden={!isDisconnected}
      className={`bj-note bg-wash ${className}`.trim()}
      data-open={isDisconnected}
      role="status"
    >
      <div className="min-h-0 overflow-hidden">
        <div className="flex items-center justify-center gap-3 border-b border-rule px-4 py-2.5 text-subhead text-ink">
          <span aria-hidden="true" className="flex-none text-muted">
            <Spinner size={16} />
          </span>
          <span>Пропала связь. Переподключаемся</span>
        </div>
      </div>
    </div>
  );
};
