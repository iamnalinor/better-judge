import { type SyntheticEvent, useId, useState } from "react";

import { Button, Field, TextInput } from "@better-judge/ui";

import { isInsecureUrl } from "@better-judge/transport-ext";
import { HttpsRequired } from "../permissions/https-required.tsx";
import { useBrowserOperation } from "../permissions/browser-operations.tsx";
import {
  type AddressProblem,
  type JudgeAddress,
  CONTEST_SOLUTIONS,
  parseParticipantPage,
} from "../domain/judge-address.ts";
import { Message } from "./message.tsx";
import { openPage } from "./open-pages.ts";

const problems: Record<AddressProblem, string> = {
  path: "В адресе должно быть new-client. Скопируй его со страницы входа в контест",
  scheme: "Укажи адрес страницы eJudge с https://",
  contest: "Проверь номер контеста в адресе. Нужен один целый номер от 1 до 999999999",
};

/** The page is not eJudge: only the address of one can help. Access is offered on that page. */
export const UnknownPage = () => {
  const [address, setAddress] = useState("");
  const run = useBrowserOperation();
  const [problem, setProblem] = useState<AddressProblem>();
  const [blocked, setBlocked] = useState<JudgeAddress>();
  const hasError = problem !== undefined;
  const id = useId();
  const errorId = `${id}-error`;
  const handleSubmit = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const page = parseParticipantPage(address);
    if (typeof page === "string") {
      setProblem(page);
      return;
    }
    if (isInsecureUrl(new URL(page.url))) {
      setBlocked(page.address);
      return;
    }
    await run("tabs.create", openPage(page.url));
  };
  if (blocked !== undefined)
    return <HttpsRequired address={blocked} originalPath={blocked.instance.entryPath} />;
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
            error: problems[problem],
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
              setProblem(undefined);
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

const PageButton = ({ url, label }: { readonly url: string; readonly label: string }) => {
  const run = useBrowserOperation();
  return (
    <Button
      className="w-full"
      onClick={async () => {
        await run("tabs.create", openPage(url));
      }}
      variant="primary"
    >
      {label}
    </Button>
  );
};

export const SystemPage = () => (
  <>
    <Message title="Здесь нет контеста">
      Открой страницу контеста на сайте eJudge и нажми на значок ещё раз
    </Message>
    <PageButton url={CONTEST_SOLUTIONS.origin} label="Открыть contest.solutions" />
  </>
);

export const JuryPage = ({ url }: { readonly url: string }) => {
  const page = parseParticipantPage(url);
  if (typeof page === "string") return <UnknownPage />;
  if (isInsecureUrl(new URL(url)))
    return <HttpsRequired address={page.address} originalPath={page.address.instance.entryPath} />;
  return (
    <>
      <Message title="Это страница жюри">
        Better Judge открывает контесты только для участников
      </Message>
      <PageButton url={url} label="Открыть страницу участника" />
    </>
  );
};
