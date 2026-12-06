import type { JSX, ReactNode } from "react";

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
  busyLabel = "Входим",
  onClose,
  open,
  renderWidget,
  title = "Подтверди, что ты не бот",
}: CaptchaModalProps): JSX.Element | null => (
  <Modal dismissible={!busy} onClose={onClose} open={open} size="sm" title={title}>
    {busy ? (
      <div
        className="flex h-[65px] items-center justify-center gap-2.5 rounded-lg border border-rule bg-wash text-subhead font-semibold text-muted"
        role="status"
      >
        <Spinner />
        <span>{busyLabel}</span>
      </div>
    ) : (
      renderWidget()
    )}
  </Modal>
);
