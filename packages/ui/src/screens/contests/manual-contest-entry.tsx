import { type JSX, type SyntheticEvent, useId, useState } from "react";

import { useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { Button } from "../../kit/primitives/button.tsx";
import { Field, TextInput } from "../../kit/primitives/field.tsx";
import { contestHref } from "../../router/paths.ts";
import { buildQueryHref, parseManualContestInput } from "../parts/route-params.ts";

export type ManualContestEntryProps = {
  readonly onSelectContest?: (contestId: string) => void;
};

/** Fallback entry form shown when the provider has no catalog and no default contestId is configured. */
export const ManualContestEntry = ({ onSelectContest }: ManualContestEntryProps): JSX.Element => {
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const [rawInput, setRawInput] = useState("");
  const [error, setError] = useState<null | string>(null);
  const inputId = useId();
  const errorId = `${inputId}-error`;

  const parsed = parseManualContestInput(rawInput);

  const handleSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (parsed === null) {
      setError("Введи номер контеста или корректную ссылку с параметром contest_id");
      return;
    }
    setError(null);
    if (onSelectContest !== undefined) {
      onSelectContest(parsed);
      return;
    }
    const params = new URLSearchParams({ contestId: parsed });
    void navigate(buildQueryHref(contestHref.login(router.basePath), params));
  };

  return (
    <main className="flex flex-1 items-center px-4 pt-8 pb-24 sm:px-6 sm:pb-32">
      <form className="mx-auto flex w-full max-w-[440px] flex-col gap-5" onSubmit={handleSubmit}>
        <div>
          <h1 className="m-0 text-headline font-bold tracking-[-0.01em] text-ink">
            Открыть контест
          </h1>
          <p className="m-0 mt-2 text-subhead text-muted">
            На этом сервере список контестов недоступен. Вставь ссылку на контест или его номер.
          </p>
        </div>
        <Field
          errorId={errorId}
          hint="Например, 2401 или https://judge.example/cgi-bin/new-client?contest_id=2401"
          id={inputId}
          label="Ссылка или номер контеста"
          {...(error !== null && { error })}
        >
          <TextInput
            aria-describedby={error === null ? undefined : errorId}
            autoCapitalize="off"
            id={inputId}
            invalid={error !== null}
            name="contest"
            onChange={(event) => {
              setRawInput(event.target.value);
              setError(null);
            }}
            placeholder="2401"
            spellCheck={false}
            value={rawInput}
          />
        </Field>
        <Button
          className="w-full"
          disabled={rawInput.trim().length === 0}
          size="lg"
          type="submit"
          variant="primary"
        >
          Перейти ко входу
        </Button>
      </form>
    </main>
  );
};
