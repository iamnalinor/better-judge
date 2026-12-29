import { Button, ErrorPanel, Spinner } from "@better-judge/ui";

export const Checking = () => (
  <p
    className="m-0 flex flex-1 animate-[bj-fade-in_200ms_250ms_both] items-center justify-center gap-2 text-footnote text-muted"
    role="status"
  >
    <Spinner size={16} />
    Проверяю страницу
  </p>
);

export const CheckFailure = ({
  reason,
  title,
  retry,
}: {
  readonly reason: string;
  readonly title: string;
  readonly retry: () => void;
}) => (
  <>
    <ErrorPanel compact summary={reason} title={title} />
    <Button className="w-full" data-primary="" onClick={retry} variant="primary">
      Повторить
    </Button>
  </>
);
