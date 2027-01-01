import type { JSX, ReactNode } from "react";

import { useMessages } from "../../i18n/messages.ts";
import { Spinner } from "../primitives/icons.tsx";
import { Modal } from "./modal.tsx";

export type CaptchaModalProps = {
  readonly open: boolean;
  readonly title?: string;
  readonly busy?: boolean;
  readonly busyLabel?: string;
  readonly onClose: () => void;
  readonly renderWidget: () => ReactNode;
};

/** Presentational browser-check dialog that delegates the captcha widget rendering to the host. */
export const CaptchaModal = ({
  busy = false,
  busyLabel,
  onClose,
  open,
  renderWidget,
  title,
}: CaptchaModalProps): JSX.Element | null => {
  const m = useMessages();
  return (
    <Modal dismissible={!busy} onClose={onClose} open={open} size="sm" title={title ?? m.verify}>
      {busy ? (
        <div
          className="flex h-[65px] items-center justify-center gap-2.5 rounded-lg border border-rule bg-wash text-subhead font-semibold text-muted"
          role="status"
        >
          <Spinner />
          <span>{busyLabel ?? m.signingIn}</span>
        </div>
      ) : (
        renderWidget()
      )}
    </Modal>
  );
};
