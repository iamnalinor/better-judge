import { useIsMutating } from "@tanstack/react-query";
import { type JSX, useState } from "react";

import type { ContestRef, ProblemId } from "@better-judge/contract";

import { useSession } from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { useMessages } from "../../i18n/messages.ts";
import { Modal } from "../../kit/overlays/modal.tsx";
import { Button } from "../../kit/primitives/button.tsx";
import { Ask } from "../../kit/primitives/icons.tsx";
import { useClars } from "../parts/clars-query.ts";
import { AskForm } from "./ask-form.tsx";

type AskButtonProps = {
  readonly contestRef: ContestRef;
  /** The problem chosen in the form at first. */
  readonly problemId?: ProblemId;
  readonly look: "page" | "tab-row";
};

const AskTrigger = ({
  look,
  onClick,
}: {
  readonly look: AskButtonProps["look"];
  readonly onClick: () => void;
}): JSX.Element => {
  const m = useMessages();
  return look === "page" ? (
    <Button onClick={onClick} variant="primary">
      <Ask size={18} />
      {m.ask}
    </Button>
  ) : (
    <Button
      aria-label={m.ask}
      className="h-7! text-footnote!"
      onClick={onClick}
      size="sm"
      variant="ghost"
    >
      <Ask size={16} />
      <span className="hidden @min-[21rem]:inline">{m.ask}</span>
    </Button>
  );
};

const useIsSending = (contestRef: ContestRef, userId = ""): boolean =>
  useIsMutating({
    mutationKey: [...contestQueryKeys.clars(contestRef, userId), "ask"],
    exact: true,
  }) > 0;

export const useAskModal = (
  { contestRef, look, problemId }: AskButtonProps,
  returnFocus?: () => void,
): {
  readonly isOpen: boolean;
  readonly isSending: boolean;
  readonly open: () => void;
  readonly trigger: JSX.Element | null;
  readonly modal: JSX.Element | null;
} => {
  const m = useMessages();
  const [isOpen, setIsOpen] = useState(false);
  const [opening, setOpening] = useState(0);
  const session = useSession(contestRef);
  const list = useClars(contestRef);
  const userId = session?.user.id;
  const isSending = useIsSending(contestRef, userId);
  const canAsk = session?.clars?.ask !== undefined && list?.canAsk === true;
  const close = (): void => {
    setIsOpen(false);
  };
  const open = (): void => {
    setOpening((previous) => previous + 1);
    setIsOpen(true);
  };
  return {
    isOpen,
    isSending,
    open,
    trigger: canAsk ? <AskTrigger look={look} onClick={open} /> : null,
    // The contest can end while the form is open. Leave its text in place.
    modal:
      userId === undefined ? null : (
        <Modal
          dismissible={!isSending}
          onClose={close}
          open={isOpen}
          returnFocus={returnFocus}
          size="lg"
          title={m.questionForJury}
        >
          <AskForm
            contestRef={contestRef}
            key={JSON.stringify([...contestQueryKeys.clars(contestRef, userId), opening])}
            onClose={close}
            problemId={problemId}
            userId={userId}
          />
        </Modal>
      ),
  };
};

export const AskButton = (props: AskButtonProps): JSX.Element => {
  const { modal, trigger } = useAskModal(props);
  return (
    <>
      {trigger}
      {modal}
    </>
  );
};
