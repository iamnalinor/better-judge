import { Button, ErrorPanel, localizeDiagnostic, Spinner, useMessages } from "@better-judge/ui";

import { useAppMessages } from "../messages.ts";

export const Checking = () => {
  const m = useAppMessages();
  return (
    <p
      className="m-0 flex flex-1 animate-[bj-fade-in_200ms_250ms_both] items-center justify-center gap-2 text-footnote text-muted"
      role="status"
    >
      <Spinner size={16} />
      {m.checking}
    </p>
  );
};

export const CheckFailure = ({
  reason,
  title,
  retry,
}: {
  readonly reason: string;
  readonly title: string;
  readonly retry: () => void;
}) => {
  const m = useAppMessages();
  const ui = useMessages();
  return (
    <>
      <ErrorPanel compact summary={localizeDiagnostic(reason, ui)} title={title} />
      <Button className="w-full" data-primary="" onClick={retry} variant="primary">
        {m.retry}
      </Button>
    </>
  );
};
