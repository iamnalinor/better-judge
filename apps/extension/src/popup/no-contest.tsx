import { type SyntheticEvent, useId, useState } from "react";

import { Button, Field, TextInput } from "@better-judge/ui";

import { CONTEST_SOLUTIONS, participantPageUrl } from "../domain/judge-address.ts";
import { Message } from "./message.tsx";
import { openApp, openPage } from "./open-pages.ts";

/** The page is not eJudge: only the address of one can help. Access is offered on that page. */
export const UnknownPage = () => {
  const [address, setAddress] = useState("");
  const [hasError, setHasError] = useState(false);
  const id = useId();
  const errorId = `${id}-error`;
  const handleSubmit = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const url = participantPageUrl(address);
    if (url === undefined) {
      setHasError(true);
      return;
    }
    await openPage(url);
  };
  return (
    <>
      <Message title="Страница не похожа на eJudge">
        Открой свой контест и там снова нажми на значок Better Judge
      </Message>
      <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
        <Field
          errorId={errorId}
          hint="Например, judge.example/cgi-bin/new-client?contest_id=1"
          id={id}
          label="Адрес страницы участника"
          {...(hasError && {
            error: "В адресе должно быть new-client. Скопируй его со страницы входа в контест",
          })}
        >
          <TextInput
            aria-describedby={hasError ? errorId : undefined}
            autoCapitalize="off"
            autoComplete="off"
            className="text-subhead!"
            id={id}
            inputMode="url"
            invalid={hasError}
            onChange={(event) => {
              setAddress(event.target.value);
              setHasError(false);
            }}
            spellCheck={false}
            value={address}
          />
        </Field>
        <Button className="w-full" disabled={address.trim() === ""} type="submit" variant="primary">
          Открыть страницу
        </Button>
      </form>
    </>
  );
};

export const LoadingPage = () => (
  <>
    <Message title="Страница ещё загружается">
      Дождись загрузки и нажми на значок Better Judge ещё раз
    </Message>
    <Button
      className="w-full"
      onClick={() => {
        close();
      }}
      variant="primary"
    >
      Понятно
    </Button>
  </>
);

export const SystemPage = () => (
  <>
    <Message title="Здесь нет контеста">
      Открой страницу контеста на сайте eJudge и нажми на значок ещё раз
    </Message>
    <Button
      className="w-full"
      onClick={async () => {
        await openApp({ instance: CONTEST_SOLUTIONS });
      }}
      variant="primary"
    >
      Открыть contest.solutions
    </Button>
  </>
);

export const JuryPage = ({ url }: { readonly url: string }) => (
  <>
    <Message title="Это страница жюри">
      Better Judge открывает контесты только для участников
    </Message>
    <Button
      className="w-full"
      onClick={async () => {
        await openPage(url);
      }}
      variant="primary"
    >
      Открыть страницу участника
    </Button>
  </>
);
